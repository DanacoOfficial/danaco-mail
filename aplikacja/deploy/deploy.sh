#!/usr/bin/env bash
# Danaco Mail — deploy/aktualizacja na VPS. Uruchamiać z katalogu danaco-mail/.
# Wymaga: zmiennej SSH_KEY (ścieżka do klucza), serwer ubuntu@162.19.226.145.
set -euo pipefail
# HISTORYCZNE (weryfikacja audytu 2026-10-07): skrypt wdrażał na dawny VPS 162.19.226.145 do /opt/danaco-mail.
# Po przeprowadzce produkcja działa na danaco-server w /danaco-server/danaco-projects/danaco-mail/environments/production/app/{aplikacja,rdzen}
# (usługi danaco-mail i danaco-core-mail, jednostki w /etc/systemd/system). Skrypt zatrzymuje się, by nie wdrożyć w martwe miejsce.
echo "deploy.sh jest historyczny (dawny VPS, /opt/danaco-mail) — nie używać; patrz komentarz w pliku." >&2; exit 1
HOST="${HOST:-ubuntu@162.19.226.145}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/danaco_vps}"
SSH="ssh -i $SSH_KEY -o StrictHostKeyChecking=accept-new"
APP=/opt/danaco-mail
echo "==> build frontendu"; npm --prefix web run build
echo "==> pakowanie"; tar czf /tmp/danaco-mail.tgz --exclude node_modules --exclude data --exclude .env \
  package.json server/src server/package.json server/tsconfig.json web/dist deploy
echo "==> upload"; $SSH "sudo mkdir -p $APP && sudo chown -R ubuntu:ubuntu $APP"
cat /tmp/danaco-mail.tgz | $SSH "tar xzf - -C $APP"
echo "==> instalacja zaleznosci (prod)"; $SSH "cd $APP/server && npm install --omit=dev --no-audit --no-fund"
echo "==> restart uslugi"; $SSH "sudo systemctl restart danaco-mail && sleep 2 && systemctl is-active danaco-mail && curl -sf localhost:8090/health"
echo "==> OK"
