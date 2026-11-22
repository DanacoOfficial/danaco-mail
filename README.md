<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
  <img src=".github/assets/banner.png" alt="Danaco Mail" width="100%">
</picture>
</p>

> **About.** Danaco Mail: mail application — core, group and web client (monorepo). Part of [Danaco Official](https://github.com/DanacoOfficial), owned by Danaco Holding Group sp. z o.o. The documentation below is written in Polish.

# danaco-mail/repository — monorepo projektu danaco-mail

## Cel
Jedno repozytorium git projektu `danaco-mail` (standard katalogów rozdz. 8) = GitHub `DanacoGroup/danaco-mail` (prywatne,
gałąź `main`). Usługi i aplikacje działają z wydań tworzonych przez `danaco-managed-deploy --project` według przepisu
`deploy/`; mapa produktów, jednostek, adresów i kont jest w `README.md` katalogu projektu
(`/srv/projects/danaco-mail/README.md`).

## Kto korzysta
Sesje Danaco Agent prowadzące rozwój, `danaco-managed-deploy` (wydania z commita), konta `danaco-official` i `danaco-breakglass`.

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | Danaco Agent (G3) | tak |
| `.gitignore` | reguły wykluczeń według wzorca `template-monorepo` (dane, wydania, środowiska, sekrety) | sesje rozwoju | tak |
| `.gitleaksignore` | zatwierdzone wyjątki gitleaks (odciski fałszywych trafień) | sesje rozwoju | tak |
| `apps/` | aplikacje projektu (`apps/<produkt>/<aplikacja>`); opis `apps/README.md` | sesje rozwoju | tak |
| `deploy/` | przepis wydania dla `danaco-managed-deploy --project` (`release.conf`, `steps/`, `systemd/`) i konfiguracja wdrożeń; opis `deploy/README.md` | sesje rozwoju | tak |
| `docs/` | dokumentacja projektu w repozytorium (architektura, decyzje, eksploatacja); opis `docs/README.md` | sesje rozwoju | tak |

## Sprzątanie
Zawartość zarządzana przez git; gałęzie po scaleniu usuwa sesja, która je założyła.
