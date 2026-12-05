# Recon map: business-suite (CRM, Commerce, HR)

Date: 2026-12-04. Sources: `sources.md`. Feature matrix: `features.csv` (138 rows). This is a clean-room study: it
records what the products do and how users move through them, in our own words. It copies no text, code, images,
icons or names into anything that ships.

**How this was done, honestly.** Everything below comes from public documentation pages, public API object and
endpoint references, public pricing pages and secondary explainers, read as text. I did not use any account or trial
org, did not watch the public videos (listed in `sources.md` as "to review"), and took no screenshots. So the
**screen inventories and flows are inferred from documentation**, not observed live; "states" mean states the docs
describe. Confidence is marked where it matters. Data models for CRM and Commerce are on firmer ground because the
vendor publishes its object and API references.

**Layout check.** The monorepo root is `/Users/ijlalfairos/Documents/qClub` (workspaces `apps/*` and `packages/*`).
It holds `apps/web`, `apps/staff`, `apps/diner` (the Halabill apps) and `packages/{api,core,i18n,server,ui}`. There is
no "HAPPY Agent" app in this repository, so I could not check it. The layout is already `apps/*`, so
`apps/business-suite` fits with no move.

**What has not been touched.** No existing file was modified. Only `apps/business-suite/replica/` was created. I did
**not** yet add `apps/business-suite/package.json`, the root `suite:*` scripts or the Supabase project folder: adding a
workspace package changes how `npm install` resolves for the whole monorepo, which is a risk with nothing to build
yet. They are the first step after you say "continue".

---

## 0. Why Salesforce is not the HR reference

Salesforce sells sales, service, marketing, commerce, data and AI products. It has no human-resources suite of its own:
HR is done on the platform through partner apps and customer-built objects. The only public HR pieces are platform
templates, not a product with its own documentation, screens and data model. So HR uses **Odoo HR** as the functional
reference (Employees, Time Off, Attendances, Recruitment, Expenses, Payroll basics: all publicly documented), and
**SAP SuccessFactors** public help pages as a cross-check for the enterprise view of employment records, multiple
employments and payroll scope. Odoo's source code is open (LGPL), but we do not read or reuse it; we read only its user
documentation.

---

## 1. Shared foundation (built first, used by all three)

### 1.1 Screens

| ID | screen | purpose | states |
|---|---|---|---|
| FND-S01 | Sign in, invite accept, password reset | access | empty, error, locked |
| FND-S02 | Company switcher and company settings | tenant name, TRN, address, language, VAT | single, multi |
| FND-S03 | Users and invites | add, deactivate, resend | empty, filled |
| FND-S04 | Roles (hierarchy tree) | reports-to structure | filled |
| FND-S05 | Permission sets | object and field access | filled |
| FND-S06 | Custom fields manager (per object) | define type, label EN/AR, required, picklist values | empty, filled, error |
| FND-S07 | Audit log viewer | filter by user, record, date | empty, filled |
| FND-S08 | Import wizard (upload, map, dry run, errors) | shared CSV engine | each step, error file |
| FND-S09 | Privacy centre (consents, export, deletion requests) | PDPL | empty, filled, pending |
| FND-S10 | Notification centre | reminders, approvals, tasks | empty, filled |

### 1.2 Flows

- FND-F01 Owner creates a company, invites staff, assigns roles and permission sets. Edge: invite expired, duplicate email.
- FND-F02 Admin adds a custom field; it appears in forms, lists, import and reports without a deploy. Edge: type change after data exists.
- FND-F03 Data subject asks for their data or deletion: request logged, record located across modules, exported or anonymised, audit entry kept.
- FND-F04 Admin reads the audit log for one record and for one person.

### 1.3 Data model (evidence: object reference pages for permissions-related behaviour, help pages to review; confidence: medium)

`company(id, name, trn, address, default_lang, vat_rate_bp)`
`user_profile(id, company_id, auth_user_id, name, email, role_id, active)`
`role(id, company_id, name, parent_role_id)` · `permission_set(id, company_id, name, grants jsonb)` · `permission_set_assignment(user_id, set_id)`
`field_permission(set_id, object, field, read, edit)`
`audit_log(id, company_id, actor_id, action, object, record_id, before, after, at)` (append-only)
`custom_field_def(id, company_id, object, key, label_en, label_ar, type, options, required, sensitive)`
`consent(id, company_id, subject_type, subject_id, purpose, granted, proof, at, withdrawn_at)`
`deletion_request(id, company_id, subject_type, subject_id, status, requested_at, done_at)`
`notification(id, user_id, kind, payload, read_at)` · `import_job(id, object, status, mapping, errors_url)`
Sensitive-field reads write an `audit_log` row with `action = 'read'` (HR requirement).

---

## 2. Module 1: CRM (reference: Salesforce Sales Cloud)

**Core loop.** A lead arrives, is qualified and converted to an account, contact and opportunity; the opportunity moves
across the pipeline with quotes, activities and notes; managers watch the pipeline, forecast and dashboards.

### 2.1 Screens (inferred from public docs and marketing)

| ID | screen | route | purpose | key components | states |
|---|---|---|---|---|---|
| CRM-S01 | Home | /crm | tasks due, pipeline snapshot, quota | cards, list | empty, filled |
| CRM-S02 | Leads list | /crm/leads | work the queue | table, filters, list views, bulk actions | empty, filled, filtered |
| CRM-S03 | Lead detail | /crm/leads/:id | qualify, log activity, convert | header, path (status), tabs, timeline | new, converted (read-only) |
| CRM-S04 | Convert lead dialog | modal | choose account/contact/opportunity, duplicate match | matching list, toggles | duplicate found, none |
| CRM-S05 | Accounts list | /crm/accounts | | table | |
| CRM-S06 | Account detail | /crm/accounts/:id | contacts, opportunities, quotes, activity, notes, hierarchy | related lists | |
| CRM-S07 | Contacts list | /crm/contacts | | table | |
| CRM-S08 | Contact detail | /crm/contacts/:id | roles, consent, activity | | |
| CRM-S09 | Opportunities list | /crm/opportunities | | table, totals row | |
| CRM-S10 | Pipeline board | /crm/pipeline | drag cards across stages, totals per stage | kanban, drag, quick edit | empty, filtered, drag error |
| CRM-S11 | Opportunity detail | /crm/opportunities/:id | stage path, products, quotes, activity, history | path, related lists | open, won, lost |
| CRM-S12 | Opportunity products editor | within S11 | line items from price list | inline table | |
| CRM-S13 | Quotes list | /crm/quotes | | table | draft, sent, accepted, expired |
| CRM-S14 | Quote editor and PDF preview | /crm/quotes/:id | lines, discount, 5% VAT, validity, bilingual PDF | table, preview | |
| CRM-S15 | Activities (tasks, calendar) | /crm/activities | | list, calendar | overdue |
| CRM-S16 | Log call / event / email dialog | modal | | form | |
| CRM-S17 | Products | /crm/products | catalogue for quotes | table | |
| CRM-S18 | Price lists | /crm/price-lists | | table | |
| CRM-S19 | Reports list and folders | /crm/reports | | list | |
| CRM-S20 | Report builder and viewer | /crm/reports/:id | pick object, columns, filters, group, chart | builder | empty result |
| CRM-S21 | Dashboards | /crm/dashboards/:id | widgets | grid, charts | |
| CRM-S22 | Forecast | /crm/forecast | by period, owner, category, quota | grid, roll-up | |
| CRM-S23 | Import / export | /crm/import | | wizard (FND-S08) | |
| CRM-S24 | Setup: stages and probabilities, lead statuses, assignment rules | /crm/setup | | lists | |
| CRM-S25 | Lead scoring and next-best-action panel | within S03, S11 | explain score, accept or dismiss a suggestion | side panel | no data, low confidence |
| CRM-S26 | Mobile: today list, record view, log call, quick note, nearby accounts | Expo | field sales | lists | offline queue, sync error |

### 2.2 Flows

| ID | goal | path | edge cases |
|---|---|---|---|
| CRM-F01 | Capture a lead (form, import, manual) | S02 → S03 | duplicate email, missing company |
| CRM-F02 | Qualify and convert | S03 → S04 → S06/S08/S11 | duplicate account, convert without opportunity |
| CRM-F03 | Move a deal across the pipeline | S10 drag | lost reason required; permission denied; concurrent move |
| CRM-F04 | Build and send a quote | S11 → S12 → S14 → send | price list change, expired quote, VAT rounding |
| CRM-F05 | Log an activity | S16 from any record | offline on mobile |
| CRM-F06 | Log an email | BCC address or manual → S16 | unknown sender, consent missing |
| CRM-F07 | Manager reads the forecast | S22 | quota missing, role hierarchy change |
| CRM-F08 | Build a report, put it on a dashboard | S20 → S21 | field hidden by permission |
| CRM-F09 | Import leads from CSV | S23 | bad rows, duplicates, dry run |
| CRM-F10 | Add a custom field and use it everywhere | FND-S06 → forms, lists, reports | |
| CRM-F11 | AI scores leads and suggests a next action | S25 | fake provider, low confidence, dismiss |
| CRM-F12 | Delete a contact for a privacy request | S08 → FND-S09 | linked opportunities keep anonymised contact |

Happy-path click counts are **not measured** (no live product used). Target to set at design time: lead to converted opportunity in 4 taps.

### 2.3 Components (to design)

Table with sticky header and bulk select; list-view picker; path/stepper (status and stage); kanban board with drag and keyboard
alternative; related list; timeline; record header with highlights; inline edit field; lookup field; picklist; currency field (AED);
quote line table; chart widgets (bar, line, funnel, number); report builder panels; import mapper; side panel for AI suggestions;
confirm and permission-denied states; RTL-aware layout.

### 2.4 Inferred data model (evidence: Lead, Account, Opportunity, Quote object references; confidence: high for these four, medium for the rest)

| entity | key fields (ours) | evidence |
|---|---|---|
| lead | name, company, title, email, phone, mobile, source, status, rating, industry, employees, annual revenue, address, owner, score, converted_account/contact/opportunity_id, converted_at, do_not_call, email_opt_out, description | Lead reference: Company, Status, LeadSource, Rating, IsConverted, Converted*Id, DoNotCall, HasOptedOutOfEmail, Score |
| account | name, parent_id, type, industry, employees, annual_revenue, website, phone, billing/shipping address, owner, trn (ours), rating | Account reference: ParentId, Type, Industry, AnnualRevenue, Billing*/Shipping* |
| contact | account_id, name, title, email, phone, mobile, reports_to, mailing address, owner, do_not_call, email_opt_out | Contact reference (to review); Lead/Account person fields |
| opportunity | account_id, name, stage, amount, close_date, probability, forecast_category, type, lead_source, next_step, owner, is_closed, is_won, last_stage_change_at, pricebook_id, synced_quote_id | Opportunity reference: StageName, Amount, CloseDate, Probability, ForecastCategory, IsClosed, IsWon, NextStep, SyncedQuoteId |
| opportunity_stage_history | opportunity_id, from_stage, to_stage, amount, close_date, at, by | Opportunity: LastStageChangeDate, history ids |
| opportunity_line | opportunity_id, product_id, qty, unit_price, discount, total | OpportunityLineItem (to review) |
| product / price_list / price_list_entry | sku, name, family, active, currency; list price per product | Product2, Pricebook2 (to review) |
| quote / quote_line | opportunity_id, account_id, contact_id, number, status, expiration, subtotal, discount, tax, shipping, grand_total, bill-to/ship-to | Quote reference: QuoteNumber, Status, ExpirationDate, Subtotal, Tax, GrandTotal, Discount |
| activity | kind (task, call, meeting, email), subject, due, done_at, related record, owner | Task/Event (to review) |
| note, attachment | record, body, author | ContentNote (to review) |
| report, dashboard, dashboard_widget | definition json, folder, owner, sharing | Reports API (to review); medium |
| forecast_quota | user_id, period, amount | Forecasting setup (to review) |
| email_log | record, direction, from, to, subject, body, at | Email-to-record behaviour (to review) |
| lead_score, next_action | record, score, reasons json, model, at; suggestion, status | ours (advanced feature) |

### 2.5 Hardest parts (CRM)

1. **Reports and dashboards engine**: user-defined filters, grouping and charts on any object including custom fields, with record and field security applied. Build as a restricted query builder, not free SQL.
2. **Forecast roll-up** through a changing role hierarchy with quotas and categories, kept correct as stages change.
3. **Pipeline board**: drag and drop with optimistic updates, keyboard access, concurrent edits and mobile.
Also: duplicate detection and lead conversion integrity; CSV import at scale; the LLM adapter with explainable scores.

**Size: L** (a quarter), on top of the foundation.

---

## 3. Module 2: Commerce (reference: Salesforce Commerce Cloud, B2C storefront and back office)

**Core loop.** A shopper browses and searches, builds a cart, pays on a hosted page; the merchant sees the order, fulfils it,
updates status and inventory, and runs promotions.

### 3.1 Screens

Storefront (customer-facing web, bilingual, mobile-first):

| ID | screen | purpose | states |
|---|---|---|---|
| COM-S01 | Home | featured categories and products | empty catalogue |
| COM-S02 | Category listing | filters (price, attributes, availability), sort, pagination | no results, loading |
| COM-S03 | Search results | query, filters | no results, suggestions |
| COM-S04 | Product detail | images, variant picker, price, stock state, add to cart, "goes well with" | out of stock, variant unavailable |
| COM-S05 | Cart and mini cart | edit, coupon, estimate shipping | empty, stock changed, coupon invalid |
| COM-S06 | Checkout: address and shipping | emirate-based zones and rates, guest or sign-in | zone not served |
| COM-S07 | Checkout: review and pay | totals, VAT 5%, COD or hosted card | payment redirect, failed, cancelled |
| COM-S08 | Order confirmation | number, summary, email sent | |
| COM-S09 | Sign in, register, reset | | |
| COM-S10 | Account: profile, addresses | | |
| COM-S11 | Account: order history and detail, track | | none |
| COM-S12 | Wishlist (could) | | |
| COM-S13 | Legal pages, contact | | |

Back office (merchant web, plus a small mobile app):

| ID | screen | purpose |
|---|---|---|
| COM-S20 | Dashboard (sales today, orders to fulfil, low stock) | |
| COM-S21 | Products list and editor (attributes, variants, images, SEO text EN/AR) | |
| COM-S22 | Variant and option manager | |
| COM-S23 | Categories tree | |
| COM-S24 | Price books | |
| COM-S25 | Inventory (locations, levels, adjust, import) | |
| COM-S26 | Orders list (filters by status, payment, date) | |
| COM-S27 | Order detail (timeline, pack, ship, tracking, refund, notes) | |
| COM-S28 | Customers list and detail | |
| COM-S29 | Promotions list and editor (rules, priority, schedule) | |
| COM-S30 | Coupons (codes, limits, redemptions) | |
| COM-S31 | Shipping zones and methods (UAE emirates, rates, COD) | |
| COM-S32 | Reports (sales, products, categories, stock value) | |
| COM-S33 | Settings: store, payments (PSP adapter), tax, emails | |
| COM-S34 | Mobile: new-order alert, order list, update status, scan to pack | |

### 3.2 Flows

| ID | goal | path | edge cases |
|---|---|---|---|
| COM-F01 | Find and buy a product | S01/S03 → S04 → S05 → S06 → S07 → S08 | out of stock at pay time; price changed; coupon expired |
| COM-F02 | Pick a variant | S04 | combination unavailable |
| COM-F03 | Apply coupon and promotions | S05 | stacking rules; priority; per-customer limit |
| COM-F04 | Guest checkout, then claim account | S06 → S09 | email already registered |
| COM-F05 | Pay on the hosted page | S07 → PSP → return | abandoned; slow webhook; double submit |
| COM-F06 | Merchant fulfils an order | S26 → S27 pack, ship, track | partial shipment; stock short |
| COM-F07 | Refund or cancel | S27 | partial refund; restock choice |
| COM-F08 | Add a product with variants and stock | S21 → S22 → S25 | duplicate SKU |
| COM-F09 | Run a promotion | S29 | overlapping promotions |
| COM-F10 | Set shipping for a new emirate | S31 | no rate matches |
| COM-F11 | Link an order to a CRM contact (optional) | S27 → CRM | feature off; email mismatch; consent |
| COM-F12 | Delete a customer for a privacy request | S28 → FND-S09 | orders kept anonymised for tax records |

### 3.3 Components (to design)

Product card and grid; filter sidebar and bottom sheet (mobile); variant swatches and size picker; image gallery; price with strike-through
and VAT note; stock badge; cart line; coupon field; address form (emirate list, Arabic and English); shipping method picker; order timeline;
status pill; promotion rule editor; tree editor (categories); inventory table with inline adjust; chart cards.

### 3.4 Inferred data model (evidence: Shopper Products, Baskets, Orders and Orders (admin) API references, inventory and promotion help pages; confidence: medium to high)

| entity | key fields (ours) | evidence |
|---|---|---|
| product | master id, name EN/AR, description, brand, active, attributes | Shopper Products: product details, variations |
| variant | product_id, sku, attribute values, price override, active | variation products with images, prices, promotions, availability |
| category, product_category | parent, name, sort, visibility | catalog assignment (Business Manager tasks) |
| price_book, price | currency, product or variant, amount, sale window | "price book price" in promotion priority |
| inventory_location, stock_level, stock_movement | location, sku, on_hand, reserved, reason | inventory lists and records, store inventory |
| customer, address | email, name, phone, groups, addresses (emirate, city, street) | shopper customer data |
| basket, basket_line | customer or guest token, lines, coupons, shipping method, totals | Shopper Baskets API |
| order, order_line | number, status, payment_status, totals (subtotal, discount, shipping, VAT, total), addresses, notes | Orders API: order and payment status, addresses |
| shipment | order_id, method, tracking, status | order shipments (inferred) |
| shipping_zone, shipping_method, shipping_rate | emirates covered, rate rules, COD flag | ours; Delivery Estimates API for the idea |
| promotion, promotion_rule | type (product, order, shipping), discount type, priority, start/end, exclusivity | promotion pages: fixed price, free, amount-off, percent-off order of application |
| coupon, coupon_redemption | code, limits, customer | coupons pages |
| payment_attempt | order_id, provider, status, reference | Shopper Orders: payment instruments; ours uses a hosted PSP only |
| crm_link (optional) | order_id, crm_contact_id, created_by, consent | ours |

### 3.5 Hardest parts (Commerce)

1. **Promotions engine**: priorities, stacking and exclusivity, percent vs amount vs fixed price, with rounding to the fil and clear explanations at the cart.
2. **Inventory under concurrency**: reserve at checkout, release on timeout, no overselling, adjustments with reasons.
3. **Hosted PSP checkout with webhooks**: idempotent order creation, slow or duplicate webhooks, abandoned payments.
Also: server-rendered storefront with search and filters, UAE shipping zones, bilingual product content.

**Size: L**, on top of the foundation (the storefront is a second front-end; the engine is smaller than CRM's reports but the surface is wider).

---

## 4. Module 3: HR (reference: Odoo HR; cross-check: SAP SuccessFactors; Salesforce is not a reference, see section 0)

**Core loop.** HR keeps employee records and the org structure; employees request leave and check in; managers approve;
HR hires through a pipeline and tracks documents and expiries; expenses are claimed and approved; a basic monthly export feeds the bank.

### 4.1 Screens

| ID | screen | purpose | states |
|---|---|---|---|
| HR-S01 | Home (self-service) | my leave balance, check in/out, my requests | |
| HR-S02 | Employee directory | search, cards or list | empty, filtered |
| HR-S03 | Employee record | tabs: work, private (restricted), documents, settings (approvers) | restricted fields hidden |
| HR-S04 | Employee private data (restricted) | national ID, passport, visa, labour card, bank IBAN, salary | access logged; denied |
| HR-S05 | Org chart | reports-to tree | single node |
| HR-S06 | Departments | headcount | |
| HR-S07 | Job positions | targets, open flag | |
| HR-S08 | Contracts | type, dates, probation | |
| HR-S09 | Work schedules and public holidays | UAE calendar, Islamic holidays set yearly | |
| HR-S10 | Leave types | accrual, carry-over, approval rule | |
| HR-S11 | Leave request form | dates, half days, reason, attachment | insufficient balance |
| HR-S12 | Leave approvals queue | approve or refuse | |
| HR-S13 | Leave balances and ledger | | |
| HR-S14 | Team leave calendar | | |
| HR-S15 | Attendance: check in/out and kiosk page | | already in; offline |
| HR-S16 | Attendance records and validation | tolerance, approve | |
| HR-S17 | Recruitment: jobs | | |
| HR-S18 | Recruitment pipeline board | stages and statuses (in progress, ready, waiting, blocked), stale badge | |
| HR-S19 | Candidate / application detail | scorecard, interviews, messages, refuse | |
| HR-S20 | Careers page and apply form | public | |
| HR-S21 | Expense claims (mine) and new claim | lines, receipts | draft, submitted |
| HR-S22 | Expense approvals | approve or refuse, mark paid | |
| HR-S23 | Documents | types, expiry, access | |
| HR-S24 | Expiry dashboard (visa, Emirates ID, passport, labour card) | 90/60/30/7 days | |
| HR-S25 | Monthly pay sheet and WPS file export | enter amounts, validate, download SIF | validation errors |
| HR-S26 | Gratuity calculator (stub, "needs legal review") | | |
| HR-S27 | Mobile: self-service (leave, attendance, expenses, payslip view) | Expo | offline check-in queue |

### 4.2 Flows

| ID | goal | path | edge cases |
|---|---|---|---|
| HR-F01 | Add an employee and give access | S02 → S03 → invite | duplicate ID number |
| HR-F02 | Request leave | S01/S11 → manager notified | not enough balance; overlaps; public holiday inside range |
| HR-F03 | Approve or refuse leave | S12 | approver absent; second approver |
| HR-F04 | Check in and out | S15 / mobile | forgot to check out → auto check-out; offline |
| HR-F05 | Validate attendance | S16 | outside tolerance |
| HR-F06 | Hire through the pipeline | S17 → S18 → S19 → offer → hired → creates employee | candidate refuses; consent missing |
| HR-F07 | Claim and reimburse an expense | S21 → S22 | missing receipt; over policy limit |
| HR-F08 | Track document expiry and remind | S23/S24 → notification | already expired |
| HR-F09 | Produce the monthly WPS file | S25 | missing IBAN or establishment ID; mismatched totals |
| HR-F10 | Calculate gratuity for a leaver (stub) | S26 | unpaid leave days; partial year |
| HR-F11 | HR reads a salary or ID field | S04 | read is logged; denied for others |
| HR-F12 | Leaver: offboard, anonymise after retention | S03 → FND-S09 | legal retention |

### 4.3 Components (to design)

Directory card; org tree; restricted-field wrapper (masked until revealed, reveal is logged); tabbed record; date-range picker with holiday
awareness; balance chip; approval row with comment; calendar (team and personal); check-in button (large, mobile); kanban with status dots
and stale badge; scorecard; document row with expiry pill; pay-sheet grid with validation; file download.

### 4.4 Inferred data model (evidence: Odoo HR user docs on employee form tabs, time-off types, attendance settings, recruitment stages, expense lifecycle; SuccessFactors Employee Central for employment and multiple employments; confidence: medium)

| entity | key fields (ours) | evidence |
|---|---|---|
| employee | company_id, name EN/AR, job_position_id, department_id, manager_id, work email/phone, work location, schedule_id, approvers (leave, expense, attendance), active, start_date | employee form: work tab, settings tab approvers |
| employee_private | national/Emirates ID, passport, birth date, marital status, emergency contact, bank IBAN (all encrypted) | personal tab |
| employee_visa | type, number (encrypted), issued, expires, sponsor | UAE need (ours) |
| contract | employee_id, type, start, end, probation_end | contract overview |
| compensation | employee_id, basic, allowances jsonb, effective_from (encrypted, read-logged) | payroll tab; SuccessFactors compensation |
| department, job_position | name, parent, target headcount, open flag | |
| work_schedule, public_holiday | hours per weekday, dates, name EN/AR | working schedules |
| leave_type | name, accrual rule, carry-over cap, paid, requires document, half days, approval | time-off types doc |
| leave_allocation, leave_request, leave_ledger | employee, type, days, dates, status (draft, to approve, approved, refused), approver | time-off docs: requests, balances, approvals |
| attendance | employee, check_in, check_out, validated, source (web, mobile, kiosk), geo (optional) | attendance docs: validation, auto check-out, device tracking |
| job_opening | position, title, description, status, public | recruitment: job positions |
| candidate, application | contact, source, stage_id, status (in progress, ready, waiting, blocked), rating, refused_reason, hired_at | recruitment stages and statuses |
| recruitment_stage | name, hired flag, stale days, email template, scoped positions | stage settings |
| interview | application, time, interviewer, scorecard | scheduling and scorecards (docs index) |
| expense_category, expense_claim, expense_line | amount, date, receipt, status (draft, submitted, approved, refused, paid), approver | expenses outline |
| document, document_type | employee, type, file, expires_at | personal tab documents |
| pay_sheet, pay_sheet_line | month, employee, days, basic, allowances, deductions, net | payroll basics (to confine to the export) |
| wps_export | month, file hash, generated_by | ours |

### 4.5 Hardest parts (HR)

1. **Sensitive-data controls**: field encryption, role-gated reveal, read logging, retention and anonymisation, all provable (PDPL).
2. **Leave engine**: accrual, carry-over, half days, public holidays inside ranges, balances that match the ledger, multi-step approval.
3. **UAE rules done safely**: WPS SIF format (verify against the official specification before anyone uploads a file), gratuity rules (stub, legal review), Islamic holiday calendar set by the company each year.
Also: recruitment board and careers page with candidate consent; attendance with offline mobile check-in.

**Size: L**. Full payroll runs stay out of scope. Recon says they are not small: salary rules, work entries, contributions, payslips and local rules are a product by themselves, so only the pay sheet and WPS export are in the slice.

---

## 5. The rest of Salesforce: later or skip

| product or area | decision | reason |
|---|---|---|
| Service Cloud (cases, knowledge, omni-channel) | later | big on its own; good second product after CRM |
| Marketing (journeys, email studio, campaigns) | later | needs sending reputation, consent tooling, deliverability |
| Data (analytics, CDP, data integration) | skip | enterprise data platform, large and not for SMEs |
| AI clouds and agents | skip (except our small scoring adapter) | model cost and risk; we ship only explainable scoring and suggestions behind an adapter |
| Apex, Flow, platform builder, packaging | skip | a developer platform, not a product for owners |
| AppExchange (marketplace) | skip | needs a partner network, licensing and review |
| CPQ, Revenue Cloud, contracts | later | quotes in the slice cover the SME need |
| Territory management, sandboxes | skip | enterprise-only |
| Experience Cloud (portals) | later | the Commerce storefront covers the main portal need |
| Industry clouds, Slack, Tableau, MuleSoft | skip | separate products |

## 6. What cannot be cloned or is licensed (skip rows in the matrix)

- The vendors' brands, names, UI assets, icons, help text and demo data: not copied. We use original names and wording.
- Their networks and content: AppExchange, partner apps, job boards, localisation packs, payroll rule packs.
- Regulated or licensed pieces: payment processing (a licensed provider handles cards), WPS bank submission, tax invoicing rules, labour-law calculations (all need your accountant and lawyer).
- Hardware and integrations: attendance biometric devices, carriers, calendar and mailbox integrations (later, with provider reviews).

## 7. Sizing

| part | screens | flows | entities | size | note |
|---|---|---|---|---|---|
| Foundation | 10 | 4 | 11 | **M** | tenants, security, audit, custom fields, import, consent |
| CRM | 26 | 12 | 20 | **L** | reports, forecast, pipeline, AI adapter |
| Commerce | 13 storefront + 15 back office | 12 | 22 | **L** | storefront, promotions, inventory, hosted checkout |
| HR | 27 | 12 | 22 | **L** | sensitive data, leave, UAE rules |
| **Total** | 91 screens (10 + 26 + 28 + 27) | 40 | ~75 | **XL** | |

The total is **XL** (foundation plus three L modules is more than a quarter of work, and it also has three front-ends:
admin, storefront and mobile). Recon does not promise a perfect clone.

**Proposed build order: foundation, then CRM, then HR, then Commerce**, each behind its own gate.

1. **Foundation + CRM first.** CRM is the best-documented reference (the vendor publishes its object model), it exercises every foundation piece (permissions, custom fields, import, audit, consent), and it is the anchor the optional Commerce link needs. It also carries your one advanced feature (AI scoring behind an adapter).
2. **HR second.** It reuses the foundation's field encryption and read logging, and its UAE items (visa and Emirates ID reminders, WPS, gratuity) are the strongest local selling point, but they carry legal review, so they benefit from a mature foundation.
3. **Commerce last.** It adds the widest surface (a second web front-end, PSP, shipping, promotions) and the optional CRM link only makes sense once CRM exists.

If you would rather lead with what is most distinctive for UAE buyers, HR before CRM is a defensible alternative; the foundation is the same either way.

## 8. Open questions and risks to settle before the build

1. Vendor terms: the Salesforce agreement excerpts I read are old. Please have the current terms checked, and confirm you accept the "public docs only, no trial org" rule for the whole project.
2. Gratuity, WPS and VAT-on-quote/invoice wording come from secondary sources. They stay stubs until your lawyer and accountant confirm the rules.
3. Brand and name for the suite are still to do (replica-brand). Vendor names appear only in these internal docs.
4. Commerce hosted checkout needs a PSP of your choice; only the adapter and a fake provider are built.
5. Each module needs its own Supabase project/schema; I have not created or used any account.

## 9. Output summary

- Core loops: CRM lead-to-deal, Commerce browse-to-fulfilment, HR hire-to-self-service, on one security foundation.
- Counts: 91 screens, 40 flows, about 75 entities, 138 matrix rows (see `features.csv`).
- Three hardest parts overall: reports and forecast engine (CRM), promotions and inventory concurrency (Commerce), sensitive-data controls and UAE rules (HR).
- Out of scope: the rest of Salesforce (section 5), payroll runs, carrier and calendar integrations, theming and multi-site.
- Next step after your "continue": `/replica-architect` (and the workspace registration and `suite:*` scripts).
