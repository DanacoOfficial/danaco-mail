# Testy e2e interfejsu Danaco Mail

## Cel
Sprawdzenie interfejsu w przeglądarce (Chromium) bez prawdziwych skrzynek: lista i zaznaczanie, pisanie i wysyłanie, ustawienia, układ telefonu, dostępność (axe).

## Jak uruchomić
1. Zbuduj interfejs: `npm run build` (wynik w `dist/`).
2. Uruchom makietę API (serwuje `dist/` i odtwarza kontrakt `/api/*`): `DIST=$PWD/dist PORT=8200 node e2e/mock-server.mjs`.
3. Uruchom testy: `playwright test -c e2e/playwright.config.cjs` (Playwright 1.63 z modułem globalnym: `NODE_PATH=<katalog globalnych modułów node>`; plik `axe.min.js` dla testów dostępności wskazuje `AXE_PATH`, gdy `axe-core` nie jest zainstalowany lokalnie).
   Projekty: `d1920`, `d1366` (komputer), `m390`, `m360` (telefon, dotyk, Chromium) oraz `m390-webkit` (iPhone 14 w WebKit: `--project=m390-webkit`; na serwerze bez bibliotek GTK dodaj `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`). Adres makiety zmienia zmienna `BASE`.

## Wykaz
| Plik | Rola |
|---|---|
| `mock-server.mjs` | makieta serwera: konta, foldery, 1500 wiadomości, wątki, załączniki, ustawienia, błędy wstrzykiwane przez `/__fail`, stan do kontroli przez `/__state` |
| `playwright.config.cjs` | projekty i rozdzielczości |
| `specs/*.spec.cjs` | przypadki testowe (oznaczenia `@desktop` / `@mobile` ograniczają przypadek do rodzaju urządzenia) |
