#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Test dymny wysylki serwisowej: submission 587 (STARTTLS) -> skrzynka testowa, odczyt naglowkow IMAP.
set -euo pipefail
OD="$1"; PLIK="$2"; DO="test@danaco-group.pl"; K=/etc/danaco/secrets/danaco-mail/hotmail
P=$(cat "$PLIK"); TP=$(cat $K/test.haslo)
printf 'From: Danaco LEX <%s>\r\nTo: %s\r\nSubject: Proba wysylki serwisowej danaco-lex.pl\r\nDate: %s\r\nMessage-ID: <proba-%s@danaco-lex.pl>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nProba wysylki z konta serwisowego. Kontrola DKIM i SPF.\r\n' "$OD" "$DO" "$(date -R)" "$(date +%s)" > /tmp/proba.eml
curl -s -k --ssl-reqd smtp://127.0.0.1:587 --mail-from "$OD" --mail-rcpt "$DO" -u "$OD:$P" -T /tmp/proba.eml -w 'smtp %{response_code}\n'
sleep 5
N=$(curl -s "imap://127.0.0.1:2143/INBOX" -u "$DO:$TP" -X 'STATUS INBOX (MESSAGES)' | grep -o 'MESSAGES [0-9]*' | awk '{print $2}')
echo "INBOX wiadomosci: $N"
curl -s "imap://127.0.0.1:2143/INBOX;MAILINDEX=$N;SECTION=HEADER" -u "$DO:$TP" | grep -iE '^(DKIM-Signature|Authentication-Results|X-Spam|From|Received-SPF|Subject)' | cut -c1-150
rm -f /tmp/proba.eml
