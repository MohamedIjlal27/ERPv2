# Deploy preflight (5 Dec 2026)

## Verdict: **NOT READY**

The automated checks pass. The product cannot go live because the things only you can provide do not exist yet, the name is not cleared, and four must-have areas are partly built. Nothing was bought, signed up for, or deployed, and no key was handled.

## Decision (5 Dec 2026): production is the Node server on PostgreSQL

The application and its database go live together: the Node server in `server/` (API, sign-in, files, payments, scheduled jobs, and it serves the web app) with your own PostgreSQL 16+. There is no other back end: Supabase has been removed from the project.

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
| SQL adapter (the app talks to the real database through the Node server) | **Written and tested against a real PostgreSQL** with the migrations, and through the Node server over HTTP (102 tests). Run the same suites once against your staging database before going live. |
| Real sign-in | **Built**: emailed one-time code from the Node server, restored on reload. Mail goes through your mail webhook (`MAIL_MODE=webhook`); invites are still done by an administrator creating the profile. |
| Edge functions (encrypted staff fields, bank file, payments, stock sweep) | **Written, logic tested** against the database; **never deployed**, Deno wiring untested. |
| Scheduled jobs (reminder sweep, accrual, stock-reservation release) | Stock release can be scheduled (`shop-sweep` with the cron secret); **HR reminders and leave accrual are not scheduled** (they run for the signed-in person's company). |
| Native Expo build tested on a device | **No.** |
| Legal and accounting review (VAT treatment, tax invoice wording, end-of-service estimate, salary-file layout, retention period) | **No.** |
| Billing in the app (trial, plans, one-click cancel) | **Not built.** |

## 3. What needs your own accounts (I never create these)

| Need | Why | Names in `.env.example` |
| --- | --- | --- |
| **PostgreSQL 16+ server** (managed or your own; backups on) and a place to run the Node server | database, API, sign-in, files, scheduled jobs | `DATABASE_URL`, `JWT_SECRET`, `FILES_DIR`, `SITE_URL` (see `server/.env.example`) |
| **Key vault or secret manager** | the master key that wraps each company's data key for salary, ID and visa fields | `FIELD_MASTER_KEY` |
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

- `deploy/vercel.json`: single-page-app rewrite, security headers (HSTS, no framing, a content security policy that allows only this site and the fonts host), long caching for built files.
- `deploy/eas.json`: development, preview and production build profiles that use the Node server (set `EXPO_PUBLIC_API_URL`; no secrets in the file).
- `deploy/preflight.sh`: the automated checks above.

When the accounts exist, the order is:

1. Create the **production** PostgreSQL database (never the demo or test one) and set `DATABASE_URL`. The server applies the migrations in `db/migrations/` itself on start (`npm run server:migrate`), so migrations are run by the deploy, not by hand. Create each company with the server CLI.
2. Start the Node server with the secrets named in `server/.env.example` (`payment-webhook` has no user sign-in because the signature authenticates it), then run `npm run integration:http` pointed at a staging database.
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

## Vercel (serverless) option

The back end also runs as one Vercel Function with PostgreSQL elsewhere; steps, variables, the cron setup and limits are in `deploy/VERCEL.md`. Tested here: the bundled function against a real PostgreSQL (health, sign-in, queries, file upload into the database, cron with and without the secret) and the whole UI against the Node server (170 browser tests at 390 and 1440 px). Not tested: an actual Vercel deployment (needs your account).
