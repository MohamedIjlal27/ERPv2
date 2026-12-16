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


# The Node server on PostgreSQL (round 6, 5 Dec 2026)

You asked for a complete Node back end on a local PostgreSQL instead of Supabase. It is in `server/` and the app uses it with `EXPO_PUBLIC_DATA=server`. The Supabase adapter stays as an alternative; both share the same migrations and the same CRM, HR and shop code.

## What it is
- `server/src`: plain Node 24 (type stripping, no build step), one dependency (`pg`). Modules: config, JWT (HS256), database access (one transaction per request as the `authenticated`, `anon` or `service_role` database role with the person's id in the claim, so row-level security decides, as PostgREST does), a query builder (parameterised, identifier-checked, row-capped), sign-in by emailed code (hashed at rest, 10 minutes, 5 tries, one a minute, sessions that can be revoked), mailer (outbox table plus console or webhook adapter), the server functions (same shared handlers as the edge functions), a job scheduler (stock sweep, visa and ID reminders, attendance auto-close, purge; one run at a time via database locks; every run recorded), migrations runner, and an HTTP layer with rate limits, body limit, security headers, optional CORS allow list and static serving of the exported app.
- `server/sql/000_platform.sql`: roles, `auth` schema and the server's tables, for plain PostgreSQL.
- Commands (repository root): `npm run suite:server:db` (start a local PostgreSQL), `npm run suite:server` (migrate and start), inside the app folder `npm run server:demo` (demo company), `npm run server:company -- "Company" "Admin" admin@example.com`, `npm run export:server` (build the app for this server).

## How it was verified
- The 40 adapter tests run unchanged through the real server over HTTP (`npm run suite:integration:http`), plus 7 server tests: sign-in rules, token revocation, deactivated people, anonymous and staff limits, injection attempts, signed payment callbacks, body limit, headers, static serving, jobs.
- 7 unit tests (tokens, query builder, settings).
- A browser run: the exported app signed in with an emailed code against the server and a local PostgreSQL, no console errors.

## Not done or not verified
- Not run behind a real TLS proxy, with a real email relay, or under load. `MAIL_MODE=console` prints codes and is refused in production.
- Files (attachments, photos, receipts) are not stored yet; no real payment provider; the server is a single process (jobs are safe for several, sessions are in the database, the rate limiter is in memory per process).

## File attachments (migration 007)
Files on records: `attachment` table closed to direct access, with `attachment_add/list/get/remove` functions that check the parent record's own visibility and the caller's edit right (CRM objects, HR documents and shop products are supported in the database). The Node server stores bytes under `FILES_DIR` with a random key, checks the real content type (PDF, PNG, JPEG, WebP, text, CSV, Word, Excel only; programs, pages and SVG refused), limits to 10 MB and 50 files per record, serves downloads as attachments with `nosniff` and a sandbox policy. Screens: a Files panel on CRM records. Tests: 17 database checks, 4 server tests, 2 unit groups, a demo-store test and a browser spec. Not done: virus scanning, HR document and product image screens, object storage for several servers.

## Emails and automation rules (migration 008)
- **Email outbox:** `email_event` is written inside the same transaction as the change that causes it (order paid, shipped, delivered, cancelled, refunded, partly refunded; automation emails). The server job `email-dispatch` (every 30 seconds, safe with several servers) renders English and Arabic plain-text messages and sends them through `MAIL_MODE=webhook`, retrying with a growing wait and giving up after 5 tries. Customers erased for privacy get nothing. Administrators see status, address and error, never the text, on `/admin/email`.
- **Automation rules:** administrators define a trigger (lead created, deal created, deal changes stage), up to 10 conditions and one action: create a task, set a safe field (lead status, rating, source; deal next step, type) or send an email. Rules run inside the database in the same transaction as the record change, never start each other, and a failing rule is logged without blocking the save. Screen: `/admin/automation` with the run log.
- **Tests:** 30 database checks, 8 server tests (text, dispatch, retry, tracking in the shipping email), a demo-layer test, a browser spec at both widths.
- **Not done:** time-based rules (overdue, inactivity), multi-step flows, marketing email, unsubscribe handling, delivery receipts from the provider, SMS.

## Price books and customer accounts (migration 009)
- **Price books:** `shop_price_book` with a price per variant (`shop_price_book_entry`), dates and an on/off switch. Staff who edit the catalogue manage them (`price_book_save`, `price_book_delete`); staff who edit customers assign one (`customer_set_book`). The price a signed-in customer sees (catalogue, quote) and pays (checkout) comes from `customer_unit_price`, used by `shop_price`. Migration 004 was edited in place for this (three small changes); nothing has been deployed. **From the first real deployment on, migrations 001 to 009 are frozen: every change is a new file.**
- **Customer accounts:** shoppers are not staff. They sign in by an emailed code for one shop (`/auth/customer/otp` and `/verify`; the code is bound to the shop and the address, so a customer code is never a staff code). The server then calls `customer_account_login`, which creates the customer on first visit (guest orders with the same email become theirs) and gives the account a sign-in id. A customer's token reaches only the `customer_*` functions: profile, orders and lines, up to 10 addresses, erase my account. Every staff rule starts from a staff profile, so customers get nothing there; this is tested through the real server.
- **Checkout while signed in** uses the account's customer, price and phone whatever email is typed; order emails go to the account's address.
- **Not done:** wish lists, saved cards (never stored), social sign-in, changing the account's email address, carts saved on the server (the cart stays in the browser), account emails other than the sign-in code and order updates.

## Reports and dashboards (migration 010)
- **Business overview** (`/overview`) and **people reports** (`/hr/reports`) are computed in the app from the records the signed-in person may already see, through the existing data layers, so every permission rule applies without new database code. Each overview section is hidden when the person has no access to that module. Limit: the server returns at most 10,000 rows per list, which is plenty for an SME; for larger companies move the sums into database functions.
- **CSV export** for CRM report results and every people report (money in AED; cells starting with `=`, `+`, `-` or `@` are neutralised).
- **Emailed digests:** `report_subscription` (own rows only; weekly or monthly; at most 20), functions `report_subscribe` and `report_unsubscribe`. The server job `report-digests` runs hourly but only sends between 06:00 and 10:00 Dubai time. It runs each report AS the subscriber through `run_report`, so field security and record visibility apply, writes a plain-text summary to the email outbox for that person only, and marks the day. Weekly means 7 days after the last send, monthly 28.
- **Tests:** 12 database checks, 1 server test (the digest flow end to end), unit tests for the people report maths (8), the overview numbers (3), the digest text (2) and demo subscriptions (1), and 10 browser runs at both widths with axe.
- **Not done:** charts or attachments in the email, per-user schedules or send times, dashboard layouts with drag and drop, targets and goals, comparison of any two periods beyond the shop's 30 against 30 days.

## Payslips (migration 011)
- **Data:** a payslip is the person's line of a pay sheet (no new money table): basic + allowances - deductions = net, the same net the WPS file uses; unpaid days are shown for information. Functions: `my_payslips` (own, final sheets only, no amounts so nothing to log), `payslips_of_sheet` (payroll staff, names only), `payslip_read` (own once final, or payroll any status; anyone else gets NOT_FOUND so the existence of a colleague's payslip is not revealed; every successful read is logged with `log_read`). Managers and HR admins without the payroll right see nothing.
- **Notice:** a trigger on the pay sheet going from draft to final adds an in-app notification for each person and, where there is an address (work email, else sign-in email), an email that names the month and where to look. It contains no amount (tested). Erased people and leavers get none.
- **Screen:** `/hr/payslips` (own list; payroll gets a Pay sheets tab), print or save as PDF in English, Arabic or both from the browser.
- **Tests:** 17 database checks, 2 server tests (the full flow through the Node server and the notice text), 1 demo test, a browser spec at both widths with axe.
- **Not done / needs your accountant:** the wording as a wage statement under UAE rules, itemised deductions, overtime and end-of-service lines (the pay sheet has one deductions number), a signed or sealed PDF made on the server, year-to-date totals, bank transfer details on the slip.

## Service desk (migration 012)

- Tables `ticket`, `ticket_comment`, `desk_setting` (reply-by hours per priority, ticket number counter). RLS on, no direct grants; reads go through `ticket_v` and `ticket_comment_v`, writes through `ticket_save`, `ticket_comment_add`, `desk_settings_save`.
- Permission object `ticket`: read, create, edit, view_all. A ticket with an owner follows the same hierarchy rule as other records (owner, people above, view_all); a ticket with no owner is the shared queue everyone with read can see. Default sets "Support agent" and "Support lead" are created for every company by `bootstrap_desk`.
- Reply-by time comes from the priority at creation and moves (counted from creation) when the priority changes. It uses calendar hours, not business hours.
- The first public reply stamps `first_response_at`; internal notes do not. Resolving stamps `resolved_at`, reopening clears it; a closed ticket takes no replies.
- Assigning a ticket to someone else adds an in-app notice (`ticket_assigned`). Ticket changes are in the audit log.
- Not built: customer help portal, inbound email to tickets, emailed replies, business-hours clock, breach emails, attachments on tickets (the generic attachment table does not know tickets yet).

## Files on HR documents, receipts and products (migration 013)

- The existing attachment system now serves `hr_document` and `shop_product` screens (the database rules were already there) and a new `hr_expense` type for receipts.
- Receipts: visible to whoever can see the claim (claimant, their manager, HR, admin). Only the claimant, HR or an administrator can add one (`attachment_expense_guard` trigger). Restricted HR documents keep their rule: HR and the person only.
- Not built: showing product files on the storefront (the public shop cannot read staff files), virus scanning, receipt text recognition.

## HR completion (migration 014, 016)

- Expiry reminders: the sweep (every 6 hours in the Node server) also queues one email per person told, with the person's name, the document type and the date, never a number (`expiry_reminder` outbox kind).
- Attendance: check-in can store a location (`lat`, `lng`) only when the company switches `geo_logging` on, and only when the person's device allows it; `attendance_kiosk(number)` lets a person with the employee edit right check someone in or out by employee number (source `kiosk`; a person cannot claim to be the kiosk).
- Allowances: `employee_private.allowances_enc`, encrypted by the same function as the salary, restricted and read-logged; the pay sheet screen pre-fills basic pay and allowances from them.

## Shop completion (migration 015)

- Low stock: `shop_low_stock_notify` tells administrators and anyone who can edit inventory or the catalogue, once a day each, in the app and by one email listing the items (job `low-stock`, every 3 hours; items with level 0 are not tracked).
- Delivery: `shipping_zone` gains weight tiers (first tier that covers the basket weight; heavier pays the last tier; items with no weight use the flat rate), an express extra charge (next working day), and cash on delivery (fee, order limit). `shop_variant.weight_g` feeds the tiers.
- Cash on delivery: the order is confirmed at once (status `paid` in the flow, payment `cod_pending`), the stock is sold at once, no payment attempt exists; marking it delivered records the cash as collected (payment `paid`, `paid_at`); cancelling before shipping returns the stock and leaves the payment `unpaid`. Reports count revenue from the collection date. The customer gets an "order received" email (`order_confirmed`).
- Promotions: `stackable`, and buy-X-get-Y (`bogo` with `buy_qty`, `get_qty`, `variant_id`). Up to 3 codes together, applied in alphabetical order so the result never depends on the order typed; every code must allow stacking. The TypeScript price function and `shop_price` give the same numbers (tests share them).
- Saved carts: `shop_cart` per signed-in shopper (`customer_cart_get/save`); merged with the browser cart on sign-in (larger quantity wins); erased with the shopper.
- Product photos: the first PNG, JPEG or WebP attached to an active product is public at `/shop-image/<shop>/<product>` (Node server; nothing else of the file store is reachable without sign-in).
- Lead assignment rules: `assignment_rule_save/delete/move` (administrators only; owners must be active people of the company).
- Views written as `select x.*` keep the columns they had when created: `shop_order_v`, `promotion_v`, `shipping_zone_v`, `attendance_v` are re-created when a table gains columns.

## Not built, and why

- Sales, reservations and production per warehouse (several warehouses exist since migration 023, but sales and production draw from the main one).
- Server-rendered storefront: only the read-only list, product page and sitemap (`/s/<shop>`); cart and checkout are the browser app, and the SSR pages are English with the Arabic name beside it.
- Record sharing rules and teams, configurable page layouts.
- Real mail relay, inbound email logging, a real payment provider, carrier APIs, Expo native builds on a device: these need your accounts or devices.
- Database full-text search (the catalogue is searched in the app, with typo tolerance).

## Purchasing, accounting and manufacturing (migrations 017 to 019)

- **Purchasing** (`purchasing`: read, create, edit, receive, pay): suppliers, purchase orders (PO-year-number, lines replaced as a whole while a draft, 5% input VAT), goods receiving (adds stock, writes stock moves, sets the variant cost to the last price), supplier payments (only up to what has been received). Ordering, receiving and paying are separate rights; default sets Buyer, Stores, Purchasing manager.
- **Accounting** (`accounting`: read, post, admin): double-entry ledger. `ledger_post` is the one door in; entries are immutable (an update or delete raises `LEDGER_IMMUTABLE`, even for the owner role), must balance (checked again at commit), and cannot fall in a locked period. Automatic postings: a paid order (cash on delivery to cash, else bank; sales, output VAT, cost of sales where the cost is known), refunds (sales returns, output VAT, bank), goods received (inventory, input VAT, payable), supplier payments (payable, bank or cash). Each posting has a source key so it can never post twice. Reports: trial balance, profit and loss, balance sheet, general ledger, VAT summary. Default sets Accountant, Accounts viewer.
- **Manufacturing** (`manufacturing`: read, create, edit, complete): one active recipe per finished item; a production order (MO-year-number) is planned, released and confirmed by the floor; confirming takes components out (never below what is reserved), brings finished goods in, and sets the finished item's cost to the components' cost per unit. Components out and goods in net to nothing in the ledger, so nothing is posted.
- Limits: orders paid before accounting existed are not posted (opening balances are a manual entry); refunds that put stock back do not reverse the cost of sales; no multi-currency, no accruals or depreciation, no bank reconciliation, no supplier invoices matched to receipts; the permission editor in Admin lists CRM objects only (the other modules' sets are assigned to people, not edited there).

## Projects, marketing and the help portal (migrations 020 to 022)

- **Projects** (`project`: read, log, create, edit, view_all): projects (PRJ-nnnn), tasks, time entries. A person records only their own time (1 minute to a day, not in the future, not on a done or cancelled project); a colleague's entry does not exist for them (not found, not forbidden). The hourly rate (and so the billable value) is hidden from anyone who cannot edit projects. Default sets Project member, Project manager.
- **Marketing** (`campaign`: read, create, edit, send): a campaign is a draft until it is sent once. `marketing_recipients` picks people with an email, not erased, not opted out, with active marketing consent, one per address; sending writes one `campaign_send` row (with a private 32-character token) and one outbox email each. `marketing_unsubscribe(token)` needs no sign-in, withdraws the consent, marks the contact or lead opted out, and is safe to call twice. Every email ends with why it was sent and the unsubscribe link (checked token only).
- **Help portal**: `desk_setting.portal_enabled` and `portal_slug` (an administrator sets them; off by default). Public functions `portal_ticket_create`, `portal_ticket_status`, `portal_ticket_reply` need only the handle and, for an existing request, its private token (a malformed or wrong token is simply not found). Limits in the database: 5 requests per email a day, 200 an hour per company, 20 replies a day per request. A public staff reply emails the customer their link; internal notes are never emailed. A request is linked to the CRM contact with that email when exactly one exists.
- Limits: campaigns are plain text with no open or click tracking and no scheduling or A/B tests; the unsubscribe page and the help page are not themed per company; the help portal has no attachments from customers; time has no approval step and no invoice is produced.

## Warehouses (migration 023)

- `warehouse` (one main per company, created by `bootstrap_warehouse`), `stock_location` (only stock in extra warehouses; the main warehouse is `inventory.on_hand` minus the others), `stock_transfer` + `stock_transfer_line` (numbered `TR-year-sequence`, immutable, audited).
- Functions: `warehouse_stock`, `warehouse_save`, `stock_transfer_create` (locks the inventory row, refuses `INSUFFICIENT_STOCK`, same warehouse, duplicate lines). Right: `shop_inventory` edit to change, read/edit or catalogue read to see (`can_see_stock()`).
- Trigger `inventory_guard_locations` refuses an `on_hand` below what other warehouses hold (`STOCK_IN_OTHER_WAREHOUSE`), so no existing flow could oversell stock that sits elsewhere.

## Payroll postings, fixed assets, bank reconciliation (migrations 024 to 026)

- Triggers book a final pay sheet (Dr salaries, Cr salaries payable and deductions payable) and the WPS export (Dr salaries payable, Cr bank). Fixed assets: register, monthly `asset_depreciate` (key `depr:YYYY-MM`), `asset_dispose`. Bank: `bank_import` (deduped by hash), `bank_match`, `bank_auto_match`, `bank_book`, `bank_reconciliation`. New system accounts are created by bootstrap functions that choose the next free code. `journal_entry.source` check extended each time.

## Customer invoices, subscriptions, knowledge base, e-signature (migrations 027 to 030)

- Invoices: `invoice`, `invoice_line`, `invoice_payment`, counter `INV-year-sequence`; `invoice_issue` books receivable/sales/output VAT and needs the company TRN; `invoice_pay` books bank or cash against receivable; `invoice_void` reverses. Rights: object `invoice` (read, create, edit, issue, pay); sets Billing, Billing viewer; Accountant extended.
- Subscriptions: `subscription_run(asof)` makes one invoice per due period (max 12 catch-up) inside the caller's rights; run by a button, no scheduler yet (a cron calling it per company is the upgrade).
- Knowledge base: `kb_article` (EN/AR, staff or public, draft or published), `portal_articles(slug)` for the public help page.
- E-signature: `esign_request` with a 128-bit-ish random token, text snapshot and SHA-256, anonymous `esign_view`/`esign_sign`/`esign_decline`. Simple electronic signature only; legal effect needs a lawyer.

## Migrations 031-034

031 credit notes and overdue reminders; 032 full-text search (`search_all`); 033 teams (`team`, `team_member`, team rule in `can_see`); 034 page layouts (`page_layout`, `page_layout_save/delete`). Node server adds `/s/<shop>`, `/s/<shop>/p/<id>` and `/s/<shop>/sitemap.xml` (server-rendered, anon, rate-limited, uses `SITE_URL` for absolute links).

# Supabase removed (13 Dec 2026)

The project now has one back end: the Node server in `server/` over PostgreSQL 16+. The Supabase client, its `supabase` data mode, the Deno edge functions and the live-mode browser test that mocked Supabase were deleted. The migrations and database tests moved from `supabase/` to `db/`, the adapter from `src/data/supabase` to `src/data/api`, and the shared server logic (field encryption, salary file, payments) from `supabase/functions/_shared` to `server/src/shared`. `EXPO_PUBLIC_DATA` is now `fake` (demo, default) or `server`. Older sections below describe how the project was built at the time and mention Supabase as history.

## Back-end completion (13 Dec 2026, migration 054 and server adapters)
- Database: saved views (personal or shared), forecast overrides with history, CRM email send (queued) and inbound logging, shopper wishlist and recently viewed, product reviews with moderation and a public average, abandoned-cart reminders, per-warehouse reorder levels and pick lists, push tokens and paid-order alerts, SMS live mode. Tests: `db/tests/99m_backend_completion.sql`.
- Server: adapters in `server/src/providers.ts` (SMS, push through Expo, OCR; each a stand-in or a JSON relay), real signed webhook delivery (`webhooks.ts`, private addresses refused), a small PDF writer (`pdf.ts`), functions `email-inbound`, `card-scan`, `quote-pdf`; jobs `sms-dispatch`, `push-dispatch`, `abandoned-carts`.
- App data layer: `extras` (types in `extrasTypes.ts`, SQL adapter, in-browser stand-in). Screens for most of these are not built yet.
- Not done and needing your accounts: a real payment provider adapter (the hosted-page interface and the signed webhook exist; the provider-specific call does not), calendar and accounting connections, WhatsApp sending, Slack posting.
- Migration 055 and `dispatchIntegrations`: Slack, accounting and ad-platform events queue only for connections an administrator switched to live, and are posted to your relay (SLACK_WEBHOOK_URL, ACCOUNTING_WEBHOOK_URL, ADS_WEBHOOK_URL). `PSP_PROVIDER=relay` opens your payment provider's hosted page through a gateway you run (PSP_API_URL); its result returns signed to the payment webhook.
- Still your accounts, not code: the actual provider behind each relay, WhatsApp sending, calendar sync.

## Help desk by email, files on tickets, request tracing (migration 057)

- **Email to tickets**: `email_inbound` (called by the `email-inbound` function with the provider's secret) now routes mail sent to `help+<company id>@your-domain` into a new ticket (category Email, requester from the From line, acknowledgement queued). A subject carrying `[Ticket #n]` from the person who opened ticket n becomes their reply (reopens a resolved or pending ticket, tells the owner). A different sender is not added to the ticket and is logged like any other mail. The same message id is never processed twice; five new tickets a day per sender, then the mail is ignored.
- Ticket acknowledgement and reply emails now carry `[Ticket #n]` in the subject so replies thread.
- **Files on tickets**: `attachment` accepts parent type `ticket`; visibility follows `ticket_v`, writing follows the `ticket` edit right. Shown in the ticket dialog.
- **Tracing and metrics**: every response carries `x-request-id` (an incoming safe id is kept); requests over one second and all 5xx are logged at warn with the id. `/metrics` (Bearer or `x-cron-secret` = `CRON_SECRET`) gives request counts by class, total time, slow count, uptime and the last run of each job.
- Not built: customers attaching files by email, reading the original quoted text out of replies (the whole body is kept).

## Public API v1 (migration 058)

- Key scopes: `read_leads`, `read_contacts`, `write_leads`, `read_products`, `read_orders`. One door (`api_key_use`) checks the key and scope and limits each key to 120 calls a minute (`RATE_LIMITED`, HTTP 429); the Node server also limits each address to 600 `/v1` calls a minute.
- REST: `GET /v1/leads|contacts|products|orders`, `POST /v1/leads` (creates a lead with source `api`; same unconverted email returns the existing id with `duplicate: true`), `GET /v1/openapi.json`. Send `Authorization: Bearer <key>`. The MCP endpoint lists the same read tools.
- Orders carry no customer details. Keys are made by administrators in Automation; the plain key is shown once.
- Not built: write access beyond leads, per-key IP allow lists, key expiry dates, webhooks signed per key.

## System self-check (migration 059)

- `system_check()` (administrators): ledger entries that do not balance, emails stuck or failed, failed webhooks, stuck or failed integration events, extra warehouses holding more than the company owns, paid orders whose stock was released. Shown in Platform > Integrations ("System checks"), and run every 6 hours by the `system-check` job: a failing check fails the job, which `/metrics` shows as `job_last_ok{job="system-check"} 0` and the log names.
- Design note: sales and production draw from the main warehouse on purpose. Stock held in another warehouse cannot be sold until it is moved back (the database refuses it), so no sale can promise stock that is somewhere else.

## API key expiry (migration 060)

- `api_key.expires_at` (optional) is checked on every call; `api_key_set_expiry(id, at)` sets it (administrators, a future date). All five key endpoints now go through `api_key_use`, so expiry, the 120-a-minute limit and the module switch (CRM closed closes lead/contact keys; Shop closed closes product/order keys) apply to every one.
- Not built: a screen for setting the date (the function and the list column exist), IP allow lists.

## Emailed tickets: files and quoted text; key address lists (migrations 061, 062)

- **Files by email**: `email-inbound` accepts `attachments: [{ name, type, base64 }]` for ticket mail (at most 5, each up to 4 MB). Each file is checked like an upload (allowed type, real content matches the declared type); a bad file is skipped, never the message. The result is `{ result, files }`. The route reads up to 12 MB when the `x-inbound-secret` header is present (the secret itself is checked by the function; the Vercel request limit of 4.5 MB still applies there).
- **Quoted history is cut** from emailed ticket replies (`On … wrote:`, `-----Original Message-----`, `From:/Sent:` blocks, trailing `>` lines, English and Arabic); a message that is only a quote is kept whole. CRM mail logging keeps the full body.
- **Key limits**: `api_key.allowed_ips` (up to 20 addresses or ranges, `api_key_set_ips`) and `expires_at` are set per key in Automation > API keys. The server passes the caller's address (`request.client_ip`) to the database for `/v1` and the assistant endpoint; a restricted key called without a known address (for example straight through `/rpc`) is refused.
- Not built: customers' files on the help portal page itself; per-address limits on the *sending* side.

## Ticket breach notices (migration 063)

- `desk_breach_sweep()` (service role, job `ticket-breach` every 15 minutes): an open or pending ticket past its reply-by time notifies its owner, or every active administrator if it has none: one in-app notification (`ticket_breach`) and one bilingual email. Once per breach; changing the reply-by time (priority change) makes it eligible again. Closed modules are skipped.
- Notices show in the bell in the app header (it appears when the person has any), next to the HR notices; the email is sent as well.

## Selling from a chosen warehouse (migration 064)

- `shop_setting.sell_warehouse_id` (null = the main warehouse). Administrators and inventory editors pick it on the Warehouses screen ("Online sales draw from"); `shop_set_sell_warehouse` / `shop_sell_warehouse` are the functions.
- What a shopper can buy is `variant_sellable()`: the selling warehouse's stock minus what open orders have reserved. For the main warehouse that is the company total minus what the other warehouses hold, as before. Every place that counted on-hand minus reserved (catalog, checkout, low-stock lists, reports) was rewritten to use it.
- A sale (cash on delivery now, paid online later) takes its units out of the selling warehouse; the company total in `inventory.on_hand` drops by the same amount. A sale can never take from a third warehouse.
- Moving stock out of the selling warehouse, or switching the selling warehouse, is refused (`BELOW_RESERVED`) while open orders hold more than would be left.
- Production still takes its components from the main warehouse only; the pick list names the selling warehouse.
- The `83_warehouses` rule still holds: the company total can never drop below what other warehouses hold.

## Customer files on the help page (migration 065)

- `PUT /portal/ticket-file?slug&number&token&name` (public, no sign-in; body is the file, `content-type` its type). The private link is the credential: `portal_ticket_file_target` checks it, refuses closed requests and allows 10 customer files a day per request; the route adds 20 uploads an hour per address. The server checks type and size (same list and 4 MB cap as emailed files), stores the bytes and records the file on the ticket (`inbound_attachment_add`).
- The status page lists the names of files the customer (or their emails) added, never staff files (`portal_ticket_status.files`). Staff see all of them in the ticket's Files card.
- Needs file storage on the server (`FILES_*` settings); without it the route answers `FILES_NOT_CONFIGURED`. On Vercel the 4.5 MB request limit applies.

## Arabic in the quote PDF

- `server/src/pdf-ar.ts` writes PDFs that mix English and Arabic with no dependencies: Arabic words are shaped (initial, medial, final, isolated forms and the lam-alef ligature), put in right-to-left order (numbers inside keep their order) and drawn with the embedded Noto Naskh Arabic regular and bold (SIL Open Font License, `server/assets/fonts/OFL.txt`); English uses built-in Helvetica. The font is embedded only when a line has Arabic.
- `quote-pdf` now prints bilingual labels ("Total / الإجمالي") and shows Arabic company names, line descriptions and notes correctly. If the font files are missing it falls back to the English-only writer.
- Vercel: `vercel.json` includes `server/assets/fonts/*` with the function; Docker copies the whole `server` folder.
- Limits: vowel marks are dropped; Persian-only letters (pe, che, gaf) print unjoined; lines are not wrapped (long text is cut at 110 characters); text is not selectable/searchable (no ToUnicode map).
