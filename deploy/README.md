<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# deploy — przepis wydania projektu dla danaco-managed-deploy --project

## Cel
Przepis, z którego silnik wydań (`danaco-managed-deploy --project /srv/projects/<projekt>`) buduje
wydanie `releases/<data>-<skrót commita>` (tylko do odczytu), przełącza `environments/<etap>/current` i sprawdza etap.
Układ i zasady: standard katalogów projektu (`repository/`, `environments/`, `build/`), wzorzec `template-monorepo`.

## Kto korzysta
Silnik wydań (sudo z konta wywołującego; kod z commita działa z tego konta, root tylko przełącza `current` i restartuje
jednostki), Danaco Official (podgląd staging w `previews/<projekt>`).

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | konto projektu | tak |
| `release.conf` | etapy (`STAGES`), kontrola (`HEALTH_URL_<etap>`, `HEALTH_CODES_<etap>`), jednostki (`UNITS_<etap>`), `KEEP_RELEASES` | konto projektu | tak |
| `steps/build` | zawartość wydania z drzewa commita; budowy Node/Go na danaco-nexus (`steps/na-nexusie`), na danaco-kvm-gra2 nic się nie instaluje | konto projektu | tak |
| `steps/smoke` | kontrola staging (S-3 B: bez stałej usługi staging) — składnia, start próbny, jeśli projekt go ma | konto projektu | tak |
| `steps/activate` | restart jednostek `UNITS_<etap>` (jednostki instaluje się na serwerze danaco-kvm-gra2 poza repozytorium) | konto projektu | tak |
| `steps/check` | staging: `smoke`; production: jednostki active, proces główny z katalogiem roboczym w tym wydaniu, `HEALTH_URL` | konto projektu | tak |
| `steps/na-nexusie` | budowa części wydania na danaco-nexus strumieniem tar przez SSH (jeśli projekt buduje) | konto projektu | tak |

## Zasady
- Wydanie jest tylko do odczytu. Katalogi, do których program pisze, są w wydaniu pustymi punktami montowania;
  jednostka montuje w nich `environments/production/data/<program>/…` (`BindPaths=`), bez dowiązań symbolicznych.
- Jednostki aplikacji są instalowane na serwerze danaco-kvm-gra2 poza repozytorium; przepis ich nie instaluje.
- Sekrety wyłącznie w `/etc/danaco/secrets/<projekt>/` (jednostka: `EnvironmentFile=`), nigdy w wydaniu.

## Produkcja na danaco-kvm-gra2 (stan 2026-11-13)
- Webmail: `danaco-mail.service` w kontenerze `danaco-mail-kvm` (10.20.8.2:8090), wydania w `/srv/projects/danaco-mail/environments/production/releases/<data>-<sha8>`,
  `current` → bieżące wydanie, dane (baza SQLite, `secrets.json`, `admin.haslo`) w `…/production/data/mail-group/server`. Za webmailem stoi Caddy bramy (`danaco-api-gateway`).
- Wdrożenie: `deploy/rollout/run.sh [commit]` (domyślnie `origin/main`) — kopia poprzedniego wydania z `node_modules` (ABI 127, Node 22), nałożenie plików z commita, start próbny
  na porcie 18090, spójna kopia bazy (`danaco-mail.db.przed-<data>`), przełączenie `current`, restart, kontrola `/health`, powrót przy błędzie; zostają najwyżej 3 wydania.
  Zmiana zależności wymaga zbudowania `node_modules` pod Node 22 (`pnpm install --frozen-lockfile` z `pnpm-workspace.yaml`; `better-sqlite3` z gotowej paczki dla ABI 127).
- Certyfikaty TLS poczty: wydaje i odnawia Caddy bramy (`mail.danaco-group.pl`, `mail.danaco-core.pl`; Let's Encrypt). `deploy/certsync/` (skrypt + `danaco-mail-certsync.timer` na hoście,
  codziennie ok. 03:17) kopiuje nowszy certyfikat do Stalwarta i woła `ReloadTlsCertificates` bez restartu. Polityka MTA-STS (`mta-sts.danaco-group.pl`, tryb `testing`) jest serwowana przez Caddy.
- Zapora hosta (`/etc/nftables.d/danaco-host.nft`): `danaco-mail-kvm` ma wyjście na 25 (dostarczanie) oraz 465/587/993 (konta zewnętrzne webmaila: Gmail, OVH, Microsoft).
- Dostęp administracyjny do Stalwarta: `docs/mail/stalwart/admin-recovery.md`.
- Testy: `pnpm test` (jednostkowe) oraz `pnpm test:e2e` (`E2E_ENV_FILE` ze skrzynkami testowymi; z `E2E_BASE_URL` — test działającej instancji) w `apps/mail/group/server`; wymagany Node 22.

## Sprzątanie
Silnik zostawia `KEEP_RELEASES` ostatnich wydań oraz wydania wskazywane przez `current` i cel cofnięcia; resztę przenosi
do kosza nakładką `rm`.
