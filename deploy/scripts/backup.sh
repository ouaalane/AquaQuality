#!/usr/bin/env bash
# MongoDB backup for AQua Quality (mongodump, gzip archive) with simple retention.
# Run by aqua-backup.timer (daily) or manually as root.
#   AQUA_BACKUP_DIR (default /var/backups/aqua), AQUA_BACKUP_KEEP_DAYS (default 14)
# Note: a confirmed "Water replaced" reset deletes history from MongoDB but NOT from these
# backups; delete old archives manually if they must not be retained (see docs/deployment.md).
set -euo pipefail

ENV_FILE=/etc/aqua/aqua.env
BACKUP_DIR="${AQUA_BACKUP_DIR:-/var/backups/aqua}"
KEEP_DAYS="${AQUA_BACKUP_KEEP_DAYS:-14}"

[ -r "$ENV_FILE" ] || { echo "cannot read $ENV_FILE" >&2; exit 1; }
MONGO_URL="$(grep -E '^MONGO_URL=' "$ENV_FILE" | head -n1 | cut -d= -f2-)"
[ -n "$MONGO_URL" ] || { echo "MONGO_URL not set in $ENV_FILE" >&2; exit 1; }
command -v mongodump >/dev/null || { echo "mongodump not installed (mongodb-database-tools)" >&2; exit 1; }

umask 077
install -d -m 0700 "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$BACKUP_DIR/aqua-mongo-$stamp.archive.gz"

# Pass the URI through a config file so the password does not appear in the process list.
cfg="$(mktemp)"; trap 'rm -f "$cfg"' EXIT
printf 'uri: "%s"\n' "$MONGO_URL" > "$cfg"
mongodump --config="$cfg" --gzip --archive="$out" --quiet
echo "backup written: $out ($(du -h "$out" | cut -f1))"

find "$BACKUP_DIR" -maxdepth 1 -name 'aqua-mongo-*.archive.gz' -type f -mtime +"$KEEP_DAYS" -print -delete
