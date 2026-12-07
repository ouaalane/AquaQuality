#!/usr/bin/env bash
# Let's Encrypt deploy hook: copies the renewed certificate to Mosquitto (which cannot read
# /etc/letsencrypt/live as the mosquitto user) and reloads Mosquitto and Nginx.
# Installed to /etc/letsencrypt/renewal-hooks/deploy/aqua-mosquitto.sh by install.sh.
# certbot sets RENEWED_LINEAGE; when run manually, pass the lineage dir as $1.
set -euo pipefail

LINEAGE="${RENEWED_LINEAGE:-${1:-}}"
[ -n "$LINEAGE" ] && [ -f "$LINEAGE/fullchain.pem" ] || { echo "certificate lineage not found: '$LINEAGE'" >&2; exit 1; }

# Only the certificate of the DNS name goes to Mosquitto (the ESP32 connects by name). Other
# certificates (e.g. the short-lived IP certificate of the dashboard) only need an Nginx reload.
DOMAIN="$(grep -E '^AQUA_DOMAIN=' /etc/aqua/aqua.env 2>/dev/null | cut -d= -f2- || true)"
if [ -n "$DOMAIN" ] && [ "$(basename "$LINEAGE")" != "$DOMAIN" ]; then
  systemctl reload nginx || true
  exit 0
fi

install -d -m 0750 -o root -g mosquitto /etc/mosquitto/certs
install -m 0640 -o root -g mosquitto "$LINEAGE/fullchain.pem" /etc/mosquitto/certs/fullchain.pem
install -m 0640 -o root -g mosquitto "$LINEAGE/privkey.pem" /etc/mosquitto/certs/privkey.pem

# (never when the plain listener is installed: both use port 8883)
if [ -f /opt/aqua/deploy/mosquitto/aqua-tls.conf ] && [ ! -f /etc/mosquitto/conf.d/aqua-tls.conf ]    && [ ! -f /etc/mosquitto/conf.d/aqua-plain.conf ]; then
  install -m 0644 /opt/aqua/deploy/mosquitto/aqua-tls.conf /etc/mosquitto/conf.d/aqua-tls.conf
fi
systemctl restart mosquitto
systemctl reload nginx || true
