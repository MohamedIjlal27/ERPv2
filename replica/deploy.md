# Deploy (replica-deploy): preflight gate

Date: 2026-12-03.

## Verdict: **NOT READY**

Nothing has been deployed, and nothing can go live until the gate below is green **and you give the go**.
No accounts were created and no keys were handled. Every account step is yours; the commands and records are
written out for you to run.

## Step 1: preflight results

| Check | Result | Evidence |
|---|---|---|
| e2e (`npx playwright test`) | **pass** 96/96 (phone + desktop, axe, console/5xx guard) | run 2026-12-03, `replica/e2e-results.json` |
| unit (`npx vitest run`) | **pass** 106/106 | run 2026-12-03 |
| database (`supabase/tests/run.sh`) | **pass** 155/155 (money, RLS second-user, helpers, guest reads, POS settings, register, POS server, stock, currency, receipts, e-invoices) | run 2026-12-03 |
| typecheck web / staff / diner / server | **pass** | run 2026-12-03 |
| build: web static export | **pass** | `apps/web/dist` |
| build: staff + diner bundle (web target) | **pass** | `expo export` 2026-12-03; native builds need EAS (yours) |
| build: Edge Functions | **pass** 10 bundles | `npm run build:functions -w @app/server` |
| feature parity: all must-haves done | **FAIL** 63 done / 20 partial / 0 missing of 83 | `replica/parity.md` |
| brand sweep clean | **pass** 0 hits (name, domains, colours, fonts, placeholders) | `replica/brand.md` |
| store listings within limits, no reference names | **pass** | `replica/launch/listing.json` |
| open S1 / S2 bugs | **pass** none open | `replica/bugs.md` |
| privacy policy + terms live, listing every processor | **FAIL** drafts only, marked not in force; need UAE counsel (PDPL) | `/legal/privacy`, `/legal/terms` |
| cookie banner | not needed today (no non-essential cookies); recheck when analytics is chosen | — |
| account deletion | **pass** in code (diner `delete_diner` + app screen); not tested on a live project | `supabase/tests`, diner Profile |
| favicon, titles, app icons ours | **pass** interim mark; OG image not made yet (from the logo brief) | `replica/brand/` |
| trademark clearance | **FAIL** screening only; lawyer search to run | `replica/brand.md` |
| dependency audit | 3 moderate in Expo CLI tooling (build-time), 0 high/critical | `npm audit --omit=dev` |

Failures that block: parity must-haves (mostly blocked on your accounts below), legal pages, trademark.

## What only you can do (accounts, money, legal)

| # | Item | Why it blocks | Lead time |
|---|---|---|---|
| 1 | **Payment partner** merchant account (Network International, Checkout.com, Stripe if available to your UAE entity, or another licensed PSP); test keys, then live keys | no real payments without it; card entry must be on their hosted page | weeks (KYB) |
| 2 | **Supabase**: a staging and a separate production project; paid plan for daily backups / PITR | database, auth, functions | minutes |
| 3 | **SMS provider** for OTP (Twilio, MessageBird, etc.) + UAE sender ID registration | staff and diner sign-in | weeks |
| 4 | **Domain**: register halabill.ae (and .com) after the trademark search | URLs, bundle IDs, email | days |
| 5 | **Email provider** (Resend or Postmark) with domain verification | receipts, invites, renewal reminders | days |
| 6 | **Apple Developer** ($99/yr) and **Google Play** ($25 once) accounts, in the company's name | store releases | days–weeks (D-U-N-S for org) |
| 7 | **Expo / EAS** account and project IDs for staff + diner apps | native builds, push | minutes |
| 8 | **Error tracking** (Sentry or similar) and uptime monitor | watch the first week | minutes |
| 9 | **UAE lawyer**: trademark search, privacy policy and terms (PDPL), merchant terms, refund policy | legal pages must be live before launch | weeks |
| 10 | **POS partner programmes** (Foodics, Oracle Simphony, etc.) if you want integrations | integrations are stubs | weeks–months |
| 11 | **SoftPOS**: certified PSP SDK + device certification + PSP approval (see `replica/softpos-integration.md`) | tap-to-pay is simulated only | months |

## Step 2: production services (you run these)

**Supabase** (after #2):

```bash
PROJECT_REF=<your-prod-ref> APP_URL=https://pay.halabill.ae ./scripts/deploy-supabase.sh
```

The script runs the tests first, `supabase db push` (migrations 0001–0009), builds and deploys the 8 functions
(`psp-webhook` with `--no-verify-jwt`), and pauses for you to set secrets yourself:
`APP_URL`, `PSP_PROVIDER`, `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` (or your PSP's adapter, still to write).
Then in the dashboard: enable anonymous sign-ins with CAPTCHA, the phone auth provider (#3), Realtime "private
channels only", `pg_cron`, daily backups / PITR.

**Payment partner**: point its webhook at `https://<project-ref>.supabase.co/functions/v1/psp-webhook`; create the
products/prices listed in `replica/launch/pricing.md`; run one test payment and one refund in test mode, then one
small live payment refunded, before opening to guests.

**Client env** (`.env.example` lists names only): `EXPO_PUBLIC_DATA=supabase`, `EXPO_PUBLIC_SUPABASE_URL`,
`EXPO_PUBLIC_SUPABASE_ANON_KEY`. The anon key is public by design; the service-role key never goes in a client.

## Step 3: host and domain

The guest web, marketing and dashboard are one static export (`apps/web/dist`, ~350 KB gzip entry). Any static
host works: Cloudflare Pages or Netlify (they read `dist/_headers`, which sets HSTS, nosniff, frame-deny and
immutable caching), or Vercel (copy the headers into `vercel.json`). Build command:
`npm ci && npm run export -w web`, output `apps/web/dist`. Connect the repo so `main` deploys and pull
requests get previews.

DNS at your registrar after buying the domain (values come from your host's dashboard):

| Record | Name | Value |
|---|---|---|
| CNAME (or A/ALIAS at apex) | `pay` / `@` | the host's target, e.g. `<project>.pages.dev` |
| CNAME | `www` | the same target; redirect to the canonical host |
| TXT | as the host asks | the host's verification value |
| TXT (SPF) | `@` | from your email provider, e.g. `v=spf1 include:<provider> ~all` |
| CNAME/TXT (DKIM) | as given | from your email provider |
| TXT (DMARC) | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@halabill.ae` → `quarantine` once reports are clean |

Pick one canonical host (`pay.halabill.ae` for guests, apex for marketing, or one apex for both) and check HTTPS.

## Step 4: watch it

Error tracking in web + both apps (not wired yet: add the SDK with your DSN), uptime checks on `/` and on
`/functions/v1/guest-session` (OPTIONS), PSP webhook failure alerts (rows in `provider_events` with `last_error`),
a daily reconciliation check. Then do the core flow yourself on the live site with a real card at a pilot venue,
and refund it.

## Step 5: mobile

`apps/staff/eas.json` and `apps/diner/eas.json` are ready (development / preview / production profiles).
After #6 and #7:

```bash
cd apps/staff && npx eas-cli build --profile preview --platform all
```

```bash
cd apps/staff && npx eas-cli submit --profile production --platform ios
```

Same for `apps/diner`. TestFlight and Play internal testing first, then review with the listing and review notes
in `replica/launch/listing.json`. The camera scan in the diner app and push notifications are untested on a real
device; test them in the preview build.

## First week, what to watch

Payment success rate, webhook errors, guest cases opened, card-machine requests per venue, time from scan to paid,
membership cancellations and 48-hour refunds. Thresholds in `replica/launch/launch-plan.md`.
