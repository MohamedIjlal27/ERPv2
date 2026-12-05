# Architecture: business-suite (foundation, CRM, Commerce, HR)

Date: 2026-12-04. Reads `recon.md` and `features.csv`. This plan covers all three modules; the build in this round is
**foundation + CRM**. Commerce and HR are designed here so the foundation does not have to change later, and each is
gated before it is built.

## 1. Stack (and why)

| layer | choice | why |
|---|---|---|
| App | **Expo SDK 58 + expo-router, one codebase for web and mobile**, TypeScript strict | same conventions as the other apps in this repo; one team, one language; web is the admin and staff app, Expo is field sales, employee self-service and shop-owner orders |
| Storefront (Commerce) | same Expo web app, server-rendered output decided at the Commerce gate | search engines need server-rendered pages; static export is enough for the admin, not for a shop |
| Database | **Postgres on Supabase** | row-level security is the multi-tenant backbone; one database, no microservices |
| Auth | Supabase Auth (email + magic link; phone OTP later) | you create the project and keys |
| Server logic | Postgres functions (rules that must never be bypassed) + a few Edge Functions (inbound email, LLM calls, PSP webhooks) | money, conversion, stage moves and permission checks live next to the data |
| Files | Supabase Storage with size and type limits | documents, product images, attachments |
| Payments | PSP adapter, **fake provider** by default, hosted checkout page only | no card data in our code (Commerce) |
| Email | email adapter with fake provider (send and inbound log) | a real provider needs your account |
| LLM | LLM adapter with fake provider, off per company by default | swappable, explainable, no personal data leaves without a switch |
| Tests | vitest, local Postgres 16 for SQL, Playwright at 390 and 1440 with axe | same as the other apps |
| Hosting | decided at deploy; Vercel or EAS hosting for web, EAS for mobile | deploy stays NOT READY until you supply accounts |

**Data layer pattern.** Screens call one typed `DataApi`. It has an in-browser **fake** implementation (deterministic demo data,
used by Playwright and demos) and a **Supabase** implementation (calls the SQL functions below). The fake and the SQL implement
the same rules; both are tested. In this round the fake and the SQL are built and tested; the Supabase client adapter for
foundation and CRM is written after the SQL stabilises and is unit-tested against a stand-in client, not a live project.

## 2. Repository layout and isolation

```
apps/business-suite/            the app (expo-router): src/app (routes), src/features/<module>, src/data (types, fake, supabase),
                                src/core (pure rules, no React), src/i18n, src/ui (this app's theme and components)
apps/business-suite/replica/    recon, architecture, design, test, diff, brand, launch, deploy docs (one section per module)
apps/business-suite/supabase/   migrations, tests, functions
packages/crypto                 generic: envelope encryption helper (AES-GCM, key per company), constant-time compare
packages/dates                  generic: Asia/Dubai clock, business-day ranges, date parsing
```

Rules: nothing in `apps/business-suite` imports from `apps/web`, `apps/staff`, `apps/diner` or the Halabill packages
(`@app/*`); nothing outside imports from it. The two new packages are named `@kit/*` and contain no product logic. UI theme
primitives are **not** shared: the Halabill theme is brand-specific, so this app keeps its own small component set (see design).
Workspace registration (`apps/*` already matches) and the `suite:dev`, `suite:test`, `suite:e2e` root scripts are added when
the app package exists.

## 3. Multi-tenancy and security model (the load-bearing part)

1. **Company isolation.** Every table has `company_id uuid not null`. RLS policy on every table: `company_id = current_company()`,
   where `current_company()` is a stable SECURITY DEFINER function reading the caller's `user_profile`. A user belongs to one
   company in v1. Tests: a second company's user reads nothing (same style as the other apps' RLS tests).
2. **Object permissions.** `permission_set.grants` is JSON per object: `read, create, edit, delete, view_all, modify_all`. A user's effective
   permissions are the **union** of their assigned sets; a profile flag `is_admin` grants everything. `has_perm(object, action)`
   is used inside every policy.
3. **Record visibility.** Private by default: you see records you own, records owned by anyone below you in the **role
   hierarchy** (a closure table `role_closure(ancestor_id, descendant_id)` keeps the check cheap), and everything if you have `view_all`.
   `can_see(owner_id)` is used in policies. Writes also need `edit` and visibility; `modify_all` overrides.
4. **Field-level security.** Standard "securable" fields (a short list per object, for example lead annual revenue, opportunity amount,
   all HR private fields) are hidden by **views** that null them out unless `fls_can_read(object, field)`; a **trigger** refuses writes to
   fields the caller cannot edit. Apps read the views, never the base tables (base tables have no select policy for the API role
   except through the views' owner). Custom fields live in a `custom jsonb` column; the view filters keys by field permission. Reports and
   exports run as the caller, so they inherit all of this.
5. **Audit log.** Generic trigger `audit_row()` on all business tables writes `before`/`after` to the append-only `audit_log` (no update or delete for any API
   role). Reads of sensitive fields go through `read_sensitive(object, id, fields)` which logs `action = 'read'` before returning data (used by HR).
6. **Sensitive data at rest.** `@kit/crypto` encrypts HR salary, ID and visa numbers in the application layer (envelope: a data key per company, wrapped
   by a key held in Supabase Vault or your KMS; key *names* only in `.env.example`). Database columns hold ciphertext; search uses a keyed hash where needed.
7. **PDPL.** `consent` rows prove who agreed to what and when and can be withdrawn; `deletion_request` drives the subject-request flow: anonymise personal fields,
   keep what the law requires (audit entries, financial records) with the identity removed.
8. **No secrets in clients.** Only the Supabase anon key reaches a client. Service-role and LLM/PSP/email keys exist only in Edge Functions.

## 4. Schema

Money is `bigint` fils with a currency column (default `AED`); times are `timestamptz` in UTC and shown in Asia/Dubai; statuses are checked text
or enums; every foreign key has a decided `on delete` rule and an index. All tables carry `id uuid pk`, `company_id`, `created_at`, `updated_at`, and an `owner_id`
where users own records.

### 4.1 Foundation (built now): migration `20261205000001_foundation.sql`

`company`, `user_profile`, `role` (+ `role_closure`), `permission_set`, `permission_set_assignment`, `field_permission`, `custom_field_def`,
`audit_log`, `consent`, `deletion_request`, `notification`, `import_job`, `app_setting` (per-company switches: AI on, email-logging on, Commerce↔CRM link).
Functions: `current_company()`, `current_profile()`, `has_perm()`, `can_see()`, `fls_can_read()`, `validate_custom()`, `audit_row()`, `log_read()`,
`rebuild_role_closure()`, `request_deletion()`.

### 4.2 CRM (built now): migration `20261205000002_crm.sql`

`lead`, `account`, `contact`, `opportunity`, `opportunity_stage_history`, `stage_def` (company stages with probability and forecast category), `product`, `price_list`,
`price_list_entry`, `opportunity_line`, `quote`, `quote_line`, `activity`, `note`, `email_log`, `report`, `dashboard`, `dashboard_widget`, `forecast_quota`,
`lead_score`, `next_action`, `ai_call_log`, `assignment_rule`.
Hard constraints in the database, not the UI:
- a lead converts **once** (`converted_at` set with the three ids in one function; a second call is refused);
- stage moves go through `move_stage()` with an optimistic `version` check (two managers dragging the same card cannot both win), write history, set probability and forecast category from `stage_def`, and require a lost reason when closing lost;
- quote totals are computed **in the database** (`quote_recalc()`): line = qty × unit price − discount, VAT 5% on the net, rounded half-even to the fil, grand total = net + VAT; an accepted quote locks its lines;
- one primary contact per account role rule is checked in the function, not by a unique index (a contact may be primary at several accounts).

### 4.3 Commerce (designed now, built at its gate): migration `…003_commerce.sql`

`product_master` (EN/AR text), `variant` (sku unique per company, attribute values jsonb), `category` (tree) + `product_category`, `price_book` + `price`,
`inventory_location`, `stock_level` (on_hand, reserved, `check (reserved <= on_hand)` enforced with a deferrable constraint), `stock_movement`, `customer` + `address`,
`basket` + `basket_line`, `shop_order` + `order_line`, `shipment`, `shipping_zone` + `shipping_method` + `shipping_rate` (by emirate), `promotion` + `promotion_rule`, `coupon` +
`coupon_redemption` (unique per customer limit), `payment_attempt` (idempotency key), `crm_link` (optional, off by default).
Hard constraints: no overselling (reserve with a row lock; release on timeout job), idempotent order creation per payment attempt, promotion application order fixed
(fixed price, free, amount off, percent off) with a documented rounding rule.

### 4.4 HR (designed now, built at its gate): migration `…004_hr.sql`

`employee`, `employee_private` (ciphertext columns), `employee_visa`, `contract`, `compensation` (ciphertext, read-logged), `department`, `job_position`, `work_schedule`, `public_holiday`,
`leave_type`, `leave_allocation`, `leave_request`, `leave_ledger` (balances are a sum over the ledger, never a stored number that can drift), `attendance`, `job_opening`, `candidate`, `application`,
`recruitment_stage`, `interview`, `expense_category`, `expense_claim` + `expense_line`, `document` + `document_type`, `pay_sheet` + `pay_sheet_line`, `wps_export`.
Hard constraints: leave cannot exceed balance (checked against the ledger in the approving function); overlapping approved leave for one employee is refused (exclusion constraint on a date range);
one open attendance per employee; every sensitive read goes through `read_sensitive()`.

## 5. API surface (CRM and foundation in detail; others at their gates)

All callable by signed-in users through Supabase; **who** is enforced inside the function by `has_perm`/`can_see`. "RPC" = Postgres function exposed through PostgREST.

| call | what it does | who | input → output | flow |
|---|---|---|---|---|
| table reads on `*_v` views | list and detail with field masking | by object `read` + visibility | filters → rows | CRM-S02…S09 |
| `lead_create`, `lead_update` (RPC) | validates custom fields, applies assignment rules | `lead.create/edit` | fields → lead | CRM-F01 |
| `lead_convert(lead, opts)` (RPC) | creates account/contact/opportunity, copies activity and notes, marks converted, refuses duplicates unless chosen | `lead.edit` + `account.create` + `opportunity.create` | options → ids | CRM-F02 |
| `find_duplicates(object, fields)` (RPC) | email/phone/name/domain match | read | fields → matches | CRM-F02 |
| `move_stage(opp, to_stage, version, lost_reason?)` (RPC) | pipeline drag | `opportunity.edit` + visibility | → opportunity (new version) or `STALE_VERSION` | CRM-F03 |
| `quote_create/update/recalc/accept` (RPC) | totals in DB; accept syncs to opportunity | `quote.*` | → quote | CRM-F04 |
| `activity_log`, `note_add` (RPC) | with offline idempotency key | `activity.create` | → id | CRM-F05 |
| `email_log_ingest` (Edge Function ← provider webhook) | match sender to contact, store, respect consent | service | email → log row | CRM-F06 |
| `forecast(period, owner?)` (RPC) | roll-up through hierarchy, quotas | `forecast.read` | → rows | CRM-F07 |
| `run_report(def)` (RPC, SECURITY INVOKER) | whitelist-built SQL under the caller's RLS | `report.run` | JSON def → rows | CRM-F08 |
| `import_validate`, `import_commit` (RPC) | dry run, then commit with a row-level error file | `<object>.create` | rows → report | CRM-F09, FND-S08 |
| `custom_field_save` (RPC) | add or change a field | admin | def → def | CRM-F10 |
| `score_lead`, `suggest_next_actions` (Edge Function → LLM adapter) | explainable score and suggestions, logged | `lead.read` + `ai_enabled` | record → score, reasons, actions | CRM-F11 |
| `request_deletion(subject)`, `export_subject(subject)` (RPC) | PDPL | admin / DPO role | → status | CRM-F12, FND-F03 |
| `audit_search(filters)` (RPC) | log viewer | admin | → rows | FND-F04 |

Webhooks in: email provider (inbound), PSP (Commerce). Jobs: reminder sweep (tasks due, document expiry later), stale-stock release (Commerce), retention sweep (HR/PDPL),
nightly forecast snapshot. All idempotent and logged.

## 6. The parts that bite

- **Time zones.** Dubai is UTC+4 with no daylight saving, but users travel and mobile devices differ: store UTC, show Asia/Dubai, and pass dates, not timestamps, for "close date" and "due date".
- **Concurrency.** Pipeline drags and quote edits use a `version` column; conflicts return `STALE_VERSION` and the UI reloads the card. Stock reservations use row locks.
- **Idempotency.** Imports, offline queue replays, inbound emails (message id) and PSP webhooks must be safe to run twice.
- **RLS performance.** The role closure table and indexes on `(company_id, owner_id)` keep visibility checks cheap; verify with `explain` on 100k rows before launch.
- **Field security leaks.** Reports, exports, search and the audit viewer are the usual leaks. Rule: they run as the caller on the masked views; tests assert a hidden field never appears in any of them.
- **Custom fields.** Typed validation in `validate_custom()`; changing a field's type after data exists is refused unless a conversion is chosen.
- **Search.** Postgres full text and trigram for names, emails and phones; Arabic search needs a normalisation pass (alef variants, diacritics), added at the Commerce gate for products.
- **Offline (mobile).** Notes, tasks and calls queue on the device with idempotency keys and replay in order; conflicting edits go to a review list, as in the other apps' register.
- **Email deliverability and inbound parsing** depend on your provider and domain; fake provider until then.
- **PDPL.** Deletion cannot break the audit trail or financial records: anonymise, do not delete, where the law requires retention. Marketing needs provable consent per person.
- **AI.** Scores are suggestions with reasons, never decisions; no personal data is sent to a real provider unless the company turns AI on; every call is logged without storing message bodies.
- **Money.** Fils in `bigint`, half-even rounding, VAT 5% rule written once (a SQL function and an identical TypeScript function with the same tests).

## 7. Build order

1. **Vertical slice (this round, milestone M0).** Company with demo users, sign in, create a lead, convert it, drag the opportunity across the pipeline. Proves RLS, permissions, audit and custom fields end to end. Screens FND-S01/S02, CRM-S02/S03/S04/S10/S11.
2. **Foundation must-haves (M1).** Users, roles, permission sets, field permissions, custom fields manager, audit viewer, import wizard, privacy centre, notifications. FND-S03…S10.
3. **CRM must-haves (M2).** Accounts, contacts, opportunities, products and price lists, quotes with PDF, activities, notes, email logging, reports, dashboards, forecast, CSV import/export, mobile field-sales. CRM-S05…S26.
4. **CRM should-haves and the advanced feature (M3).** Duplicate merge, assignment rules, quote bilingual PDF polish, lead scoring and next-best-action behind the LLM adapter, WhatsApp link-outs.
5. **Gate** → HR (M4, own milestones) → **gate** → Commerce (M5).
6. **Entrepreneur fixes** after the research step runs on all three products.

Milestones list tables, routes and screens per module in `features.csv`; `parity.md` (replica-diff) scores each module separately.

## 8. Decisions you may want to change

| decision | default | alternative |
|---|---|---|
| One company per user in v1 | yes | multi-company switcher (agency model) |
| Commerce storefront in the same Expo web app | yes, with server output chosen at its gate | separate Next.js storefront |
| Field security via views and triggers | yes | an API layer in Edge Functions (more control, more code) |
| Supabase adapter written after the SQL stabilises | yes | write it first and test only against a live project (rejected: needs your account) |

## 9. Summary

- Stack in one line: Expo + expo-router (web and mobile), Supabase Postgres with RLS and Postgres functions, fake adapters for email, LLM and payments.
- Tables: 11 foundation + 23 CRM now; about 25 Commerce and 27 HR designed. Routes: 17 RPC or function groups for foundation and CRM.
- Riskiest parts: field-level security that reports and exports cannot bypass; the reports and forecast engine; sensitive-HR-data handling when HR is built.
- Next: `/replica-design`.
