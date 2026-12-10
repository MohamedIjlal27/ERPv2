# Deploy preflight (5 Dec 2026)

## Verdict: **NOT READY**

The automated checks pass. The product cannot go live because the things only you can provide do not exist yet, the name is not cleared, and four must-have areas are partly built. Nothing was bought, signed up for, or deployed, and no key was handled.

## Decision (5 Dec 2026): production is the Node server on PostgreSQL

The application and its database go live together: the Node server in `server/` (API, sign-in, files, payments, scheduled jobs, and it serves the web app) with your own PostgreSQL 16+. Supabase is no longer the plan; the Supabase files stay in the repository only as an alternative. Sections 3 and 4 below were written for Supabase: use section 6 instead. Sections 1, 2 and 5 still apply.

## 1. Automated preflight: all pass

Run again at any time: `npm run suite:preflight` (also `bash apps/business-suite/deploy/preflight.sh`). It creates no accounts, uses no keys and changes no server.

| Check | Result |
| --- | --- |
| Types, strict | PASS |
| Unit tests (business-suite): 179 | PASS |
| Database tests (RLS, roles, audit, erasure, API surface): 484 checks | PASS |
| Existing apps and shared packages: 166 tests | PASS |
| Web export (`npm run export`, the build) | PASS |
| Adapter against a real Postgres: 35 tests | PASS |
| Live-mode build, sign-in in a browser (network mocked): 3 tests | PASS |
| Edge function shared file in sync | PASS |
| End to end with axe at 390 and 1440: 150 cases, 147 pass, 3 skipped by design | PASS |
| Brand sweep (no vendor names, domains or colours) | PASS, clean |
| No secrets or `.env` files committed | PASS |
| Dependency audit (`npm audit --omit=dev`) | **3 moderate findings** in the build tooling (a path-matching library used by Expo's own tools). Not in code that runs for users; the offered fix is a breaking downgrade of Expo, so it was not applied. Recheck at launch. |

## 2. Must be true before going live, and is not

| Gate | State |
| --- | --- |
| All must-haves done (`parity.md`) | **No.** Foundation 12 of 19, CRM 21 of 25, HR 8 of 21, Commerce 4 of 20 (plus 4 new rows from the entrepreneur step). |
| Open S1 or S2 bugs | None known. |
| Brand sweep clean | Yes. |
| Name cleared | **No.** "Hawsh" is only proposed; none of the trademark, domain, store or handle checks were run. The app still says "Suite". |
| Store listing within limits, free of reference names | Draft passes the limits (`launch/listing.json`); privacy and support URLs and the data-safety form are blank. |
| Privacy policy and terms live, listing every processor | **No.** Not written. |
| Cookie banner | Not needed today (no tracking cookies); revisit if analytics are added. |
| Account deletion works | Yes for contacts, leads, employees and shop customers (admin-run, tested). There is no self-service "delete my account" for a company owner. |
| Favicon, titles, social image are yours | Titles yes (central name); **no favicon or social image yet** (logo brief only). |
| Supabase client adapter (the app talks to the real database) | **Written and tested against a real Postgres** with the migrations (35 tests), **never run against a real Supabase project**. Do that first with a staging project. |
| Real sign-in | **Built**: emailed one-time code, restored on reload (3 browser tests with the network mocked). Not run against real Supabase Auth; invites are still done by an administrator creating the profile; on a phone the sign-in is not remembered yet. |
| Edge functions (encrypted staff fields, bank file, payments, stock sweep) | **Written, logic tested** against the database; **never deployed**, Deno wiring untested. |
| Scheduled jobs (reminder sweep, accrual, stock-reservation release) | Stock release can be scheduled (`shop-sweep` with the cron secret); **HR reminders and leave accrual are not scheduled** (they run for the signed-in person's company). |
| Native Expo build tested on a device | **No.** |
| Legal and accounting review (VAT treatment, tax invoice wording, end-of-service estimate, salary-file layout, retention period) | **No.** |
| Billing in the app (trial, plans, one-click cancel) | **Not built.** |

## 3. What needs your own accounts (I never create these)

| Need | Why | Names in `.env.example` |
| --- | --- | --- |
| **Supabase project** (a new one, not shared with any other app; region of your choice; backups on) | database, sign-in, edge functions, storage | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only) |
| **Key vault or Supabase Vault** | the master key that wraps each company's data key for salary, ID and visa fields | `FIELD_MASTER_KEY_NAME` |
| **Payment provider** (UAE-available, hosted checkout, subscriptions, signed webhooks) | the shop's checkout and, later, your own billing | `PSP_PROVIDER`, `PSP_API_KEY`, `PSP_WEBHOOK_SECRET` |
| **Email provider** (Resend, Postmark or similar) with a verified sending domain | confirmations, reminders, inbound email logging | `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_INBOUND_DOMAIN` |
| **SMS or OTP provider** | phone-code sign-in | (to add) |
| **Domain registrar** | the product site and the shop addresses | none |
| **Web host** (Vercel by default; config ready) | serves the web app | none |
| **Expo EAS account** | mobile builds | none |
| **Apple Developer and Google Play accounts** | store listings (USD 99 a year for Apple, USD 25 once for Google) | none |
| **Error tracking** (Sentry or the host's) and an **uptime check** | know when it breaks | (to add) |
| **LLM provider**, only if you switch AI scoring on | scoring and suggestions (off by default, fake provider) | `LLM_PROVIDER`, `LLM_API_KEY` |
| **A UAE trademark search** and a **lawyer and accountant** | name, VAT, payroll-adjacent rules | none |

## 4. Ready for you to run (prepared, not run)

- `deploy/vercel.json`: single-page-app rewrite, security headers (HSTS, no framing, a content security policy that allows only this site, the fonts host and your Supabase project), long caching for built files.
- `deploy/eas.json`: development, preview and production build profiles that point at Supabase (no secrets in the file).
- `deploy/preflight.sh`: the automated checks above.

When the accounts exist, the order is:

1. Create the **production** Supabase project (never the demo or test one). Apply the four migrations in `supabase/migrations/` with the Supabase CLI (`supabase db push`), so migrations are run by the deploy, not by hand. Create each company with `bootstrap_company` from a server-side script.
2. Deploy the edge functions in `supabase/functions` (`supabase functions deploy`, with the secrets named in `.env.example`; `payment-webhook` has no user sign-in because the signature authenticates it), then run `npm run suite:integration` pointed at the staging project (the harness needs a small change to use the project's database address instead of a local one). Schedule `shop-sweep` and add schedules for HR reminders and accruals.
3. Set the environment variables in the host (names above; live keys only there). Connect the repository so `main` deploys and pull requests get preview addresses.
4. Payment provider: test mode first; create the products and prices in `launch/pricing.md`; add the production webhook and its signing secret; do one real purchase and refund it.
5. Domain, with the records the host and email provider show you (an A record or CNAME for the site, the verification TXT, and SPF, DKIM and DMARC for email, starting DMARC at `p=none` and tightening once the reports are clean). Choose one canonical address and redirect the other.
6. Mobile: `eas build` then `eas submit` to TestFlight and Play internal testing; beta first, then review with the listing from `launch/listing.json`.
7. Watch: error tracking, an uptime check on the home page and the sign-in, a daily check that the reservation sweep ran, and an alert to your phone. Do the core flows on the live site yourself, and ask one person to do them on their phone.

## 5. First week after any launch
Failed payments and unmatched webhooks, orders stuck in "waiting for payment", reminders not sent, sign-in failures, and every support email (they are the best product research you will get).


## 6. Production on Node and PostgreSQL (use this one)

### What you provide (I never create these)
| Need | Why | Setting |
| --- | --- | --- |
| A machine or container host (one small VM is enough to start) and PostgreSQL 16+ (the compose file runs it beside the app; a managed PostgreSQL also works) | runs the app and holds the data | `DATABASE_URL` |
| A domain and a TLS proxy in front (Caddy, nginx or the host's load balancer) | HTTPS; the server sends HSTS and trusts `X-Forwarded-For` only when `TRUST_PROXY=1` | `SITE_URL` (https), `TRUST_PROXY` |
| An email relay or provider that accepts a JSON POST (Resend, Postmark through a relay, your own) with a verified sending domain (SPF, DKIM, DMARC) | sign-in codes and, next, order emails | `MAIL_MODE=webhook`, `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_TOKEN`, `MAIL_FROM` |
| Four random secrets you generate and keep in a secret manager | token signing, encrypted staff fields, payment callback, scheduler | `JWT_SECRET`, `FIELD_MASTER_KEY`, `PSP_WEBHOOK_SECRET`, `CRON_SECRET` |
| A payment provider with hosted checkout (later) | real card payments; until then `PSP_PROVIDER=fake` must not be used in production | `PSP_PROVIDER`, keys |
| A place for backups off the machine | restore after loss | none |
| Error tracking and an uptime check on `/healthz` | know when it breaks | none |
The server refuses to start in production without the secrets, an https `SITE_URL`, a file folder and a real mail setting.

### Ready for you to run (prepared and tested here, except Docker)
- `Dockerfile` and `docker-compose.yml` (in `apps/business-suite`): one image with the app and the server, PostgreSQL 16 beside it with a volume, the database not published on any port, the app bound to localhost for your proxy. **Not built or run here: Docker is not installed on this machine.** The same steps were run by hand: production-mode start, migrations applied on start, HSTS header, mail through a webhook relay.
- `server/scripts/backup.sh` and `restore.sh`: database dump plus uploaded files with checksums. A full backup and restore into an empty database was run here and verified.
- Migrations run on every start under a database lock, each once, in order. Take a backup before upgrading.
- First company: `npm run server:company -- "Company name" "Admin name" admin@your-domain.example`, then that person signs in with an emailed code. Never load the demo company in production.

### Steps
1. Create the secrets, the database and the proxy. Copy `server/.env.example` values into your host's secret store.
2. `docker compose up -d --build` (or run `npm run export:server`, then `npm run suite:server` under a process manager).
3. Create the first company, sign in, check `/healthz`.
4. Schedule `backup.sh` and test a restore on another machine.

### Still true: not ready
All gates in section 2 still apply (must-haves, legal review, name, billing). Not verified: a real email relay, TLS in front, the container build, several servers at once (the in-memory rate limiter is per process), real payments, load.
