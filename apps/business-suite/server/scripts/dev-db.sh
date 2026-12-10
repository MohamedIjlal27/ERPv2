#!/usr/bin/env bash
# Starts (or reuses) a local PostgreSQL for development in server/.pgdata on port 54350 and prints the DATABASE_URL.
# Needs PostgreSQL 16+ installed (initdb, pg_ctl, psql on the PATH). Stop it with: bash server/scripts/dev-db.sh stop
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; DATA="$HERE/../.pgdata"; PORT="${PGPORT_DEV:-54350}"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
if [ "${1:-}" = "stop" ]; then pg_ctl -D "$DATA" stop; exit 0; fi
[ -d "$DATA" ] || initdb -D "$DATA" -U postgres -A trust --locale=C >/dev/null
pg_ctl -D "$DATA" status >/dev/null 2>&1 || pg_ctl -D "$DATA" -o "-p $PORT -k '' -c listen_addresses=127.0.0.1" -l "$DATA/server.log" start >/dev/null
sleep 1; psql -h 127.0.0.1 -p "$PORT" -U postgres -tc "select 1 from pg_database where datname = 'suite'" | grep -q 1 || psql -h 127.0.0.1 -p "$PORT" -U postgres -qc "create database suite"
echo "DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/suite"
