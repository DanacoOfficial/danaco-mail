#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# Danaco Hotmail — instalacja produkcyjna (WYMAGA ROOTA)
# HISTORYCZNE (instalacja na danaco-system). Na danaco-server jednostka jest już zainstalowana
# (/etc/systemd/system/danaco-hotmail.service + .d/); skrypt zostaje jako zapis procedury.
# e-Administrator nie ma sudo na danaco-system (no-new-privileges),
# dlatego ten krok wykonuje Operator albo trzeba nadać e-Adminowi sudo.
# ══════════════════════════════════════════════════════════════════
set -euo pipefail

echo "[1/5] Zatrzymuję tymczasowy proces nohup (jeśli działa)..."
pkill -x stalwart 2>/dev/null || true
sleep 2

echo "[2/5] Instaluję unit systemd..."
install -m 644 /danaco-server/danaco-mail/server/app/konfiguracja/danaco-hotmail.service \
  /etc/systemd/system/danaco-hotmail.service
systemctl daemon-reload
systemctl enable danaco-hotmail.service
systemctl start danaco-hotmail.service
sleep 3
systemctl --no-pager status danaco-hotmail.service | head -8

echo "[3/5] Otwieram firewall dla API przez WireGuard (wg0 tcp/2580)..."
# Dopasuj do używanego firewalla (nft lub ufw). Przykład nft:
if command -v nft >/dev/null && nft list ruleset >/dev/null 2>&1; then
  nft add rule inet filter input iifname "wg0" tcp dport 2580 accept 2>/dev/null || \
    echo "  (dodaj ręcznie regułę: wg0 tcp/2580 accept)"
fi
# Jeśli używany jest ufw:  ufw allow in on wg0 to any port 2580 proto tcp

echo "[4/5] Po starcie unita z CAP_NET_BIND_SERVICE przełącz listenery na porty"
echo "      produkcyjne przez API rejestru (skrypt tsx przygotuje e-Administrator):"
echo "      SMTP 25, submission 587, submissions 465, IMAPS 993, HTTPS 443(kolizja z Caddy!)."
echo "      UWAGA 443/995: Caddy trzyma 443 — HTTPS Hotmaila zostaw za Caddy albo inny port."

echo "[5/5] Health-check:"
ss -tlnp | grep -E ':25|:465|:587|:993|:2580' || true
echo "GOTOWE. Sprawdź dziennik: journalctl -u danaco-hotmail -n 30"
