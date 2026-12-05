# Build log

## Round 1: foundation and CRM (5 Dec 2026)
1. Recon, with vendor terms check (public sources only). Gate passed ("continue, your order").
2. Architecture: stack, security model, schema.
3. Design system: tokens generated in-app, 62 contrast pairs, zero AA failures.
4. Shared packages: `@kit/crypto`, `@kit/dates` (generic only).
5. Database and tests (189 checks).
6. Core rules in TypeScript (48 tests) and a fake data layer behind one `DataApi` (35 tests).
7. UI: primitives, shell, 6 record types with list and detail, pipeline, quotes, home, today, forecast, reports, dashboards, import and export, users and roles, permission sets, custom fields, audit log, privacy centre, settings.
8. E2E and axe at 390 and 1440 (61 pass, 1 skipped); 10 bugs found and fixed (see `bugs.md`).
9. Parity: foundation 73.8%, CRM 85.7%.

Isolation: nothing imports from other apps, nothing imports this app, existing apps unchanged. Root changes: `package.json` workspace scripts (`suite:*`) and lockfile entries.

## Next (after round 1)
HR build (gate: ask before starting), then Commerce (gate), then brand, launch, deploy preflight.


## Round 2: HR (5 Dec 2026), after the user said "Yes, build HR"
1. Migration 003 (21 tables) and 122 database checks.
2. Core HR rules in TypeScript (27 tests) including the draft WPS file builder and the gratuity stub.
3. HR data layer with the same rules plus encrypted demo values (22 tests); HR roles added to the demo (an HR manager, payroll for the director).
4. Screens: My day, People and profile (details, time off, documents, sensitive, privacy), org chart, time off, attendance, expenses, recruitment, documents and expiry, pay sheet and WPS. Module switch between CRM and HR in the shell.
5. End to end at 390 and 1440 with axe: 7 bugs found and fixed (see `bugs.md`), two of them real defects in the SQL.
6. Parity: HR 58.6%. Foundation and CRM unchanged (73.8% and 85.7%).

Isolation check: nothing imports from other apps, nothing imports this app; the existing apps' 166 root tests still pass.

## Next (after round 2)
Gate: Commerce build, then brand, launch and the deploy preflight.


## Round 3: Commerce (5 Dec 2026), after the user said "Yes, build Commerce"
1. Migration 004 (16 tables, public storefront functions, server-only payment confirmation) and 139 database checks.
2. Core rules in TypeScript (18 tests): pricing and VAT, promotions, zones, order flow, search with Arabic spelling, payment adapter with signed webhooks.
3. Commerce data layer (20 tests) and demo shop data (a coffee shop with invented products, a shop manager and a shop staff role).
4. Public storefront (home with search and filters, product, cart, checkout, hosted payment page, order tracking) and the shop back office (orders and fulfilment, products, inventory, promotions, customers, delivery zones and settings, reports). Third module in the shell.
5. Optional link of orders to CRM contacts: switch in Settings, choice in the customer screen, shown on the contact.
6. End to end at 390 and 1440 with axe: 4 bugs found and fixed (one real, in the foundation SQL).
7. Parity: Commerce 52.7%; all four areas 68.3%.

Isolation check: nothing imports from other apps, nothing imports this app; the existing apps' 166 root tests still pass.

## Next (after round 3)
Entrepreneur, brand, launch and deploy preflight.


## Round 4: entrepreneur, brand, launch, deploy preflight (5 Dec 2026), after the user said "Yes, continue"
1. **Entrepreneur**: 17 real public excerpts from 14 pages (11 user reviews or community posts), all verbatim and linked, in `reviews.csv`; `feedback.md` says plainly that the sample is far smaller than the method asks for, so every theme is thin or moderate. `fixes.md` gives seven fixes and a recommended angle. Four rows added to `features.csv`.
2. **Brand**: a new teal palette applied through the same colour roles (62 pairs, 0 AA failures); the product name is now one file (`src/brand.ts`). The proposed name "Hawsh" is **not cleared and not applied**: four candidates were rejected by a web screen (already used for business software), and the trademark, domain, store and handle checks are all marked "to run". Sweep clean.
3. **Launch**: public landing page at `/welcome` (accessible at both widths and in Arabic, no testimonials or fake proof, states that it is a preview), `launch/landing.md`, `launch/pricing.md` (placeholder AED prices with the reference vendors' public prices and dates), `launch/listing.json` (within store limits), `launch/launch-plan.md`.
4. **Deploy**: `deploy.md` with a NOT READY verdict, the list of accounts only you can create, prepared `vercel.json`, `eas.json` and a preflight script that runs eight checks (all pass). Nothing was deployed.

Isolation check: nothing imports from other apps, nothing imports this app; the existing apps' 166 root tests still pass.


## Round 5: the Supabase adapter (5 Dec 2026), after the user said "Write Supabase adapter"
1. Migration 005 (session context, atomic admin changes, import and export logging, AI storage, HR document and pay sheet listing, wrapped-key store) with SQL checks.
2. Adapters for CRM and administration, HR and the shop on one shared context; emailed-code sign-in with restore; the demo layer and the live layer are chosen at build time and the unused one is dropped from the bundle.
3. Edge functions (encrypted staff fields, bank file, payment page, signed payment callback, demo payment page, stock sweep), with the logic in plain TypeScript tested against the same database, and a small Deno wiring layer.
4. Test harness: `psql` stands in for the Supabase client so the adapter runs against the real migrations (35 tests); 3 browser tests of the live-mode build with the network mocked.
5. Three bugs found and fixed, one real in the database (delivery zones with no emirates).

Isolation check: nothing imports from other apps, nothing imports this app; the existing apps' 166 root tests still pass. A folder `graphify-out/` appeared at the repository root during this round; it did not come from this work and was left alone.

## Next
Your own accounts, then run the integration tests against a staging project; see `deploy.md`.


# Feature-gap round (5 Dec 2026)

1. Database (migration 006, and edits in place to 004, which has never been deployed): account parent loop check, company profile, role and stage editors with their safety rules, HR setup editors (departments, positions, holidays, leave types, settings, openings), year-end leave carry-forward (idempotent), partial refunds, per-customer promo limit with a redemption record, report by category, case-insensitive unique names. 60_gaps.sql tests.
2. Data layer: the same methods in the in-browser demo and the Supabase adapter.
3. Screens: setup guide and company dialog, role editor on Users, pipeline stages, HR setup (six tabs), partial refund dialog, per-customer limit field, sales by category, parent account and sub-accounts, Islamic dates on holidays and expiry dates, error messages for every new refusal.
4. Tests: 10 demo-layer tests, 5 adapter tests against the real database, 4 browser specs (phone and desktop, with the accessibility scan). Two bugs found (BS-025, BS-026).
