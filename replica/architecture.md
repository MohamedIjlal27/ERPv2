# Architecture

Written 2026-11-28 by replica-architect, built from [recon.md](recon.md) and [features.csv](features.csv).
Schema: [schema.sql](schema.sql) (becomes `supabase/migrations/0001_init.sql`). DB smoke tests: [db-tests/](db-tests/).

**Status:** schema verified on local Postgres 16 with Supabase stubs: all 41 tables load, and the money
functions pass the scenarios in §5.6, including a 10-way parallel race on one bill. Not yet run on a real
Supabase project (needs your account).

---

## 1. Stack

| layer | choice | why |
| --- | --- | --- |
| Monorepo | pnpm workspaces + Turborepo | Shared packages across 3 apps, cached builds |
| Apps | **Expo SDK 58** (RN 0.88, React 19.3, Node ≥ 22.13), expo-router, TypeScript `strict` + `noUncheckedIndexedAccess` | Your stack; one codebase for iOS, Android and web |
| Web rendering | expo-router `web.output: "static"` for guest, menu, link and marketing routes; dashboard routes render client-side | Guest page is pre-rendered HTML, fast on slow mobile networks |
| UI | React Native primitives + react-native-web, tokens from replica-design in `packages/ui`; no heavy UI kit on guest routes | The same components on every surface; small guest bundle |
| State/data | TanStack Query + supabase-js v2; Zod schemas shared with Edge Functions | Typed, cached, retryable |
| i18n | `packages/i18n` (ICU messages, EN + AR), `I18nManager`/`dir="rtl"`, `Intl.NumberFormat('ar-AE'/'en-AE', {currency:'AED'})` | Arabic + English with RTL from day one |
| Database | Supabase Postgres + **RLS** on every table | Tenancy enforced in the database, not in app code |
| Auth | Supabase Auth: staff = phone/email OTP; diners = phone OTP; **guests = anonymous sign-in** bound to one table | No accounts needed to pay; RLS still applies to guests |
| Server code | Supabase Edge Functions (Deno) | Everything that talks to a PSP or POS, plus the webhooks |
| Realtime | Supabase Realtime **Broadcast** on private topics (`bill:{id}`, `venue:{id}`), sent from a DB trigger | Live bills without exposing table rows to Postgres Changes |
| Jobs | `pg_cron` (SQL jobs) + `pg_cron` → `pg_net` → Edge Function (PSP polling, recon, receipts) | No extra infrastructure |
| Files | Supabase Storage: `menu-images` (public, resized), `receipts` (private, signed URLs), `qr-sheets` | |
| Payments | `PaymentProvider` interface → **FakeProvider** now; Stripe / Network International / Checkout.com adapters later, **hosted checkout + wallets only** | Card data never touches our code (aims for PCI SAQ A) |
| SoftPOS | `TerminalAdapter` interface → **FakeTerminalAdapter**; real one = PSP native SDK in an Expo **dev build** via config plugin | Can't be certified by us; built as UI + stub |
| POS | `PosAdapter` interface → **FakePOS** (with its own little control panel in dev) | Real vendors need partner programmes |
| Push | Expo Notifications (EAS push) | Staff payment/order alerts |
| Email/SMS/WhatsApp | `MessageSender` interface → console fake; Resend / an SMS provider / WhatsApp Business later | Receipts, links, OTP handled by Supabase |
| Hosting | Web: EAS Hosting (or any static host + CDN); DB/functions: Supabase (pick the region closest to the UAE that Supabase offers) | Static guest pages served from a CDN edge |
| Tests | Vitest (packages), pgTAP + the SQL smoke tests (DB), Playwright + axe (web), Maestro (native) | |

One database, one set of Edge Functions, three Expo apps. No microservices.

---

## 2. Monorepo layout

```
qclub/                                  (repo root = /Users/ijlalfairos/Documents/qClub)
├─ apps/
│  ├─ web/                 Expo Router, web only
│  │  └─ app/
│  │     ├─ (marketing)/   index, products/[slug], integrations, stories, pricing, demo, rewards   static
│  │     ├─ t/[venue]/[table]/   index(S01) bill(S02) pay/split(S03-06) pay/tip(S07) pay/checkout(S08)
│  │     │                       pay/return(S09->S10/S13) review(S11)                              static shell
│  │     ├─ m/[venue]/     index(S16) item/[id](S17) cart(S18) order/[id](S19)                     static shell
│  │     ├─ l/[code]/      index(S21) done(S22)                                                    static shell
│  │     ├─ r/[token]      public receipt
│  │     ├─ privacy/data   (S23)
│  │     └─ dashboard/     (D: S50-S70)  client-rendered, auth-guarded layout, venue switcher
│  ├─ staff/               Expo Router, iOS + Android (dev build): S30-S44
│  └─ diner/               Expo Router, iOS + Android + web: S80-S88
├─ packages/
│  ├─ core/                pure TS, no RN/Node deps (also imported by Edge Functions)
│  │   money.ts (fils math, rounding, AED format) · vat.ts · split.ts (equal/items/custom)
│  │   tips.ts · bill-state.ts · attempt-machine.ts · schemas/ (Zod: API in/out) · errors.ts
│  ├─ adapters/            interfaces + fakes: payment-provider, terminal, pos, message-sender
│  ├─ api/                 typed supabase client, generated DB types, Edge Function client, query hooks
│  ├─ ui/                  tokens, primitives (Button, AmountText, Sheet, DataTable...), RTL helpers
│  ├─ i18n/                en.json, ar.json, formatters
│  └─ config/              tsconfig, eslint, prettier presets
├─ supabase/
│  ├─ migrations/0001_init.sql   (= replica/schema.sql)
│  ├─ seed.sql             demo org, 2 venues, tables, menu, staff, FakePOS bills
│  ├─ functions/           one folder per function (see §4), _shared/ imports packages/core
│  └─ tests/               pgTAP
├─ e2e/                    Playwright (phone + desktop projects, axe)
└─ replica/                recon, architecture, design... (never shipped)
```

`apps/web` keeps guest routes free of dashboard dependencies: dashboard code sits behind
`dashboard/_layout.tsx` and is split into its own async bundle. **Guest JS budget: ≤ 120 KB gzip** for
S01–S10 (checked in CI by replica-test).

Edge Functions import `packages/core` through the `deno.json` import map (`"@core/": "../../packages/core/src/"`).
**Risk:** if the Supabase bundler refuses paths outside `supabase/functions`, a prebuild step copies
`packages/core/src` to `supabase/functions/_shared/core` instead.

---

## 3. Schema summary

41 tables. Full DDL, constraints, indexes, RLS and functions are in [schema.sql](schema.sql).

| group | tables |
| --- | --- |
| Tenancy & staff | organizations, venues, areas, tables, staff_members, staff_roles |
| Guests | guest_sessions |
| Money | bills, bill_items, payment_attempts, payment_item_claims, refunds, receipts, provider_events, tip_pool_rules, tip_allocations, settlements |
| Menu & orders | menus, menu_categories, menu_items, modifier_groups, modifiers, orders, order_items |
| Links & terminal | payment_links, terminal_devices |
| Engagement | reviews, notifications, push_tokens, announcements, missions |
| Rewards | diners, consents, subscriptions, trial_redemptions, offers, voucher_claims, points_ledger |
| Platform | pos_connections, leads, audit_log |

Rules applied everywhere: uuid ids · `timestamptz` UTC · money in **fils** (`bigint *_minor`) + `currency` ·
`org_id` on every tenant row, `venue_id` on venue rows · FK `on delete` chosen per table (money rows use
`restrict`, so a bill with payments can never be deleted) · indexes on every FK and on list sort keys ·
enums for statuses.

**Access model: Postgres RLS (not app-layer checks).**
- Staff: `has_venue_role(venue_id, roles[])` / `has_org_role(org_id, roles[])` (security-definer helpers).
  An owner role with `venue_id = null` covers every venue in the org (multi-venue).
- Guests: anonymous auth user + a `guest_sessions` row (created by the `guest-session` function after the QR
  token checks out) → `guest_can_see_table(table_id)`. A guest can read only their table's open bill and their
  own attempts.
- Diners: `user_id = auth.uid()` on their own rows.
- `provider_events`, `leads`, `trial_redemptions`: no policies, so only the service role can touch them.
- `audit_log`: insert by trigger only; update/delete revoked.
- Money columns on `bills` change **only** through security-definer functions: `reserve_bill_share`,
  `release_reservation`, `capture_attempt`, `apply_bill_totals`. The last three are revoked from clients.

---

## 4. API

Edge Functions = `POST /functions/v1/<name>`. "RLS" = direct supabase-js table access, allowed by policy.
All inputs are validated with the Zod schemas in `packages/core/schemas`. All money in/out is in fils.

### 4.1 Guest (web, anonymous session)

| method path | does | who | input | output | flow |
| --- | --- | --- | --- | --- | --- |
| POST `guest-session` | Check QR/NFC token, create anon session binding, return venue + table + settings | anyone | `{qrToken, locale}` | `{sessionToken, venue, table, settings, menuVersion}` | F01, F12 |
| GET (RLS) `bills?table_id=` + `bill_items` | Read open bill | bound guest | — | bill + items | F01 |
| Realtime `bill:{id}` | Live totals/version | bound guest | — | `bill_updated` | F05, F06 |
| POST `pay-reserve` | Calls `reserve_bill_share`, prices the split in `core/split.ts`, applies the member discount | bound guest | `{billId, billVersion, mode, share, items[], tip, idempotencyKey, offerId?}` | `{attemptId, amount, reservedUntil}` or `BILL_CHANGED / EXCEEDS_REMAINING / ITEM_UNAVAILABLE` | F01–F05 |
| POST `pay-start` | Create PSP hosted session / wallet intent for the attempt (amount fixed server-side), status → pending | owner of attempt | `{attemptId, method, returnUrl}` | `{redirectUrl}` or `{walletPayload}` | F01 |
| GET (RLS) `payment_attempts?id=` | Poll status on return page | owner of attempt | — | status | F08 |
| POST `pay-cancel` | Guest backs out → release | owner of attempt | `{attemptId}` | `{ok}` | F08 |
| POST `receipt-send` | Email/SMS/WhatsApp receipt | owner of attempt, staff | `{attemptId, channel, to}` | `{ok}` | F01 |
| POST `review-submit` | Save rating; returns external URL if ≥ threshold, else alerts staff | owner of attempt | `{attemptId, rating, comment?}` | `{externalUrl?}` | F09 |
| GET static `m/[venue]` + `menu-snapshot` | Menu JSON keyed by `menus.version`, CDN-cached | anyone | `{venueSlug, v}` | menu tree | F12 |
| POST `order-place` | Validate cart against live menu (availability, modifiers min/max, prices), create order; pay-now → reserve | bound guest | `{items[], payMode, idempotencyKey}` | `{orderId, attemptId?}` | F10, F11 |
| POST `link-resolve` / `link-reserve` | Load link; create attempt (checks expiry, status, amount rules) | anyone | `{code}` / `{code, amount, payer}` | link / attempt | F13 |
| POST `data-request` | Export/delete personal data | guest with phone OTP, diner | `{type}` | `{requestId}` | F26 |
| POST `lead-create` | Demo form | anyone (captcha via host or rate limit) | P8 fields + consent | `{ok}` | F27 |

### 4.2 Staff app + dashboard

| method path | does | who | flow |
| --- | --- | --- | --- |
| RLS CRUD venues, areas, tables, menus/categories/items/modifiers, offers, missions, tip_pool_rules | Admin data | owner/manager | F19, F20 |
| POST `qr-sheet` | Render a printable PDF of table QR codes to Storage | owner/manager | F20 |
| POST `staff-invite` / `staff-role` | Invite by phone, grant/revoke role (manager can't grant owner) | owner, manager | F21 |
| RLS read bills, payment_attempts, refunds, tip_allocations, settlements, reviews, orders | Lists | by role (cashier = finance read) | F16–F18 |
| PATCH (RLS) `orders.status` | Accept/reject/serve | waiter, manager | F10 |
| POST `refund-create` | Check `refundable = captured - refunded`, call PSP with idempotency key, status pending | owner, manager (cashier: config flag) | F16 |
| POST `link-create` / `link-cancel` / `link-share` | Payment links | owner, manager, cashier | F13 |
| POST `terminal-start` | Create attempt (channel = terminal) from table bill or amount | waiter, cashier, manager | F14, F15 |
| POST `terminal-result` | Device reports the adapter result; server **still waits for the PSP webhook** before captured | device | F14 |
| POST `bill-close` | Close/void a bill (pushes to POS) | manager, waiter | F07 |
| POST `recon-run` | Recompute a settlement for venue/date | owner, manager, cashier | F17 |
| GET `report-export` | CSV of sales / VAT / tips / refunds for a period | owner, manager, cashier | F17 |
| POST `push-register` (RLS insert push_tokens) | Device push token | any staff | F30 |

### 4.3 Diner app

| path | does | flow |
| --- | --- | --- |
| Auth phone OTP (Supabase) + RLS diners/consents | Profile, consent history (append-only) | F23 |
| POST `sub-start` | One trial per phone hash; create PSP hosted subscription checkout | F23 |
| POST `sub-cancel` | Cancel at period end | F25 |
| RLS read offers (public), voucher_claims, points_ledger, payment_attempts | Discover, wallet | F24 |
| POST `voucher-claim` | Claim an offer | F24 |
| Scan → `guest-session` with diner JWT | Same guest flow; `pay-reserve` applies the member discount | F24 |

### 4.4 Webhooks in

| path | source | handling |
| --- | --- | --- |
| POST `psp-webhook/:provider` | Fake / Stripe / NI / Checkout.com | 1) verify signature (adapter) 2) `insert into provider_events … on conflict do nothing` 3) if inserted, process: `payment.captured` → `capture_attempt`; `failed` → `release_reservation(failed)`; `refund.*` → refunds + negative tip allocation + points reversal; `subscription.*` → subscriptions 4) mark `processed_at`. Always return 2xx after step 2 so the PSP stops retrying; failures go to the retry job |
| POST `pos-webhook/:provider` | FakePOS (real POS later) | Same ledger. `bill.opened/item_added/item_voided/discount/closed` → upsert bill_items → `apply_bill_totals` (bumps version, sheds reservations) → broadcast |

### 4.5 Outbound

| to | when |
| --- | --- |
| PSP (adapter) | `pay-start`, `refund-create`, `sub-start/cancel`, poll |
| POS (adapter) | payment captured → `pushPayment` (marks table paid/closes); order placed → `pushOrder` |
| Push / email / SMS / WhatsApp (`MessageSender`) | payment, order, low review, link paid, receipt |

### 4.6 Jobs

| job | schedule | what |
| --- | --- | --- |
| `expire-reservations` (SQL) | every minute | `reserved` past TTL → expired |
| `psp-poll` (fn) | every 2 min | `pending`/`unknown` older than 2 min → ask the PSP → capture or release |
| `expire-links` (SQL) | every minute | active past `expires_at` → expired |
| `events-retry` (fn) | every 5 min | `provider_events` with `processed_at is null`, backoff, alert after 10 attempts |
| `recon-daily` (fn) | 04:00 Asia/Dubai | build `settlements` per venue for yesterday (business date in venue tz), compare POS total and PSP payout → matched / mismatch |
| `points-earn` | on capture (in webhook) | idempotent `earn:{attemptId}` |
| `trial-reminder` (fn) | daily | 3 days before trial end (consent permitting) |
| `purge` (SQL + fn) | hourly / daily | guest sessions; diners soft-deleted > 30 days → hard delete PII, keep anonymised payments |

### 4.7 Adapter interfaces (`packages/adapters`)

```ts
export interface PaymentProvider {
  id: 'fake' | 'stripe' | 'network_intl' | 'checkout';
  createCheckout(i: { attemptId: string; amountMinor: bigint; currency: 'AED'; idempotencyKey: string;
    methods: ('card'|'apple_pay'|'google_pay')[]; returnUrl: string; merchantRef: string }): Promise<{ redirectUrl?: string; walletPayload?: unknown; sessionRef: string }>;
  getStatus(sessionRef: string): Promise<'pending'|'authorized'|'captured'|'failed'|'cancelled'>;
  refund(i: { paymentRef: string; amountMinor: bigint; idempotencyKey: string; reason: string }): Promise<{ refundRef: string }>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<NormalizedEvent | null>;   // null = bad signature
  createSubscriptionCheckout?(...): Promise<{ redirectUrl: string; sessionRef: string }>;
}
export interface TerminalAdapter {                     // runs on device
  readonly certified: boolean;                         // Fake = false -> UI shows "demo terminal" banner
  isSupported(): Promise<{ nfc: boolean; reason?: string }>;
  collect(i: { attemptId: string; amountMinor: bigint; currency: 'AED' }): Promise<{ result: 'approved'|'declined'|'cancelled'|'timeout'; ref?: string }>;
}
export interface PosAdapter {
  id: string;
  fetchOpenBill(tableRef: string): Promise<PosBill | null>;
  pushPayment(i: { billRef: string; amountMinor: bigint; tipMinor: bigint; ref: string }): Promise<void>;
  pushOrder(i: PosOrder): Promise<{ posRef: string }>;
  closeBill(billRef: string): Promise<void>;
  verifyWebhook(rawBody: string, headers: Headers): Promise<PosEvent | null>;
}
```

**FakeProvider** has a dev page `/dev/fake-psp/[session]` with buttons: approve, decline, 3DS fail, timeout
(no webhook), duplicate webhook, late capture. It never asks for card numbers.
**FakePOS** has `/dev/fake-pos`: open bill, add/void item, discount, close. Both are left out of production builds.

**Totals: 27 Edge Function routes + 2 webhook endpoints + ~20 RLS table surfaces + 7 scheduled jobs (points are earned inline in the webhook).**

---

## 5. Payments state machine

### 5.1 Bill

```
            POS/order opens
                 │
               open ──(capture < total)──► part_paid ──(capture = total)──► paid ──(POS/staff close)──► closed
                 │                            │                               │
                 └──── void (no captures) ◄───┘                               │
   any state ──(paid > total after POS edit or late capture)──► needs_attention ──(refund / POS fix)──► part_paid|paid
```
Invariant (DB check `no_overpay`): `paid_minor + reserved_minor ≤ total_minor` unless `needs_attention`.
At most one open bill per table (partial unique index).

### 5.2 Payment attempt

```
 reserve_bill_share ─► reserved ──pay-start──► pending ──webhook captured──► captured ──refund──► (refunds rows)
                          │                      │  └──webhook failed──► failed
                          │                      ├──guest cancel──► cancelled
                          │                      └──PSP timeout──► unknown ──poll──► captured | failed
                          ├──TTL (10 min)──► expired
                          └──bill edit sheds it──► cancelled (failure_code BILL_CHANGED)
```
- `reserved` and `pending` count toward `bills.reserved_minor`; `captured` counts toward `paid_minor`.
- `pending` is never auto-expired: the PSP might still capture it. The poll job settles it.
- A **late capture** of an attempt that was already released still records the money (it was taken), and
  flags the bill `needs_attention` if that overpays. Staff see a "refund the difference" action.

### 5.3 Bill locking (not a whole-table lock)

The table never "locks" for one guest; other guests keep browsing and paying.
- `select … for update` on the bill row lasts **only the few milliseconds** of `reserve_bill_share`,
  `capture_attempt` or `apply_bill_totals`. That serialises the money math.
- What is "held" is the **amount** (`reserved_minor`) for up to 10 minutes, plus `claimed_qty` for split-by-item.
- Item claims are guarded by the `claim_le_qty` check, so two guests can't both pay for the same dish.
- The guest UI shows remaining = `total − paid − reserved`, live over Realtime.

### 5.4 Idempotency

| where | key | effect |
| --- | --- | --- |
| Guest "Pay" tap | uuid made on the client when the checkout screen opens, kept in `sessionStorage` | `unique (venue_id, idempotency_key)`, so a replay returns the same attempt, never a second reservation |
| PSP calls | `attempt.id` (create), `refund.idempotency_key` (refund) | passed as the PSP's Idempotency-Key header |
| Webhooks | `(provider, event_id)` unique in `provider_events` | duplicate delivery = no-op |
| Capture | `capture_attempt` returns early if already captured | double-processing safe |
| Orders | `unique (venue_id, idempotency_key)` | double-submit safe |
| Points | `points_ledger.idempotency_key` unique (`earn:{attempt}`) | no double points |

### 5.5 Bill changed mid-payment (F06)

1. POS event → `apply_bill_totals` → `version + 1`; reservations shed newest-first only if the new total can't hold them.
2. Broadcast `bill_updated {version}`; open guest screens show S14 with a diff and re-price.
3. `pay-reserve` with an old version → `BILL_CHANGED` → client refetches.
4. A `pending` attempt whose reservation was shed: the guest's PSP session is cancelled through the adapter; if it
   captures anyway → late-capture rule.

### 5.6 Verified locally (Postgres 16, [db-tests/10_money_smoke.sql](db-tests/10_money_smoke.sql))

| scenario | result |
| --- | --- |
| Guest A reserves 200 of 300 AED | reserved |
| A replays same idempotency key | same attempt, `reserved_minor` unchanged |
| Guest B tries "Full" 300 | `EXCEEDS_REMAINING:10000` |
| B reserves remaining 100 | reserved |
| Reserve with stale bill version | `BILL_CHANGED:1` |
| POS lowers total to 250 | version 2, B's newest reservation shed (`BILL_CHANGED`), A kept |
| A's capture webhook delivered twice | paid 200 once, part_paid, one tip allocation |
| Guest not bound to the table | `FORBIDDEN` |
| Same webhook event inserted twice | 1 row |
| **10 parallel connections reserve "Full" on one 500 AED bill** | **exactly 1 succeeds, 9 get EXCEEDS_REMAINING** |

Not yet tested: RLS policies as real `anon`/`authenticated` roles (needs Supabase JWT claims, so pgTAP in replica-backend), Realtime authorisation, cron.

---

## 6. VAT, tips and money rules

- UAE consumer prices are shown **VAT-inclusive** (`venues.prices_include_vat = true`). VAT shown = `round(total × 5/105)`; with exclusive pricing, VAT is added per line. Integer fils, banker's rounding in one place (`core/money.ts`).
- Charges (service charge, and in Dubai the municipality fee on some venues) are configurable lines in `venues.charges`; whether each is VAT-able is a setting. **The defaults must be checked by a UAE tax adviser.**
- Tips sit outside the bill total and go to `tip_allocations` (per staff, or pool). Whether tips are inside VAT scope is a **tax-adviser question**; default = outside.
- Equal split: `floor(remaining / n) × k`; the last payer gets the leftover fils.
- Split by item: item price × claimed qty, plus a pro-rata share of charges/discounts so the item splits add up exactly.
- Receipt shows TRN, VAT amount, charges, tip and payer share. Receipt numbers are sequential per venue.
- Member discount: venue-funded, applied in `pay-reserve`, recorded as `discount_minor` on the attempt; the bill is settled at the full share (the venue absorbs the discount in reconciliation).

---

## 7. The parts that bite

| topic | plan |
| --- | --- |
| Time zones | Store UTC; business date and schedules use `venues.timezone` (Asia/Dubai, no DST). Reports cut at a configurable day-end (e.g. 04:00) for late-night venues |
| Idempotency | §5.4. Webhooks arrive twice and out of order: process by attempt state, not arrival order |
| Race conditions | Bill row lock + DB checks (§5.3); proven with the 10-way race. replica-test adds Playwright two-browser tests |
| Realtime | Private broadcast topics with Realtime Authorization policies; the client resubscribes on reconnect and **refetches the bill** (never trusts a missed event) |
| Offline / slow | Static shell + cached menu (service worker on web); bill fetch with backoff and a "last updated" banner; **Pay disabled offline**; return page polls attempt status if the redirect happened mid-drop |
| Rate limits | Per-IP + per-session limits on `guest-session`, `pay-reserve`, `lead-create`, `review-submit` (counters in Postgres, or the platform's limiter) |
| QR abuse | 96-bit random tokens, rotatable per table; the session expires after 6 h; a session only sees its own table |
| Multi-tenancy | RLS on org/venue; `security definer` helpers set `search_path`; pgTAP test per role per table |
| Files | Menu images ≤ 5 MB, resized to 3 widths; receipts private with signed URLs |
| Search | Menu search runs on the client over the snapshot; dashboard lists use indexed filters, Postgres FTS later if needed |
| Email/SMS deliverability | SPF/DKIM/DMARC on our domain (deploy step); WhatsApp needs approved Business templates |
| PDPL (UAE data law) | Consent per purpose, versioned, append-only; data export/delete; minimal data for guests (no account); processing in-region and the data processing agreement **to confirm with counsel**; diner data is never shared with venues without `partner_sharing` consent |
| PCI | Hosted checkout and wallets only. No PAN, CVV or expiry in any table, log or analytics. Store brand + last 4 from the PSP only |
| SoftPOS | `certified=false` banner on the fake adapter; the real adapter needs a dev build, the PSP SDK, Apple Tap to Pay entitlement / Android device attestation, and PSP approval |
| Audit | Triggers on refunds, roles, venues, menu items, links, tip rules, POS connections, offers, devices |

---

## 8. Build order

Each milestone is shippable. S-IDs from recon.md.

| # | milestone | screens | tables | routes | done when |
| --- | --- | --- | --- | --- | --- |
| **M0** | Scaffold | — | migration 0001, seed | — | pnpm + turbo, 3 Expo apps boot, `supabase start` loads the schema, CI runs typecheck + DB smoke tests |
| **M1** | **Vertical slice: pay a table** (ugly) | S01, S02, S03 (full only), S07, S08, S10 | venues, tables, guest_sessions, bills, bill_items, payment_attempts, provider_events, receipts | guest-session, pay-reserve, pay-start, psp-webhook(fake), FakePOS dev page, FakePSP dev page | Scan seeded QR → FakePOS bill → pay with FakePSP → captured via webhook → receipt. Proves the stack |
| **M2** | Pay-at-Table complete | S04–S06, S09, S11, S13–S15, S20 + Realtime | payment_item_claims, reviews, tip_allocations | pay-cancel, receipt-send, review-submit, psp-poll, expire jobs, pos-webhook | All split modes, two-payer race, bill-changed flow, failed card, offline shell, AR/RTL |
| **M3** | Dashboard money core | S50, S51, S52, S53, S56, S57, S58, S59, S64, S66, S67, S68 | refunds, settlements, staff_*, tip_pool_rules, audit_log | staff-invite, staff-role, refund-create, recon-run, report-export, qr-sheet | Owner onboards venue, prints QRs, sees payments, refunds, reconciles, sees tips per staff |
| **M4** | Digital Menu | S16, S17, S54 | menus, menu_categories, menu_items, modifier_groups, modifiers | menu-snapshot, image pipeline | 86 an item → guest sees sold out within 2 s; schedules; EN/AR |
| **M5** | Order-and-Pay | S18, S19, S55 (+ S43 in M7) | orders, order_items | order-place, POS pushOrder | Pay-now and pay-later orders land on the bill |
| **M6** | Payment Links | S21, S22, S63 | payment_links | link-create/cancel/share, link-resolve/reserve, expire-links | Create → WhatsApp share sheet → pay → expired page |
| **M7** | Staff app | S30–S35, S41, S43, S44 | notifications, push_tokens, announcements | push-register, notification fan-out | OTP login, live floor, alerts, my tips, role-gated tabs |
| **M8** | SoftPOS UI (fake) | S36–S40, S69 | terminal_devices | terminal-start, terminal-result | Full terminal flow on FakeTerminalAdapter, "demo terminal" banner; real-integration doc |
| **M9** | Rewards | S80–S88, S61, S62, S70 | diners, consents, subscriptions, trial_redemptions, offers, voucher_claims, points_ledger | sub-start/cancel, voucher-claim, data-request, points-earn | Trial → discover → claim → scan & pay with discount → points → cancel → delete account |
| **M10** | Marketing + demo | S90–S99 | leads | lead-create | Static bilingual site, demo venue `/t/demo/1` on fake data |
| **M11** | Should/could rows | S12, S42, missions, tip pooling, deposits on links | — | — | per features.csv |
| **M12** | Fixes from replica-entrepreneur | tbd | | | after that step runs |

Real PSP, real POS and real SoftPOS are separate tracks that start once you have the accounts and partners. They plug into the adapters without schema changes.

---

## 9. Summary

- **Stack:** Expo SDK 58 monorepo (web + staff + diner apps) on Supabase Postgres/RLS, Edge Functions, Realtime Broadcast, pg_cron; PSP, POS and terminal behind interfaces with fakes.
- **41 tables, 27 function routes + 2 webhooks + 7 jobs.**
- **Riskiest parts:** (1) money correctness under concurrency and POS edits (designed and smoke-tested, needs pgTAP + e2e); (2) PSP + CBUAE/PCI path, blocked on your accounts and legal advice; (3) SoftPOS and real POS certification, out of our hands.
- **Next step:** `/replica-design`.
