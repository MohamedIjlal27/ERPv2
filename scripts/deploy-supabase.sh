#!/usr/bin/env bash
# Deploys the database and Edge Functions to YOUR Supabase project. You run this; it never sees your password.
# Prereqs (you): `brew install supabase/tap/supabase`, `supabase login`, a PRODUCTION project separate from staging.
# Usage: PROJECT_REF=<your-ref> APP_URL=https://pay.yourdomain.ae ./scripts/deploy-supabase.sh
set -euo pipefail
: "${PROJECT_REF:?set PROJECT_REF}"; : "${APP_URL:?set APP_URL}"
cd "$(dirname "$0")/.."

echo "1/5 tests must pass before anything ships"
npx vitest run
bash supabase/tests/run.sh

echo "2/5 link + migrations (supabase/migrations, in order)"
supabase link --project-ref "$PROJECT_REF"
supabase db push

echo "3/5 build Edge Functions"
npm run build:functions -w @app/server

echo "4/5 secrets: set them yourself, interactively, so they never land in shell history:"
echo "   supabase secrets set APP_URL=$APP_URL PSP_PROVIDER=stripe"
echo "   supabase secrets set STRIPE_SECRET_KEY=... STRIPE_WEBHOOK_SECRET=...   (test keys first)"
read -r -p "Secrets set? [y/N] " ok; [[ "$ok" == "y" ]] || exit 1

echo "5/5 deploy functions"
for f in guest-session pay-reserve pay-start refund-create lead-create report-problem card-machine terminal-charge einvoice-issue; do supabase functions deploy "$f"; done
supabase functions deploy psp-webhook --no-verify-jwt   # PSP calls it; it verifies the PSP signature itself

echo "Done. Next, in the Supabase dashboard: enable anonymous sign-ins + CAPTCHA, phone auth provider,"
echo "Realtime 'private channels only', pg_cron, daily backups / PITR. See replica/deploy.md."
