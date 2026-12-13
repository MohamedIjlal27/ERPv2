# Parity: foundation and CRM (HR and Commerce not built yet)

Reference: the CRM and platform features recorded in `recon.md` (public documentation only). Parity means the same job, not the same look. Colours, copy, names and layout details are our own on purpose.

## Feature score (weights: must 3, should 2, could 1, partial counts half, skipped rows left out)

| Area | Weighted score | Must-haves fully done |
| --- | --- | --- |
| Foundation | 73.8% | 12 of 19 |
| CRM | 85.7% | 21 of 25 |

Must-haves not fully done:
- Foundation: users and invites (no email invites without your own mail account and server), role editor, teams and sharing rules, read-logging in the demo (done in SQL), stage editor, email send adapter, PSP adapter (arrives with Commerce).
- CRM: account hierarchy view, attachments, email logging inbound, page layouts.

Verdict: **not shippable** as a product. Every must-have partial above would stop a paying customer. As a clean-room demo of the CRM core, it is complete: every main flow works and is tested.

## Layout comparison

Done by description only. No vendor screenshot was copied, and no vendor account was used, so there is no pixel comparison. Structure checked against public documentation: record page with header, stage path and tabs (match), list with filter and create (match), pipeline board with cards (match), report builder (simplified: restricted fields, no formulas). Score: close (about 80) for structure; deliberately different in colour, type, icons and copy.

## Behaviour differences

| Flow | Reference does | Ours | Decision |
| --- | --- | --- | --- |
| Lost deal | reason optional | reason required | keep |
| Duplicates | warn, merge | warn, create anyway; no merge | build merge later |
| Quote PDF | server-made PDF | browser print or save as PDF, Arabic and English | keep until a PDF service exists |
| Reports | free-form builder | whitelisted fields, field-security aware | keep |
| Permission changes | apply on next login | apply immediately | keep |
| Erasure | not part of CRM | built-in, PDPL, scrubs audit PII | keep |

## Not cloned (by decision)

Service, Marketing, Data and AI clouds, Apex and flows, AppExchange, territories, campaigns, calendar sync, SSO, sandboxes. Reasons are in `recon.md`.

## Not tested

See `test-plan.md`: no real device, no real auth, no screen-reader pass, SQL adapter tested only against a local database. Anything touching tax, payroll or gratuity is outside this slice and needs legal and accounting review when built.

## Top five next

1. Real sign-in mail delivery (needs your mail account).
2. HR module (next in the approved order).
3. Duplicate merge and account hierarchy.
4. Attachments with size and type limits.
5. Offline notes outbox for the mobile app.


---

# HR module (round 2, 5 Dec 2026)

References: user documentation of an open-source HR suite and public SuccessFactors documentation (see `sources.md`). Salesforce has no HR product, which is why it is not the reference (see `recon.md`). No code of any of them was read.

## Feature score

| Area | Weighted score | Must-haves fully done |
| --- | --- | --- |
| HR | 58.6% | 8 of 21 |

Done in full: employee records, ID document numbers (encrypted, read-logged), org chart, contracts, leave requests with approval, leave balances and ledger, recruitment pipeline, gratuity stub (marked), leaver anonymisation.

Must-haves only partly done, and why:
- Expiry reminders: in-app, once per level, but started by hand; no schedule and no email.
- Departments and positions, work calendar, leave types: used by the rules but not editable on screen.
- Salary: stored encrypted; allowances exist only on the monthly pay sheet.
- Attendance: web and phone only, no kiosk page, no tolerance rules.
- Recruitment: no opening editor; no offers, interviews or careers page.
- Expenses: no receipt upload. Documents: names only, no file storage.
- Self-service: no payslip view; native Expo build untested on a device.
- WPS file: a draft layout that must be checked against your bank and MOHRE before anyone uploads it.
- Arabic: done, but no Hijri dates. PDPL: export and anonymisation done, retention period not editable.

Verdict: **not shippable** as a product (must-haves missing). It is a working, tested HR core with the sensitive-data rules in place.

## Behaviour differences

| Flow | Reference does | Ours | Decision |
| --- | --- | --- | --- |
| Leave approval | manager only | manager or HR, never the person themself | keep |
| Sensitive fields | shown to anyone with access | hidden until asked, each view recorded, hides after 30 s | keep |
| Leave balance | stored number | sum of an append-only ledger, so it cannot drift | keep |
| Hiring | manual employee creation | Hire creates the employee on probation | keep |
| Payroll | full payroll engine | none: a hand-filled monthly sheet used only for the WPS file | keep (legal exposure) |

## Not cloned (by decision)

Payroll runs and salary rules, performance reviews and goals, timesheets and project costing, benefits and insurance, fleet, referrals. Reasons are in `recon.md`.

## Not built or not verified

Payslip PDF, offer letters, onboarding checklists, overtime rules, kiosk, careers page. The gratuity rule and the WPS layout need legal and accounting review before any use.


---

# Commerce module (round 3, 5 Dec 2026)

References: public documentation and developer docs of a large B2C commerce platform (storefront and back office); see `sources.md` for the terms finding (public docs only, no trial org, no code, no names or assets). Salesforce Commerce Cloud is the product studied; nothing of it is copied.

## Feature score

| Area | Weighted score | Must-haves fully done |
| --- | --- | --- |
| Commerce | 52.7% | 4 of 20 |
| All four areas together | 68.3% | |

Done in full: catalogue with variants, category tree, product page with variant picker and stock, orders back office, and the optional explicit link of orders to CRM contacts.

Must-haves only partly done, and why:
- Images: no upload (a letter stands in); search engines: the storefront is built in the browser, not server-rendered.
- Search with filters: works on the downloaded catalogue in English and Arabic spellings; no database full-text search.
- Payment: the adapter, signed webhooks, reservation and hosted page are built; a real provider needs your account. No email confirmation.
- Prices: one AED price per variant, no price books; one stock location (now fixed in Round 7); no low-stock alert message.
- Promotions: percent, fixed and free delivery; no buy-X-get-Y, no stacking rules; codes have total limits but no per-customer limit.
- Customers: created from orders; no accounts or saved addresses.
- Delivery: flat and free-over by emirate; no weight tiers, no cash on delivery.
- VAT: 5% computed and stored on every order; no tax invoice document.
- Refunds: full only. Reports: no sales by category.

Not built: CSV import of stock, customer groups, wishlist, reviews, merchant mobile app, abandoned-cart email.

Verdict: **not shippable** as a product (must-haves missing). It is a working, tested shop core where the money rules (VAT, rounding, reservation, idempotent payment confirmation, refunds) are in place.

## Behaviour differences

| Flow | Reference does | Ours | Decision |
| --- | --- | --- | --- |
| Payment | provider-hosted page, order paid on callback | same, with a signed and time-limited webhook and an amount check | keep |
| Stock | reserved at checkout | reserved at checkout, released after a set time, taken only when paid | keep |
| Late payment | varies | an order that lapsed and is then paid becomes "refund due" and takes no stock | keep |
| Order status "paid" | set by integration | only the verified payment can set it, never a person | keep |
| Orders and CRM | link through integrations | off by default, a person chooses the contact, visible in the audit log | keep |
| Double click on Pay | may create two orders | the same idempotency key returns the same order | keep |

## Not cloned (by decision)

Storefront themes and page designer, multi-site and multi-currency, marketplace and B2B, personalised recommendations, store pickup and omnichannel inventory, headless SDK and A/B testing. Reasons in `recon.md`.

## Not built or not verified

Real payment provider, email, file storage, tax invoices, server-rendered storefront, partial refunds. VAT treatment and zero-rating need accountant review before any real trading.


---

# Whole product (round 4, 5 Dec 2026)

Weighted feature score across all four areas: **about 68%** (foundation 73.8, CRM 85.7, HR 58.6, Commerce 52.7; four rows added by the entrepreneur step are partly done). Verdict for the whole: **not shippable.** The entrepreneur, brand, launch and deploy steps are done as far as they can be without your accounts; see `deploy.md` for the NOT READY verdict and `fixes.md` for the angle.


# Feature-gap round (5 Dec 2026)

Closed eleven partly-built rows in `features.csv` (all now `yes`): roles editor, pipeline stage editor, account hierarchy, partial refunds, per-customer promo limit with redemption record, sales by category, departments and positions editor, holiday editor with Islamic dates shown, leave type editor with year-end carry-forward (marked needs legal review), job opening editor, Hijri display. New: a guided setup page (`/admin/setup`) and a company profile editor.

Weighted feature score across all four areas: **about 73%** (foundation 78.5, CRM 87.4, HR 67.5, Commerce 58.1). Must-haves fully done: 56 of 86. Verdict: **still not shippable** (30 must-haves partial or missing; the largest are file attachments and storage, price books, signed-in customer accounts, a real payment provider, order emails, payslips, server-rendered storefront).

Not in this round: attachments and file storage, page layouts, price books, sending email, kiosk page, payslips, a live payment-provider refund call, scheduled HR jobs, name clearance, native builds.

## Round 4 (2026-12-10): service desk, completion of HR and shop must-haves

Feature score (must 3, should 2, could 1; partial counts half; skip rows left out): **86.1%**. Must-haves done: **75 of 87**.

Still open must-haves (12), none of them buildable here without your accounts or a device, except the last four:
- Users, invites, profiles
- Record ownership and sharing (owner, team, role hierarchy)
- Email adapter (send, log inbound) with fake provider
- Email logging (BCC address and manual log)
- Custom fields and page layouts per object
- Inventory per location, reservations, low-stock alerts
- Storefront home, category and search pages
- Search with filters (price, attribute, availability) and sort
- Checkout payment on a hosted PSP page only
- Employee self-service (web and mobile): profile, leave, attendance, pa
- WPS salary file (SIF) basic export
- UAE-ready out of the box (AED, 5% VAT, Arabic RTL, visa reminders, WPS

Verdict: still **not shippable** (must-haves open, no real mail relay, payment provider, native build or load test, no legal or accountant review of the payslip, tax invoice, VAT, WPS and gratuity wording).

## Round 5 (2026-12-10): purchasing, accounting, manufacturing

Three new modules (suppliers and purchase orders, a double-entry ledger with reports and a VAT summary, bills of materials and production orders). Feature score **87.5%**; must-haves done **86 of 98** (the 11 new rows are all done; the 12 still open are the same ones as before). Verdict unchanged: **not shippable** (your accounts, devices, and accountant or legal review are still needed; accounting figures in particular must be reviewed by your accountant before any VAT return or accounts rely on them).

Not started: projects and time tracking, marketing campaigns and email lists, a customer help portal for the service desk, warehouse locations and transfers, bank reconciliation, fixed assets and depreciation, payroll postings to the ledger.

## Round 6 (2026-12-10): projects, marketing, help portal

Feature score **88.0%**; must-haves done **90 of 102** (the same 12 are open). The suite now has these modules: CRM, Shop, HR, Support (with a public help page), Purchasing, Manufacturing, Projects, Marketing, Accounting. Verdict unchanged: **not shippable** (your accounts, devices and accountant or legal review are still needed).

Not started: warehouse locations and transfers, bank reconciliation, fixed assets and depreciation, payroll postings to the ledger, quotes and invoices to customers from CRM, subscriptions, a document or knowledge base, e-signature.

## Round 7 (2026-12-11): warehouses and stock transfers

Feature score **88.2%**; must-haves done **91 of 102** (11 open). "Inventory per location" moves from partial to done. New: several warehouses per company (a main one plus extras), numbered stock transfers that keep the company total, and a Warehouses page under Shop. Verdict unchanged: **not shippable** while the open must-haves remain.

Limits: sales, reservations and production still draw from the main warehouse only (stock held elsewhere is refused with `STOCK_IN_OTHER_WAREHOUSE` until moved back); no per-warehouse reorder levels, picking or in-transit state. The demo store does not enforce that last refusal.

Not started: bank reconciliation, fixed assets and depreciation, payroll postings to the ledger, quotes and invoices to customers from CRM, subscriptions, a document or knowledge base, e-signature.

## Round 8 (2026-12-11): payroll postings, fixed assets, bank reconciliation, invoices, subscriptions, knowledge base, e-signature

Feature score **88.5%**; must-haves done **91 of 102** (the same 11 are open; the new rows are should/could and all done). New: payroll booked to the ledger, fixed assets with depreciation, bank reconciliation (CSV or pasted), customer tax invoices (by hand or from an accepted quote) with receipts and voids, recurring subscriptions, a bilingual knowledge base with public help articles, and simple e-signature through a private link.

Limits: invoices have no credit notes, reminders or e-invoicing network; subscriptions run from a button (no scheduler) and drift after short months; the knowledge base has no attachments or version history; e-signature is a simple electronic signature (typed name, consent, text hash), not a qualified one; payroll postings are totals only; depreciation is straight-line whole months; bank reconciliation handles one account and no bank feeds. Accountant and lawyer review is still needed for VAT, payroll, depreciation and signature use.

Not built in this app: server-rendered storefront, record sharing and teams, configurable page layouts, database full-text search. Verdict: still **not shippable** (11 must-haves open and the items that need your accounts, devices and reviewers).

## Round 9 (2026-12-11): credit notes and reminders, full-text search, teams, page layouts, server-rendered storefront

Feature score **89.1%**; must-haves done **92 of 102** (10 open). Page layouts per object and role moved from partial to done. New: credit notes against invoices and overdue reminders by email, database full-text search (English and Arabic prefix match), teams that share CRM records, configurable page layouts (order, hidden, required, headings), and server-rendered storefront pages with sitemap and product structured data.

Limits: layouts have no drag-and-drop, related-list or button layouts and "hidden" is presentation only; teams share CRM objects only, no per-record or read-only sharing; search has no stemming or synonyms; the SSR pages are list, product and sitemap only (cart and checkout stay in the browser app).

Verdict: still **not shippable**: 10 must-haves open, and the items that need your own accounts or review (real mail relay, payment provider, native builds on devices, name clearance, production set-up, accountant and lawyer review of VAT, payroll, invoices and signatures).

## Round 10: Velto design pack (2026-12-12)

Added tags and segments, duplicate review with merge and undo, approval rules for quotes, and appointments with a public booking page and waitlist. Full suite after this round: root vitest 166, app vitest 292, DB tests all pass, adapter tests 71 (stand-in) and 93 (HTTP), Playwright 233 passed. The remaining Velto modules are listed in velto-gap.md with reasons. Verdict unchanged: not shippable until the account-bound items are done.
