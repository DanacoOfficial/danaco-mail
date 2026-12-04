#!/usr/bin/env bash
# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
# Danaco Hotmail — konto serwisowe (tylko do wysylki) dla witryny produktowej.
# Uzycie: sudo bash dodaj-konto-serwisowe.sh <nazwa> <id-domeny> <plik-hasla> "<opis>"
# Haslo generuje sam i zapisuje w pliku 600; nigdy go nie wypisuje.
set -euo pipefail
NAZWA="$1"; DOMENA_ID="$2"; PLIK="$3"; OPIS="${4:-konto serwisowe}"
K=/etc/danaco/secrets/danaco-mail/hotmail; A=http://127.0.0.1:2580
H=$(cat $K/admin.haslo)
J() { curl -s -u "admin:$H" -H 'Content-Type: application/json' -X POST "$A/jmap/" -d "$1"; }
if [ ! -f "$PLIK" ]; then
  openssl rand -base64 30 | tr -d '/+=' | cut -c1-28 > "$PLIK"; chmod 600 "$PLIK"; echo "haslo: nowe, zapisane w $PLIK"
else
  echo "haslo: istniejace z $PLIK"
fi
P=$(cat "$PLIK")
ID=$(J "{\"using\":[\"urn:ietf:params:jmap:core\"],\"methodCalls\":[[\"x:Account/query\",{\"accountId\":\"d333333\",\"filter\":{\"name\":\"$NAZWA\"}},\"0\"],[\"x:Account/get\",{\"accountId\":\"d333333\",\"#ids\":{\"resultOf\":\"0\",\"name\":\"x:Account/query\",\"path\":\"/ids\"},\"properties\":[\"name\",\"domainId\"]},\"1\"]]}" \
  | python3 -c "import json,sys; r=json.load(sys.stdin)['methodResponses'][1][1]; print(next((x['id'] for x in r.get('list',[]) if x.get('domainId')=='$DOMENA_ID'),''))")
if [ -z "$ID" ]; then
  W=$(J "{\"using\":[\"urn:ietf:params:jmap:core\"],\"methodCalls\":[[\"x:Account/set\",{\"accountId\":\"d333333\",\"create\":{\"n1\":{\"@type\":\"User\",\"name\":\"$NAZWA\",\"domainId\":\"$DOMENA_ID\",\"description\":\"$OPIS\",\"roles\":{\"@type\":\"User\"},\"credentials\":{\"0\":{\"@type\":\"Password\",\"secret\":\"$P\"}}}}},\"0\"]]}")
  echo "utworzone: $(echo "$W" | python3 -c "import json,sys; r=json.load(sys.stdin)['methodResponses'][0][1]; print('created' in r and list(r['created'].keys()) or r.get('notCreated'))")"
else
  W=$(J "{\"using\":[\"urn:ietf:params:jmap:core\"],\"methodCalls\":[[\"x:Account/set\",{\"accountId\":\"d333333\",\"update\":{\"$ID\":{\"credentials/0/secret\":\"$P\"}}},\"0\"]]}")
  echo "istnialo ($ID), haslo ustawione: $(echo "$W" | python3 -c "import json,sys; r=json.load(sys.stdin)['methodResponses'][0][1]; print('updated' in r and list(r['updated'].keys()) or r.get('notUpdated'))")"
fi
