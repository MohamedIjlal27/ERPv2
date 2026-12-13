#!/usr/bin/env bash
# Starts a throwaway Postgres, applies the migrations and demo data, and runs the adapter tests against it.
# Usage (repository root): bash apps/business-suite/db/tests/integration.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/.."; APP="$ROOT/.."
WORK="$(mktemp -d)"; PORT="${SUITE_PGPORT:-54342}"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres
initdb -D "$WORK/data" -U postgres -A trust --locale=C >/dev/null
pg_ctl -D "$WORK/data" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1" -l "$WORK/log" start >/dev/null
trap 'pg_ctl -D "$WORK/data" stop >/dev/null' EXIT
sleep 1; psql -q -c "create database t" >/dev/null
P="psql -d t -q -v ON_ERROR_STOP=1"
if [ "${SUITE_KIT:-}" = "http" ]; then for f in "$ROOT"/../server/sql/*.sql; do $P -f "$f" >/dev/null; done; else $P -f "$HERE/00_stubs.sql" >/dev/null; fi
for m in "$ROOT"/migrations/*.sql; do $P -f "$m" >/dev/null; done
$P -f "$HERE/seed_integration.sql" >/dev/null
cd "$APP" && SUITE_PGPORT=$PORT npx vitest run -c vitest.integration.config.ts "$@"
