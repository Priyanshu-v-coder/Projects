#!/usr/bin/env bash
set -euo pipefail

# Backup & Restore Verification Drill for PostgreSQL 16
# Usage:
#   SOURCE_DATABASE_URL="postgres://..." [TARGET_DATABASE_URL="postgres://..."] ./scripts/backup-restore-drill.sh

if [[ -z "${SOURCE_DATABASE_URL:-}" ]]; then
  echo "ERROR: SOURCE_DATABASE_URL must be set." >&2
  exit 1
fi

# Prefer PostgreSQL 16 client binaries when installed (e.g. Ubuntu runners with PGDG postgresql-client-16)
if [[ -d "/usr/lib/postgresql/16/bin" ]]; then
  export PATH="/usr/lib/postgresql/16/bin:${PATH}"
fi

PG_DUMP="$(command -v pg_dump || true)"
PG_RESTORE="$(command -v pg_restore || true)"
PSQL="$(command -v psql || true)"

for bin_name in "pg_dump:$PG_DUMP" "pg_restore:$PG_RESTORE" "psql:$PSQL"; do
  label="${bin_name%%:*}"
  path_val="${bin_name#*:}"
  if [[ -z "$path_val" ]]; then
    echo "ERROR: Required PostgreSQL client tool '$label' not found in PATH." >&2
    exit 1
  fi
done

echo "Client tool versions:"
"$PG_DUMP" --version
"$PG_RESTORE" --version
"$PSQL" --version

CLIENT_MAJOR="$("$PG_DUMP" --version | sed -E 's/.* ([0-9]+)\..*/\1/')"
SERVER_VERSION="$("$PSQL" "$SOURCE_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SELECT version();")"
SERVER_MAJOR="$("$PSQL" "$SOURCE_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SHOW server_version_num;" | awk '{print int($1/10000)}')"
echo "Server version: $SERVER_VERSION"

if [[ -n "$CLIENT_MAJOR" && -n "$SERVER_MAJOR" && "$CLIENT_MAJOR" -gt "$SERVER_MAJOR" ]]; then
  echo "WARNING: pg_dump/pg_restore major version ($CLIENT_MAJOR) is newer than PostgreSQL server ($SERVER_MAJOR)." >&2
  echo "WARNING: Install matching postgresql-client-${SERVER_MAJOR} to avoid incompatible GUCs (e.g. transaction_timeout)." >&2
fi

TMP_DIR="$(mktemp -d)"
DUMP_FILE="${TMP_DIR}/loyalty_backup.dump"
CREATED_TEMP_DB=""

cleanup() {
  if [[ -n "$CREATED_TEMP_DB" && -n "${ADMIN_BASE_URL:-}" ]]; then
    "$PSQL" "$ADMIN_BASE_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$CREATED_TEMP_DB\" WITH (FORCE);" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [[ -z "${TARGET_DATABASE_URL:-}" ]]; then
  CREATED_TEMP_DB="loyalty_restore_drill_$(date +%s)"
  ADMIN_BASE_URL="$(echo "$SOURCE_DATABASE_URL" | sed -E 's#/[^/?]+(\?.*)?$#/postgres\1#')"
  TARGET_DATABASE_URL="$(echo "$SOURCE_DATABASE_URL" | sed -E "s#/[^/?]+(\?.*)?\$#/${CREATED_TEMP_DB}\1#")"
  echo "Creating fresh target database: ${CREATED_TEMP_DB}"
  "$PSQL" "$ADMIN_BASE_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${CREATED_TEMP_DB}\";"
fi

echo "1. Dumping source database..."
"$PG_DUMP" --format=custom --no-owner --no-acl --file="$DUMP_FILE" "$SOURCE_DATABASE_URL"
ls -lh "$DUMP_FILE"

echo "2. Restoring dump into target database (--exit-on-error)..."
"$PG_RESTORE" --exit-on-error --clean --if-exists --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" "$DUMP_FILE"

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
  src_cnt="$("$PSQL" "$SOURCE_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM \"$tbl\";")"
  dst_cnt="$("$PSQL" "$TARGET_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM \"$tbl\";")"
  if [[ "$src_cnt" == "$dst_cnt" ]]; then
    status="MATCH"
  else
    status="MISMATCH"
    MISMATCH=1
  fi
  printf "%-20s | %-12s | %-12s | %s\n" "$tbl" "$src_cnt" "$dst_cnt" "$status"
done

KEY_TABLES=(customers card_cycles stamp_events)
echo ""
echo "4. Comparing MD5 checksums of ordered IDs for key tables..."
printf "%-20s | %-32s | %-32s | %s\n" "Table" "Source MD5" "Restored MD5" "Status"
printf "%-20s-+-%-32s-+-%-32s-+-%s\n" "--------------------" "--------------------------------" "--------------------------------" "------"

for tbl in "${KEY_TABLES[@]}"; do
  chk_sql="SELECT COALESCE(md5(string_agg(id::text, ',' ORDER BY id)), md5('')) FROM \"$tbl\";"
  src_md5="$("$PSQL" "$SOURCE_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "$chk_sql")"
  dst_md5="$("$PSQL" "$TARGET_DATABASE_URL" -t -A -v ON_ERROR_STOP=1 -c "$chk_sql")"
  if [[ "$src_md5" == "$dst_md5" ]]; then
    status="MATCH"
  else
    status="MISMATCH"
    MISMATCH=1
  fi
  printf "%-20s | %-32s | %-32s | %s\n" "$tbl" "$src_md5" "$dst_md5" "$status"
done

if [[ "$MISMATCH" -ne 0 ]]; then
  echo "DRILL FAILED: One or more table row counts or checksums mismatched!" >&2
  exit 1
fi

echo ""
echo "DRILL PASSED: All ${#TABLES[@]} table counts and ${#KEY_TABLES[@]} key checksums matched."
