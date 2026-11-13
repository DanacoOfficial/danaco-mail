# Część wykonywana na danaco-kvm-gra2 (jako root, pod blokadą /run/danaco-mail-wdrozenie.lock).
# Wywołujący (deploy/rollout/run.sh) dopisuje na początku: SHA=<pełny skrót commita> oraz plik /run/danaco-mail-rollout.b64
# (archiwum tar z git archive zakodowane base64). Skrypt:
#   1. buduje wydanie releases/<data>-<sha8> z kopii poprzedniego wydania (node_modules bez zmian, ABI 127) i plików z commita,
#   2. uruchamia próbną instancję na porcie 18090 z pustą bazą i sprawdza /health,
#   3. robi spójną kopię bazy webmaila (przed-<data>), przełącza `current` i restartuje danaco-mail,
#   4. sprawdza /health; przy błędzie wraca do poprzedniego wydania.
set -uo pipefail
C=danaco-mail-kvm
P=/srv/projects/danaco-mail/environments/production
SHA8=${SHA:0:8}
REL=$(date -u +%F)-$SHA8
RELTAR=/run/danaco-mail-rollout.tar
trap 'rm -f $RELTAR /run/danaco-mail-rollout.b64' EXIT
base64 -d > $RELTAR < /run/danaco-mail-rollout.b64 || exit 1
[ -s $RELTAR ] || { echo "brak archiwum wydania"; exit 1; }
incus file push $RELTAR $C/tmp/danaco-mail-rollout.tar </dev/null || exit 1
incus exec $C --env REL=$REL --env SHA=$SHA --env P=$P --env STAMP=$(date -u +%Y%m%d%H%M) -- bash -s <<'INNER'
set -uo pipefail
NEW=$P/releases/$REL
PREV=$(readlink -f $P/current)
echo "poprzednie wydanie: $(basename $PREV); nowe: $REL"
[ -e $NEW ] && { echo "wydanie $REL już istnieje"; exit 1; }
WORK=$(mktemp -d /tmp/danaco-mail-rollout.XXXXXX)
SMOKE=/tmp/danaco-mail-rollout-smoke
cleanup() { rm -rf $WORK /tmp/danaco-mail-rollout.tar $NEW.tmp $SMOKE; }
trap cleanup EXIT
tar -xf /tmp/danaco-mail-rollout.tar -C $WORK || exit 1
rm -rf $NEW.tmp; mkdir $NEW.tmp
cp -a $PREV/. $NEW.tmp/ || exit 1
for v in group core; do
  S=$NEW.tmp/apps/mail/$v/server
  if [ -d $WORK/apps/mail/$v/server/src ]; then
    rm -rf $S/src $S/scripts
    cp -a $WORK/apps/mail/$v/server/src $S/src
    [ -d $WORK/apps/mail/$v/server/scripts ] && cp -a $WORK/apps/mail/$v/server/scripts $S/scripts
    for f in package.json pnpm-lock.yaml tsconfig.json; do cp -f $WORK/apps/mail/$v/server/$f $S/$f; done
  fi
  if [ -d $WORK/apps/mail/$v/web ]; then rm -rf $NEW.tmp/apps/mail/$v/web; cp -a $WORK/apps/mail/$v/web $NEW.tmp/apps/mail/$v/web; fi
  [ -f $WORK/apps/mail/$v/package.json ] && cp -f $WORK/apps/mail/$v/package.json $NEW.tmp/apps/mail/$v/package.json
done
rm -rf $NEW.tmp/deploy; cp -a $WORK/deploy $NEW.tmp/deploy
printf 'project=danaco-mail\nrelease=%s\ncommit=%s\nref=main\nbuilt=%s\nserver=danaco-kvm-gra2\n' "$REL" "$SHA" "$(date -u +%FT%TZ)" > $NEW.tmp/RELEASE
printf '%s\n' "$REL" > $NEW.tmp/VERSION
chown -R root:danaco-mail-wydania $NEW.tmp
chmod -R a-w $NEW.tmp
setfacl -R -m u:danaco-pilot-mail:rX,u:1001:rX,u:1053:rX,m::rX $NEW.tmp
find $NEW.tmp -type d -exec chmod g+s {} + 2>/dev/null
echo "start próbny nowego wydania"
mkdir -p $SMOKE; chown danaco-pilot-mail:danaco-pilot-mail $SMOKE; chmod 700 $SMOKE
runuser -u danaco-pilot-mail -- env HOME=$SMOKE NODE_ENV=production HOST=127.0.0.1 PORT=18090 DATA_DIR=$SMOKE APP_ORIGIN=https://mail.danaco-group.pl RP_ID=mail.danaco-group.pl bash -c "cd $NEW.tmp/apps/mail/group/server && exec /usr/bin/node --import tsx src/index.ts" > $SMOKE/out.log 2>&1 &
SPID=$!
OK=0
for i in $(seq 1 20); do
  if node -e "fetch('http://127.0.0.1:18090/health').then(r=>r.json()).then(j=>{process.exit(j.ok?0:1)}).catch(()=>process.exit(1))"; then OK=1; break; fi
  sleep 1
done
kill $SPID 2>/dev/null; sleep 1; kill -9 $SPID 2>/dev/null
if [ $OK != 1 ]; then echo "START PRÓBNY NIEUDANY:"; head -20 $SMOKE/out.log; exit 1; fi
echo "start próbny OK"
DB=$P/data/mail-group/server/danaco-mail.db
BK=$DB.przed-$STAMP
runuser -u danaco-pilot-mail -- node -e "
const D=require('$PREV/apps/mail/group/server/node_modules/better-sqlite3');
new D('$DB',{readonly:true}).backup('$BK').then(()=>{console.log('kopia bazy: $BK');process.exit(0)}).catch(e=>{console.error('kopia bazy BŁĄD',e.message);process.exit(1)})
" || exit 1
chmod 600 $BK
mv $NEW.tmp $NEW
ln -sfn releases/$REL $P/current.nowe && mv -T $P/current.nowe $P/current
echo "current -> $(readlink $P/current)"
exit 0
INNER
RC=$?
[ $RC = 0 ] || { echo "WDROŻENIE PRZERWANE (kod $RC), current bez zmian"; exit $RC; }
PREVNAME=$(incus exec $C -- bash -c "ls -1 $P/releases | grep -v $REL | tail -1" </dev/null)
incus exec $C -- systemctl restart danaco-mail </dev/null
OKH=0
for i in $(seq 1 25); do
  if incus exec $C -- node -e "fetch('http://10.20.8.2:8090/health').then(r=>r.json()).then(j=>{process.exit(j.ok?0:1)}).catch(()=>process.exit(1))" </dev/null; then OKH=1; break; fi
  sleep 1
done
if [ $OKH = 1 ]; then echo "usługa działa na wydaniu $REL"; else
  echo "KONTROLA NIEUDANA — powrót do $PREVNAME"
  incus exec $C -- bash -c "ln -sfn releases/$PREVNAME $P/current.nowe && mv -T $P/current.nowe $P/current && systemctl restart danaco-mail" </dev/null
  exit 1
fi
# najwyżej 3 wydania: bieżące, poprzednie i chroniony punkt cofnięcia 2026-10-14-92f98a39 (ostatnie wydanie sprzed awarii)
incus exec $C --env P=$P --env REL=$REL -- bash -c 'cd $P/releases && CUR=$(basename $(readlink -f $P/current)); PROTECTED=2026-10-14-92f98a39; PREV=$(for d in $(ls -1); do echo "$(sed -n "s/^built=//p" $d/RELEASE 2>/dev/null | head -1) $d"; done | sort -r | awk "{print \$2}" | grep -v -x -e "$CUR" -e "$PROTECTED" | head -1); for r in $(ls -1); do case "$r" in "$CUR"|"$PROTECTED"|"$PREV") ;; *) echo "usuwam stare wydanie $r"; rm -rf --one-file-system "$P/releases/$r";; esac; done' </dev/null
incus exec $C -- journalctl -u danaco-mail -n 8 --no-pager </dev/null | cut -c1-200
