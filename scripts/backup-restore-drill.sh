#!/usr/bin/env bash
set -euo pipefail

# Backup & Restore Verification Drill for PostgreSQL 16
# Usage:
#   SOURCE_DATABASE_URL="postgres://..." [TARGET_DATABASE_URL="postgres://..."] ./scripts/backup-restore-drill.sh

if [[ -z "${SOURCE_DATABASE_URL:-}" ]]; then
  echo "ERROR: SOURCE_DATABASE_URL must be set." >&2
  exit 1
fi

for cmd in pg_dump pg_restore psql; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required PostgreSQL client tool '$cmd' not found in PATH." >&2
    exit 1
  fi
done

TMP_DIR="$(mktemp -d)"
DUMP_FILE="${TMP_DIR}/loyalty_backup.dump"
CREATED_TEMP_DB=""

cleanup() {
  if [[ -n "$CREATED_TEMP_DB" && -n "${ADMIN_BASE_URL:-}" ]]; then
    psql "$ADMIN_BASE_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$CREATED_TEMP_DB\";" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [[ -z "${TARGET_DATABASE_URL:-}" ]]; then
  CREATED_TEMP_DB="loyalty_restore_drill_$(date +%s)"
  ADMIN_BASE_URL="$(echo "$SOURCE_DATABASE_URL" | sed -E 's#/[^/?]+(\?.*)?$#/postgres\1#')"
  TARGET_DATABASE_URL="$(echo "$SOURCE_DATABASE_URL" | sed -E "s#/[^/?]+(\?.*)?\$#/${CREATED_TEMP_DB}\1#")"
  echo "Creating fresh target database: ${CREATED_TEMP_DB}"
  psql "$ADMIN_BASE_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${CREATED_TEMP_DB}\";"
fi

echo "1. Dumping source database..."
pg_dump --format=custom --no-owner --no-acl --file="$DUMP_FILE" "$SOURCE_DATABASE_URL"
ls -lh "$DUMP_FILE"

echo "2. Restoring dump into target database..."
pg_restore --clean --if-exists --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" "$DUMP_FILE"

TABLES=(
  business
  settings
  users_admin
  users_cashier
  customers
  card_cycles
  stamp_events
  reward_items
  redemptions
  redemption_items
  tables
  terms_versions
  sessions
  login_attempts
  audit_log
  rate_limits
  content_entries
  message_catalog
  site_sections
  media_assets
  feature_flags
  content_revisions
)

echo "3. Comparing row counts across all ${#TABLES[@]} tables..."
MISMATCH=0
printf "%-20s | %-12s | %-12s | %s\n" "Table" "Source" "Restored" "Status"
printf "%-20s-+-%-12s-+-%-12s-+-%s\n" "--------------------" "------------" "------------" "------"

for tbl in "${TABLES[@]}"; do
  src_cnt="$(psql "$SOURCE_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM \"$tbl\";")"
  dst_cnt="$(psql "$TARGET_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM \"$tbl\";")"
  if [[ "$src_cnt" == "$dst_cnt" ]]; then
    status="MATCH"
  else
    status="MISMATCH"
    MISMATCH=1
  fi
  printf "%-20s | %-12s | %-12s | %s\n" "$tbl" "$src_cnt" "$dst_cnt" "$status"
done

if [[ "$MISMATCH" -ne 0 ]]; then
  echo "DRILL FAILED: One or more table row counts mismatched!" >&2
  exit 1
fi

echo "DRILL PASSED: All ${#TABLES[@]} tables restored with matching row counts."
