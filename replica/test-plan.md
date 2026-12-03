# Test plan (replica-test)

Date: 2026-12-02. Target: **the clone only** (never the reference app's servers).
Layers: SQL tests on local Postgres 16 (`supabase/tests`), vitest unit tests (`packages/*`), Playwright e2e
against the static web export with the fake backend (`e2e/`, projects **phone** = iPhone 13 viewport, **desktop**).
Every e2e test fails on console errors, page errors and 5xx, and screens are scanned with axe (WCAG 2.1 A/AA,
serious + critical fail the test).

Legend: **A** = automated (where), **M** = manual / browser pass, **—** = not covered yet (reason).

## Guest: Pay at table

| ID | Case | How |
|---|---|---|
| F01-H1 | Scan → bill → Pay it all → no tip preselected → card → receipt (no., TRN, VAT) → back to bill shows "All paid" | A `pay-at-table.spec` |
| F01-E1 | No open bill; unknown QR token | A |
| F01-E2 | "Pay with the card machine" alerts the server (F5) | A (guest side); staff alert covered by `staff.test.ts` |
| F01-E3 | Refresh on S08 keeps the same idempotency key per visit; new visit new key | A unit `store.test.ts` |
| F01-E4 | Offline: Pay disabled, stale banner (F28) | M (browser pass, earlier build log) |
| F01-E5 | Keyboard only through bill → pay | M |
| F02-H1 | Split evenly 3 ways + 10% tip: AED 133.10 + 13.31, remainder 266.20 | A |
| F02-E1 | Rounding: last payer absorbs fils, total closes exactly | A unit `core.test.ts` (split) |
| F02-E2 | N changes after someone paid | A unit (equalShare uses remaining) |
| F03-H1 | Pay for my items: item + its service share | A |
| F03-E1 | Item claimed by another guest mid-selection → ITEM_UNAVAILABLE | A unit `store.test.ts`, SQL `10_money.sql` |
| F03-E2 | Shared dish split 3 ways (fractional qty) | A unit |
| F04-N1 | Amount above remaining refused | A |
| F04-E1 | Junk / emoji / negative / exponent / 3 decimals refused | A |
| F04-E2 | Remainder below venue minimum refused | A unit (customShare) |
| F05-H1 | Two guests tap "Pay it all" together: first holds, second is told the bill changed, no overpay | A (two tabs, same browser, Web Locks) + SQL race in `10_money.sql` |
| F06-H1 | POS adds an item during payment → "The bill was updated" → re-confirm | A (fake POS in second tab) |
| F06-E1 | Payment started on version N rejected on N+1 when the amount no longer fits | A SQL `10_money.sql`, unit |
| F07 | Part payment, table shows part-paid | A unit + M (staff floor) |
| F08-N1 | Declined card: error, nothing taken, remaining unchanged | A |
| F08-E1 | Duplicate webhook captures once (dashboard shows one payment) | A e2e + server vitest + SQL |
| F08-E2 | PSP timeout → unknown → resolved by webhook/poll | A unit (fake) ; real PSP — |
| F09-H1 | 1 star stays private (no public link) | A |
| F09-H2 | 5 stars offer the venue's review link | A SQL `40_guest.sql` |
| TC-BUG-003 | Quick tap on Continue right after the tip screen appears is not lost | A |

## Order-and-Pay, menu, links

| ID | Case | How |
|---|---|---|
| F12-H1 | Menu, search, sold-out badge, axe | A `order-menu-links.spec` |
| F10-H1 | Add item → basket → pay now | A |
| F11 | Pay later → added to the table bill | A unit `orders.test.ts` |
| F11-E1 | Item 86'd between basket and submit; kitchen rejects | A unit |
| F19 | 86 toggle reaches guests | A unit + M |
| F13-H1 | Open-amount link: minimum enforced, hosted checkout with the typed amount | A |
| F13-N1 | Expired and paid links cannot be paid | A + SQL expiry-on-read |

## Dashboard and staff

| ID | Case | How |
|---|---|---|
| F21-H1 | Owner opens all 14 dashboard pages; each passes axe | A `dashboard.spec` |
| F21-N1 | Waiter: no access to staff/settings, no refund form | A |
| F16-N1 | Refund over the refundable amount blocked in UI | A ; server cap: vitest + SQL |
| F16-H1 | Partial refund then full refund; idempotent | A unit `dashboard.test.ts`, server vitest |
| F17 | Reconciliation matched vs mismatched, export CSV | A unit + M |
| F18 | Tips per staff and pooling | A unit |
| F20 | Tables & QR sheet | M |
| F14/F15 | SoftPOS on the fake terminal (staff app) | A unit `terminal.test.ts` + M (Expo web preview). Real tap-to-pay — (needs certified SDK) |
| F30 | Staff alert on capture | A unit |

## Rewards (diner app)

| ID | Case | How |
|---|---|---|
| F23 | Trial with consent, hosted subscription (fake) | A unit `rewards.test.ts` + M |
| F24 | Offer only inside its schedule (Dubai time); member discount server-side | A unit `offers.test.ts`, server vitest |
| F25 | Cancel in one tap; refund within 48 h of a charge | A unit + SQL |
| F26 | Delete account | A SQL (`delete_diner`) + M |

## Cross-cutting

| ID | Case | How |
|---|---|---|
| RTL-1 | Arabic: `dir=rtl`, `lang=ar`, no sideways overflow, axe, on bill/pay/menu/link | A `rtl-marketing.spec` |
| RTL-2 | Arabic keeps western digits for money | A |
| W-a11y | 8 marketing pages: one h1, axe, no overflow | A |
| F27-N1 | Demo request needs contact consent | A e2e + server vitest |
| SEC-1 | Second user sees nothing (bills, items, attempts, receipts, cases, consents, realtime topics) | A SQL `20_rls.sql`, `40_guest.sql` |
| SEC-2 | Client discount ignored; webhook signature + replay window | A server vitest |
| SEC-3 | Card machine only from a guest bound to the table | A server vitest + SQL |
| — | Real PSP (Stripe/Network International) test mode | needs your account and test keys |
| — | Live Supabase project, Realtime across devices | needs your project |
| — | iOS/Android device runs of staff + diner apps | needs EAS dev builds |
| — | Screen reader pass (VoiceOver / TalkBack) | manual, not done |
| — | Slow 3G throttling on guest pages | not done |
