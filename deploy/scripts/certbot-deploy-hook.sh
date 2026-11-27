#!/usr/bin/env bash
# Let's Encrypt deploy hook: copies the renewed certificate to Mosquitto (which cannot read
# /etc/letsencrypt/live as the mosquitto user) and reloads Mosquitto and Nginx.
# Installed to /etc/letsencrypt/renewal-hooks/deploy/aqua-mosquitto.sh by install.sh.
# certbot sets RENEWED_LINEAGE; when run manually, pass the lineage dir as $1.
set -euo pipefail

LINEAGE="${RENEWED_LINEAGE:-${1:-}}"
[ -n "$LINEAGE" ] && [ -f "$LINEAGE/fullchain.pem" ] || { echo "certificate lineage not found: '$LINEAGE'" >&2; exit 1; }

install -d -m 0750 -o root -g mosquitto /etc/mosquitto/certs
install -m 0640 -o root -g mosquitto "$LINEAGE/fullchain.pem" /etc/mosquitto/certs/fullchain.pem
install -m 0640 -o root -g mosquitto "$LINEAGE/privkey.pem" /etc/mosquitto/certs/privkey.pem

if [ -f /opt/aqua/deploy/mosquitto/aqua-tls.conf ] && [ ! -f /etc/mosquitto/conf.d/aqua-tls.conf ]; then
  install -m 0644 /opt/aqua/deploy/mosquitto/aqua-tls.conf /etc/mosquitto/conf.d/aqua-tls.conf
fi
systemctl restart mosquitto
systemctl reload nginx || true
