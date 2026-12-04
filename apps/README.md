<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# danaco-mail/repository/apps — aplikacje projektu

## Cel
Katalog `apps/` monorepo `danaco-mail`: aplikacje projektu (`apps/<produkt>/<aplikacja>`).

## Kto korzysta
Budowa wydania (`deploy/steps/build`), sesje rozwoju.

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | Danaco Agent (G3) | tak |
| `mail/` | produkt `mail`: `core/` (Danaco Mail — niezależny, autonomiczny klient poczty IMAP w stylu Outlooka (mail.danaco-core.pl) (package.json)), `group/` (Danaco Mail — niezależny, autonomiczny klient poczty IMAP w stylu Outlooka (mail.danaco-core.pl) (package.json)), `web/` | sesje rozwoju | tak |

## Sprzątanie
Zawartość zarządzana przez git; zmiany przez commit w repozytorium projektu. Pozycję spoza wykazu dopisuje ten, kto ją zakłada.
