# Test plan: foundation and CRM

Scope: foundation (companies, roles, permission sets, field security, audit, custom fields, consent and deletion) and CRM. HR and Commerce have no tests yet because they are not built.
We test our own app only. Nothing was run against any vendor system.

## Layers and results (5 Dec 2026)

| Layer | Command | Result |
| --- | --- | --- |
| Core rules (pure TypeScript) | `npm run suite:test` | 83 tests pass (core 48, data layer 35) |
| Shared packages | root `npx vitest run` | `@kit/crypto` and `@kit/dates` 12 tests pass |
| Database (RLS, roles, field security, audit, deletion) | `npm run suite:db` | 189 checks pass, own Postgres on port 54341 |
| Types | `npm run suite:typecheck` | strict, clean |
| End to end + axe | `npm run suite:e2e` | 62 cases (31 specs x 2 widths), 61 pass, 1 skipped by design (drag on phone) |
| Existing apps | root `npx vitest run` | 166 pass (154 existing + 12 new packages); no existing file changed except root `package.json` scripts and lockfile |

## Flows

| ID | Flow | Cases | Automated |
| --- | --- | --- | --- |
| F01 | Create lead, duplicate warning | H1 create, E1 same email warns, E2 required fields | e2e F01, unit `findPersonDuplicates` |
| F03 | Convert lead | H1 creates account, contact, opportunity; E1 existing account reused | e2e F03, unit `planConversion`, SQL `lead_convert` |
| F05 | Pipeline | H1 drag, H2 keyboard "Move to", N1 lost needs reason, E1 stale version, E2 phone stage tabs | e2e F05, F05b, unit `moveStage`, SQL `move_stage` |
| F06 | Quote | H1 totals with 5% VAT, E1 half-even rounding, N1 locked after sent | e2e F06, unit `quoteTotals`, SQL `quote_totals` |
| F07 | Read-only role | N1 cannot create, N2 amounts hidden, N3 forecast denied | e2e F07, SQL field-security checks |
| F08 | CSV import | H1 dry run then import, N1 bad email, E1 duplicate in file, E2 formula cell defence | e2e F08, unit csv |
| F09 | Permission sets | H1 matrix visible and saves, SQL: grants take effect immediately | e2e F09, SQL |
| F10 | Custom field | H1 create then appears on form, N1 invalid key, N2 sensitive hidden without grant | e2e F10, unit, SQL |
| F11 | Privacy | H1 find person, erase; SQL: audit PII scrubbed, deal numbers kept | e2e F11 (opens the Erase control), SQL, data-layer erase test |
| F12 | Arabic | H1 `dir=rtl`, axe clean on RTL page | e2e F12 |
| F13 | Tenant isolation | N1 second company sees nothing, N2 cannot write across companies | SQL only |
| Every page | Opens at 390 and 1440, no console error, no 5xx, axe wcag2a/2aa/21a/21aa | 20 pages x 2 widths | e2e smoke |

Each spec fails on a console error or any 5xx response.

## Not covered (be honest)

- No manual screen-reader pass (only axe, which finds roughly a third of issues).
- No test on a real phone or Expo native build; the 390 px web layout is what was tested.
- Sign-in is a demo picker. Real Supabase auth, the Supabase client adapter, and Realtime are not written, so no end-to-end test hits Postgres from the UI. The SQL and the fake data layer are tested separately against the same rules.
- Two-tab concurrent edits are covered by unit and SQL tests of the version check, not by a browser test.
- Slow network, offline and session expiry are untested.
- Load and security testing (penetration test) not done.

---

# HR module (round 2, 5 Dec 2026)

## Layers and results

| Layer | Result |
| --- | --- |
| Core HR rules (leave days, ledger, overlap, manager chain, visibility, expiry levels, gratuity stub, WPS file) | 27 unit tests |
| HR data layer (visibility, sensitive reads, leave, attendance, recruitment, expenses, reminders, pay sheet, privacy) | 22 tests |
| Database (migration 003) | 122 new checks, 311 in total, all pass |
| End to end + axe, HR | 42 cases at 390 and 1440 (22 page checks, 20 flow checks), all pass; 1 skipped by design (module switch lives in the menu on a phone) |
| Whole suite | 83 + 49 = 132 unit, 311 database, 104 end-to-end (102 pass, 2 skipped) |

## HR flows

| ID | Flow | Cases | Where |
| --- | --- | --- | --- |
| H01 | Check in and out | H1 in then out, N1 second check-in, N2 check-out without check-in | e2e, data layer, SQL |
| H02 | Leave | H1 request then manager approves and balance drops, E1 weekend only, E2 over balance, E3 overlap, E4 half day, N1 own approval, N2 peer cannot see it, N3 reject needs reason, E5 cancel reverses | e2e, core, data layer, SQL |
| H03 | Sensitive data | N1 colleague, manager and peer cannot read, H1 HR reads and it is logged, N2 plaintext refused, N3 audit never holds values | e2e, data layer, SQL |
| H04 | Visibility | rep sees self, manager sees reports, HR sees all, other company sees none | e2e, core, data layer, SQL |
| H05 | Expenses | H1 submit, approve, reimburse, N1 own approval, N2 locked after submit, N3 empty claim, E1 server totals | e2e, data layer, SQL |
| H06 | Recruitment | N1 consent required, N2 duplicate application, N3 reject needs reason, N4 hiring only through Hire, H1 hire creates the employee on probation | e2e, data layer, SQL |
| H07 | Pay sheet and WPS file | H1 sheet to file, N1 draft cannot export, N2 file lists problems instead of a bad file, N3 locked after final, E1 month snaps to the 1st, amounts never in the audit log | e2e, core, data layer, SQL |
| H08 | Expiry reminders | H1 sent to HR and the person, E1 once per level, E2 next level later, N1 colleagues not told | e2e, core, data layer, SQL |
| H09 | Arabic | RTL and axe on time off | e2e |
| H10 | PDPL | subject export (self or admin), leaver anonymisation only after retention, scrubs audit | data layer, SQL |
| H11 | Tenant isolation | other company cannot see, edit, decide or export | SQL |

## Not covered

- Real device, native Expo build, real auth, scheduled jobs (the reminder sweep is run by hand), email delivery, file upload and storage, payslips.
- The WPS file layout is checked against our own reading of public bank guidance only; no bank or MOHRE validation.
- Gratuity numbers were checked against the rule as written in the stub, not by a lawyer.
- No screen-reader pass.

---

# Commerce module (round 3, 5 Dec 2026)

## Layers and results

| Layer | Result |
| --- | --- |
| Core rules (pricing, VAT, promotions, shipping zones, order flow, search with Arabic spelling, payment adapter and signed webhooks) | 18 unit tests |
| Commerce data layer (public storefront, checkout, reservation, payment, staff handling, refunds, customers, CRM link, reports) | 20 tests (one uses a fake clock for the reservation timeout) |
| Database (migration 004) | 139 new checks, 450 in total, all pass |
| End to end + axe, Commerce | 44 cases at 390 and 1440 (20 page checks, 24 flow checks): 43 pass, 1 skipped by design |
| Whole suite | 170 unit, 450 database, 148 end-to-end (145 pass, 3 skipped by design) |

## Flows

| ID | Flow | Cases | Where |
| --- | --- | --- | --- |
| S01 | Browse, search (English and Arabic spellings), filters, sort | H1 each filter, E1 no results, E2 clear filters | e2e, core |
| S02 | Buy: cart, code, checkout, hosted payment, confirmation, staff pack, ship, deliver | H1 full path, N1 no card fields on our pages | e2e, data layer, SQL |
| S03 | Failed payment, sold-out item | N1 order stays unpaid and stock reserved, N2 cannot add sold-out | e2e, data layer, SQL |
| S04 | Cart totals and checkout validation | E1 emirate changes delivery and days, N1 bad code, N2 empty name and email | e2e, core |
| S05 | Stock: receive, correct | N1 correction needs a reason, N2 cannot go below reserved, N3 staff cannot see cost | e2e, SQL |
| S06 | Create product and code | H1 product then stock then code then buy | e2e |
| S07 | Refund | N1 staff cannot refund, N2 needs a reason, H1 restock | e2e, data layer, SQL |
| S08 | Optional CRM link | N1 off by default, H1 admin switches on, person chooses the contact, contact shows orders, N2 no rights | e2e, data layer, SQL |
| S09 | Customer erasure | N1 refused with an open order, H1 anonymised, totals kept | e2e, data layer, SQL |
| S10 | Reports | H1 manager, N1 staff refused | e2e, SQL |
| S11 | Arabic RTL storefront and cart with axe | e2e |
| (SQL, data layer) | Idempotent checkout, last unit goes to one buyer, wrong-amount and duplicate webhooks, late payment becomes refund due, stale reservations released, tenant isolation | | SQL, data layer |

## Not covered

- Real payment provider, real webhooks over the network (the signature and replay checks are unit tested), email, file upload, server-rendered pages for search engines.
- Two shoppers buying the last unit at the same moment is covered by row locking in SQL but not by a concurrent load test.
- No performance test with a large catalogue (search runs in the app on the downloaded catalogue).
- VAT treatment, zero-rating and invoice wording have not been reviewed by an accountant.
- No screen-reader pass.


---

# Supabase adapter (round 5, 5 Dec 2026)

| Layer | Result |
| --- | --- |
| Unit (business-suite) | 179 pass (170 + 9 for the edge function code) |
| Database | 484 checks (the 5 SQL files, including migration 005) |
| Adapter against a real database | 35 pass: CRM and administration 13, HR and the encrypted-field function 11, shop and payments 11 |
| Live-mode browser tests (network mocked) | 3 pass |
| Demo end to end with axe | 150 cases, 147 pass, 3 skipped by design (unchanged) |
| Existing apps | 166 pass |

Covered: sign-in by emailed code (wrong code, unknown person, restore, sign-out), every CRM, HR and shop operation the screens use, visibility and field masking by role, cross-company isolation, optimistic versions, idempotency, encrypted fields (ciphertext in the table, authorised reads logged, tokens bound to person and field), the bank file built from decrypted values, payment signatures and replay, and stock reservations.

Not covered: a real Supabase project, real email delivery, PostgREST, Deno, concurrency under load, a phone.

# Feature-gap round (5 Dec 2026)

| Layer | Result |
| --- | --- |
| Unit (business-suite) | 189 pass (179 + 10 for roles, stages, company, account loops, HR editors, carry-forward, promo limit, partial refunds, category report) |
| Database | 539 checks (the 6 SQL files, including migration 006) |
| Adapter against a real database | 40 pass (35 + 5 new) |
| Demo end to end with axe | 154 pass, 3 skipped by design (4 new specs at 390 and 1440 px) |

Not covered: a real Supabase project, a live payment-provider refund, a phone, the Arabic wording by a native reviewer.

# Price books and customer accounts (6 Dec 2026)
| Layer | Result |
| --- | --- |
| Unit | 201 pass (new: price book rules, demo book and account flows) |
| Database | 46 checks in `90_accounts.sql` (the database suite is now 632 checks) (books, customer isolation from staff data, pricing, checkout on the account, own orders only, addresses, erase) |
| Adapter and server, through the Node server | 59 pass (5 new: sign-in rules, customer token is not staff, book price end to end, guest order claimed, addresses and erase) |
| Browser at 390 and 1440 with axe | price book dialog, shopper sign-in, orders, addresses, privacy |

# Reports and dashboards (6 Dec 2026)
| Layer | Result |
| --- | --- |
| Unit | 215 pass (people report maths 8, overview numbers 3, demo subscriptions, digest text in the server group) |
| Database | `95_report_subscriptions.sql`: 12 checks (the database suite is now 644) |
| Through the Node server | 60 pass (digests: runs as the subscriber, only the subscriber is emailed, once per period, weekly against monthly, deactivated people skipped) |
| Browser at 390 and 1440 with axe | overview for an administrator and for a read-only rep, people report tabs, CSV downloads, manager scope, CRM report CSV and subscription |

# Payslips (9 Dec 2026)
| Layer | Result |
| --- | --- |
| Unit | 216 pass (payslip rules in the demo layer) |
| Database | `98_payslips.sql`: 17 checks |
| Through the Node server | 62 pass (payslips: draft preview by payroll, final for the person, colleagues and managers refused, notice text without amounts, reads logged) |
| Browser at 390 and 1440 with axe | payroll opens a payslip, the person opens their own and sees print, a colleague sees none |
Also fixed: two tests that would have started failing as the calendar moved on (a shop report range and a hard-coded December date).

## Service desk

| Layer | Result |
| --- | --- |
| Unit | 225 pass (reply-by and queue rules, the demo layer) |
| Database | `99_service_desk.sql`: 29 checks (visibility, queue vs owned, reply-by time, first response, closing, stale version, company isolation, reply-time settings) |
| Through the real database and the Node server | 43 and 65 pass (3 desk tests) |
| Browser at 390 and 1440 with axe | agent opens a ticket, replies, resolves; a person without the right sees the denied page |
Also fixed: the module switch overflowed in the sidebar with five tabs; it now wraps.

## Files on HR documents, receipts and products

| Layer | Result |
| --- | --- |
| Unit | 228 pass (demo access rules for the three new file types) |
| Database | `71_attachments_more.sql`: 10 checks (claimant, colleague, manager read-only, HR, restricted document) |
| Browser at 390 and 1440 with axe | HR attaches a file to an employee document |

## HR and shop completion round

| Layer | Result |
| --- | --- |
| Unit | 253 pass (kiosk, location setting, allowances, stacked codes, weight tiers, express, cash on delivery, buy-X-get-Y, typo search, inventory CSV, global search, assignment rules, saved carts, files on documents, receipts and products) |
| Database | all pass; new files `72_hr_completion` (12), `73_shop_completion` (7), `74_shop_checkout_more` (about 45), `75_assignment_rules` (14) |
| Through the real database | 49 pass (adapters); through the Node server 70 pass (adds product photos, expiry and low-stock email text, cash-on-delivery email) |
| Browser at 390 and 1440 with axe | kiosk, print documents and inventory CSV, cash on delivery and express, saved cart, product photo, search, assignment rules |
Found and fixed on the way: the SQL and TypeScript price functions disagreed on the order of stacked codes (now alphabetical in both), and views written as `select x.*` did not show new columns.

## Purchasing, accounting and manufacturing

| Layer | Result |
| --- | --- |
| Unit | posting rules and reports (`core/ledger.test.ts`, same numbers as the database), demo store tests for all three modules |
| Database | `76_purchasing` (24), `77_accounting` (about 40), `78_manufacturing` (20); the whole suite passes (entries stay balanced across every earlier test) |
| Through the real database | 52 pass; through the Node server 73 pass (adds purchasing, accounting and manufacturing flows with every permission case) |
| Browser at 390 and 1440 with axe | purchase order through receiving, payment, journal and reports; manual entry that must balance, reversal, chart; recipe, production order, floor confirmation |
Found and fixed on the way: the balance check at commit must run as the table owner (it was refused for normal users), and an explicit null date must fall back to today.

## Projects, marketing and the help portal

| Layer | Result |
| --- | --- |
| Unit and demo store | all three modules incl. rights, limits and the public paths; email text for campaigns and portal mails |
| Database | `79_projects` (31), `81_marketing` (23), `82_help_portal` (28); the whole suite passes |
| Through the real database | 55 pass; through the Node server 76 pass |
| Browser at 390 and 1440 with axe | projects (manager, member time, hidden rate), marketing (marketer cannot send, send, unsubscribe link, invalid link), help page end to end |
Found and fixed on the way: an effect that re-ran on every render (a new error function each time) froze the help page; "not found" instead of "forbidden" for another person's time entry so existence does not leak; `null = x` is not false in SQL, so a task with no assignee was editable by anyone until fixed with `coalesce`.

## Warehouses

- DB `83_warehouses.sql` (24 checks): main warehouse per company, code rules, transfer numbers, total unchanged, cannot move more than held, same warehouse refused, closing rules, guard against selling stock held elsewhere, rights, company isolation.
- Demo store test, adapter test (real database and through the Node server), Playwright at 390 and 1440 with axe (new warehouse, move stock, no-access user).

## Payroll postings, fixed assets, bank reconciliation (migrations 024 to 026)

- DB `84_payroll_ledger.sql`, `85_fixed_assets.sql`, `86_bank_reconciliation.sql`: pay sheet final posts once, WPS export posts the payment, depreciation by whole months with catch-up and rounding in the last month, disposal gain/loss, statement import dedupe, matching rules (amount, 5-day window, rivals), reconciliation summary, rights, company isolation. Unit tests for `parseBankCsv`. Demo store, adapter (both kits) and Playwright (assets, bank) at 390 and 1440 with axe.

## Customer invoices, subscriptions, knowledge base, e-signature (migrations 027 to 030)

- DB `87_invoicing.sql` (32): totals, draft without number, issue numbering and ledger entry, TRN required, receipts and over-payment refused, void by reversal only when unpaid, invoice from an accepted quote (one live per quote), rights, isolation. `88_subscriptions.sql`: due dates, catch-up, no double billing, auto issue, end date, pause, rights. `89_knowledge_base.sql`: drafts, publish right, audience, public list for an open portal only. `91_esign.sql`: token view without sign-in, name check, consent, sign once, expiry, decline, cancel, rights, isolation.
- Demo store tests, adapter tests (real database and through the Node server) and Playwright at 390 and 1440 with axe for each (including the signer page opened without a session).

## Migrations 031-034 and storefront SSR

- 031 credit notes and reminders, 032 full-text search, 033 teams, 034 page layouts: DB tests 92, 93, 94, 96; adapter tests on both kits; unit tests in `src/data/fake/books.test.ts`, `src/core/layout.test.ts`, `src/core/core1.test.ts`; browser tests in `e2e/books.spec.ts` (teams, page layouts, credit note, reminders).
- Server-rendered storefront: unit test in `server/test/unit.test.ts` (escaping, structured data, sitemap) and a live test in `server/test/server.int.test.ts` (HTML, sitemap, 404).
