# Halabill — final report

Date: 2026-12-03. A clean-room rebuild of a UAE pay-at-table platform's features and flows, with an original
name, brand, copy and visuals. Every Replica skill ran in order: recon → architect → design → build → backend →
test → diff → entrepreneur → brand → launch → deploy. (Entrepreneur ran after build, not before it, and its
eight fixes were built afterwards.)

**Verdict: NOT READY to launch** (`replica/deploy.md`). The code is tested locally. Going live needs accounts
and legal work only you can do.

## Done

| Area | What exists | Proof |
|---|---|---|
| Guest web (static) | QR landing, live bill, split 4 ways (all / evenly / by item / amount), tip with nothing preselected, checkout via a hosted page, receipt (VAT, TRN), review routing, problem reports, card-machine request, menu, ordering (pay now / later), payment links, EN/AR RTL | 96/96 Playwright e2e on phone + desktop with axe |
| Dashboard | 15 pages (incl. POS connection) with a venue switcher: overview, payments + refunds, reconciliation, tips per staff, reviews, tables & QR, menu (86 + prices), links, staff & roles, settings, audit log, reports, orders, guest cases | e2e, unit |
| Staff app (Expo) | floor, table detail, bill builder, alerts, tips, SoftPOS flow on a **fake** terminal | unit, bundle |
| Diner app (Expo) | trial with consent, wallet, offers with schedules, QR scan, points at checkout, one-tap cancel with 48 h refund, account deletion | unit, bundle |
| Backend | Supabase schema + RLS, money functions (reservations, version locking, idempotency, webhook ledger dedupe), refunds, points, subscriptions, cases, rate limits, POS settings, 8 Edge Functions, guest Supabase adapter | 155/155 SQL checks incl. second-user RLS, 106/106 unit |
| Payments | `PaymentProvider` with a signed fake provider; Stripe hosted-Checkout adapter written from public docs (**not tested against Stripe**) | unit (signature, replay, dedupe) |
| POS | typed `PosAdapter`, POS settings screen (S65) per venue, fake POS that pushes and edits bills | e2e, 15 SQL checks |
| **Halabill POS** (own POS, added 2026-12-03) | PIN-locked tablet register on the same bill guests pay by QR: seats, courses, kitchen/bar routing, kitchen display, discounts and voids with manager PIN, cash/card/QR/split payments, shifts with blind count and X/Z report | 12 e2e, 16 unit, 19 SQL checks; `replica/pos.md` |
| POS additions (2026-12-03) | printers + cash drawer, currency per venue (9 currencies), offline mode, stock with recipes, register on Supabase, card reader via payment partner, UAE e-invoices (PINT AE) for business customers | e2e PRN/CUR/OFF/STK/EINV, SQL 70/80, `replica/pos.md` |
| Menu & guest experience (2026-12-04) | full menu editor (items, options, photos, time windows, suggestions), venue look, dietary filter, pickup counters with order numbers, SMS/email link sharing | e2e MENU/DIET/PICK/LINK, unit, SQL |
| Operations (2026-12-04) | tip pooling, device registry with pairing codes, receipts by email/SMS + print, business credit notes | e2e TIP/DEV/RCPT, unit, SQL |
| Multi-venue | second demo branch, venue switcher in dashboard and staff app, role per venue, data scoped per venue | e2e, unit |
| Research | 260 real public reviews with links, ranked themes, 8 fixes built, positioning | `reviews.csv`, `feedback.md`, `fixes.md` |
| Brand | name **Halabill** (web screening + whois run; trademark checks to run), palette (AA, 0 failures), interim mark, voice, clean sweep | `brand.md` |
| Launch | landing + FAQ, pricing page (placeholders + rationale), store listings within limits, onboarding, UAE plan | `launch/` |
| Deploy prep | preflight gate, `scripts/deploy-supabase.sh`, EAS profiles, static security headers, DNS table | `deploy.md` |

19 bugs found in testing, 18 fixed (including one S1: any signed-in user could page any table's server; and one
S2: in the two-payer race the second guest's total silently dropped to AED 0). One S4 open (modifier names stay
English on the Arabic bill).

## Not done

- Feature parity **86.7%**: 66 of 83 must-haves done, 17 partial, 0 missing. Order in `parity.md`.
- Supabase adapters for the dashboard's older pages, staff, orders and rewards (guest flow, register and the new menu/tips/devices/receipts functions have clients; none run live); `link-reserve` function.
- Network International / Checkout.com adapters; Stripe adapter untested.
- Real OTP sign-in, delivery of email/SMS receipts and invites (queued only), push notifications, guest-side receipt PDF, menu import from a file, photo upload to storage (links only), rewards map, service-worker offline cache, NFC tags tested on hardware.
- Nothing has run against a live Supabase project, a real PSP, a real POS or a real device.
- POS hardware is written but untested on devices (printers, drawer, card reader); Arabic on paper (`replica/pos.md`).
- Guest JS bundle ~295 KB gzip vs the 120 KB target in `architecture.md` (open decision).
- OG/social image; final logo (interim mark in place).

## Only you can do

1. Payment partner merchant account (KYB), test then live keys.
2. Supabase staging + production projects, backups.
3. SMS provider + UAE sender ID for OTP.
4. UAE lawyer: trademark search (classes 9/36/42), privacy policy + terms (PDPL), merchant terms.
5. Register halabill.ae / .com once the search is clear.
6. Apple Developer and Google Play accounts; Expo/EAS project.
7. Email provider with domain verification; error tracking and uptime.
8. For e-invoicing: contract an Accredited Service Provider and have your tax adviser confirm scope and dates.
9. For card readers: register a reader with your payment partner.
8. POS partner programmes; SoftPOS certification with a certified PSP SDK (months).

Not cloneable or licensed, so left out on purpose: the reference's brand, copy, images, testimonials, customer
logos and stats; its restaurant network and offers inventory; PSP licensing, CBUAE and PCI scope; real POS and
SoftPOS certification.

## Where things are

`replica/` (all planning, research and reports) · `apps/web`, `apps/staff`, `apps/diner` · `packages/core`, `api`,
`ui`, `i18n`, `server` · `supabase/migrations`, `supabase/tests` · `e2e/` · `scripts/deploy-supabase.sh`.
