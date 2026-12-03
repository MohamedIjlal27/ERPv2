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

## Not built yet

| Gap | Why it matters | Needs |
|---|---|---|
| Receipt printers and kitchen printers | many kitchens still want paper | ESC/POS over network or a print bridge app; hardware to test |
| Cash drawer kick | drawer opens on cash sale / no-sale | via the receipt printer (ESC/POS pulse) |
| Real card reader | card payments are simulated | certified PSP terminal SDK (see `softpos-integration.md`) |
| Offline mode | Wi-Fi drops during service | local queue + replay with idempotency keys; conflict rules for bills |
| Inventory and recipes | stock counts, auto-86 when out | new tables + menu link |
| Supabase client for the POS | the register runs on the in-browser fake | adapter like `packages/api/src/supabase/guest.ts` + Edge Functions for send/pay |
| Refunds from the register | done from the dashboard today | reuse `refund-create` |
| Native tablet app | browser works; native gives kiosk mode and printers | wrap with Expo (dev build) |
| UAE e-invoicing | the UAE is introducing mandatory e-invoicing for businesses; scope and dates for restaurants to check | tax adviser + an accredited service provider |
| Demo PINs | demo uses 1111–9999, which the real `pos_set_pin` refuses as too obvious | staff set their own PINs |
