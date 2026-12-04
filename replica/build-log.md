# Build log

All data runs on the in-browser fake (`packages/api/src/fake`), which mirrors the SQL money rules.
Nothing is connected to Supabase or a PSP yet. Verified in the browser at 390 px unless noted.

## 2026-11-28: session 1 (M0 + M1, parts of M2/M4/M6)

| ID | screen | status | notes / what's missing | harder than expected |
| --- | --- | --- | --- | --- |
| M0 | Monorepo scaffold | done | npm workspaces (pnpm not installed; no global changes); Expo SDK 58.1, expo-router 58, TS 6 strict; packages core / api / i18n / ui; 21 unit tests | TS 6 drops `baseUrl`; generated token keys are strings, so added `sp()` |
| S01 | Table landing | done | loading skeleton, invalid code, paused, error + retry; EN/AR toggle. "Order from your phone" card hidden until M5 | |
| S02 | Bill | done | live via BroadcastChannel; empty, no bill, error + retry, stale banner, offline (pay disabled), paid-by-others progress (mirrors in RTL) | |
| S03-S06 | Split | done | full / equal (people + shares) / by item (portions, paid items locked) / custom (Arabic digits) with inline errors | Item portions needed fractional claims in core + fake |
| S07 | Tip | done | presets from venue, custom, "Not this time" equal weight, "Goes to {server}" | |
| S08 | Checkout | done | summary, receipt email, Apple Pay / Google Pay / card buttons → FakePSP; offline blocks paying; idempotency key per visit | Real wallet buttons must come from the PSP SDK (brand rules) |
| S09/S10/S13 | Return | done | polls attempt; success + receipt (TRN, VAT content, no.), failed (retry), still checking (PSP timeout), cancelled by bill change | Receipt PDF not built |
| S11 | Review | done | 5 stars, ≥4 → external review link, <4 → private comment | Staff alert on low rating needs the staff app |
| S14 | Bill changed | done | verified: FakePOS in a second tab adds an item → sheet with new remaining | |
| S15 | Settled | done | | |
| S16 | Menu | partial | categories, search, sold out, tags, allergens note, EN/AR. No dietary filter | |
| S17 | Item detail | partial | read-only modifiers / allergens; selection + add-to-order is M5 | |
| S18/S19 | Cart / order status | not started | M5 | |
| S20 | Errors | done | shared StateView with reference code | |
| S21/S22 | Payment link + result | done | fixed and open amount, min amount, name/phone, expired / paid / cancelled / not found; verified paying a link through FakePSP | Link creation is a dashboard screen (M6 rest) |
| S23 | Manage my data | not started | M9 | |
| dev | Fake PSP / Fake POS | done | approve, decline, timeout, duplicate webhook / add, void, discount, close, reset | |
| S30-S44 | Staff app | not started | M7/M8 | |
| S50-S70 | Dashboard | not started | M3 | |
| S80-S88 | Diner app | not started | M9 | |
| S90-S99 | Marketing | stub | S90 is a demo index page only | |

### Issues found and fixed this session
- Missing React list keys in bill charge lines.
- Field ids from a module counter could mismatch between SSR HTML and hydration → `useId`.
- Duplicate heading on the tip step; menu search icon misaligned.

### Open issues (carry to replica-test)
1. **Guest JS budget not met.** Static export with tree shaking: entry 287 KB + common 41 KB gzip (~330 KB) vs the 120 KB target. The size is the framework baseline (expo-router ≈ react-navigation, react-native-web, react-dom); app code is small. The pre-rendered HTML paints header + skeleton before JS, so first paint is fast, but time-to-interactive on slow 3G is not. Options: (a) accept and measure real TTI, (b) trim expo-router/web deps, (c) render guest routes with a lighter web-only stack (breaks "one codebase" for those routes). **Needs your decision.**
2. Tree shaking relies on `EXPO_UNSTABLE_*` flags (set in the `export` script). Without them the shared chunk is 263 KB gzip.
3. Static HTML renders in light mode; dark-mode users may see a light flash before hydration.
4. Fonts load from Google Fonts in dev; self-host subsetted woff2 before launch.
5. Screenshots for replica-diff not saved to `replica/clone-screens/` (the browser tool doesn't write files); Playwright in replica-test will capture them.
6. Production rewrite rules needed: `/t/*` → `/t/[token].html` family, `/l/*` → `/l/[code].html`.
7. `/dev/*` routes must be excluded from production builds.

## 2026-11-28: session 2 (M3 dashboard + parts of M4/M6)

Data: the fake gained stateful venue settings, tables, staff, menu, refunds, an audit log and 14 days of deterministic payment history (`packages/api/src/fake/history.ts`). Role rules live in `packages/core/src/permissions.ts` (mirrors the RLS intent) and are enforced inside the fake, not just hidden in the UI. Tests: 29 passing (core 21, fake guest 4, fake dashboard 4).

| ID | screen | status | notes / what's missing | harder than expected |
| --- | --- | --- | --- | --- |
| S50 | Sign-in | partial | **demo role picker only**; real phone/email OTP is replica-backend | |
| shell | Nav + guard | done | sidebar ≥1024, scrollable chips on phones; nav items hidden by role; direct URL to a gated page shows "no access"; signed-out redirect | |
| S51 | Overview | done | 6 KPIs, sales-by-day bars with screen-reader text, payment methods, empty period | |
| S56 | Payments | done | range, status, search; waiter sees own tables only | |
| S57 | Payment detail + refund | done | VAT content, refunds history, rating/comment; partial/full refund with confirm, cap, idempotency, role check; verified in browser | Real refunds are pending until the PSP webhook; fake settles instantly |
| S58 | Reconciliation | partial | per Dubai business day; matched / mismatch / open; fee rate is a 2.5% placeholder; POS totals and payouts are simulated | Needs real POS EOD + PSP payout data |
| S59 | Tips | done | per staff; waiters see own row; refunded payments excluded | Pooling rules UI not built |
| S60 | Reviews | done | distribution + feed, private vs public routing | |
| S53 | Tables & QR | done | add table/area, assign server, live open-bill status, 12 QR codes, A4 print sheet | First load compiles the QR lib (blank for a few seconds in dev) |
| S54 | Menu manager | partial | 86 toggle (waiter+) reaches guest menus live; price edit (manager+); no create/modifiers/schedules/photos | |
| S63 | Payment links | done | create fixed or open+minimum, expiry 1/7/30 days, copy, WhatsApp share URL, cancel | SMS/email share later |
| S64 | Staff & roles | partial | add, change role, remove/restore; owner-only guard; can't edit self; real SMS invite is backend | |
| S66 | Settings | partial | tip presets, service %, minimum payment, review threshold + URL with shared validation; no branding/hours | |
| S67 | Reports | done | CSV for payments+VAT, tips, reconciliation (UTF-8 BOM so Excel shows Arabic) | |
| S68 | Audit log | done | entries for refunds, roles, staff, menu, links, tables, settings | |
| S52, S55, S61, S62, S65, S69, S70 | venues, orders, customers/club, campaigns, POS integrations, terminal devices, rewards insights | not started | | |

Verified in browser: sign-in redirect, manager overview, refund AED 20 (part refunded + history), waiter nav/permission denied/own tips, owner reconciliation + tables/QR in Arabic RTL, payments at 390 px, dashboard 86 toggle persisted and audited (guest menu now live-reloads).

New open issues:
8. Metro hit `EMFILE: too many open files` during heavy file writes (no watchman); installing watchman (`brew install watchman`) usually fixes it. Not changed on your machine.
9. Dashboard copy is inline bilingual (`L({en, ar})`); move to the message catalog before translation review.
10. Seeded history only exists in the fake; real data needs replica-backend.

## 2026-11-28: session 3 (M7 staff app + M8 SoftPOS UI on a fake adapter)

`apps/staff`: Expo SDK 58, expo-router stack + bottom tabs, iOS/Android config (`com.example.tablepay.staff`, placeholder until replica-brand), web target for previewing on port 8082. Data: `staff` API + `createTerminal()` in `packages/api`; notifications are generated on capture and on low ratings. Tests: 31 passing (+2 terminal flow).

| ID | screen | status | notes / what's missing | harder than expected |
| --- | --- | --- | --- | --- |
| S30 | Sign-in | partial | phone + "send code" shape, demo staff picker; real OTP in backend | |
| S31 | Venue switcher | not started | single demo venue | |
| S32 | Live floor | done | my tables / open / all, status pill + colour + border, remaining, minutes open, live updates, pull to refresh | |
| S33 | Table detail | done | lines, total/paid/held/left, needs-attention explainer, take payment | |
| S34/S35 | Alerts + announcements | done | unread badge on tab, mark all read, type icons, relative time | |
| S36-S40 | Terminal flow | done (fake) | table bill or typed amount → all / evenly / amount → guest tip → tap animation (cancel) → paid / declined / timeout / cancelled; holds use the same reserve rules as QR; demo-outcome picker; "Demo terminal" warning always shown | Real tap-to-pay: see replica/softpos-integration.md |
| S41/S42 | My tips + missions | done | | |
| S43 | Order alerts | not started | waits for Order-and-Pay (M5) | |
| S44 | More / manager home | done | role-gated today KPIs, quick sold-out switches, language, demo "guest pays" tool, sign out | |

Verified in the browser at 390 px (web target): sign-in redirect, Ravi's floor, table 12 detail, terminal charge with a 10% tip (AED 399.30 + 39.93 = 439.23) → Paid + receipt no., table auto-closed to Free, alert + unread badge, tips + missions, Arabic RTL floor and tab bar.

**Not verified on a real phone or simulator.** No dev build was made (needs your Apple/Google/EAS accounts for device builds; the simulator path needs Expo Go or a local Xcode build). Native-only behaviour (haptics, `I18nManager` RTL restart, push) is untested.

New open issues:
11. The staff app's web preview has its own demo data (different origin from the guest web app), so a guest payment on :8081 doesn't show on :8082. Supabase fixes this; until then use the "Guest pays at table" demo tool.
12. Dev-only warning `ROUTE_NAMES_CHANGED was not handled` on the tabs navigator (web). Harmless; investigate with a native run.
13. OS push notifications (Expo Notifications + EAS credentials) not wired; the in-app feed works.

## 2026-11-28: session 4 (M5 Order-and-Pay)

Core: `priceLine()` validates modifiers (required/max/availability/qty) and prices from the live menu; `canMoveOrder()` order state machine (+3 tests). Fake: `orders` API. Orders join the table's bill (bumping its version, so open pay screens see "bill updated"), are idempotent per key, notify the table's server, and re-price on the server. Rejecting voids unpaid lines and flags paid ones for refund (+3 tests). Tests: 37 passing.

| ID | screen | status | notes |
| --- | --- | --- | --- |
| S17 | Item detail | done | radio/checkbox groups, required preselect, max picks, sold-out modifiers disabled, qty, kitchen note, live price, inline group errors |
| S16 | Menu | done | + sticky "View order · n · AED" bar |
| S18 | Cart | done | per-table cart in sessionStorage, qty edit/remove, live-menu revalidation (sold-out lines removed with a banner), pay now / pay later, offline blocks ordering |
| S19 | Order status | done | live stepper (sent → accepted → preparing → served), rejected + refund-needed, pay this order, view bill, order more |
| S55 | Dashboard orders | done | active/all, accept / preparing / served / reject, paid state, refund-needed banner |
| S43 | Staff orders tab | done | badge for new orders, same actions; waiters see their tables |

Verified in browser: shakshuka + gluten-free + feta = AED 53.00 (sold-out avocado disabled) → cart → pay now preselected the order line at AED 58.30 (53 + 10% service) → dashboard showed the new order → manager accepted → guest status showed "Accepted". Fixed: the cart called the items subtotal "Bill total"; it now says "Items" and explains the service charge.

Not done: upsell suggestions, counter pickup flow, real POS order push, kitchen display screen.

## 2026-11-28: session 5 (M9 rewards membership)

`apps/diner` (Expo SDK 58, iOS/Android/web, `com.example.tablepay.rewards`, camera permission strings). Data: `rewards` API in the fake. Member discount is recomputed on the server inside `reserve` from the signed-in diner (the client only asks), venue-funded (bill counts the full share), shown on checkout and receipt; points are earned once per captured payment. Tests: 40 passing (+3 rewards).

| ID | screen | status | notes |
| --- | --- | --- | --- |
| S80 | Onboarding | partial | name, phone (OTP shape only), 4 consent purposes (required one + 3 optional, off by default), demo sign-in |
| S81 | Free trial | done (fake PSP) | one trial per phone hash, hosted-checkout stand-in, single-use session |
| S82 | Discover | partial | list + search; no map |
| S83/S84 | Venue + vouchers | done | members-only gating, claim once |
| S85 | Scan & pay | partial | CameraView + permission states (ask / settings) + manual code; opens the guest page; native scanning untested |
| S86 | Wallet | done | points, savings, history |
| S87 | Profile / subscription | done | free month / active / cancelled-until-date, cancel with confirm, resume, language |
| S88 | Privacy | done | consent switches (append-only history), JSON export, delete with typed confirmation (scrubs PII, cancels, unlinks payments) |
| S08 | Guest checkout member box | done | demo member sign-in on the guest page; discount line; receipt line added |
| S61/S62/S70 | Club, campaigns, rewards insights (dashboard) | not started | |

Verified in browser: guest web: demo member sign-in at checkout → 20% off AED 399.30 = −79.86 → paid AED 319.44; capture recorded discount 7986 and +399 points. Diner app: sign-up with only the required consent → free month via fake checkout → member Discover → voucher saved → cancel (benefits until 28 Dec) → consent toggle appended → delete account (PII scrubbed, signed out) → Arabic wallet. Fixed: receipt was missing the member-discount line; consent "latest" picked the wrong row on equal timestamps (now append order).

Open: the diner app's web preview has its own demo data (separate origin); points redemption; map view; real subscriptions/renewal reminders; dashboard rewards insights.

## 2026-12-02: entrepreneur fixes F1–F8 (from replica/fixes.md)

| fix | status | where |
| --- | --- | --- |
| F1 no guest fee, stated | done | bill footer + checkout note; there is no fee setting anywhere |
| F2 tip never preselected | done | guest tip defaults to "Not this time"; settings copy; no default-tip option |
| F3 no sign-up in payment flow, reminder, no-fee cancel, 48 h refund | partial | guest page never starts a subscription; diner profile shows a reminder banner in the last 3 days; cancel within 48 h of a charge refunds and ends now (tested); a real push/SMS reminder needs the backend |
| F4 spend points anywhere | done | "Use points" at checkout (server re-checks balance, deducts once on capture, 12-month life); wallet explains it (tested) |
| F5 card machine button | done | guest bill → alert to the table's server (verified) |
| F6 report a problem | done | receipt form → CASE-xxxx reference, manager alert, dashboard "Guest cases" with resolve (verified) |
| F7 100% tips to staff | done | staff My tips + dashboard tips copy |
| F8 offer windows | done | diner venue chips (valid now / days + hours); member discount only inside the window (tested) |
Tests: 43 passing (+3).

## 2026-12-02: marketing site (M10) + staff bill builder

| ID | screen | status | notes |
| --- | --- | --- | --- |
| S90 | Home | done | positioning A from fixes.md; original copy EN/AR; verified at 1280 px |
| S91 | Product pages ×6 | done | static params; terminal page states it is not live |
| S92 | Integrations | done | honest status: only standalone/WhatsApp/CSV "available", every POS/PSP "planned" |
| S93 | Customer stories | not built | no own customers yet; never reuse the reference's stories |
| S94 | Book a demo | done | consent required; lead stored (verified) |
| S96 | Demo hub | done | moved to /demo |
| S97 | Use cases | done | |
| S98 | Pricing | placeholder | numbers come from replica-launch |
| S99 | Privacy / terms | draft | marked not in force; need UAE counsel |
| staff | Bill builder | done | table → Add items / Start a bill, entered orders auto-accepted (for venues without a POS) |

## replica-backend (2026-12-02)

| Item | Status | Notes |
|---|---|---|
| Migrations 0001–0004 | done | 66 DB checks pass on local Postgres 16 |
| Server handlers + providers | done | 58 vitest tests pass (incl. offers) |
| supabaseRepo | written | typechecked, not run live |
| Edge Functions | bundled | 8 × ~686 KB, smoke-tested (signature, auth, CORS) |
| Client guest adapter | written | env switch; fake build excludes supabase-js (bundle unchanged) |
| card-machine | fixed | now requires the guest to be bound to the table |
| npm audit | partly | critical fixed; 3 moderate in Expo CLI tooling remain |

## replica-test (2026-12-03)

62/62 e2e (phone + desktop, axe, console/5xx guard), 58/58 unit, 66/66 SQL. 12 bugs found, 11 fixed (incl. S1 card-machine authorisation, S2 silent re-pricing in the two-payer race), 1 S4 open. See replica/bugs.md, replica/test-plan.md, replica/clone-screens/.

## replica-diff (2026-12-03)

Feature parity 78.0%, layout 85, must-haves 59/22/2 (done/partial/missing). Verdict: not shippable until the PSP, OTP and Supabase adapters land. See replica/parity.md.

## replica-brand (2026-12-03)

Name Halabill (screening only; trademark checks to run), interim plate+h mark on all app icons/favicons, voice pass on key strings, sweep clean. See replica/brand.md.

## replica-launch (2026-12-03)

Landing FAQ added, pricing page built (placeholders + rationale), store listings for staff + Rewards apps checked against limits, onboarding and UAE launch plan. See replica/launch/. 62/62 e2e still pass.

## replica-deploy (2026-12-03)

Preflight run: tests/builds/sweep/listing pass; parity must-haves, legal pages and trademark fail. Verdict NOT READY. EAS profiles, scripts/deploy-supabase.sh and static headers prepared. See replica/deploy.md.

## Missing must-haves (2026-12-03)

Multi-venue (second branch, switcher in dashboard + staff app, role per venue, data scoped per venue) and POS settings S65 (typed PosAdapter, owner connect, options/sync, log; migration 0005). 72/72 e2e, 62/62 unit, 81/81 SQL. Parity 81.1%, 0 missing must-haves, 20 partial. BUG-013 fixed.

## Halabill POS (2026-12-03)

Own POS on the shared bill: /pos lock, register (floor, tickets, seats, courses, discounts, voids with manager PIN, cash/card/QR/split, move), /pos/kitchen display, /pos/shift (float, paid in/out, blind close, X/Z). Core rules + fake backend + migration 0006. 86/86 e2e, 76/76 unit, 100/100 SQL. See replica/pos.md.

## Visual redesign v2 (2026-12-03)

New tokens (cool neutrals, emerald, Inter), restyled primitives, marketing hero with phone preview, dashboard chart/figures, guest shell; fixed half-applied dark mode and tabular-figure spacing. 86/86 e2e, 76/76 unit, 100/100 DB. See replica/redesign/.

## POS completion (2026-12-03)

Currency per venue, printers + drawer, stock, offline mode, register on Supabase (migrations 0007–0008), card reader (terminal-charge), UAE e-invoices (0009, einvoice-issue). 96/96 e2e, 106/106 unit, 155/155 SQL, 10 functions. Fixes: dialogs under the page (portal), offline cash without cached pricing, no receipt numbers on the database side.

## Complete-system round (2026-12-04)

Menu editor + time windows + venue look + upsells + dietary filter + pickup counters; tip pooling, device registry, receipts by email/SMS + print, business credit notes; migration 0010 and `supabase/tests/90_ops_modules.sql`; typed Supabase client for the new functions. 120/120 e2e, 154/154 unit, 265/265 SQL. Parity 86.7%, 66 of 83 must-haves done. Six bugs found and fixed (BUG-014 to BUG-019), including a missing row-security policy and a rate limit that never counted.
