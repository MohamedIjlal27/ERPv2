# Deploying on Vercel (serverless Node back end + PostgreSQL)

The web app is static files; the back end is one Vercel Function (`api/[...path].js`, built from `server/src/vercel.ts`) that is the same Node server as `server/`, running per request. Nothing stays running between requests.

## What you provide (accounts are yours; nothing here creates them)
1. **A PostgreSQL 16+ database** reachable from Vercel (Neon, Vercel Postgres, AWS RDS, Supabase-as-plain-Postgres, your own). Use its **pooled** connection string as `DATABASE_URL`. The migration user needs `CREATEROLE` (it creates the roles `anon`, `authenticated`, `service_role`).
2. **A Vercel project** from this repository: Root Directory `apps/business-suite`, "Include source files outside of the Root Directory" **on**. `vercel.json` already sets install, build (`npm run vercel-build`), output (`dist-server`), the rewrites and the function limits.
3. **A mail relay** that accepts a JSON webhook (`MAIL_MODE=webhook`), for sign-in codes and notices.

## Environment variables (Vercel project settings; values are yours, never committed)
`DATABASE_URL`, `JWT_SECRET` (32+ random chars), `FIELD_MASTER_KEY` (32 random bytes, base64url), `PSP_WEBHOOK_SECRET`, `CRON_SECRET`, `SITE_URL` (your https address), `MAIL_MODE=webhook`, `MAIL_WEBHOOK_URL`, `MAIL_WEBHOOK_TOKEN`, `MAIL_FROM`. Optional: `DB_POOL_MAX` (default 3), `MAX_FILE_MB` (default 4), `AUTH_RATE_PER_MIN`. Everything is listed in `server/.env.example`.

## First deploy
1. Apply the database once, from your computer (the function never migrates by itself):
   `DATABASE_URL=... npm run server:migrate -w business-suite` then create your company and first administrator:
   `DATABASE_URL=... npm run server:company -w business-suite -- "Company name" "Admin name" admin@your-domain.example`
2. Push; Vercel builds the app (`EXPO_PUBLIC_API_URL=/api`) and the function.
3. Open the site, sign in with the administrator email, enter the emailed code.
Run the migrate command again whenever a new migration is added (it applies only what is missing).

## The schedule (emails, reminders, subscriptions, backups, stock sweep)
A serverless function cannot keep timers, so Vercel Cron (or any outside scheduler) calls `GET /api/cron` with `Authorization: Bearer <CRON_SECRET>`; the server runs every job that is due, one after the other, and records each run in `server.job_run`.
- Pro plan: copy `deploy/vercel-cron.example.json` into `vercel.json` (every minute).
- Free plan (daily crons only): call the same URL every 1 to 5 minutes from any outside scheduler (GitHub Actions, cron-job.org, a small VPS).

## Limits to know
- Vercel request bodies are capped at 4.5 MB, so uploads are limited to 4 MB (`MAX_FILE_MB`). Files are stored inside PostgreSQL (`server.file_blob`) because the function has no disk; for large files switch the store to object storage.
- A function runs at most 30 seconds (`vercel.json`).
- The request rate limits live in memory, so each warm instance counts separately; the sign-in code limit (one code a minute per person, five tries) is kept in the database and holds everywhere.
- Each instance opens at most `DB_POOL_MAX` connections: keep the database's pooler in front of it.

## Test it without Vercel
`npm run vercel-build -w business-suite` builds everything; `bash scripts/e2e-server.sh` runs the whole UI against the server and a real PostgreSQL.

## Provider settings added with the demo screens

All of these are optional; without them the stand-ins run.

- `INBOUND_EMAIL_SECRET` – shared secret your mail provider sends as `x-inbound-secret` when it posts replies to `/functions/email-inbound`.
- `PSP_PROVIDER=relay`, `PSP_API_URL`, `PSP_API_KEY` – payment through your own relay.
- `OCR_*` – business-card reading service.
- `WEBHOOKS_LIVE=1` – really deliver webhooks (otherwise they are only logged).
- Jobs `sms-dispatch`, `push-dispatch`, `integration-dispatch`, `abandoned-carts` run from the same `/api/cron` call.
- In the app: Platform > Integrations has a "Send for real" switch per connection; keep it off until the provider is connected.

## Help desk by email

Point your mail provider's inbound route for `help+<company id>@your-domain` at `/api/functions/email-inbound` (same secret header as the CRM logging address). Customers' replies that keep `[Ticket #n]` in the subject join their ticket. Scrape `/api/metrics` with `Authorization: Bearer <CRON_SECRET>` for request and job health.
