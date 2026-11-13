#!/bin/bash
# Instalacja synchronizacji certyfikatów TLS poczty na hoście danaco-kvm-gra2.
# Użycie: skopiuj katalog deploy/certsync na host i uruchom tam `sudo bash install.sh` (instaluje skrypt, jednostkę i zegar).
set -euo pipefail
DIR=${DIR:-$(cd "$(dirname "$0")" && pwd)}
install -m 0750 -o root -g root "$DIR/danaco-mail-certsync" /usr/local/sbin/danaco-mail-certsync
install -m 0644 -o root -g root "$DIR/danaco-mail-certsync.service" /etc/systemd/system/danaco-mail-certsync.service
install -m 0644 -o root -g root "$DIR/danaco-mail-certsync.timer" /etc/systemd/system/danaco-mail-certsync.timer
systemctl daemon-reload
systemctl enable --now danaco-mail-certsync.timer
systemctl list-timers danaco-mail-certsync.timer --no-pager | head -3
