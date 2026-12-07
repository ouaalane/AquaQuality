#!/usr/bin/env bash
# AQua Quality host health check. Exit 0 when everything checked is healthy, 1 otherwise.
# Safe to run from cron/monitoring as root (needs read access to /etc/aqua/aqua.env for the port).
set -uo pipefail

fail=0
ok()  { printf '  ok    %s\n' "$1"; }
bad() { printf '  FAIL  %s\n' "$1"; fail=1; }
warn(){ printf '  warn  %s\n' "$1"; }

ENV_FILE=/etc/aqua/aqua.env
HTTP_PORT=3000
if [ -r "$ENV_FILE" ]; then
  p="$(grep -E '^HTTP_PORT=' "$ENV_FILE" | cut -d= -f2-)"; [ -n "$p" ] && HTTP_PORT="$p"
  DOMAIN="$(grep -E '^AQUA_DOMAIN=' "$ENV_FILE" | cut -d= -f2-)"
fi

echo "services:"
for s in mongod mosquitto nginx aqua-backend; do
  if systemctl is-active --quiet "$s"; then ok "$s active"; else bad "$s not active"; fi
done

echo "listeners:"
listening() { ss -Hltn "( sport = :$1 )" 2>/dev/null | awk '{print $4}'; }
check_local() { # port name
  local addrs; addrs="$(listening "$1")"
  if [ -z "$addrs" ]; then bad "$2 :$1 not listening"; return; fi
  if echo "$addrs" | grep -qvE '^(127\.0\.0\.1|\[::1\]):'; then bad "$2 :$1 exposed beyond loopback ($addrs)"; else ok "$2 :$1 loopback only"; fi
}
check_local 27017 mongod
check_local 1883 "mosquitto (backend)"
check_local 9001 "mosquitto (websockets)"
check_local "$HTTP_PORT" backend
if [ -n "$(listening 8883)" ]; then ok "mosquitto device listener :8883 listening"; else bad "mosquitto :8883 not listening (certificate missing?)"; fi

echo "backend:"
if out="$(curl -fsS --max-time 5 "http://127.0.0.1:${HTTP_PORT}/api/health" 2>&1)" && echo "$out" | jq -e '.mqtt and .mongo' >/dev/null 2>&1; then
  ok "/api/health $out"
else
  bad "/api/health (backend down, or MQTT/MongoDB not connected): $out"
fi

echo "nginx:"
if nginx -t >/dev/null 2>&1; then ok "configuration valid"; else bad "nginx -t failed"; fi

if [ -n "${DOMAIN:-}" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  echo "certificate:"
  if openssl x509 -checkend $((14*86400)) -noout -in "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" >/dev/null; then
    ok "valid for > 14 days"
  else
    bad "expires within 14 days"
  fi
  if [ -f /etc/mosquitto/certs/fullchain.pem ] && ! cmp -s "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" /etc/mosquitto/certs/fullchain.pem; then
    warn "mosquitto certificate differs from Let's Encrypt lineage (run the deploy hook)"
  fi
fi

echo "disk:"
use="$(df --output=pcent /var/lib/mongodb 2>/dev/null | tail -1 | tr -dc '0-9')"
if [ -n "$use" ] && [ "$use" -ge 90 ]; then bad "/var/lib/mongodb at ${use}%"; elif [ -n "$use" ]; then ok "/var/lib/mongodb at ${use}%"; fi

exit "$fail"
