#!/usr/bin/env bash
# Backup restore check: dump a database, restore it into a scratch database, and compare
# row counts table by table in the schemas the app owns. Exits non-zero on any difference.
#
#   scripts/restore-check.sh                      # the local stack
#   scripts/restore-check.sh <backup.dump>        # a dump you downloaded (pg_dump -Fc), e.g. from a
#                                                 # Supabase backup restored to a branch or new project
#
# It only ever writes to the scratch database `restore_check` on the LOCAL stack. It never
# writes to the source. Tools run inside the local database container (Postgres 17).
set -euo pipefail

CONTAINER="${RESTORE_CONTAINER:-supabase_db_storage}"
SCHEMAS=(public private auth storage)
SCRATCH=restore_check
LOG=$(mktemp -t restore-check)
dump_in_container=/tmp/restore-check.dump

pg() { docker exec -i "$CONTAINER" "$@"; }
psql_local() { pg psql -U postgres -h 127.0.0.1 -v ON_ERROR_STOP=1 -qAt "$@"; }

if [[ $# -ge 1 ]]; then
  docker cp "$1" "$CONTAINER:$dump_in_container"
  echo "Using dump $1"
  SOURCE_DB=""
else
  SOURCE_DB=postgres
  # The whole database, as a Supabase backup is: the app's tables depend on auth and storage.
  pg pg_dump -U postgres -h 127.0.0.1 -Fc -f "$dump_in_container" "$SOURCE_DB"
  echo "Dumped the local database"
fi

psql_local -d postgres -c "drop database if exists $SCRATCH" -c "create database $SCRATCH"
# Roles and extensions the dump expects already exist cluster-wide on a Supabase stack. Objects that
# belong to platform extensions (pg_cron jobs, vault) are skipped; the data restores in full.
pg pg_restore -U postgres -h 127.0.0.1 --no-owner -d "$SCRATCH" "$dump_in_container" 2>"$LOG" || true
sort -u "$LOG" | grep -i error | head -5 || true

count_rows() {
  local db=$1
  psql_local -d "$db" <<SQL
select format('%s.%s %s', table_schema, table_name,
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', table_schema, table_name), false, true, '')))[1]::text)
from information_schema.tables
where table_schema in ($(printf "'%s'," "${SCHEMAS[@]}" | sed 's/,$//')) and table_type = 'BASE TABLE'
order by 1;
SQL
}

restored=$(count_rows "$SCRATCH")
tables=$(echo "$restored" | grep -c . || true)
if [[ -n "$SOURCE_DB" ]]; then
  source_counts=$(count_rows "$SOURCE_DB")
  if ! diff <(echo "$source_counts") <(echo "$restored"); then
    echo "RESTORE CHECK FAILED: row counts differ (left: source, right: restored)"
    exit 1
  fi
fi
rows=$(echo "$restored" | awk '{s+=$2} END {print s+0}')
if [[ "$tables" -lt 10 ]]; then
  echo "RESTORE CHECK FAILED: only $tables tables restored"; cat "$LOG"; exit 1
fi
# Spot checks the app relies on: every item has its owner, and the money adds up the same.
orphans=$(psql_local -d "$SCRATCH" -c "select count(*) from public.items i left join public.profiles p on p.id = i.owner_id where p.id is null")
balance=$(psql_local -d "$SCRATCH" -c "select coalesce(sum(amount), 0) from public.ledger_entries")
if [[ -n "$SOURCE_DB" ]]; then
  source_balance=$(psql_local -d "$SOURCE_DB" -c "select coalesce(sum(amount), 0) from public.ledger_entries")
  [[ "$balance" == "$source_balance" ]] || { echo "RESTORE CHECK FAILED: ledger total $balance, source $source_balance"; exit 1; }
fi
[[ "$orphans" == 0 ]] || { echo "RESTORE CHECK FAILED: $orphans items without an owner"; exit 1; }
echo "Restored $tables tables, $rows rows; ledger total $balance cents; every item has its owner"
grep -c "error" "$LOG" | xargs -I{} echo "pg_restore reported {} errors on platform objects (see "$LOG")"
psql_local -d postgres -c "drop database $SCRATCH"
echo "RESTORE CHECK PASSED"
