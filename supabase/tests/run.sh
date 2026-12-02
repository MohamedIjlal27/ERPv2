#!/usr/bin/env bash
# Runs migrations + DB tests on a throwaway local Postgres (16+). Usage: supabase/tests/run.sh [workdir]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
WORK="${1:-$(mktemp -d)}"; PORT="${PGTEST_PORT:-54331}"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres
rm -rf "$WORK/data"; initdb -D "$WORK/data" -U postgres -A trust --locale=C >/dev/null
pg_ctl -D "$WORK/data" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1" -l "$WORK/log" start >/dev/null
trap 'pg_ctl -D "$WORK/data" stop >/dev/null' EXIT
sleep 1
psql -q -c "create database t" >/dev/null
P="psql -d t -q -v ON_ERROR_STOP=1"
$P -f "$HERE/00_supabase_stubs.sql" >/dev/null
for m in "$ROOT"/supabase/migrations/*.sql; do
  grep -v 'create extension if not exists pg_cron' "$m" | $P >/dev/null
done
# Supabase grants table access to API roles by default; RLS then decides rows.
$P -c "grant usage on schema public to anon, authenticated, service_role;
       grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
       grant usage, select on all sequences in schema public to anon, authenticated, service_role;
       grant select on realtime.messages to authenticated;" >/dev/null
echo "migrations: OK ($(psql -d t -Atc "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'") tables)"
for t in "$HERE"/[1-9]*.sql; do
  echo "--- $(basename "$t")"
  psql -d t -q -t -v ON_ERROR_STOP=1 -f "$t" 2>&1 | sed -n 's/.*NOTICE:  //p; /ERROR/p'; [ "${PIPESTATUS[0]}" -eq 0 ] || { echo "FAILED in $t"; exit 1; }
done
echo "ALL DB TESTS PASSED"
