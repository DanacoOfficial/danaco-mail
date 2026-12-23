[← Danaco Mail](../README.md) · [Polski](security.pl.md)

# Security

| Area | How it works |
|---|---|
| **Signing in** | A passkey (Windows Hello or biometrics), a password or a PIN. |
| **Passwords to mailboxes** | Encrypted with AES-256-GCM and kept only on the server. |
| **Password and PIN to Danaco Mail** | Stored as scrypt hashes, never as text. |
| **Sign-in attempts** | Limited for each network address. |
| **Remote images** | Blocked until you allow them, so the sender does not learn that you opened the message. |
| **Message content** | Shown in an isolated frame in which scripts do not run. |
| **Session** | Optional sign-out after 5 to 60 minutes without activity. |

Report a vulnerability according to the [security policy](../SECURITY.md).
