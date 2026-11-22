<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Danaco Hotmail — pakiet rekordów DNS do wprowadzenia w OVH
Data: 2026-07-30 · źródło: rejestr Stalwart (dnsZoneFile) domeny danaco-group.pl
Wprowadza Operator w panelu OVH. **To ETAP KOŃCOWY** — dopiero gdy serwer nasłuchuje
na portach produkcyjnych (25/465/587/993) na docelowym hoście. Przełączenie przy
serwerze bez tych portów = UTRATA POCZTY całej grupy.

## Stan obecny (do zmiany)
- MX danaco-group.pl → mx1/2/3.mail.ovh.net (poczta u OVH)
- mail.danaco-group.pl A → 162.19.226.145
- Docelowo A/AAAA `mail.danaco-group.pl` musi wskazywać HOST, na którym Hotmail
  faktycznie nasłuchuje na 25/465/587/993 (patrz decyzja: danaco-system vs danaco-data).

## Rekordy MX / SPF / DMARC
```
danaco-group.pl.            IN MX 10 mail.danaco-group.pl.
danaco-group.pl.            IN TXT "v=spf1 mx -all"
mail.danaco-group.pl.       IN TXT "v=spf1 a -all"
_dmarc.danaco-group.pl.     IN TXT "v=DMARC1; p=reject; rua=mailto:postmaster@danaco-group.pl"
```

## DKIM (klucze wygenerowane przez Hotmail)
```
v1-ed25519-20260730._domainkey.danaco-group.pl. IN TXT "v=DKIM1; k=ed25519; h=sha256; p=GEDrfQH5W5ljewTUFvkxXyPEdlfoBZoNQZBnbhjcnLc="

v1-rsa-20260730._domainkey.danaco-group.pl. IN TXT "v=DKIM1; k=rsa; h=sha256; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAux3zu3Sbc71kgJcY21KZUMjlYZ9bptfMFHtVfrWGd5OmR0pfI4U72fhm4J2NJ0bu8Fl20162dQw2AWi0TzUo/iWIFZa5p4YboiIm/CQmBUMsdttu/ua+GloewH4pkRSXNQ4yRerzKUxoogUdW2bIgwtoEzNI4aOYI6VzD8bf0GsoHtzBI/vbpYM2MeU0OfI2sCXwgNWkNCPb//b2rzkWF0ugxgy9oP+nqjj41NizAV8LX65rH6R/ueQ1b9VtFqAww2jAjyb70rln1dgi3pJUNBrnQMcWtbc3SUz1R0+uwNQHSoqyaYm3im3wDBTyIso4ExILR8HQIo0rg7A3bBClXQIDAQAB"
```
(rekord RSA jest długi — w OVH wpisać jako jeden ciąg lub split w cudzysłowach.)

## MTA-STS / TLS-RPT / SRV / autoconfig (opcjonalne, zalecane)
```
mta-sts.danaco-group.pl.        IN CNAME mail.danaco-group.pl.
_mta-sts.danaco-group.pl.       IN TXT "v=STSv1; id=3277842012641793523"
_smtp._tls.danaco-group.pl.     IN TXT "v=TLSRPTv1; rua=mailto:postmaster@danaco-group.pl"
_imaps._tcp.danaco-group.pl.    IN SRV 0 1 993 mail.danaco-group.pl.
_submissions._tcp.danaco-group.pl. IN SRV 0 1 465 mail.danaco-group.pl.
autoconfig.danaco-group.pl.     IN CNAME mail.danaco-group.pl.
autodiscover.danaco-group.pl.   IN CNAME mail.danaco-group.pl.
```

## PTR (rDNS) — u dostawcy VPS/OVH (panel IP, nie strefa DNS)
```
<IP-hosta-docelowego>  ->  mail.danaco-group.pl
```
Bez poprawnego PTR poczta wychodząca ląduje w spamie. IPv4 danaco-system wg Caddyfile:
57.128.253.74 (do potwierdzenia); AAAA IPv6: 2001:41d0:601:1100::2485.
