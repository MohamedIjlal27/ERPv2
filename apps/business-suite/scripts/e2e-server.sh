#!/usr/bin/env bash
# Runs the whole UI against the real Node server and a real PostgreSQL database (a throwaway database `suite_e2e` on the local development cluster).
set -euo pipefail
cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
bash server/scripts/dev-db.sh >/dev/null
BASE="postgres://postgres@127.0.0.1:${PGPORT_DEV:-54350}"
psql "$BASE/postgres" -qc "drop database if exists suite_e2e with (force)" -c "create database suite_e2e"
export E2E_DATABASE_URL="$BASE/suite_e2e" DATABASE_URL="$BASE/suite_e2e"
npm run server:migrate >/dev/null && npm run server:demo >/dev/null
npm run export:server >/dev/null
npx playwright test -c playwright.server.config.ts "$@"
