# Parity report (replica-diff)

Date: 2026-12-04 (updated; first written 2026-12-03). Compared against the reference as mapped in `replica/recon.md` (public pages, store
listings, help pages, public videos). Parity means "does the same job", not "looks the same": the clone's
brand, copy and visuals are original on purpose.

## Verdict: **not shippable** (yet)

- Feature parity **86.7%** (weighted; must 3, should 2, could 1; partial = half). Was 81.1% before the 2026-12-04 update below, 78.0% before that.
- Must-haves: **66 done, 17 partial, 0 missing of 83**. Partial must-haves still mean not shippable.
- Bugs: no open S1 or S2 (`replica/bugs.md`).
- Most of the remaining partials are blocked on things only the owner can provide (a PSP account, an SMS/OTP
  provider, EAS dev builds, a Supabase project, POS partner access), not on code that is missing here.
- The entrepreneur fixes (no guest fee, no preselected tip, usable points, one-tap cancel with a 48 h refund,
  card-machine option, problem reports, offer schedules, 100% tips copy) are built, so once the gaps close the
  target is **"better than the original"**, not a straight copy.

Excluded from scoring (licensed / not cloneable, `skip`): certified tap-to-pay, real POS integrations, PSP
onboarding/KYC/payouts, CBUAE licensing, multi-country contact, the reference's restaurant network and
offers inventory, the reference's brand/content/stats/testimonials.

## Feature parity by area (weakest first)

| Area | Score | Why |
|---|---|---|
| POS | 100% | typed `PosAdapter`, S65 settings screen, FakePOS; real partner adapters are `skip` (licensed) |
| Digital menu | 68% | no schedules, no per-venue theme; live 86 works in the fake only |
| Backend | 68% | guest flow on Supabase written, other apps still fake; no email receipts |
| SoftPOS | 69% | full flow on a fake terminal; no device registry, no receipt by QR/SMS |
| Payment links | 70% | copy + WhatsApp only; no `link-reserve` Edge Function yet |
| Dashboard | 79% | multi-venue switcher + POS settings done; menu manager is 86/price only |
| Staff app | 88% | venue switcher done; push needs a dev build |
| Rewards | 76% | OTP shape only; no map; native QR scan untested on device |
| Order-and-Pay | 81% | no upsells; POS push via fake |
| Pay at table | 87% | wallets/card via fake hosted page; no receipt PDF; no NFC |
| Marketing | 88% | no customer stories (needs your own) |
| Payments core | 100% | idempotency, ledger, locking, refunds: tested in SQL, server and e2e |

## Missing and partial must-haves, in build order

1. **PSP adapter, real** (wallets + card via hosted checkout): Stripe adapter written, untested; Network International / Checkout.com not written. *Needs your PSP account.*
2. **Supabase adapters for dashboard, staff, orders, rewards** + `link-reserve` function (SQL and RLS exist and pass tests).
3. **Real OTP** for staff and diners (Supabase Auth phone + an SMS provider with a UAE sender ID). *Needs your accounts.*
4. ~~Multi-venue switcher~~ **done 2026-12-03** (dashboard + staff app, role per venue, data scoped per venue).
5. ~~POS integration settings (S65) + typed `PosAdapter`~~ **done 2026-12-03** (fake adapter; partner POSes refused with a clear message).
6. Menu manager: create items, modifiers, schedules, photos (Storage bucket).
7. Venue settings: branding.
8. Receipt PDF + email sending (needs Resend/Postmark + domain).
9. Staff push notifications (EAS dev build).
10. Terminal split by item on device; rewards map; payment-link SMS/email share.

## Layout comparison (structure only)

No pixel comparison was possible or wanted: the reference's guest flow has no public live session, and recon
recorded screen structure from public pages, store screenshots and videos, not images saved to `replica/screens/`.
Scores below compare **regions and hierarchy** (the components recon lists per screen) with the clone at
390×844 and 1366×900 (`replica/clone-screens/`). Colour and type are ignored.

| Screen | Recon components | Clone | Score |
|---|---|---|---|
| S01 Table landing | venue header, EN/AR toggle, action cards | all present | 95 match |
| S02 Bill | lines, VAT, service, totals, paid-by-others, remaining | all present; paid-by-others shown as "Left to pay" | 90 match |
| S03 Split chooser | 4-way segmented control | same 4 options | 95 match |
| S04 Equal | people + shares steppers, preview | same | 95 match |
| S05 By item | selectable lines, part quantities, claimed badge | same | 85 close |
| S06 Custom | AED amount input | same (western digits only) | 85 close |
| S07 Tip | % chips, custom, no tip, staff name | same; **no tip preselected** (deliberate) | 95 match |
| S08 Checkout | summary, member/bank offers, wallets, card, receipt email | no bank offers | 85 close |
| S10 Receipt | receipt card (VAT, TRN), send, PDF | no PDF | 80 close |
| S16 Menu | sticky category tabs, cards, search, dietary filter, sold out | tabs not sticky, no dietary filter | 75 close |
| S21 Payment link | merchant, description, fixed/open amount, expiry, payer fields | same | 95 match |
| S50 Dashboard login | OTP / magic link | demo role picker (OTP UI not wired) | 50 partly |
| S56 Payments | table + filters (method, venue, staff, status) | date + status tabs, free-text search | 80 close |
| S58 Reconciliation | table, mismatch badge, CSV export | same | 90 match |
| S82 Discover (diner) | map toggle, venue cards, filters | list + search, no map | 65 partly |
| S90 Marketing home | products, venue types, CTA | same structure, original copy | 90 match |

**Layout score: 85** (mean of 16 key screens). Page lengths are comparable; the clone's marketing pages are
shorter because they carry no customer logos, stats or testimonials (not ours to use).

## Behaviour diff

| Flow | Reference does | Clone does | Fix or keep |
|---|---|---|---|
| F01 core pay | ~5 taps (inferred from marketing; target to beat 4) | 5 taps: View bill, Pay, You pay, Continue, wallet/card | **fix**: skip S03 when nobody else has paid (Pay → tip directly) = 4 taps |
| F07 tip | reviews report tips preselected | nothing preselected, "Not this time" default | keep (fix F7) |
| Guest fee | reviews report a fee to pay by QR at some venues | no guest fee; "No extra fee" stated on bill + checkout | keep (fix F1) |
| F05 two payers | amount locking (inferred) | amount reservations; second guest told "someone at your table is paying now" | keep |
| F06 bill edited mid-pay | re-confirm (inferred) | "The bill was updated" sheet, payment on old version refused | keep |
| F08 declined | error + retry | error, nothing taken, retry with a new idempotency key | keep |
| Points | reviews: points hard to use | points spendable at checkout, server-checked | keep (fix F4) |
| Subscription cancel | reviews: hard to cancel, charged after | one tap; refund if cancelled within 48 h of a charge | keep (fix F2) |
| Problem with a payment | reviews: no support | "Something wrong?" opens a case with a reference | keep (fix F6) |
| Card machine | waiter brings one | guest can ask for it from the bill; server alerted | keep (fix F5) |
| Remembered between visits | language, member session | language (after hydration), member session (diner app) | same |
| Emails | e-receipt email | not sent (no email provider yet) | **fix** after your email account |
| Offline | inferred cached shell | offline banner, pay disabled; no service worker | partly; add SW cache |

## Top five to build next

(Item 4 below, the menu manager, was built on 2026-12-04; see the update at the end.)

1. Connect a real PSP in test mode (your account) and run F01/F08/F16 against it.
2. Supabase adapters for dashboard/staff/orders/rewards + `link-reserve`; run the e2e suite with `EXPO_PUBLIC_DATA=supabase` against a staging project.
3. Real OTP sign-in (staff, diners) with your SMS provider.
4. Menu manager: create items, modifiers, schedules, photos.
5. 4-tap core flow (skip the split chooser when nobody else has paid) and receipt PDF/email.

## Update 2026-12-03: missing must-haves built

| Must-have | Before | Now | Proof |
|---|---|---|---|
| Multi-venue switcher (staff app) | no | yes | floor pill + More list; `e2e/venues-pos.spec.ts`, `packages/api/src/fake/venues.test.ts` |
| Org > venue structure (dashboard) | partial | yes | sidebar venue switcher, per-venue roles, data scoped per venue; second demo branch (Marina, tables M1–M6, receipts `HLM-`) |
| POS integration settings (S65) | no | yes | `/dashboard/pos`; owner connects/disconnects, owner+manager options and sync; migration 0005 + `supabase/tests/50_pos.sql` (15 checks) |
| POS adapter interface | partial | yes | typed `PosAdapter` in `packages/api/src/types.ts` |

Not changed by this: real POS partner adapters (Foodics, Oracle Simphony, Toast, Lightspeed, Revel) still need each
partner's programme; the screen says so instead of pretending to connect. The Supabase client adapter for the dashboard
is still fake (the SQL and RLS behind it are tested).

**Verdict unchanged: not shippable** while 20 must-haves are partial (mostly PSP, OTP and Supabase adapters).


## Update 2026-12-04: the "complete system" round

| Area | Before | Now | Proof |
|---|---|---|---|
| Menu manager | 86 switch + price only | create/edit/delete items and categories, option groups, photos (link), time windows, "goes well with" suggestions, reorder | 7 core + 7 demo-backend + 4 e2e (MENU-1…4) + 26 SQL checks |
| Item and category time windows | missing | shown to guests ("Available from 07:00 today"), enforced at order time in the guest cart, register and staff app, and by a database trigger | core `menu-edit.test.ts`, SQL |
| Venue look (branding) | missing | accent (AA-checked), tagline, cover, logo; applied to guest pages | MENU-3, SQL contrast checks |
| Upsell suggestions | missing | up to 3 per dish in the guest cart | core + demo backend |
| Dietary filter | search only | vegan / vegetarian / without milk, gluten, eggs, nuts, sesame, fish | DIET-1 |
| Pickup counters | tables only | daily order number, "Ready for pickup" step | PICK-1, SQL |
| Payment-link sharing | copy + WhatsApp | + SMS + email | LINK-1 |
| Tip pooling | schema only | individual / equal pool / by role, exact to the fil | 7 core + 2 backend + 7 SQL + TIP-1/2 |
| Device registry (S69) | missing | Devices page, one-time pairing code, disable/remove, rate-limited pairing | DEV-1/2, SQL |
| Receipts | guest view + send stub | + dashboard and terminal send by email/SMS (queued, masked), print/save as PDF | RCPT-1, SQL |
| Business credit notes | missing | type 381 after a real refund, never more than refunded | 4 core + 2 backend + 8 SQL |
| Supabase | guest + register | + typed client for the new database functions (menu, tips, devices, receipts, look), unit-tested against a stand-in client | 7 adapter tests |

**Layout:** S16 Menu now has a dietary filter (was 75 close, now 85 close); S10 Receipt still has no guest-side PDF.

**Behaviour diff, new rows:** menu at the wrong hour (reference: item shown, order fails late (inferred); clone: item shown with
"Available from…" and cannot be added). Pickup (reference: inferred cashier-called numbers; clone: number on the guest's
phone and a ready step). Tips (reference: reviews say staff lose part of tips to the platform; clone: 100% to staff, pool
rule visible to staff and guests).

**Still blocking "shippable" (17 partial must-haves):** PSP in test mode, real OTP (staff, diners), Supabase adapters for
dashboard, staff, orders and rewards, real email/SMS/push delivery, native QR scan on a device, and the Supabase menu topic.
These need your accounts; see `deploy.md`.

**Verdict unchanged: not shippable.** Score if every blocked item were done: 100% of reference rows.
