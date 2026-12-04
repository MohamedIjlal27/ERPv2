# Backend (replica-backend)

Date: 2026-12-02. Stack: Supabase (Postgres 16 + RLS, Auth, Realtime, Edge Functions, pg_cron).

**Honest status:** everything below is written and tested **locally** (Postgres 16 throwaway cluster
with Supabase stubs, Node vitest, esbuild bundles run under a Deno shim). Nothing has run against a live
Supabase project, a real PSP, or a real POS. No accounts were created and no keys were handled.

## What exists

| Piece | Where | Tested how |
|---|---|---|
| Schema, RLS, money functions (reserve / capture / release / refunds / points / subscriptions) | `supabase/migrations/0001–0002` | `supabase/tests/10_money.sql` (20), `20_rls.sql` (20) |
| Rate limiter, support cases, purge job | `0003_server_helpers.sql` | `30_helpers.sql` (7) |
| Guest-safe reads: `guest_context`, `public_menu`, `public_link`, `submit_review`, `cancel_my_attempt`, `guest_bound`, receipt own-read, per-table Realtime topic | `0004_guest_reads.sql` | `40_guest.sql` (19) |
| Handlers (zod-validated, role-checked, idempotent) | `packages/server/src/handlers` | vitest with a memory repo |
| Supabase `Repo` (service role, server only) | `packages/server/src/supabaseRepo.ts` | typechecked; **not run live** |
| Payment providers: `FakeProvider` (HMAC-signed webhooks), `StripeProvider` (hosted Checkout, refunds, signature check) | `packages/server/src/providers` | fake: vitest; Stripe: signature + mapping only, **no Stripe calls made** |
| 8 Edge Functions bundled | `supabase/functions/*/index.js` via `npm run build:functions -w @app/server` | smoke test: bad signature → 400, no JWT → 401, CORS preflight → 204 |
| Guest client adapter (anonymous auth, RPCs, Realtime private channel) | `packages/api/src/supabase/guest.ts`, switch `EXPO_PUBLIC_DATA=supabase` | typechecked; **not run live** |

Totals at this point: **66 DB checks pass**, **58 vitest tests pass**.

### Edge Functions

| Function | Auth | Rate limit | Notes |
|---|---|---|---|
| `guest-session` | anonymous JWT | 60/min per IP | binds the anon user to the table behind an unguessable QR token |
| `pay-reserve` | anonymous/diner JWT | 30/min per user | member discount computed server-side; client discount ignored; maps PG errors to codes |
| `pay-start` | payer only | — | same attempt → same hosted session |
| `psp-webhook` | PSP signature (deploy `--no-verify-jwt`) | — | verify → ledger insert (unique provider+event_id) → apply → mark; replays and duplicates are no-ops |
| `refund-create` | manager/owner/cashier per `can()` | — | capped at refundable amount, idempotency key |
| `lead-create` | none | 5/hour per IP | requires contact consent |
| `report-problem` | payer only | 5/hour | one open case per payment |
| `card-machine` | guest bound to that table | 3/5 min | fixed this pass: previously any signed-in user could page any table |

### Migration 0010 (2026-12-04): menu, look, tips, devices, receipts, credit notes, pickup

Functions (all check the caller's role themselves; guests get none): `menu_save_item`, `menu_delete_item`, `menu_save_category`,
`menu_delete_category`, `menu_move`, `venue_set_branding` (accent must pass WCAG AA with white text), `tip_rules_save`, `tips_report`,
`device_register`, `device_pair` (returns null for a wrong code so attempts are counted: 8 per 10 minutes), `device_set_status`, `device_remove`,
`receipt_queue` (full address kept in `receipt_targets`, readable by the server only), `next_credit_note_number`, `credit_note_creditable`.
Rules in the database, not just the form: validation codes come back in the error DETAIL; a trigger refuses to put an item outside its time window
on any bill; a trigger refuses a credit note for more than was refunded; pickup numbers are per venue per Dubai day and unique.
`public_menu` and `guest_context` now carry photos, windows, suggestions, the venue look and the table kind. Option groups and options get the
row-security policies the first migration forgot (BUG-015). Client: `packages/api/src/supabase/ops.ts` (unit-tested against a stand-in client; not run live).
Still to do: the Edge Function that builds the credit-note XML and calls the ASP, and an email/SMS worker that drains `receipt_deliveries`.

## Roles and access

`owner / manager / cashier / waiter` via `staff_roles` (org-wide or per venue), `diner` via `diners.user_id`,
guests via `guest_sessions` (6-hour expiry). One permission function on the client (`can()` in `@app/core`)
mirrors `has_venue_role` in SQL; the SQL is what enforces. A second user gets nothing back: tested for bills,
bill items, attempts, consents, cases, receipts, Realtime topics.

## Payments

- Card data never touches our code: hosted checkout only (Stripe Checkout today; Network International /
  Checkout.com adapters fit the same `PaymentProvider` interface and are **not written**).
- Bill locking = amount reservations + `bills.version` + DB check `no_overpay`. Two payers racing for the last
  AED cannot both win (tested in `10_money.sql`).
- Idempotency: `(venue_id, idempotency_key)` on attempts and refunds; Stripe `Idempotency-Key` on API calls.
- Subscriptions (qlub+-style membership): status lives in `subscriptions`, set by webhooks only. Cancel is one
  call; 48-hour refund rule from fix F2. Stripe Customer Portal is the intended change/cancel UI (not wired).

## Jobs (pg_cron)

`expire-reservations` (every minute), `expire-links` (every minute), `purge-guest-sessions` (hourly),
`purge-rate-limits` (hourly). Times in UTC; shown in `Asia/Dubai` by the apps.
**After deploy:** enable the `pg_cron` extension in your project, and add a dead-letter retry job for
`provider_events where processed_at is null and last_error is not null` (calls `psp-webhook` logic again via
`pg_net` or a scheduled Edge Function). Written as a note, not code.

## Not done (needs you or later work)

- Email (receipts, staff invites) — needs a Resend/Postmark account and your domain. `sendReceipt` returns `NOT_CONFIGURED`.
- `link-reserve` Edge Function for payment links — the fake covers the flow; `reserveLink` returns `NOT_CONFIGURED` on Supabase.
- Supabase adapters for dashboard, staff, orders and rewards APIs — still fake. The SQL and RLS for them exist and are tested; the client mapping is not written.
- Push notifications to the staff app (Expo push, needs EAS project).
- Real POS adapters (Foodics, Oracle Micros/Simphony, Toast…) — interface + FakePOS only. Each needs a partner agreement.
- SoftPOS — fake terminal only, see `replica/softpos-integration.md`.
- Network International / Checkout.com / Telr adapters.

## Integrations: what each needs from you

| Integration | Official route | Your step | Lead time |
|---|---|---|---|
| Supabase | project + CLI `supabase link`, `db push`, `functions deploy`, `secrets set` | create the project | minutes |
| Stripe (if available to your UAE entity) | Checkout + webhooks | account, test keys, webhook endpoint → `psp-webhook` | KYB days–weeks |
| Network International / Checkout.com | hosted payment page APIs | merchant agreement | weeks |
| Apple Pay on web | via PSP's hosted page (domain verification file) | PSP dashboard | days |
| Foodics / Micros / Toast | partner APIs | partner programme | weeks–months |
| SMS OTP | Supabase Auth phone provider (Twilio/MessageBird) | provider account, UAE sender ID registration | weeks (TDRA sender ID) |
| Google review links | plain URL per venue | none | — |

## Security checklist

- [x] Secrets only in env vars; `.env*` git-ignored except `.env.example` (names only); service-role key used only in `packages/server` (scanned: not referenced in `apps/` or `packages/api`)
- [x] Input validated on the server with zod on every Edge Function; body capped at 32 KB
- [x] Authorisation on every read and write: RLS on every table, role checks in handlers, tested with a second user
- [x] Rate limits on guest session, reserve, leads, cases, card-machine. OTP rate limits are Supabase Auth's own (configure in dashboard)
- [x] Webhooks verify signatures with a 5-minute replay window; ledger dedupe on event id
- [x] Card data never handled (hosted checkout); only brand + last 4 from the PSP stored
- [x] No user data in URLs (QR tokens and link codes are random, not personal); errors return codes, details stay in logs
- [~] Uploads (menu images) — bucket + size/type limits specified in architecture, **not created** (needs your project)
- [~] Dependencies audited: `npm audit --omit=dev` → 1 critical fixed (cross-spawn); 3 moderate left in Expo CLI tooling (`@expo/fingerprint` → `minimatch`), build-time only; npm's suggested fix is a downgrade to SDK 52, not taken
- [~] Privacy policy lists processors (Supabase, PSP, email, SMS) — draft at `/legal/privacy`, needs a lawyer for PDPL
- [ ] Backups: enable daily backups / PITR in your Supabase project (paid plan) — only you can
- [ ] Realtime: turn on "private channels only" in the Supabase Realtime settings — only you can
- [ ] Auth: enable anonymous sign-ins and CAPTCHA (Turnstile/hCaptcha) on anonymous sign-up to stop abuse — only you can
