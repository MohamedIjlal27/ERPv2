# Backend: foundation and CRM

Own Supabase project and schema. No accounts created, no keys handled. All names are in `.env.example`.

## What exists
- Migrations `20261205000001_foundation.sql`, `20261205000002_crm.sql`: 38 tables, row-level security on every table, `company_id` everywhere.
- Business tables are revoked from `anon` and `authenticated`; apps read masking views and write through SECURITY DEFINER functions (`record_create/update/delete`, `lead_convert`, `move_stage`, `quote_save`, `run_report`, `consent_set`, `request_deletion`, `export_subject`).
- Roles with hierarchy (`role_closure`), stackable permission sets, field permissions, custom fields validated in SQL, append-only audit log, read log function, consent register, PDPL erasure that scrubs audit PII.
- Tests: `npm run suite:db` runs 189 checks on a throwaway Postgres.

## Security checklist
- [x] secrets only in env var names, none in code
- [x] input validated on the server (field whitelist, `validate_custom`, quote and report validation)
- [x] authorisation on every read and write, tested with a second company and a read-only user
- [ ] rate limits on sign-in and anything that sends email or SMS (needs Supabase Auth and edge functions)
- [x] no card data anywhere
- [ ] webhooks (none yet; Commerce PSP adapter)
- [x] no user data in URLs
- [ ] `npm audit` run in CI (not run this round)
- [ ] privacy policy lists processors (written at launch step)

## Adapters
- LLM: `LlmAdapter`, fake default, only derived non-PII features are sent.
- Email and PSP: names only in `.env.example`; implementations come with their modules.

## Needs your accounts
Supabase project, email provider, SMS or OTP provider, PSP, error tracking, EAS, Apple and Google developer accounts, domain. See the deploy gate (NOT READY).


---

# HR (migration 003)

- 21 new tables, row-level security on all, closed to client roles. People see their own record, their reports (any depth) and, with the HR right, everyone. Other people see only the directory (name, position, work email).
- **Sensitive values** (Emirates ID, passport, visa, labour card, IBAN, salary) arrive already encrypted by the app with `@kit/crypto` (AES-256-GCM, bound to the person and field). The database refuses anything that is not ciphertext (`NOT_ENCRYPTED`) and never holds a key. Reading goes through `employee_private_read`, allowed only for HR with the right or the person, and writes an audit entry first. The audit log holds field names, never values. Pay sheet lines hold amounts in clear because the file needs them: that table is closed to everyone except people with the payroll right, reads are logged, and amounts are never written to the audit log.
- Leave is an append-only ledger: balance = sum, usage written once per request (unique reference), cancelling writes a reversal. Overlap, balance and weekend or holiday counting are checked in SQL.
- Attendance: one open check-in per person (unique partial index), auto-close function.
- Reminders: `expiry_sweep` is idempotent per person, document and level.
- PDPL: `employee_export` and `employee_anonymise` (leavers, after the retention period; keeps leave, attendance and pay records).
- Not done, and needs your accounts: a scheduled job for the sweep and for accruals, email for reminders, file storage for documents and receipts, the Supabase client adapter.

## Security checklist (HR additions)
- [x] salary, IDs, visa and bank numbers encrypted at the application layer, ciphertext only in the database
- [x] every read of them logged; values never in the log
- [x] role-based visibility tested with self, manager, peer, HR, payroll and another company
- [x] no one approves their own leave or expense
- [ ] key management: the demo key is a constant. Production needs a random key per company wrapped by a master key in a vault (design in `architecture.md`)
- [ ] rate limits and scheduled jobs (need Supabase)


---

# Commerce (migration 004)

- 16 new tables, row-level security on all, closed to client roles. Back office reads go through permission-checked views; the cost price is hidden by field-level security. Writes go through functions.
- **Public storefront API** (callable without signing in): `shop_catalog`, `shop_quote`, `checkout_create`, `order_lookup`. They accept a shop name, serve only an enabled shop, never expose cost, and re-price everything on the server. A shopper looks up an order with the number and the email used.
- **One pricing function** is used by the quote and the order: lines merged, quantity 1 to 99, stock availability, promotion rules, delivery zone by emirate, discount shared between taxable and zero-rated lines, 5% VAT rounded half to even.
- **Checkout** is idempotent (same key, same order), reserves stock with row locks so the last unit goes to one buyer, creates the customer by email, and opens a payment attempt. No card data touches the database or the app: the shopper goes to the provider's hosted page.
- **Payment confirmation** (`payment_confirm`) can be called only by the server role. It records the event once (replays do nothing), checks the amount, and only then marks the order paid and takes stock. A failed payment keeps the reservation; a payment after the order lapsed becomes "refund due".
- **Reservations** expire after a per-shop number of minutes (`release_stale_reservations`, run by the server).
- **Orders**: allowed moves only (paid, packed, shipped, delivered; cancel before shipping); shipping needs a tracking number; refunds need their own right and a reason, with optional restock; every step is on the order timeline.
- **PDPL**: customer export and erasure (orders and totals stay, details go, audit entries scrubbed, refused while an order is open).
- **Optional CRM link**: off unless the company switches it on, needs both shop and CRM rights, only to contacts the person can see, logged.
- In the app: `core/psp.ts` holds the payment adapter interface, a fake provider and the signature check (HMAC, five-minute window). The webhook secret in the demo is a constant; the real one belongs to the provider and lives only in the server's secrets.
- Needs your accounts: a payment provider and its webhook endpoint (an edge function that verifies the signature and calls `payment_confirm`), email, file storage for photos, a scheduled job for the reservation sweep, and the Supabase client adapter.

## Security checklist (Commerce additions)
- [x] no card data in our code, database or logs; hosted page only
- [x] webhook signature and time window checked; duplicates and wrong amounts ignored
- [x] public functions validate input (email, phone, quantity, destination, codes) and expose no cost or internal ids beyond what the page needs
- [x] prices and totals always computed on the server
- [x] customers and orders hidden from other companies and from people without rights
- [ ] rate limits on the public functions (needs Supabase edge limits)
- [ ] a real provider, its webhook secret and the edge function (yours to set up)

---

# The Supabase adapter and edge functions (round 5, 5 Dec 2026)

The app can now run on a real database. `EXPO_PUBLIC_DATA=supabase` (plus the project address and the public anon key) switches all three data layers (CRM and administration, HR, shop) to `src/data/supabase/`. The default is still the in-browser demo. The build keeps only the layer in use: the live build contains no demo data and no demo secrets (checked in the bundle).

## What was added
- **Migration 005 (`api_surface.sql`)**: `session_info()` (who is signed in, their role, company and set grants), atomic admin changes (`admin_set_grants`, `admin_assign_sets`, `admin_set_user`), CSV `import_rows` and `export_log`, AI result storage (`lead_score_save`, `ai_log`; off unless the company switches AI on), `hr_document_add`, `pay_sheet_list`, and a server-only table for each company's wrapped data key.
- **Adapter** (`src/data/supabase/`): `crm.ts`, `hr.ts`, `shop.ts` on one shared context (`ctx.ts`): errors from the database are turned into the same error codes the screens already handle; every write tells the screens to reload. Rules stay in the database: the adapter only calls views and functions.
- **Real sign-in**: an emailed one-time code (no password), people must already have a profile (`NO_PROFILE` otherwise), the session is restored on reload, and a person without a profile is signed out again.
- **Edge functions** (`supabase/functions/`, Deno; the logic is in `_shared/handlers.ts` and is tested without Deno):
  - `hr-private`: encrypts and decrypts salary, ID, passport, visa, bank and labour-card numbers. The database authorises and logs every read (as the signed-in person); the function decrypts what it was allowed to fetch with the company's data key, which is random, kept wrapped by `FIELD_MASTER_KEY`, and bound to the person and field (a ciphertext moved to another person fails to decrypt).
  - `wps-export`: builds the bank salary file from a final sheet, decrypting account and card numbers outside the database, and logs the export.
  - `payment-session`, `payment-webhook`, `payment-fake`: the payment page address, the provider's signed callback (signature and five-minute window checked, then `payment_confirm`), and the demo provider page (refuses to exist when a real provider is configured).
  - `shop-sweep`: releases expired stock reservations; callable by a schedule (cron secret) or a person who may change shop settings.

## How it was verified
- **35 integration tests** run the adapters against a real Postgres with all five migrations (`npm run suite:integration`): `psql` stands in for the Supabase client and sets the role and the signed-in user exactly as the API does, so row-level security, masking views and functions are all exercised. The edge function handlers run in the same tests against the same database.
- **9 unit tests** for the function code: signatures, replay, missing secrets, the salary-file builder equal to the app's, and the shared crypto file identical to the package.
- **3 browser tests** of the live-mode build with the network mocked (`npm run suite:e2e:live`): sign-in by code, restore on reload, no-profile refusal, and the public storefront loading without sign-in.

## Not verified, and needs your project
- Nothing was run against a real Supabase project, real Supabase Auth email delivery, PostgREST itself, or Deno. The stand-in mimics PostgREST closely but is not it; the first run on a real project should be the integration tests pointed at a staging project.
- The edge functions have never been deployed; the Deno wiring (`_shared/serve.ts`, the `index.ts` files) is small and untested.
- No real payment provider: only the demo provider exists; `PSP_PROVIDER` set to anything else answers "not configured" until a provider is added.
- On a phone the sign-in is not kept between launches (needs a storage package you choose); web only for now.
- No scheduled jobs yet for HR reminders and leave accruals (the functions exist but run for the signed-in person's company); only the shop sweep can be scheduled.
- Searching for duplicates and CSV checking run in the app over the records the person can see, so duplicates the person cannot see are not found.
- The AI score and suggestions run in the app with the demo scoring provider (no personal data leaves) and the result is stored through the database; a real model needs a function and your key.

## Security checklist (adapter additions)
- [x] only the public anon key in the app; the service key and master key only in function secrets (names in `.env.example`)
- [x] every call carries the person's own sign-in, so row-level security applies; the service role is used only by the payment confirmation, key store and sweep
- [x] encrypted fields decrypted only after the database authorised and logged the read
- [x] webhook authenticated by signature and time window, not by a login
- [x] the wrapped-key table and functions cannot be reached by any signed-in or public caller (tested)
- [ ] rate limits on sign-in codes and the public storefront functions (set in your Supabase project)
- [ ] key rotation for `FIELD_MASTER_KEY` (needs a re-wrap procedure; not written)
