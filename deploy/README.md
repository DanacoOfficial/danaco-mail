# deploy — przepis wydania projektu dla danaco-managed-deploy --project

## Cel
Przepis, z którego silnik wydań (`danaco-managed-deploy --project /danaco-server/danaco-projects/<projekt>`) buduje
wydanie `releases/<data>-<skrót commita>` (tylko do odczytu), przełącza `environments/<etap>/current` i sprawdza etap.
Układ i zasady: standard katalogów rozdz. 7 (`danaco-config`, gałąź `p11-monorepo`), wzorzec `template-monorepo`.

## Kto korzysta
Silnik wydań (sudo z konta wywołującego; kod z commita działa z tego konta, root tylko przełącza `current` i restartuje
jednostki), Danaco Official (podgląd staging w `previews/<projekt>`).

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | konto projektu | tak |
| `release.conf` | etapy (`STAGES`), kontrola (`HEALTH_URL_<etap>`, `HEALTH_CODES_<etap>`), jednostki (`UNITS_<etap>`), `KEEP_RELEASES` | konto projektu | tak |
| `steps/build` | zawartość wydania z drzewa commita; budowy Node/Go na danaco-nexus (`steps/na-nexusie`), na danaco-server nic się nie instaluje | konto projektu | tak |
| `steps/smoke` | kontrola staging (wariant bez stałej usługi staging) — składnia, start próbny, jeśli projekt go ma | konto projektu | tak |
| `steps/activate` | restart jednostek `UNITS_<etap>` (źródła jednostek: `danaco-config`, `danaco-server-config/systemd/server`) | konto projektu | tak |
| `steps/check` | staging: `smoke`; production: jednostki active, proces główny z katalogiem roboczym w tym wydaniu, `HEALTH_URL` | konto projektu | tak |
| `steps/na-nexusie` | budowa części wydania na danaco-nexus strumieniem tar przez SSH (jeśli projekt buduje) | konto projektu | tak |

## Zasady
- Wydanie jest tylko do odczytu. Katalogi, do których program pisze, są w wydaniu pustymi punktami montowania;
  jednostka montuje w nich `environments/production/data/<program>/…` (`BindPaths=`), bez dowiązań symbolicznych.
- Jednostki aplikacji mają jedno źródło: `danaco-config` (wdraża `danaco-config-deploy`); przepis ich nie instaluje.
- Sekrety wyłącznie w `/etc/danaco/secrets/<projekt>/` (jednostka: `EnvironmentFile=`), nigdy w wydaniu.

## Sprzątanie
Silnik zostawia `KEEP_RELEASES` ostatnich wydań oraz wydania wskazywane przez `current` i cel cofnięcia; resztę przenosi
do kosza nakładką `rm`.
