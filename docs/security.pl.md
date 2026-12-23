[← Danaco Mail](../README.pl.md) · [English](security.md)

# Bezpieczeństwo

| Obszar | Jak działa |
|---|---|
| **Logowanie** | Klucz dostępu (Windows Hello lub biometria), hasło albo PIN. |
| **Hasła do skrzynek** | Szyfrowane algorytmem AES-256-GCM i trzymane wyłącznie na serwerze. |
| **Hasło i PIN do Danaco Mail** | Zapisane jako skróty scrypt, nigdy jako tekst. |
| **Próby logowania** | Ograniczone dla każdego adresu sieciowego. |
| **Obrazy z sieci** | Zablokowane do czasu zgody, więc nadawca nie dowie się o otwarciu wiadomości. |
| **Treść wiadomości** | Pokazana w odizolowanej ramce, w której skrypty nie działają. |
| **Sesja** | Opcjonalne wylogowanie po 5 do 60 minutach bezczynności. |

Podatność zgłoś zgodnie z [polityką bezpieczeństwa](../SECURITY.md).
