# danaco-mail/repository — monorepo projektu danaco-mail

## Cel
Jedno repozytorium git projektu `danaco-mail` (standard katalogów, rozdział „Układ monorepo projektu”) = GitHub `DanacoGroup/danaco-mail` (prywatne,
gałąź `main`). Usługi i aplikacje działają z wydań tworzonych przez `danaco-managed-deploy --project` według przepisu
`deploy/`; mapa produktów, jednostek, adresów i kont jest w `README.md` katalogu projektu
(`/danaco-server/danaco-projects/danaco-mail/README.md`).

## Kto korzysta
Sesje Danaco Agent prowadzące rozwój, `danaco-managed-deploy` (wydania z commita), konto `danaco-agent`
(push: `sudo danaco-git-push <katalog-klonu> origin main`).

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | Danaco Agent (pakiet uzupełnienia luk: README katalogów funkcjonalnych) | tak |
| `.gitignore` | reguły wykluczeń według wzorca `template-monorepo` (dane, wydania, środowiska, sekrety) | sesje rozwoju | tak |
| `.gitleaksignore` | zatwierdzone wyjątki gitleaks (odciski fałszywych trafień) | sesje rozwoju | tak |
| `apps/` | aplikacje projektu (`apps/<produkt>/<aplikacja>`); opis `apps/README.md` | sesje rozwoju | tak |
| `deploy/` | przepis wydania dla `danaco-managed-deploy --project` (`release.conf`, `steps/`, `systemd/`) i konfiguracja wdrożeń; opis `deploy/README.md` | sesje rozwoju | tak |
| `docs/` | dokumentacja projektu w repozytorium (architektura, decyzje, eksploatacja); opis `docs/README.md` | sesje rozwoju | tak |

## Sprzątanie
Zawartość zarządzana przez git; gałęzie po scaleniu usuwa sesja, która je założyła.
