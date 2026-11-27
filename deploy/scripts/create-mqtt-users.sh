#!/usr/bin/env bash
# Create (or rotate) the Mosquitto identities required by contract §2:
#   aqua-backend, aqua-dashboard (read-only), aqua-device-<id> for each device id.
# Existing users are kept unless --rotate <username> is given. Generated passwords are stored in
# /etc/aqua/credentials/<user>.pw (0600 root; the dashboard password is 0644 because it is delivered
# to browsers anyway and is NOT a secret). The backend password is written into /etc/aqua/aqua.env.
#
#   create-mqtt-users.sh [--rotate <username>]... <deviceId>...
set -euo pipefail

PASSWD_FILE=/etc/mosquitto/aqua.passwd
CRED_DIR=/etc/aqua/credentials
ENV_FILE=/etc/aqua/aqua.env

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
command -v mosquitto_passwd >/dev/null || { echo "mosquitto_passwd not found (install mosquitto)" >&2; exit 1; }

rotate=()
devices=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --rotate) rotate+=("$2"); shift 2 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) devices+=("$1"); shift ;;
  esac
done
[ "${#devices[@]}" -ge 1 ] || { echo "usage: $0 [--rotate user] <deviceId>..." >&2; exit 2; }

install -d -m 0750 -o root -g root "$CRED_DIR"
touch "$PASSWD_FILE"
chown root:mosquitto "$PASSWD_FILE"
chmod 0640 "$PASSWD_FILE"

gen_pw() { openssl rand -base64 33 | tr -d '/+=\n' | cut -c1-32; }

is_rotating() { local u; for u in "${rotate[@]+"${rotate[@]}"}"; do [ "$u" = "$1" ] && return 0; done; return 1; }

set_env() { # set_env KEY VALUE (replace or append)
  local k="$1" v="$2"
  if grep -q "^${k}=" "$ENV_FILE" 2>/dev/null; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k{print k"="v; next} {print}' "$ENV_FILE" > "$tmp"
    cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
  else
    printf '%s=%s\n' "$k" "$v" >> "$ENV_FILE"
  fi
}

ensure_user() { # ensure_user USERNAME MODE
  local user="$1" mode="$2" pwfile="$CRED_DIR/$1.pw" pw
  if grep -q "^${user}:" "$PASSWD_FILE" && [ -s "$pwfile" ] && ! is_rotating "$user"; then
    echo "kept    $user"
    return 0
  fi
  pw="$(gen_pw)"
  mosquitto_passwd -b "$PASSWD_FILE" "$user" "$pw"
  umask 077
  printf '%s\n' "$pw" > "$pwfile"
  chmod "$mode" "$pwfile"
  echo "created $user  (password in $pwfile)"
}

ensure_user aqua-backend 0600
ensure_user aqua-dashboard 0644
for dev in "${devices[@]}"; do
  [[ "$dev" =~ ^[a-z0-9-]{1,32}$ ]] || { echo "invalid device id: $dev" >&2; exit 2; }
  ensure_user "aqua-device-$dev" 0600
done

if [ -f "$ENV_FILE" ]; then
  set_env MQTT_USERNAME aqua-backend
  set_env MQTT_PASSWORD "$(cat "$CRED_DIR/aqua-backend.pw")"
fi

if systemctl is-active --quiet mosquitto; then
  systemctl reload mosquitto 2>/dev/null || systemctl restart mosquitto
fi
echo "Device passwords must be entered into firmware/AQuaQuality/secrets.h on the build machine (never commit them)."
