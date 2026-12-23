#!/bin/sh
# Deletes Judge0 submissions older than JUDGE0_RETENTION_DAYS. The platform keeps its own copy of every result.
set -eu

RETENTION_DAYS="${JUDGE0_RETENTION_DAYS:-7}"
INTERVAL_SECONDS="${JUDGE0_PURGE_INTERVAL_SECONDS:-3600}"
BATCH_SIZE="${JUDGE0_PURGE_BATCH_SIZE:-5000}"

for value in "$RETENTION_DAYS" "$INTERVAL_SECONDS" "$BATCH_SIZE"; do
  case "$value" in
    '' | *[!0-9]*) echo "purge: settings must be whole numbers" >&2; exit 1 ;;
  esac
done

export PGPASSWORD="$POSTGRES_PASSWORD"

purge() {
  total=0
  while :; do
    deleted=$(psql -h "$POSTGRES_HOST" -p "${POSTGRES_PORT:-5432}" -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
      -v ON_ERROR_STOP=1 -qAt <<SQL
WITH purged AS (
  DELETE FROM submissions
  WHERE id IN (
    SELECT id FROM submissions
    WHERE created_at < (now() AT TIME ZONE 'UTC') - make_interval(days => $RETENTION_DAYS)
    LIMIT $BATCH_SIZE
  )
  RETURNING 1
)
SELECT count(*) FROM purged;
SQL
    ) || return 1
    total=$((total + deleted))
    [ "$deleted" -lt "$BATCH_SIZE" ] && break
  done
  echo "purge: deleted $total Judge0 submissions older than $RETENTION_DAYS days"
}

if [ "${1:-}" = "--once" ]; then
  purge
  exit 0
fi

while :; do
  purge || echo "purge: failed, retrying in $INTERVAL_SECONDS seconds" >&2
  sleep "$INTERVAL_SECONDS"
done
