<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Stalwart 0.16.15 — procedura bootstrap headless przez API (danaco-hotmail)

Data wykonania: 2026-07-30
Serwer: danaco-system, katalog roboczy `/opt/danaco/hotmail`
Wersja: Stalwart Mail Server v0.16.15, binarka `./serwer/stalwart`

## Stan końcowy (podsumowanie)

- Bootstrap zakończony pomyślnie, w pełni headless (bez WebUI), przez API rejestru JMAP.
- Magazyn danych: RocksDB w `/opt/danaco/hotmail/dane/rocksdb` (plik wskaźnikowy `konfiguracja/datastore.json` utworzony przez serwer, chmod 600).
- Hostname: `mail.danaco-group.pl`, domena: `danaco-group.pl` (id rejestru: `b`).
- Administrator: login `admin` (lub `admin@danaco-group.pl`), hasło = zawartość `konfiguracja/admin.haslo`.
- Konto testowe: `test@danaco-group.pl`, hasło w `konfiguracja/test.haslo` (chmod 600).
- Panel/API zarządzania: **http://127.0.0.1:2580** (przeniesiony z 8080).
- ACME/Let's Encrypt: WYŁĄCZONY (`requestTlsCertificate: false`); serwer używa automatycznego certyfikatu self-signed dla TLS.
- Klucze DKIM (ed25519 + rsa) wygenerowane lokalnie dla danaco-group.pl (bez zmian w DNS — rekordy do opublikowania później).
- Test dymny: logowanie IMAP, wysyłka przez submission 2587 (STARTTLS) i submissions 2465 (implicit TLS), dostarczenie do INBOX — wszystko OK.

## Porty po konfiguracji

| Usługa       | Adres:port        | TLS               | Status |
|--------------|-------------------|-------------------|--------|
| SMTP (MX)    | 0.0.0.0:2525      | STARTTLS          | działa |
| submission   | 0.0.0.0:2587      | STARTTLS (AUTH tylko po TLS) | działa |
| submissions  | 0.0.0.0:2465      | implicit TLS      | działa |
| IMAP         | 127.0.0.1:2143    | STARTTLS          | działa |
| IMAPS        | 0.0.0.0:2993      | implicit TLS      | działa |
| HTTP (zarz.) | 127.0.0.1:2580    | brak              | działa |
| managesieve  | [::]:4190         | STARTTLS          | działa (domyślny, nie ruszany) |
| https (443)  | [::]:443          | —                 | NIE wstaje: `Permission denied` (port uprzywilejowany; 443 zajmuje też Caddy) |
| pop3s (995)  | [::]:995          | —                 | NIE wstaje: `Permission denied` |

Błędy bindowania 443/995 są tylko logowane (`registry.build-error`), nie przeszkadzają w pracy. Do naprawy później: przenieść na porty nieuprzywilejowane albo nadać `CAP_NET_BIND_SERVICE` w unicie systemd.

## Jak działa API (Stalwart 0.16)

Stalwart 0.16 nie ma już starego REST-owego `/api/settings`. Cała konfiguracja to **rejestr obiektów** modyfikowany metodami JMAP-podobnymi `x:<Obiekt>/get|set|query` wysyłanymi POST-em na **`/jmap/`** (uwaga: ze slashem — `POST /jmap` bez slasha zwraca 404).

- Sesja JMAP: `GET /.well-known/jmap` → 307 → `GET /jmap/session` (stąd `apiUrl: /jmap/` i accountId admina `d333333`).
- Pełny schemat rejestru: `GET /api/schema` → 302 → gzip JSON (~7 MB po rozpakowaniu) z sekcjami `objects`, `schemas`, `fields`, `enums`. Tam są wszystkie obiekty (`x:Bootstrap`, `x:NetworkListener`, `x:Account`, `x:Domain`, ...), ich pola i wartości domyślne.
- Metody rejestru mają capability `Stalwart`, które NIE musi być w `using` — wystarczy `"using": ["urn:ietf:params:jmap:core"]`.
- Auth: HTTP Basic. W trybie bootstrap konto tymczasowe `admin` z hasłem wypisanym na stdout przy starcie.
- Typy-unie (store, tracer, role, credential) wybiera się polem `"@type"`, np. `{"@type":"RocksDb", ...}`.
- Aktualizacje częściowe działają jak JSON-pointer w kluczu, np. `"credentials/0/secret": "..."`.
- Źródła mapowania: `crates/jmap/src/registry/mapping/bootstrap.rs` (i `set.rs`, `account.rs`) w repo stalwartlabs/stalwart, tag v0.16.15.

## Krok 1: Rozpoznanie (tryb bootstrap, port 8080)

Serwer uruchomiony `./serwer/stalwart --config konfiguracja/datastore.json` przy braku tego pliku wchodzi w tryb bootstrap: otwiera tylko listener `http-recovery` na :8080 i wypisuje tymczasowe hasło admina.

```bash
# sesja JMAP
curl -sL -u admin:HASLO_TYMCZASOWE http://127.0.0.1:8080/jmap/session

# schemat rejestru (gzip)
curl -sL -u admin:HASLO_TYMCZASOWE http://127.0.0.1:8080/api/schema -o schema.json.gz

# odczyt domyślnego obiektu Bootstrap (singleton)
curl -s -u admin:HASLO_TYMCZASOWE -H 'Content-Type: application/json' \
  -X POST http://127.0.0.1:8080/jmap/ -d '{
   "using": ["urn:ietf:params:jmap:core"],
   "methodCalls": [["x:Bootstrap/get", {"accountId": "d333333"}, "0"]]
}'
```

`x:Bootstrap/get` zwraca singleton `"id": "singleton"` z domyślnymi wartościami (hostname z systemu, dataStore RocksDb `/var/lib/stalwart/`, `requestTlsCertificate: true` itd.).

## Krok 2: Właściwy bootstrap — `x:Bootstrap/set`

WAŻNE (z lektury bootstrap.rs):
- działa tylko w trybie bootstrap i tylko jako `update` klucza `"singleton"`;
- pola `username` i `secret` są `serverSet` — **serwer sam generuje losowe 16-znakowe hasło admina i zwraca je w odpowiedzi** (nie da się go zadać w tym kroku!);
- zapisuje `datastore.json` obok wskazanej ścieżki `--config`, tworzy domenę, konto `admin`, SystemSettings, klucze DKIM (gdy `generateDkimKeys: true`);
- przy `requestTlsCertificate: true` próbowałby założyć konto ACME w Let's Encrypt — dlatego daliśmy `false`;
- odmówi działania, jeśli wskazany data store był już zainicjalizowany.

```bash
mkdir -p /opt/danaco/hotmail/dane/rocksdb

curl -s -u admin:HASLO_TYMCZASOWE -H 'Content-Type: application/json' \
  -X POST http://127.0.0.1:8080/jmap/ -d '{
 "using": ["urn:ietf:params:jmap:core"],
 "methodCalls": [["x:Bootstrap/set", {"accountId": "d333333", "update": {"singleton": {
   "serverHostname": "mail.danaco-group.pl",
   "defaultDomain": "danaco-group.pl",
   "requestTlsCertificate": false,
   "generateDkimKeys": true,
   "dataStore": {"@type": "RocksDb", "path": "/opt/danaco/hotmail/dane/rocksdb"},
   "blobStore": {"@type": "Default"},
   "searchStore": {"@type": "Default"},
   "inMemoryStore": {"@type": "Default"},
   "directory": {"@type": "Internal"},
   "dnsServer": {"@type": "Manual"},
   "tracer": {"@type": "Log", "path": "/opt/danaco/hotmail/dziennik",
              "prefix": "stalwart.log", "rotate": "daily", "ansi": false,
              "enable": true, "level": "info"}
 }}}, "0"]]
}'
```

Odpowiedź (sukces):

```json
{"methodResponses":[["x:Bootstrap/set",{"accountId":"d333333","updated":{"singleton":{
  "username":"admin@danaco-group.pl","secret":"<WYGENEROWANE-16-ZNAKOW>"}}},"0"]]}
```

Ten wygenerowany `secret` to PRZEJŚCIOWE hasło admina — trzeba je zapisać, bo jest potrzebne do pierwszego logowania po restarcie (w kroku 4 zmieniliśmy je na docelowe z `admin.haslo`; wygenerowane już nie działa).

Powstał plik `konfiguracja/datastore.json` (nadaliśmy chmod 600):

```json
{"@type":"RocksDb","path":"/opt/danaco/hotmail/dane/rocksdb","blobSize":16834,"bufferSize":134217728,"poolWorkers":null}
```

## Krok 3: Restart do trybu normalnego

```bash
pkill -x stalwart      # UWAGA: nie używać `pkill -f 'stalwart --config'` — wzorzec
                       # łapie też własny shell wywołujący (ubija sam siebie, kod 144)
cd /opt/danaco/hotmail
(nohup ./serwer/stalwart --config konfiguracja/datastore.json > dziennik/start.out 2>&1 &)
```

Weryfikacja: brak komunikatu o bootstrap mode, logi w `dziennik/stalwart.log.RRRR-MM-DD`, `x:Bootstrap/get` zwraca `notFound: ["singleton"]`, logowanie Basic Auth `admin:<wygenerowane>` daje 200 na `/jmap/session`. Login działa i jako `admin`, i jako `admin@danaco-group.pl`.

Po pierwszym starcie serwer utworzył domyślne listenery na portach standardowych (25/465/587? — u nas: smtp 25, submissions 465, imaps 993, pop3s 995, sieve 4190, https 443, http 8080); porty <1024 nie wstały (`Permission denied`) — oczekiwane bez CAP_NET_BIND_SERVICE. Realnie nasłuchiwał tylko :8080 i :4190.

## Krok 4: Stałe hasło admina + konto testowe (`x:Account/set`)

Odczyt id domeny i konta admina:

```bash
curl -s -u admin:WYGENEROWANE -H 'Content-Type: application/json' -X POST http://127.0.0.1:8080/jmap/ -d '{
 "using": ["urn:ietf:params:jmap:core"],
 "methodCalls": [
  ["x:Domain/query",  {"accountId": "d333333"}, "0"],
  ["x:Account/query", {"accountId": "d333333"}, "1"],
  ["x:Account/get",   {"accountId": "d333333", "#ids": {"resultOf":"1","name":"x:Account/query","path":"/ids"},
                       "properties": ["name","domainId","roles","credentials"]}, "2"]
 ]}'
# wynik: domena danaco-group.pl -> id "b"; konto admin -> id "b",
# credentials = {"0": {"@type":"Password","secret":"****", ...}}
```

Zmiana hasła admina (patch JSON-pointerem; serwer sam haszuje plaintext — patrz `validate_account` w mapping/principal.rs) oraz utworzenie konta testowego:

```bash
curl -s -u admin:WYGENEROWANE -H 'Content-Type: application/json' -X POST http://127.0.0.1:8080/jmap/ -d '{
 "using": ["urn:ietf:params:jmap:core"],
 "methodCalls": [
  ["x:Account/set", {"accountId": "d333333",
    "update": {"b": {"credentials/0/secret": "<ZAWARTOSC admin.haslo>"}}}, "0"],
  ["x:Account/set", {"accountId": "d333333", "create": {"t1": {
     "@type": "User",
     "name": "test",
     "domainId": "b",
     "description": "Konto testowe",
     "roles": {"@type": "User"},
     "credentials": {"0": {"@type": "Password", "secret": "<ZAWARTOSC test.haslo>"}}
  }}}, "1"]
 ]}'
```

Zmiany kont działają NATYCHMIAST (bez restartu): stare hasło → 401, nowe → 200, `test@danaco-group.pl` → 200.

Alternatywa do zmiany własnego hasła: singleton `x:AccountPassword/set` z polami `secret` + `currentSecret` (wymaga podania bieżącego hasła; obsługuje też OTP).

Hasło testowe wygenerowano `openssl rand -base64 18` i zapisano w `konfiguracja/test.haslo` (chmod 600).

## Krok 5: Listenery (`x:NetworkListener/*`)

Odczyt istniejących: `x:NetworkListener/query` + `x:NetworkListener/get` (pole `bind` to zbiór — JSON-owa mapa `{"adres:port": true}`).

```bash
curl -s -u admin:NOWE_HASLO -H 'Content-Type: application/json' -X POST http://127.0.0.1:8080/jmap/ -d '{
 "using": ["urn:ietf:params:jmap:core"],
 "methodCalls": [["x:NetworkListener/set", {"accountId": "d333333",
   "update": {
     "<id-smtp>":        {"bind": {"0.0.0.0:2525": true}},
     "<id-submissions>": {"bind": {"0.0.0.0:2465": true}},
     "<id-imaps>":       {"bind": {"0.0.0.0:2993": true}}
   },
   "create": {
     "sub":  {"name": "submission", "protocol": "smtp", "bind": {"0.0.0.0:2587": true},
              "useTls": true, "tlsImplicit": false},
     "imap": {"name": "imap", "protocol": "imap", "bind": {"127.0.0.1:2143": true},
              "useTls": true, "tlsImplicit": false}
   }}, "0"]]}'

# osobno, na końcu (bo zrywa nam kanał zarządzania):
# update listenera "http": {"bind": {"127.0.0.1:2580": true}}
```

**Ważne odkrycie:** zmiany listenerów NIE są stosowane na żywo. Akcja `x:Action/set create {"@type":"ReloadSettings"}` przeładowuje ustawienia, ale NIE rebinduje gniazd. Konieczny pełny restart procesu (pkill -x stalwart + start jak w kroku 3). Po restarcie wszystkie docelowe porty wstały, 8080 zamknięty, API działa na 127.0.0.1:2580.

Przeniesienie HTTP z 8080 na 2580 POWIODŁO SIĘ — panel zarządzania (WebUI + API) jest na `http://127.0.0.1:2580`.

Nie ruszane: `sieve` (4190), `pop3s` (995 — nie wstaje), `https` (443 — nie wstaje, 443 zajmuje Caddy).

## Krok 6: Test dymny

```bash
TP=$(cat /opt/danaco/hotmail/konfiguracja/test.haslo)

# 1. IMAP plaintext (127.0.0.1:2143) — logowanie + LIST
curl -s "imap://127.0.0.1:2143/" -u "test@danaco-group.pl:$TP" -X 'LIST "" "*"'
#  -> A002 OK Authentication successful; foldery: INBOX, Drafts, Sent Items, Junk Mail, Deleted Items

# 2. Wysyłka przez submission 2587 — UWAGA: AUTH PLAIN/LOGIN oferowane dopiero po STARTTLS
#    (na czystym tekście tylko XOAUTH2/OAUTHBEARER), certyfikat self-signed -> -k
curl -s -k --ssl-reqd smtp://127.0.0.1:2587 \
  --mail-from test@danaco-group.pl --mail-rcpt test@danaco-group.pl \
  -u "test@danaco-group.pl:$TP" -T mail.txt
#  -> 235 Authentication succeeded; 250 2.0.0 Message queued

# 3. To samo przez implicit TLS 2465:
curl -s -k smtps://127.0.0.1:2465 --mail-from ... --mail-rcpt ... -u ... -T mail.txt   # OK

# 4. Odbiór:
curl -s "imap://127.0.0.1:2143/INBOX;UID=1" -u "test@danaco-group.pl:$TP"
#  -> pełna treść, nagłówki Delivered-To, X-Spam-Status: No, 2x DKIM-Signature (ed25519+rsa)
curl -s -k "imaps://127.0.0.1:2993/" -u "test@danaco-group.pl:$TP" -X 'STATUS INBOX (MESSAGES)'
#  -> * STATUS "INBOX" (MESSAGES 1)

# 5. Banner SMTP 2525:
#  -> 220 mail.danaco-group.pl Stalwart ESMTP at your service
```

## Co się NIE udało / pułapki

1. `pkill -f 'stalwart --config'` ubija także shell, który go wywołuje (wzorzec pasuje do własnej linii poleceń) — używać `pkill -x stalwart`.
2. `x:Action ReloadSettings` nie rebinduje listenerów — zmiana portów wymaga restartu procesu.
3. AUTH PLAIN na submission bez TLS jest ukryte — curl musi dostać `--ssl-reqd -k` (self-signed).
4. Porty 443 i 995 (domyślne listenery https/pop3s) nie wstają bez uprawnień — zostawione, tylko błąd w logu przy starcie. Docelowo: systemd + `AmbientCapabilities=CAP_NET_BIND_SERVICE` i powrót na porty produkcyjne (25/465/587/993/995/443) — jak w komentarzu w starym `konfiguracja/config.toml`.
5. Hasła docelowego admina NIE da się zadać w `x:Bootstrap/set` (pole `secret` jest serverSet) — serwer generuje losowe i zwraca w odpowiedzi; zmiana na docelowe to osobny krok `x:Account/set` po restarcie.
6. Plik `konfiguracja/config.toml` (przygotowany wcześniej ręcznie) NIE jest używany — w 0.16 cała konfiguracja żyje w rejestrze w RocksDB; jedyny plik to `datastore.json` wskazujący magazyn.
7. Stare/tymczasowe poświadczenia (bootstrapowe `TDoeqccMK8d2RSii` i wygenerowane w kroku 2) są już nieaktywne.

## Użyte endpointy — ściąga

| Endpoint / metoda | Do czego |
|---|---|
| `GET /jmap/session` (via `/.well-known/jmap`) | accountId (`d333333`), apiUrl |
| `GET /api/schema` | pełny schemat obiektów rejestru (gzip) |
| `POST /jmap/` + `x:Bootstrap/get|set` | odczyt/wykonanie pierwszej konfiguracji (tylko tryb bootstrap) |
| `POST /jmap/` + `x:Domain/query|get` | id domeny |
| `POST /jmap/` + `x:Account/query|get|set` | konta: hasło admina, konto testowe |
| `POST /jmap/` + `x:AccountPassword/set` | (alternatywa) zmiana własnego hasła |
| `POST /jmap/` + `x:NetworkListener/query|get|set` | porty usług |
| `POST /jmap/` + `x:Action/set` (`ReloadSettings`) | przeładowanie ustawień (bez rebind gniazd) |
