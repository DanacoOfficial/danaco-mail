# Stalwart 0.16 — odzyskanie dostępu administracyjnego (tryb awaryjny)

Data wykonania: 2026-11-13, serwer danaco-kvm-gra2, kontener danaco-mail-kvm, Stalwart 0.16.20.

## Kiedy
Hasło konta administratora (rola `Admin`, w produkcji konto `danaco-official`) jest nieznane, a panel „Przestrzeń serwerowa"
(`/api/hotmail`) zwraca błąd logowania administratora. Hasła zwykłych skrzynek **nie są** zmieniane.

## Zasada
Stalwart 0.16 ma tryb odzyskiwania: zmienne środowiskowe `STALWART_RECOVERY_MODE=1`, `STALWART_RECOVERY_ADMIN=<login>:<hasło>`
i opcjonalnie `STALWART_RECOVERY_MODE_PORT` uruchamiają serwer wyłącznie z listenerem HTTP zarządzania i tymczasowym kontem
administratora. Magazyn (RocksDB) ma blokadę jednego procesu, więc usługę `danaco-hotmail` trzeba na czas zabiegu zatrzymać
(przerwa w poczcie ok. 1 minuty; nadawcy ponawiają dostarczanie).

## Kroki (wykonane skryptem pod `trap`, który zawsze uruchamia usługę ponownie)
1. Migawka wolumenu: `incus storage volume snapshot create danaco-kvm danaco-mail-data <nazwa>`.
2. `systemctl stop danaco-hotmail`.
3. Start trybu awaryjnego jako użytkownik `stalwart`, z losowym hasłem tymczasowym (tylko w zmiennej powłoki):
   `STALWART_RECOVERY_MODE=1 STALWART_RECOVERY_ADMIN=recovery:<losowe> STALWART_RECOVERY_MODE_PORT=18080 /srv/data/server/app/stalwart --config /srv/data/server/app/konfiguracja/datastore.json`.
4. `x:Account/query` + `x:Account/get` (właściwości `name`, `roles`, `credentials`) — wybór konta z rolą `Admin`.
5. `x:Account/set` z `update: { "<id>": { "credentials/0/secret": "<nowe hasło>" } }` — serwer sam haszuje hasło.
6. Zakończenie procesu awaryjnego i `systemctl start danaco-hotmail`.
7. Nowe hasło trafia wyłącznie do pliku `/srv/projects/danaco-mail/environments/production/data/mail-group/server/admin.haslo`
   (0600, właściciel `danaco-pilot-mail`). Webmail szuka go domyślnie w swoim katalogu danych; `HOTMAIL_ADMIN_HASLO_PLIK` zmienia ścieżkę.
8. Panel `/api/hotmail/*` dostępny dla loginów z `HOTMAIL_OPERATORZY` (drop-in `danaco-mail.service.d/20-hotmail.conf`).

## Dostęp administracyjny bez panelu
`POST http://127.0.0.1:2580/jmap/` z uwierzytelnieniem Basic (`danaco-official:<hasło z pliku>`), `using: ["urn:ietf:params:jmap:core"]`,
`accountId: "d333333"`; metody rejestru `x:<Obiekt>/get|set|query`, akcje `x:Action/set` (m.in. `ReloadSettings`, `ReloadTlsCertificates`).
