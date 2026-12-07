#!/usr/bin/env bash
# AQua Quality — idempotent native installation for a single Ubuntu 24.04 LTS VPS (no Docker).
#
# Run from a checkout of this repository, as root:
#   sudo AQUA_DOMAIN=aqua.example.org AQUA_CERT_EMAIL=ops@example.org \
#        AQUA_ADMIN_ALLOW="203.0.113.0/24,198.51.100.7/32" AQUA_DEVICE_IDS=aqua-01 \
#        ./deploy/install.sh
#
# Re-running is safe: packages, users, generated secrets and certificates are kept; application
# files, configs and services are refreshed. Nothing is deployed anywhere except this host.
#
# Variables (also read from /etc/aqua/install.conf if present):
#   AQUA_DOMAIN        public DNS name of the VPS (required)
#   AQUA_CERT_EMAIL    e-mail for Let's Encrypt (required unless AQUA_SKIP_CERTBOT=1)
#   AQUA_ADMIN_ALLOW   comma-separated CIDRs allowed to call mutating /api routes (required)
#   AQUA_DEVICE_IDS    comma-separated device ids (default aqua-01)
#   AQUA_PUBLIC_IP     optional public IPv4: the dashboard is ALSO served in plain HTTP at http://<ip>/
#                      (no certificate, not encrypted). The ESP32 still uses AQUA_DOMAIN with TLS.
#   AQUA_MQTT_PLAIN    1 = the ESP32 listener on 8883 is plain MQTT (no TLS, still username/password)
#   AQUA_SKIP_CERTBOT  1 = do not request certificates (you provide them; TLS stays disabled until then)
#   AQUA_SKIP_UFW      1 = do not touch the firewall
#   AQUA_NODE_MAJOR    Node.js major from NodeSource (default 24)
#   AQUA_MONGO_SERIES  MongoDB series from the official repo (default 8.0; 9.0 on Ubuntu 26.04)
set -euo pipefail

log()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWARN: %s\033[0m\n' "$*" >&2; }
die()  { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck disable=SC1091
[ -f /etc/aqua/install.conf ] && . /etc/aqua/install.conf

AQUA_DOMAIN="${AQUA_DOMAIN:-}"
AQUA_CERT_EMAIL="${AQUA_CERT_EMAIL:-}"
AQUA_ADMIN_ALLOW="${AQUA_ADMIN_ALLOW:-}"
AQUA_DEVICE_IDS="${AQUA_DEVICE_IDS:-aqua-01}"
AQUA_SKIP_CERTBOT="${AQUA_SKIP_CERTBOT:-0}"
AQUA_PUBLIC_IP="${AQUA_PUBLIC_IP:-}"
AQUA_MQTT_PLAIN="${AQUA_MQTT_PLAIN:-0}"
AQUA_SKIP_UFW="${AQUA_SKIP_UFW:-0}"
AQUA_NODE_MAJOR="${AQUA_NODE_MAJOR:-24}"
# Ubuntu 26.04 (resolute) only has MongoDB 9.0 packages; 24.04 uses 8.0.
if [ -z "${AQUA_MONGO_SERIES:-}" ]; then
  . /etc/os-release; [ "${VERSION_ID:-}" = "26.04" ] && AQUA_MONGO_SERIES=9.0 || AQUA_MONGO_SERIES=8.0
fi
# "MongoDB 9 Release Signing Key <packaging@mongodb.com>" (verified 2026-11-28 against the repo signature).
AQUA_MONGO_KEY_FPR="${AQUA_MONGO_KEY_FPR:-B3B42B6C39E5CDDEC0A27E3CF366D55B602E502D}"

[[ "$AQUA_DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "AQUA_DOMAIN must be set to the VPS DNS name"
[ -z "$AQUA_PUBLIC_IP" ] || [[ "$AQUA_PUBLIC_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "AQUA_PUBLIC_IP must be an IPv4 address"
[ -n "$AQUA_ADMIN_ALLOW" ] || die "AQUA_ADMIN_ALLOW must list the trusted CIDR(s) for configuration/reset requests"
[ "$AQUA_SKIP_CERTBOT" = 1 ] || [ -n "$AQUA_CERT_EMAIL" ] || die "AQUA_CERT_EMAIL is required (or AQUA_SKIP_CERTBOT=1)"
IFS=',' read -r -a DEVICES <<< "$AQUA_DEVICE_IDS"
for d in "${DEVICES[@]}"; do [[ "$d" =~ ^[a-z0-9-]{1,32}$ ]] || die "invalid device id '$d'"; done
IFS=',' read -r -a ALLOW <<< "$AQUA_ADMIN_ALLOW"
for c in "${ALLOW[@]}"; do [[ "$c" =~ ^[0-9a-fA-F.:/]+$ ]] || die "invalid CIDR '$c'"; done

# shellcheck disable=SC1091
. /etc/os-release
[ "${ID:-}" = ubuntu ] || die "Ubuntu required"
[ "${VERSION_ID:-}" = "24.04" ] || warn "tested target is Ubuntu 24.04; found ${VERSION_ID:-unknown}"
CODENAME="${VERSION_CODENAME:-noble}"
ARCH="$(dpkg --print-architecture)"

export DEBIAN_FRONTEND=noninteractive
ENV_FILE=/etc/aqua/aqua.env

set_env() { # set_env KEY VALUE [only-if-empty]
  local k="$1" v="$2" cur
  cur="$(grep -E "^${k}=" "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- || true)"
  if [ "${3:-}" = only-if-empty ] && [ -n "$cur" ]; then return 0; fi
  if grep -qE "^${k}=" "$ENV_FILE"; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k{print k"="v; next} {print}' "$ENV_FILE" > "$tmp"
    cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
  else
    printf '%s=%s\n' "$k" "$v" >> "$ENV_FILE"
  fi
}
get_env() { grep -E "^${1}=" "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- || true; }

# ------------------------------------------------------------------ packages
log "Base packages"
apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl rsync ufw nginx \
  mosquitto mosquitto-clients certbot jq iproute2
install -d -m 0755 /etc/apt/keyrings

log "Node.js ${AQUA_NODE_MAJOR}.x (NodeSource apt repository)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" != "$AQUA_NODE_MAJOR" ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${AQUA_NODE_MAJOR}.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
fi
node --version

log "MongoDB ${AQUA_MONGO_SERIES} (official repository)"
if [ "$ARCH" = amd64 ] && ! grep -qw avx /proc/cpuinfo; then
  die "this CPU has no AVX instructions: MongoDB 5+ cannot run (choose another VPS type or MongoDB 4.4)"
fi
if ! dpkg -s mongodb-org >/dev/null 2>&1; then
  # Official key file; when MongoDB has not published it (e.g. 9.0), the key is fetched from the
  # Ubuntu keyserver by its FULL fingerprint (AQUA_MONGO_KEY_FPR), so only that exact key is trusted.
  if ! curl -fsSL "https://www.mongodb.org/static/pgp/server-${AQUA_MONGO_SERIES}.asc" -o /tmp/mongodb.asc; then
    [ -n "$AQUA_MONGO_KEY_FPR" ] || die "no key file for MongoDB ${AQUA_MONGO_SERIES}: set AQUA_MONGO_KEY_FPR"
    curl -fsSL "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x${AQUA_MONGO_KEY_FPR}" -o /tmp/mongodb.asc
  fi
  gpg --dearmor --yes -o "/usr/share/keyrings/mongodb-server-${AQUA_MONGO_SERIES}.gpg" /tmp/mongodb.asc
  echo "deb [ arch=${ARCH} signed-by=/usr/share/keyrings/mongodb-server-${AQUA_MONGO_SERIES}.gpg ] https://repo.mongodb.org/apt/ubuntu ${CODENAME}/mongodb-org/${AQUA_MONGO_SERIES} multiverse" \
    > "/etc/apt/sources.list.d/mongodb-org-${AQUA_MONGO_SERIES}.list"
  apt-get update -y
  apt-get install -y mongodb-org
fi

# ------------------------------------------------------------------ users & dirs
log "Service user and directories"
id aqua >/dev/null 2>&1 || useradd --system --home-dir /var/lib/aqua --shell /usr/sbin/nologin aqua
install -d -m 0750 -o aqua -g aqua /var/lib/aqua
install -d -m 0755 /opt/aqua
install -d -m 0750 -o root -g aqua /etc/aqua
install -d -m 0755 /var/www/letsencrypt

if [ ! -f "$ENV_FILE" ]; then
  if [ -f "$REPO/backend/.env.example" ]; then cp "$REPO/backend/.env.example" "$ENV_FILE"; else cp "$REPO/deploy/aqua.env.example" "$ENV_FILE"; fi
fi
chown root:aqua "$ENV_FILE"; chmod 0640 "$ENV_FILE"
set_env AQUA_DOMAIN "$AQUA_DOMAIN"
set_env AQUA_DEVICE_IDS "$AQUA_DEVICE_IDS"
set_env HTTP_HOST 127.0.0.1
set_env HTTP_PORT 3000   # must match proxy_pass in deploy/nginx/aqua.conf
set_env AQUA_PROFILES_PATH /opt/aqua/contracts/profiles.json
set_env MONGO_DB aqua   # the generated MongoDB user is scoped to this database
set_env MQTT_URL mqtt://127.0.0.1:1883

# ------------------------------------------------------------------ MongoDB
log "MongoDB: loopback binding and authentication"
sed -i -E 's/^([[:space:]]*bindIp:).*/\1 127.0.0.1/' /etc/mongod.conf
systemctl enable --now mongod
for _ in $(seq 1 30); do mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 && break; sleep 2; done
mongosh --quiet --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1 || die "mongod does not answer (journalctl -u mongod)"
if ! grep -qE '^[[:space:]]*authorization:[[:space:]]*enabled' /etc/mongod.conf; then
  MPW="$(openssl rand -hex 24)"
  mongosh --quiet aqua --eval "
    if (db.getUser('aqua')) { db.changeUserPassword('aqua', '$MPW'); }
    else { db.createUser({user: 'aqua', pwd: '$MPW', roles: [{role: 'readWrite', db: 'aqua'}]}); }" >/dev/null
  if grep -qE '^security:' /etc/mongod.conf; then
    sed -i -E '/^security:/a\  authorization: enabled' /etc/mongod.conf
  else
    printf '\nsecurity:\n  authorization: enabled\n' >> /etc/mongod.conf
  fi
  set_env MONGO_URL "mongodb://aqua:${MPW}@127.0.0.1:27017/aqua?authSource=aqua"
  unset MPW
  systemctl restart mongod
fi

# ------------------------------------------------------------------ application files
log "Application files -> /opt/aqua"
rsync -a --delete --exclude node_modules --exclude .env --exclude dist "$REPO/backend/" /opt/aqua/backend/
rsync -a --delete "$REPO/contracts/" /opt/aqua/contracts/
rsync -a --delete "$REPO/deploy/" /opt/aqua/deploy/
[ -d "$REPO/docs" ] && rsync -a --delete "$REPO/docs/" /opt/aqua/docs/
if [ ! -s "$REPO/dashboard/vendor/mqtt.min.js" ]; then node "$REPO/dashboard/fetch-vendor.mjs"; fi
rsync -a --delete --exclude config.js --exclude serve-dev.mjs --exclude fetch-vendor.mjs "$REPO/dashboard/" /opt/aqua/dashboard/
chmod 0755 /opt/aqua/deploy/install.sh /opt/aqua/deploy/scripts/*.sh

log "Backend build (npm ci, build, prune)"
[ -f /opt/aqua/backend/package-lock.json ] || die "backend/package-lock.json missing; refusing unpinned install"
chown -R aqua:aqua /opt/aqua/backend
sudo -u aqua -H bash -c 'cd /opt/aqua/backend && MONGOMS_DISABLE_POSTINSTALL=1 npm ci --no-audit --no-fund && if npm run | grep -q "^  build"; then npm run build; fi && npm prune --omit=dev --no-audit --no-fund'
chown -R root:root /opt/aqua/backend
chmod -R a+rX,go-w /opt/aqua
MAIN="$(node -p "require('/opt/aqua/backend/package.json').main || 'dist/index.js'")"
ENTRY="/opt/aqua/backend/${MAIN#./}"
[ -f "$ENTRY" ] || die "backend entry $ENTRY not found after build"
set_env AQUA_BACKEND_ENTRY "$ENTRY"

# ------------------------------------------------------------------ Mosquitto
log "Mosquitto: listeners, users, ACL"
install -m 0644 "$REPO/deploy/mosquitto/aqua.conf" /etc/mosquitto/conf.d/aqua.conf
bash "$REPO/deploy/scripts/render-acl.sh" "${DEVICES[@]}" > /etc/mosquitto/aqua.acl
chown root:mosquitto /etc/mosquitto/aqua.acl; chmod 0640 /etc/mosquitto/aqua.acl
bash "$REPO/deploy/scripts/create-mqtt-users.sh" "${DEVICES[@]}"
if [ "$AQUA_MQTT_PLAIN" = 1 ]; then   # plain MQTT for the device (no TLS)
  rm -f /etc/mosquitto/conf.d/aqua-tls.conf
  install -m 0644 "$REPO/deploy/mosquitto/aqua-plain.conf" /etc/mosquitto/conf.d/aqua-plain.conf
elif [ -s /etc/mosquitto/certs/fullchain.pem ]; then
  rm -f /etc/mosquitto/conf.d/aqua-plain.conf
  install -m 0644 "$REPO/deploy/mosquitto/aqua-tls.conf" /etc/mosquitto/conf.d/aqua-tls.conf
else
  rm -f /etc/mosquitto/conf.d/aqua-tls.conf /etc/mosquitto/conf.d/aqua-plain.conf
fi
systemctl enable mosquitto
systemctl restart mosquitto

# ------------------------------------------------------------------ dashboard runtime config
log "Dashboard runtime config"
DASH_PW="$(cat /etc/aqua/credentials/aqua-dashboard.pw)"
cat > /opt/aqua/dashboard/config.js <<EOF
// Generated by deploy/install.sh. Browser MQTT credentials are NOT secrets: the
// aqua-dashboard identity is read-only on aqua/+/telemetry|forecast|status (Mosquitto ACL).
window.AQUA_CONFIG = {
  deviceId: '${DEVICES[0]}',
  apiBase: '/api',
  mqttUrl: null,   // derived from the page address: ws:// on http, wss:// on https
  mqttPath: '/mqtt',
  mqttUsername: 'aqua-dashboard',
  mqttPassword: '${DASH_PW}',
  staleTelemetrySec: 180,
  staleForecastSec: 7200,
  deviceOfflineSec: 180,
};
EOF
chmod 0644 /opt/aqua/dashboard/config.js

# ------------------------------------------------------------------ Nginx + certificates
log "Nginx and TLS certificates"
rm -f /etc/nginx/sites-enabled/default
CERT="/etc/letsencrypt/live/${AQUA_DOMAIN}/fullchain.pem"
if [ ! -s "$CERT" ]; then
  sed "s/__DOMAIN__/${AQUA_DOMAIN}/g" "$REPO/deploy/nginx/aqua-bootstrap.conf" > /etc/nginx/sites-available/aqua.conf
  ln -sf /etc/nginx/sites-available/aqua.conf /etc/nginx/sites-enabled/aqua.conf
  nginx -t && systemctl enable --now nginx && systemctl reload nginx
  if [ "$AQUA_SKIP_CERTBOT" != 1 ]; then
    [ "$AQUA_SKIP_UFW" = 1 ] || ufw allow 80/tcp >/dev/null
    # RSA key: the chain ends at ISRG Root X1, the root the ESP32 firmware trusts.
    certbot certonly --webroot -w /var/www/letsencrypt -d "$AQUA_DOMAIN" --key-type rsa \
      --email "$AQUA_CERT_EMAIL" --agree-tos --non-interactive --keep-until-expiring
  fi
fi
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
install -m 0755 "$REPO/deploy/scripts/certbot-deploy-hook.sh" /etc/letsencrypt/renewal-hooks/deploy/aqua-mosquitto.sh
if [ -s "$CERT" ]; then
  ALLOW_LINES="$(for c in "${ALLOW[@]}"; do printf '            allow %s;\n' "$c"; done)"
  sed "s/__DOMAIN__/${AQUA_DOMAIN}/g" "$REPO/deploy/nginx/aqua.conf" \
    | ALLOW_LINES="$ALLOW_LINES" awk '{sub(/\r$/, "")} $1=="__ADMIN_ALLOW__"{print ENVIRON["ALLOW_LINES"]; next} {print}' \
    > /etc/nginx/sites-available/aqua.conf
  install -d -m 0755 /etc/nginx/snippets
  ALLOW_LINES="$ALLOW_LINES" awk '{sub(/\r$/, "")} $1=="__ADMIN_ALLOW__"{print ENVIRON["ALLOW_LINES"]; next} {print}'     "$REPO/deploy/nginx/aqua-app.inc" > /etc/nginx/snippets/aqua-app.conf
  if [ -n "$AQUA_PUBLIC_IP" ]; then   # plain-HTTP dashboard at http://<ip>/
    sed "s/__PUBLIC_IP__/${AQUA_PUBLIC_IP}/g" "$REPO/deploy/nginx/aqua-http-ip.conf" > /etc/nginx/sites-available/aqua-http-ip.conf
    ln -sf /etc/nginx/sites-available/aqua-http-ip.conf /etc/nginx/sites-enabled/aqua-http-ip.conf
  else
    rm -f /etc/nginx/sites-enabled/aqua-http-ip.conf
  fi
  ln -sf /etc/nginx/sites-available/aqua.conf /etc/nginx/sites-enabled/aqua.conf
  RENEWED_LINEAGE="/etc/letsencrypt/live/${AQUA_DOMAIN}" /etc/letsencrypt/renewal-hooks/deploy/aqua-mosquitto.sh
  nginx -t
  systemctl enable nginx; systemctl reload nginx
else
  warn "No certificate for ${AQUA_DOMAIN}: HTTPS, WSS and the ESP32 TLS listener stay DISABLED. Provide the certificate and re-run."
fi

# ------------------------------------------------------------------ backend service + backups
log "systemd units"
install -m 0644 "$REPO/deploy/systemd/aqua-backend.service" /etc/systemd/system/aqua-backend.service
install -m 0644 "$REPO/deploy/systemd/aqua-backup.service" /etc/systemd/system/aqua-backup.service
install -m 0644 "$REPO/deploy/systemd/aqua-backup.timer" /etc/systemd/system/aqua-backup.timer
systemctl daemon-reload
systemctl enable aqua-backend aqua-backup.timer
systemctl restart aqua-backend
systemctl start aqua-backup.timer

# ------------------------------------------------------------------ firewall
if [ "$AQUA_SKIP_UFW" != 1 ]; then
  log "Firewall (ufw): 22, 80, 443, 8883"
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow OpenSSH >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 8883/tcp >/dev/null
  ufw --force enable >/dev/null
  ufw status verbose
fi

log "Health check"
sleep 3
bash /opt/aqua/deploy/scripts/healthcheck.sh || warn "health check reported problems (see above)"

cat <<EOF

AQua Quality installation finished on this host.
  Dashboard     ${AQUA_PUBLIC_IP:+http://${AQUA_PUBLIC_IP}/ (plain HTTP) and }https://${AQUA_DOMAIN}/
  MQTT device   $([ "$AQUA_MQTT_PLAIN" = 1 ] && echo "${AQUA_PUBLIC_IP:-$AQUA_DOMAIN}:8883 (plain MQTT, no TLS)" || echo "${AQUA_DOMAIN}:8883 (TLS)"), user aqua-device-<id>, password in /etc/aqua/credentials/
  Logs          journalctl -u aqua-backend -f
This is a prototype installation; it is not production-hardened or validated.
EOF
