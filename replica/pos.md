# Halabill POS

Date: 2026-12-03. Our own point-of-sale, added on top of the clone (the reference doesn't sell its own POS;
it integrates with others).

**The idea:** a POS ticket *is* the table's bill. What a server rings in appears on the guest's phone within a
second, and when a guest pays by QR the register sees it. Venues on Halabill POS need no POS integration at all.

## What's built

| Area | What it does | Where |
|---|---|---|
| Lock screen | Register belongs to one venue; staff sign in with a 4–6 digit PIN; keyboard and touch PIN pad | `/pos` |
| Floor | Tables with open amount, minutes open, server, unsent-item badge; open takeaway and quick-sale tickets | `/pos/register` |
| Ticket | Menu grid with search and sections, modifiers (required/optional), quantity, kitchen notes; seat and course per line; New / Held / Sent / Void states; guest QR orders shown on the same ticket | `/pos/register?ticket=…` |
| Kitchen routing | Send splits new lines by station (food → kitchen, drinks → bar); course 2+ waits until "Fire course N" | core `routeLines` |
| Kitchen display | Tickets per station, oldest first, green → amber → red by age, all-day counts, bump, recall | `/pos/kitchen` |
| Discounts | Line or ticket: 10%, 20%, fixed amount, on the house; reason required; shown on the guest bill | register |
| Approvals | Void after sending, discounts over 10% / fixed / comps, no-sale drawer open, need a manager PIN; each approval logged with who approved | core `posAllowed` |
| Payments | Cash with quick tenders and change; card on the (simulated) terminal with guest-chosen tip; guest QR (shows the table's code, ticket updates live); split evenly; partial payments | pay sheet |
| Move | Move a ticket to a free table (takeaway → table too) | register |
| Shift & cash | Open with a float; paid in / paid out; no-sale; blind count by note and coin at close; X and Z report with cash, card, QR, tips, discounts, voids and over/short | `/pos/shift` |
| Bilingual | English and Arabic (right-to-left), phone and tablet layouts | all |
| Backend | Migration `0006`: line meta on `bill_items`, `pos_tickets`, `kitchen_tickets`, `staff_pins` (bcrypt, never readable), `pos_shifts`, `cash_movements`; functions `pos_set_pin`, `pos_check_pin` (rate-limited), `pos_open_shift`, `pos_cash_move`, `pos_close_shift` (server computes expected cash), `kitchen_bump`; a trigger records each cash sale on the open shift exactly once | `supabase/migrations/20261203000006_pos_register.sql` |

## Tests

- Core rules: 9 unit tests (`packages/core/src/pos.test.ts`): discounts, approvals, routing, urgency, cash, counting sheet.
- Fake backend: 7 flow tests (`packages/api/src/fake/pos.test.ts`): PIN per venue, ticket = guest bill, routing and courses, approvals, cash shift, card split/decline, move.
- Database: 19 checks (`supabase/tests/60_pos_register.sql`): PIN hashing and checks, role limits, one open shift, cash sale once, blind close maths, other org sees nothing.
- Browser: 12 e2e cases on phone and desktop with axe (`e2e/pos.spec.ts`).
- Screenshots: `replica/clone-screens/POS-*.png`.

Issues found while building and fixed before commit: table tiles' spoken names didn't match their visible text
(WCAG 2.5.3); the register overflowed sideways on phones; reopening a ticket on a phone landed on the menu instead of
the ticket.

## Added 2026-12-03 (previously "not built")

| Item | What exists now | Proof | Still needs |
|---|---|---|---|
| Receipt + kitchen printers | ESC/POS encoder (receipts with TRN/VAT/QR, kitchen/bar tickets); transports: on-screen, browser print, USB (WebUSB), serial (Web Serial), Epson ePOS network; auto-print on Send and payment; Printers screen with test print and print log | 5 unit (byte level), e2e PRN-1 | testing on physical printers; Arabic needs raster printing |
| Cash drawer | drawer kick (ESC p) through the receipt printer on cash sales and no-sale; "Test drawer" | unit + e2e PRN-1 | a printer with a drawer port |
| Currency setting | 9 currencies (AED, SAR, QAR, KWD, BHD, OMR, USD, EUR, GBP) incl. 3-decimal dinars; owner-only; refused while bills are open; prices keep face value (no exchange rates); past payments keep their currency; Settings card with VAT suggestion | 5 core unit, fake unit, SQL (`venue_set_currency`), e2e CUR-1 | confirm VAT with a tax adviser per country |
| Offline mode | outbox with idempotent replay in order, temp ticket ids mapped on sync, ring-in / Send (prints locally) / new tickets / cash (receipt + drawer) offline; refusals parked for staff; cash refused if pricing was never cached; "Work offline" switch to try it | 3 core unit, e2e OFF-1 (incl. service charge correct after sync) | card/QR/voids/discounts need the connection by design |
| Stock tracking | stock items, recipes, deduction on Send and on accepting guest orders, auto sold-out and back on, manual 86 respected, receive/waste/count with reasons, low-stock alerts; Stock page | 3 core + 3 fake unit, SQL, e2e STK-1 | supplier orders, costing |
| Register on Supabase | `packages/api/src/supabase/pos.ts` behind `EXPO_PUBLIC_DATA=supabase`; server functions for pricing (matches the app to the fil), ring-in, qty/meta, send/fire, voids/discounts with manager PIN, cash, move, stock, printers, gap-free receipt numbers | 155 SQL checks total (70_pos_server, 80_pos_more) | running it against your Supabase project; the device signs in as a cashier account |
| Card reader | `terminal-charge` function: amount held on the bill first, then the partner's reader; Stripe Terminal adapter (card_present PaymentIntent → reader) with webhook capture; fake terminal for demos; `terminal_devices` accepts countertop readers | server unit (request shape, webhook mapping) | your PSP account, a registered reader, live test |
| UAE e-invoicing | research below; PINT AE (UBL 2.1) invoices for **business** customers from any payment (dashboard → payment → Business invoice); per-year numbering; ASP seam with a demo ASP; `einvoice-issue` function; `e_invoices` table | 5 core unit (totals reconcile exactly), server unit, SQL, e2e EINV-1 | an Accredited Service Provider contract, ASP validation, tax adviser sign-off |

### UAE e-invoicing: what we found (public sources, read 2026-12-03)

- Mandatory dates: ASP appointment by 30 Oct 2026 and go-live **1 Jan 2027** for revenue ≥ AED 50m; ASP by 31 Mar 2027 and go-live **1 Jul 2027** for the rest (MoF Electronic Invoicing Guidelines V2.0/2.1; Ministerial Decisions 243/244 of 2025, 66/168/197 of 2026).
- Format: Peppol **PINT AE** (UBL 2.1 XML), exchanged only through MoF-accredited ASPs (5-corner model).
- **B2C (guest) sales are outside the mandate until a further ministerial decision** (MoF guidelines, as reported by Deloitte, Rödl & Partner and others). Restaurant guest receipts stay simplified tax invoices; business sales (catering, events, corporate dinners) are in scope.
- Penalties exist (Cabinet Decision 173 of 2026); e.g. AED 5,000 per month for not appointing an ASP on time.
- **Check scope and dates with your tax adviser** before relying on this; rules changed several times in 2026.

## Still not built

| Gap | Why | Needs |
|---|---|---|
| Hardware testing | printers, drawer, reader are written to public command sets/APIs only | the devices |
| Arabic on paper | ESC/POS code page 437 prints ASCII; Arabic needs raster images | image rendering of receipts |
| Credit notes (381) | built 2026-12-04 (follows a real refund; demo ASP only) | an Accredited Service Provider to validate the XML |
| Native tablet app | browser works; native gives kiosk mode | Expo dev build |
| Dashboard on Supabase | dashboard/staff/orders/rewards clients still use the demo data | client adapters (SQL exists) |
