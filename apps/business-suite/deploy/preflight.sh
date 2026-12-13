#!/usr/bin/env bash
# Runs every automated preflight check and prints one line per check. Safe to run: it creates no accounts, uses no keys and changes no server.
# Usage (from the repository root): bash apps/business-suite/deploy/preflight.sh
set -u
cd "$(dirname "$0")/../../.."
pass=0; fail=0
run() { local name="$1"; shift; if "$@" >/tmp/preflight.$$.log 2>&1; then echo "PASS  $name"; pass=$((pass+1)); else echo "FAIL  $name (see below)"; tail -5 /tmp/preflight.$$.log | sed 's/^/        /'; fail=$((fail+1)); fi; }
run "types (strict)"                         npx tsc --noEmit -p apps/business-suite
run "unit tests (business-suite)"            npm run suite:test
run "database tests (RLS, roles, audit)"     bash apps/business-suite/db/tests/run.sh
run "existing apps and shared packages"      npx vitest run
run "web export (npm run build equivalent)"  npm run export -w business-suite
run "SQL adapter against a real PostgreSQL database" bash apps/business-suite/db/tests/integration.sh
run "same tests through the Node server, plus server tests (89)" env SUITE_KIT=http bash apps/business-suite/db/tests/integration.sh
run "serverless function bundle builds" bash -c 'cd apps/business-suite && npm run build:api'
run "whole UI against the Node server and PostgreSQL (390 and 1440)" bash -c 'cd apps/business-suite && npm run e2e:server'
run "end to end + axe (390 and 1440)"        bash -c 'cd apps/business-suite && npx playwright test'
run "server function shared file in sync" bash -c 'cd apps/business-suite && node scripts/sync-functions.mjs >/dev/null && git diff --quiet --no-index server/src/shared/crypto.ts ../../packages/crypto/src/index.ts'
run "brand sweep (no vendor names or colours)" bash -c '! grep -rniE "salesforce|odoo|successfactors|lightning|einstein|appexchange|00a1e0|0176d3|032d60" apps/business-suite/src apps/business-suite/db apps/business-suite/app.json packages/crypto packages/dates 2>/dev/null | grep -v "\.test\."'
run "no secrets committed (env files)"       bash -c '! git ls-files --others --cached --exclude-standard apps/business-suite | grep -E "(^|/)\.env($|\.local|\.production)"'
echo; echo "passed: $pass  failed: $fail"
echo "These checks do NOT cover: accounts, production services, DNS, store review, legal review. See replica/deploy.md."
[ "$fail" -eq 0 ]
