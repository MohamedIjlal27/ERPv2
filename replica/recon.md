# Recon map: restaurant payments platform (reference: qlub.io, UAE)

Written 2026-11-28 by replica-recon. **Clean-room:** this file records features, flows and patterns only.
It contains no qlub code, copy, logos, images, testimonials, customer names or marketing stats.
Every claim either cites a public source below or is marked **[inferred]**.

---

## 0. Scope

| question | answer |
| --- | --- |
| App | qlub (qlub.io/ae/en), a UAE restaurant payments platform |
| Platforms | Guest web (no install, opened from a QR code) · staff/owner app (iOS + Android) · restaurant web dashboard · diner rewards app (iOS + Android, web fallback) · marketing site |
| Slice | All six products plus the dashboard: Pay-at-Table, Order-and-Pay, Digital Menu, Payment Links, SoftPOS Terminal, Rewards membership, Restaurant dashboard, POS integration layer |
| Who it's for | A white-label-free, original product to sell to UAE restaurants, cafes, hotels, lounges and pool/beach venues |
| Stack (given) | Expo SDK + expo-router, TypeScript strict, monorepo; Supabase (Postgres + RLS, Auth, Storage, Edge Functions, Realtime) |

---

## 1. Sources

All were read once, at human speed, through Firecrawl. No logins, no paywalls, no JS bundles, no network-call logging.

| # | source | URL | what it gave |
| --- | --- | --- | --- |
| P1 | Marketing home (UAE) | https://qlub.io/ae/en | Product list, nav, 3-step onboarding pitch, multi-country contact list, ISO 27001 claim, data-privacy links |
| P2 | Pay-at-Table page | https://qlub.io/ae/en/pay-at-table | Scan → split (equal / by item / custom) → tip → pay (Apple Pay, Google Pay, cards) → review. Add-ons: menu link, real-time payment notifications, post-payment marketing, e-receipts |
| P3 | Order-and-Pay page | https://qlub.io/ae/en/order-and-pay | Table/counter/poolside ordering, modifiers, allergen flags, live menu sync, POS or standalone, order alerts, upsell. Has a "live demo" link |
| P4 | Digital Menu page | https://qlub.io/ae/en/digital-menu | Real-time price/special edits, item **and category** availability schedules, one-click hide out-of-stock, brand theming |
| P5 | SoftPOS / "Smart Integrated Terminal" page | https://qlub.io/ae/en/softpos-terminal | Handheld: retrieve bill from POS, split, preset tips, auto-close table in POS, standalone mode, digital receipt also sendable from dashboard, review prompt with low-rating staff alert, fast end-of-shift reconciliation. Page also shows an "enter bill amount" widget |
| P6 | POS integrations directory | https://qlub.io/ae/en/integrations/pos-systems | Searchable list (~107 entries), country filter, "load more", "don't see yours → contact" CTA. Names include Oracle Micros/Simphony, Revel, Squirrel, LS Retail, iiko/Syrve and others |
| P7 | Rewards page (UAE) | https://qlub.io/ae/en/qlub-plus | Diner membership: discover → claim → scan & pay → discount auto-applied; bank-card offers stack; free first month then monthly fee; cancel any time in app; vouchers are free to claim; discount applies to whole bill. Restaurant-side partner pitch with a dashboard (new diners, repeat visitors, avg spend per cover, covers, discounts redeemed) |
| P8 | Book-demo page | https://qlub.io/ae/en/book-demo | Lead form: tables bucket (none / 0-10 / 11-20 / 21-40 / 40+), product interest (Pay at Table, Order & Pay, SoftPOS, Payment Links, Digital Menu, Beauty, Other), POS system, contact + phone with country code, consent line. "Team will reach out" after submit |
| P9 | Success stories index | https://qlub.io/ae/en/success-stories | Card grid (image, logo, blurb, "explore more"); no filters. Venue types: fine dining, buffet, casual. **Content not used.** |
| P10 | App Store: diner app | https://apps.apple.com/ae/app/qlub-dining-offers-rewards/id6736754041 | Discover venues with offers, promotions, transaction history + wallet balance, quick-service ordering, scan-to-pay; EN + AR; iOS 17+. v5 (Aug 2026) was a full redesign. Collects name/phone/email |
| P11 | App Store: business app | https://apps.apple.com/ae/app/qlub-business-app/id6740544190 | Staff/manager iPhone app: real-time payment notifications, table activity, notification history, announcements tab, multi-restaurant/multi-product notifications for brand managers, OTP login, **role-based screens**, waiter mode with tips tracking, live floor view, "missions"; manager mode with rewards/campaign wizard and loyalty tiers/segments/members ("club") |
| P12 | Stripe partner directory | https://stripe.partners/directory/qlub | QR **or NFC** table tags; staff see payments in real time; payments auto-synced to POS; Order-and-Pay supports pay-now **or pay-after-meal**; Payment Links sent via email/WhatsApp/SMS |
| P13 | Stripe customer story | https://stripe.com/customers/qlub | Built on a PSP marketplace model (connected accounts per restaurant, KYC by the PSP), PSP terminal + tap-to-pay on phones and Android POS handhelds, one integration across markets, restaurants live in ~1 day |
| P14 | Third-party comparison (UAE) | https://menuthere.com/best-online-ordering-systems/uae | Pricing is **quote only** (no public pricing page); revenue comes from payment processing. Competitor list: Foodics, Sapaad, Blink, Deliverect, Syrve, ordable, Restroworks, Petpooja, Menuthere |
| P15 | Search snippet, r/dubai | https://www.reddit.com/r/dubai/comments/1v74xpy/qlub_in_all_restaurants/ | Snippet only (page unreadable by Firecrawl): diners notice a **fee added for paying through the QR page**. Unverified; feeds replica-entrepreneur |

**Gaps (recorded honestly):**
- **No public help centre or docs found.** Dashboard screens are inferred from marketing pages, the business-app changelog and the PSP case study. Confidence on dashboard internals is medium at best.
- **No pricing page.** Quote-only (P14, P8).
- **Google Play listings not found** through search; Android parity assumed from the "Get it on Google Play" button on P7.
- **No screenshots saved** to `replica/screens/` yet. Firecrawl text was enough for recon; replica-diff will need reference screenshots, taken by the user at human speed.
- **Payment Links has no dedicated page** (`/payment-links` returns 404); features come from P1, P8, P12.
- Out of reference scope but seen: a "for Beauty" vertical (salons) and other countries. Logged as `could`/`skip`.

---

## 2. Surfaces

| code | surface | target | users |
| --- | --- | --- | --- |
| G | Guest web | Expo web, static-first routes `/t/[venue]/[table]`, `/m/[venue]`, `/l/[linkId]` | Diners, no install, no account |
| D | Dashboard | Expo web (desktop-first) | Owner, manager, cashier (read-only finance) |
| M | Staff app | iOS + Android (dev build for SoftPOS) | Waiter, cashier, manager |
| R | Diner rewards app | iOS + Android + web | Members |
| W | Marketing site | Expo web, static | Prospects |

---

## 3. Screen inventory

States key: E empty · L loading · F filled · X error · O offline / slow · P permission denied · M mobile · R RTL.
"Seen" means evidenced by a source; everything else in the states column is required by the brief and must be built.

### 3.1 Guest web (G)

| ID | screen | route / how you get there | purpose | key components | states (seen → required) |
| --- | --- | --- | --- | --- | --- |
| S01 | Table landing | scan QR/NFC → `/t/:venue/:table` | Resolve venue + table, show options | VenueHeader, LangToggle (EN/AR), ActionCards (View bill / View menu / Order) | F (P2,P3) → L, X invalid code, O, R, venue closed |
| S02 | Bill | S01 → View bill | Show live bill from POS | BillLineList, VatLine, ServiceChargeLine, Totals, PaidByOthersBanner, RemainingAmount | F (P2) → E no open bill, L, O stale banner, X POS down, **bill changed**, fully paid |
| S03 | Split chooser | S02 → Pay | Pick how much to pay | SegmentedControl: Full / Equally / By item / Custom | F (P2) |
| S04 | Split equally | S03 | N people, pay K shares | Stepper (people), Stepper (my shares), AmountPreview | F (P2) → X shares > remaining |
| S05 | Split by item | S03 | Tick items (incl. part-quantities) | SelectableLineItem, QtySplitter, ItemClaimedBadge | F (P2) → item already paid by another guest |
| S06 | Custom amount | S03 | Enter any amount ≤ remaining | AmountInput (AED, Eastern/Western digits) | F (P2) → X over remaining, below minimum |
| S07 | Tip | after S03–S06 | Tip prompt | TipPresetChips (%), CustomTip, NoTip, StaffAttribution ("for {server}") [inferred] | F (P2,P5) |
| S08 | Checkout | after S07 | Summary + pay method | Summary (share, VAT portion, tip, discounts), OfferRow (membership + bank offers, P7), WalletButtons (Apple/Google Pay), CardButton → hosted checkout, ReceiptEmail/phone (optional) | F (P2,P7) → **lock lost**, amount changed, offer ineligible |
| S09 | Processing | hosted PSP page / wallet sheet | Card entry + 3DS on PSP side | Spinner, "Don't close" note | L → timeout, returned without result |
| S10 | Success / receipt | PSP return | Confirmation, e-receipt | ReceiptCard (VAT breakdown, TRN), Send receipt, Download PDF | F (P2,P5) → receipt send failed |
| S11 | Review prompt | after S10 | Star rating; high → public review link; low → private feedback + staff alert | StarRating, FeedbackTextarea, ExternalReviewButton | F (P2,P5) → skipped |
| S12 | Post-payment promo | after S10/S11 | Restaurant promo / rewards upsell | PromoCard, JoinRewardsCTA | F (P2) → none configured (hide) |
| S13 | Payment failed | PSP decline/cancel | Retry or change method | ErrorPanel, RetryButton, ChangeMethod | X (required) |
| S14 | Bill changed | Realtime event while S03–S09 | Explain change, recompute | DiffList (added/removed items), ContinueButton | required |
| S15 | Table settled | remaining = 0 | Close state | SettledPanel, ReceiptLink | required |
| S16 | Menu home | S01 → Menu, or `/m/:venue` | Browse live menu | CategoryTabs (sticky), ItemCard, SearchField, DietaryFilter, AvailabilityBadge | F (P3,P4) → E, L skeleton, O cached, category hidden by schedule |
| S17 | Item detail | S16 → item | Modifiers, allergens, notes | ImageOrPlaceholder, ModifierGroup (required/optional, min/max), AllergenChips, NoteField, QtyStepper, AddToCart | F (P3) → sold out, modifier invalid |
| S18 | Cart | S16/S17 | Review order | CartLine, EditModifiers, UpsellRow, PayNow vs Add to tab | F (P3,P12) → E, item went out of stock |
| S19 | Order status | after order placed | Track order | StatusStepper (sent → accepted → preparing → served), Pay now / Pay later | F (P3) → rejected by kitchen, POS push failed |
| S20 | Error / offline / bad QR | any | Recover | ErrorIllustration (original), RetryButton, CallStaff | required |
| S21 | Payment link | `/l/:linkId` (from WhatsApp/SMS/email) | Pay a link | MerchantHeader, Description, Amount (fixed or open), Due/expiry, PayerFields, Pay | F (P1,P12) → expired, already paid, cancelled, partially paid (if allowed) |
| S22 | Link result | after S21 | Receipt | as S10 | required |
| S23 | Manage my data | footer link | Access / delete personal data | RequestForm, ConsentToggles | F (P1, P10 privacy link) |

### 3.2 Staff app (M)

| ID | screen | how | purpose | key components | states |
| --- | --- | --- | --- | --- | --- |
| S30 | Login (OTP) | app open | Phone/email OTP | PhoneInput, OtpCells | F (P11) → wrong code, locked, P no role |
| S31 | Venue switcher | after login / header | Multi-venue staff | VenueList | F (P11 multi-restaurant) → E none assigned |
| S32 | Live floor | tab | Tables at a glance | TableGrid (free / open / part-paid / paid / needs attention), Filters | F (P11) → O, E no tables |
| S33 | Table detail | S32 → table | Bill, payments, actions | BillLines, PaymentsList, ActionBar (Take payment, Send link, Close) | F (P11,P5) |
| S34 | Notifications | tab | Payments, orders, low reviews | NotificationRow (typed badge colour), Filter by venue/product | F (P11) → E |
| S35 | Announcements | tab | HQ → staff messages | AnnouncementCard | F (P11) |
| S36 | Terminal: start | Take payment | Pick table (POS bill) or type amount | TableSearch, AmountKeypad | F (P5) |
| S37 | Terminal: split | S36 | Same split modes as guest | as S03–S06 | F (P5) |
| S38 | Terminal: tip | S37 | Guest picks tip on device | TipPresetChips (large) | F (P5) |
| S39 | Terminal: tap | S38 | "Hold card near phone" | TapAnimation (original), Amount, Cancel | F (P5) → **adapter not certified (stub)**, NFC off (P), card declined, timeout |
| S40 | Terminal: result | S39 | Receipt by QR/SMS/email, close table | ResultPanel, ReceiptActions | F (P5) |
| S41 | My tips | tab (waiter) | Tips today / week, by table | TipSummary, TipList | F (P11) → E |
| S42 | Missions | tab (waiter) | Targets (e.g. reviews collected) [inferred] | MissionCard, Progress | F (P11) |
| S43 | Order alerts | tab | New orders → accept/reject | OrderCard, Accept/Reject, Sound | F (P3) |
| S44 | Manager home | role = manager | KPIs + shortcuts (role-gated) | KpiTiles | F (P11) → P |

### 3.3 Restaurant dashboard (D)

| ID | screen | purpose | key components | states |
| --- | --- | --- | --- | --- |
| S50 | Login | Email magic link / OTP | AuthForm | X, P |
| S51 | Overview | Sales, payments, tips, reviews, by venue/date | DateRange, VenuePicker, KpiTiles, Charts | E new venue, L, F |
| S52 | Venues (brands → venues) | Multi-venue org structure | VenueTable, CreateVenue | E |
| S53 | Tables & QR | Areas, tables, generate/print QR & NFC tags | AreaTabs, TableTable, QrPreview, BulkPrintPDF | E, F |
| S54 | Menu manager | Categories, items, modifiers, allergens, translations, availability schedules, 86 toggle | TreeList, ItemEditor, ModifierGroupEditor, ScheduleEditor, TranslationTabs (EN/AR) | E, F, X save conflict |
| S55 | Orders | Live + history | OrderTable, StatusFilter | E, F |
| S56 | Payments | All transactions (QR, terminal, link) | TxTable, Filters (method, venue, staff, status) | E, F |
| S57 | Transaction detail | Lines, tip, fee, PSP refs, refund | TxTimeline, RefundDialog (full/partial, reason) | refund pending/failed |
| S58 | Reconciliation | Daily settlement vs POS vs PSP payout | ReconTable, MismatchBadge, ExportCSV | mismatch, E |
| S59 | Tips | Per staff, pooling rules, payout report | TipTable, PoolRuleEditor | E |
| S60 | Reviews & feedback | Ratings, private feedback, review-link config | ReviewList, RatingDist | E |
| S61 | Customers / club | Members, tiers, segments [P11] | CustomerTable, SegmentBuilder | E |
| S62 | Campaigns & rewards | Wizard: offer, audience, schedule | Stepper wizard | E |
| S63 | Payment links | Create, list, cancel, resend | LinkForm (amount fixed/open, description, expiry, payer fields, channel), LinkTable (status) | E, expired |
| S64 | Staff & roles | Invite, assign role per venue | StaffTable, RoleSelect, InviteDialog | E, P |
| S65 | Integrations | POS connect (stub), PSP account status | IntegrationCard, ConnectFlow | not connected, error |
| S66 | Settings | Branding, tip presets, service charge, VAT/TRN, receipt footer, review URL, languages, payment methods | SettingsForm sections | X validation |
| S67 | Reports | Export by period (sales, VAT, tips, refunds) | ReportList, ExportButton | E |
| S68 | Audit log | Who did what (refunds, role changes, menu edits) | AuditTable | E |
| S69 | Terminal devices | Registered SoftPOS devices, status | DeviceTable | E |
| S70 | Rewards partner insights | New diners, repeat visits, avg spend per cover, redemptions (P7) | KpiTiles, Chart | E not enrolled |

### 3.4 Diner rewards app (R)

| ID | screen | purpose | key components | states |
| --- | --- | --- | --- | --- |
| S80 | Onboarding + OTP | Phone sign-up | Carousel, PhoneInput, OtpCells, **ConsentCheckboxes (PDPL)** | X |
| S81 | Free trial / subscribe | Start trial via hosted PSP subscription | PlanCard, TrialTerms, HostedCheckoutButton | trial used, payment failed |
| S82 | Discover | Venues with offers, near me | MapToggle, VenueCard (discount %), Filters (area, cuisine) | E, L, P location denied |
| S83 | Venue detail | Offer terms, vouchers, bank offers | OfferList, ClaimButton | offer ended |
| S84 | My vouchers | Claimed vouchers | VoucherCard | E |
| S85 | Scan & pay | Camera → guest pay flow with membership discount pre-applied | CameraView, ManualCodeEntry | P camera denied |
| S86 | Wallet & history | Transactions, savings, points/balance | BalanceCard, TxList | E |
| S87 | Profile & subscription | Manage, cancel, language | SubscriptionCard, CancelFlow | cancelled-until-period-end |
| S88 | Privacy | Consent toggles, export, delete account | ToggleList, DeleteFlow | pending deletion |

### 3.5 Marketing site (W)

| ID | screen | purpose |
| --- | --- | --- |
| S90 | Home | Products, venue types, CTA |
| S91 | Product pages ×6 | One per product |
| S92 | Integrations directory | Search + country filter + load more (P6) |
| S93 | Customer stories | List + detail template (our own content only) |
| S94 | Book a demo | Lead form (P8 fields), consent |
| S95 | Rewards page + FAQ | Consumer pitch, partner pitch |
| S96 | Live demo venue | Sample `/t/demo/1` with fake data |
| S97 | Use cases | Hotels, lounges, pool/beach, cafes |
| S98 | Pricing | Placeholder (reference has none) |
| S99 | Contact, privacy, terms | Legal |

**Totals: 74 screens** (G 23, M 15, D 21, R 9, W 10 counted with S91 as one).

---

## 4. User flows

Click counts are taps after the camera opens. Reference counts are **[inferred]** from the marketing flow (no live session); the reference claims a ~10-second checkout.

```
F01 Guest pays the full bill (core loop)
    S01 -> S02 -> S03(Full) -> S07 -> S08 -> wallet sheet -> S10 -> S11
    happy path: View bill(1) Pay(2) Tip preset(3) Apple Pay(4) confirm(5) = 5 taps. Target to beat: 4
    (skip S03 when only one guest has opened the bill: "Pay full" is the default CTA on S02)
    edge: no open bill, POS slow, bill changed, wallet unavailable -> card (hosted)

F02 Split equally            S02 -> S03 -> S04 -> S07 -> S08 -> S10       7 taps
    edge: N changes after someone paid; rounding remainder (last payer absorbs fils)
F03 Split by item            S02 -> S03 -> S05 -> S07 -> S08 -> S10       6 + items
    edge: item claimed by another guest mid-selection; shared item (qty 1 split 3 ways)
F04 Custom amount            S02 -> S03 -> S06 -> S07 -> S08 -> S10       7 taps
    edge: amount > remaining; amount leaves < minimum charge remainder
F05 Two guests pay one table at once
    A and B both on S08. Server holds a short **amount reservation** per payer, not a whole-table lock;
    sum(reservations + captured) <= bill total. B sees remaining drop live (Realtime).
    edge: both pick "Full"; one wins, other gets S14 with new remaining. Overpay never possible.
F06 Bill changes mid-payment
    POS adds/voids an item while guest is on S03-S08 -> bill version bumps -> S14 diff ->
    guest re-confirms. A payment intent created on version N is rejected server-side if the bill is now N+1
    and the amount no longer fits; if already captured, the surplus/shortfall shows on the table.
F07 Partial payment, rest later
    Guest pays custom part -> S15 not reached -> table shows part-paid on S32 -> staff takes rest on S36.
F08 Failed payment
    S08 -> S09 decline -> S13 -> retry same idempotency key for same attempt, new key for new attempt.
    edge: PSP timeout -> status "unknown" -> poll/webhook resolves; never double-charge.
F09 Review routing           S10 -> S11: 4-5 stars -> external review link; 1-3 -> private feedback + staff alert (P5)
F10 Order-and-Pay, pay now   S01 -> S16 -> S17 -> S18 -> S08 -> S10 -> S19     ~8 taps for 1 item
F11 Order-and-Pay, pay later S18 -> "Add to table" -> S19 ... later F01 (P12)
    edge: item 86'd between cart and submit; kitchen rejects
F12 Browse menu only         S01 -> S16 -> S17                                   2 taps
F13 Payment link
    D: S63 create (amount, description, expiry) -> copy / WhatsApp / SMS / email
    G: S21 -> S08 -> S10 ;  edge: expired, paid, cancelled, open-amount, partial deposits
F14 SoftPOS with POS bill    M: S33 -> S36 -> S37 -> S38 -> S39 -> S40 -> table auto-closes (P5)   ~6 taps
F15 SoftPOS standalone       M: S36 amount -> S38 -> S39 -> S40                  ~4 taps
F16 Refund                   D: S56 -> S57 -> Refund (full/partial, reason) -> confirm -> PSP -> webhook -> refunded
    edge: refund > captured-minus-refunded; refund on settled payout; role not allowed (P)
F17 End-of-shift reconciliation  D: S58 -> pick date/venue -> matched vs mismatched -> export
F18 Tips per staff           payment carries staff_id from table assignment -> S59 report / pooling rule
F19 86 an item               D: S54 toggle -> Realtime -> S16 shows "sold out" within seconds
F20 Tables & QR              D: S53 add area/tables -> generate -> print PDF sheet
F21 Staff & roles            D: S64 invite -> OTP on M:S30 -> role-gated screens
F22 Multi-venue              D/M: venue switcher; data scoped by venue via RLS
F23 Rewards trial            R: S80 -> consent -> S81 -> hosted subscription -> S82
F24 Redeem offer             R: S82 -> S83 -> claim -> S85 scan -> G flow with discount line on S08
F25 Cancel subscription      R: S87 -> cancel -> active until period end (P7)
F26 Data request             G:S23 / R:S88 -> export or delete -> confirmation
F27 Demo request             W: S94 -> submit -> thank-you -> lead stored
F28 Slow/offline guest       S01 cached shell -> bill fetch retries with backoff -> stale banner; pay disabled offline
F29 Fake POS push/edit       Fake POS creates bill / adds item / voids item / closes -> bill version events (drives F05/F06 tests)
F30 Staff payment alert      payment captured -> push to waiter of that table + manager (P11)
```

**30 flows.**

---

## 5. Components (for replica-design)

| component | variants | states | used on |
| --- | --- | --- | --- |
| Button | primary, secondary, ghost, destructive, wallet (Apple/Google per platform rules) | default, pressed, disabled, loading | all |
| AmountText | sm, md, lg, display | — ; AED formatting, RTL-safe | S02–S10, D |
| AmountInput | guest, keypad (terminal) | error, max hint | S06, S36 |
| SegmentedControl | 2–4 options | — | S03, D filters |
| Stepper | — | min/max | S04, S17 |
| TipPresetChips | 3 presets + custom + none | selected | S07, S38 |
| BillLineItem | read, selectable, claimed | — | S02, S05, S33 |
| TotalsBlock | subtotal, service charge, VAT 5%, discount, tip, total, paid, remaining | — | S02, S08, S10 |
| Banner | info, warning (stale/bill changed), error, success | dismissible | G, M |
| Sheet / Modal | bottom sheet (native), dialog (web) | — | S14, S57 |
| CategoryTabs | sticky scroll-spy | — | S16 |
| ItemCard | with/without image, sold out | — | S16 |
| ModifierGroup | single, multi, min/max | invalid | S17 |
| AllergenChip | 14 EU allergens set [design choice] | — | S17 |
| StatusStepper | order, refund | — | S19, S57 |
| StarRating | — | — | S11 |
| TableTile | free, open, part-paid, paid, attention | — | S32 |
| NotificationRow | payment, order, review, announcement | read/unread | S34 |
| DataTable | sortable, filterable, paginated, empty | L, E | D |
| KpiTile | value, delta, sparkline | L | S44, S51, S70 |
| DateRangePicker | presets | — | D |
| Form fields | text, phone (+971 default), OTP cells, select, toggle, textarea | error | all |
| QrPreview | single, sheet | — | S53 |
| Skeleton | line, card, table | — | all |
| EmptyState | per screen | — | all |
| LangToggle | EN / عربي | — | G, R, D |

---

## 6. Inferred data model

Confidence: H high (seen directly), M medium (strongly implied), L low (guess).

```
Organization   id, name, legal_name, trn (UAE VAT no.), country='AE', default_locale
               evidence: P1 footer lists legal entity + VAT reg no.; multi-brand managers (P11)    conf M
Venue          id, org_id, name_en, name_ar, address, timezone='Asia/Dubai', currency='AED',
               vat_rate=0.05, service_charge_rate, tip_presets[], review_url, branding(json), status
               evidence: P11 multi-restaurant, P2 review prompt, P4 branding                        conf H
Area           id, venue_id, name (Indoor/Terrace/Pool)          evidence: P3 poolside             conf M
Table          id, venue_id, area_id, label, qr_token, nfc_uid?, assigned_staff_id?
               evidence: P2, P12 NFC                                                               conf H
StaffMember    id, user_id, org_id                                                                 conf H
StaffRole      staff_id, venue_id, role (owner|manager|cashier|waiter)   evidence: P11 role screens  conf H
Bill (Check)   id, venue_id, table_id, pos_ref, version, status (open|part_paid|paid|closed|void),
               subtotal, service_charge, vat, discount, total, paid, remaining, opened_at
               evidence: P2, P5 (retrieve bill, auto-close)                                        conf H
BillItem       id, bill_id, pos_line_ref, name, qty, unit_price, modifiers(json), voided, paid_qty
               evidence: P2 split by item                                                          conf H
PaymentAttempt id, bill_id?, link_id?, order_id?, idempotency_key, payer_session, amount_share,
               tip_amount, tip_staff_id, discount_amount, split_mode, method, psp, psp_ref,
               status (reserved|pending|authorized|captured|failed|cancelled|expired|unknown),
               bill_version, reserved_until, created_at
               evidence: P2/P5 flows; states required by brief                                     conf M
PaymentItemClaim  attempt_id, bill_item_id, qty_fraction                     evidence: P2 by item   conf M
Refund         id, payment_id, amount, reason, status, psp_ref, requested_by     evidence: brief    conf L
PspEvent       id, psp, event_id UNIQUE, type, payload, received_at, processed_at   (webhook ledger) conf L
Receipt        id, payment_id, number, sent_to, channel, pdf_path     evidence: P2, P5             conf H
Review         id, venue_id, payment_id, staff_id, rating, comment, routed_to (external|private)
               evidence: P2, P5                                                                    conf H
Menu           id, venue_id, name, schedule                                                        conf M
MenuCategory   id, menu_id, name_i18n, sort, schedule (days, from, to), visible  evidence: P4      conf H
MenuItem       id, category_id, name_i18n, desc_i18n, price, image_path, allergens[], tags[],
               available (86 flag), schedule, pos_ref                  evidence: P3, P4             conf H
ModifierGroup  id, item_id, name_i18n, min, max, required                       evidence: P3        conf H
Modifier       id, group_id, name_i18n, price_delta, available                                     conf H
Order          id, venue_id, table_id, bill_id?, status (placed|accepted|rejected|preparing|served|cancelled),
               pay_mode (now|later), pos_push_status                   evidence: P3, P12            conf H
OrderItem      id, order_id, menu_item_id, qty, modifiers(json), note                              conf H
PaymentLink    id, venue_id, code, description, amount (null = open), currency, expires_at,
               max_uses, status (active|paid|expired|cancelled), payer_fields(json), created_by
               evidence: P1, P12                                                                   conf M
TerminalDevice id, venue_id, staff_id, platform, adapter, status       evidence: P5, P13           conf M
TerminalSession id, device_id, bill_id?, amount, tip, status, adapter_ref                          conf L
TipAllocation  payment_id, staff_id, amount, pool_id?                  evidence: P11 tips tracking  conf M
TipPoolRule    id, venue_id, mode (individual|pooled|split_by_hours), weights(json)                conf L
Notification   id, recipient_staff_id, venue_id, type, payload, read_at     evidence: P11           conf H
Announcement   id, org_id, title, body, audience                            evidence: P11           conf H
Mission        id, venue_id, metric, target, period                         evidence: P11           conf L
Diner          id, user_id, phone, name, email, locale                      evidence: P10 privacy   conf H
Consent        diner_id, purpose (service|marketing|analytics|partner_sharing), granted, at, version
               evidence: P1/P10 data-management link; PDPL requirement                            conf M
Subscription   id, diner_id, plan, status (trialing|active|past_due|cancelled), trial_end,
               period_end, psp_subscription_ref                         evidence: P7                conf H
Offer          id, venue_id, type (pct_off_bill|voucher|bank_offer), value, terms, valid_from/to,
               member_only                                              evidence: P7                conf H
VoucherClaim   id, offer_id, diner_id, claimed_at, redeemed_payment_id   evidence: P7               conf H
PointsLedger   id, diner_id, delta, reason, payment_id    (brief asks for points; reference shows
               "wallet balance", P10)                                                             conf L
LoyaltyTier / Segment / Campaign   org-level club features              evidence: P11              conf M
PosConnection  id, venue_id, provider, status, credentials_ref (vault), last_sync    evidence: P6   conf M
Settlement     id, venue_id, date, gross, fees, refunds, net, psp_payout_ref, status   evidence: P5 conf M
Lead           id, name, phone, email, tables_bucket, product_interest, pos_system, consent   P8   conf H
AuditLog       id, actor, org_id, venue_id, action, entity, before, after, at     (ours; required)
```

**~40 entities.**

---

## 7. Edge states the brief requires (cross-cutting)

| state | where | design decision for the clone |
| --- | --- | --- |
| Empty | every list, bill with no items, venue with no menu | Original EmptyState per screen, with the next action |
| Loading | all | Skeletons; guest page shell renders before data |
| Error | all | Typed errors with retry; never lose a payment's status |
| Offline / slow 3G | G especially | Static shell + cached menu; bill shows "last updated"; **Pay disabled offline** |
| Bill changed mid-payment | S03–S09 | bill.version check at intent creation and at capture; S14 diff |
| Two guests on one table | S08 | Per-payer amount reservations with TTL, DB constraint `paid + reserved <= total` |
| Partial payment | S02, S32 | remaining shown everywhere; table stays open |
| Refund | S57 | Full/partial; refunded total ≤ captured; webhook confirms |
| Failed card | S13 | Retry; idempotency key per attempt |
| Expired link | S21 | Clear expired state; contact merchant CTA |
| Permission denied | M, D, R | Role-gated routes + RLS; camera/NFC/location denied screens |
| Multi-branch | D, M | Venue switcher; RLS on venue_id |

---

## 8. What cannot be cloned (skip rows)

| item | why | what the clone does instead |
| --- | --- | --- |
| PSP onboarding, merchant accounts, KYC | Needs a licensed PSP contract (Stripe, Network International, Checkout.com) and the user's own accounts | `PaymentProvider` interface + **FakeProvider**; hosted checkout adapter written but unconfigured |
| UAE payment regulation (CBUAE) | Payment facilitation / stored value may need CBUAE licensing or a licensed partner | Operate as a technology provider on a licensed PSP's rails; legal review needed |
| PCI DSS scope | Card data must never touch our code | Hosted checkout + wallets only → aim for SAQ A; no card fields built |
| SoftPOS tap-to-pay | Needs a certified PSP SDK, Apple Tap to Pay entitlement / Android attestation, dev build, PSP approval | Full UI flow against **FakeTerminalAdapter**; real steps documented; **not claimed to work** |
| Real POS integrations (Micros/Simphony, Foodics, Revel, Squirrel, iiko/Syrve, Toast…) | Partner programmes, sandbox access, certification per vendor | `PosAdapter` interface + **FakePOS** that can create, edit, void and close bills |
| Restaurant network & offers inventory (hundreds of venues, discounts) | It is the reference's commercial asset | Rewards engine works; network starts at zero; seed with demo venues only |
| Bank-card offers that stack | Bank partnerships | `Offer.type = bank_offer` modelled; no real bank deals |
| Customer base, reviews, success stories, stats | Owned content | None used; own stories written later from own customers |
| Brand, logo, illustrations, videos, investor/press logos, ISO certification | Owned / earned | Original brand (replica-brand); ISO is a process, not a feature |
| Hardware (Android POS handhelds, NFC table tags) | Physical supply chain | Phone-based terminal UI; NFC tags = generic NTAG with a URL |
| Multi-country (KSA, Qatar, AU, US…) and Beauty vertical | Out of scope | Locale/currency kept configurable; beauty = `could` |

---

## 9. Size per product

S = a weekend · M = a few weeks · L = a quarter · XL = rescope.

| # | product | screens | flows | entities | hard parts | size | revenue value | risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Pay-at-Table** (guest web S01–S15, S20) | 16 | F01–F09, F28, F29 | 12 | Realtime bill, concurrent payers, bill versioning, idempotent payments, VAT/rounding, fast static web | **L** | Highest: it is where the reference earns (processing) | High (money correctness) |
| 2 | **Order-and-Pay** (S16–S19 + D orders + M alerts) | 6 | F10, F11 | 4 | Modifier validation, kitchen accept, pay-later → bill | **M** | Medium-high (basket size) | Medium |
| 3 | **Digital Menu** (S16–S17 + D S54) | 3 | F12, F19 | 5 | i18n EN/AR, schedules, image pipeline, cache invalidation | **M** | Low alone, required by #2 | Low |
| 4 | **Payment Links** (S21–S22 + D S63) | 3 | F13 | 1 | Expiry job, open amounts, deposits | **S** | Medium (catering/events) | Low |
| 5 | **SoftPOS Terminal** (M S36–S40, D S69) | 6 | F14, F15 | 2 | Adapter abstraction; real thing blocked by certification | **M** (UI + stub) / **XL** (real) | High once certified | Very high (certification) |
| 6 | **Rewards membership** (R S80–S88, D S61, S62, S70) | 12 | F23–F26 | 8 | Subscriptions via PSP, discount at checkout, points ledger, PDPL consent | **L** | Medium (diner side), needs a network to matter | Medium (cold start) |
| 7 | **Restaurant dashboard** (D S50–S68) | 19 | F16–F22 | all | Reconciliation, refunds, roles, RLS per venue, reports, audit log | **L** | Required to sell anything | Medium |
| 8 | **Staff app** (M S30–S35, S41–S44) | 10 | F21, F22, F30 | 4 | Push notifications, role-gated nav, live floor | **M** | Medium (retention, tips) | Low |
| 9 | **POS integration layer** | 1 | F29 | 2 | Interface design that fits Micros-style and cloud POS | **S** (interface + fake) / **XL** (real, per vendor) | High (sales blocker without it) | High (partners) |
| 10 | **Marketing site + demo flow** (W) | 10 | F27 | 1 | Static, fast, bilingual | **S** | Lead gen | Low |

**Whole platform: XL as one project.** The brief keeps all of it, so the plan is to cut it into phases, each one shippable.

### Recommended build order (revenue value × risk)

1. **Phase A, core money loop (L):** Pay-at-Table guest web + FakePOS + FakeProvider + dashboard payments/refunds/reconciliation/tips + roles/RLS + audit log. This is the product a restaurant pays for. Every hard correctness problem (locking, idempotency, webhook ledger) gets solved here once.
2. **Phase B, menu and ordering (M):** Digital Menu → Order-and-Pay (reuses the checkout from A).
3. **Phase C, Payment Links (S):** Reuses checkout and receipts; quick win for hotels and catering.
4. **Phase D, staff app (M):** Notifications, live floor, my tips; then **SoftPOS UI on the fake adapter**.
5. **Phase E, Rewards (L):** Diner app, subscriptions, offers, points, consent. Last, because it needs a venue network to be worth anything.
6. **Phase F, marketing site + demo venue (S)**, in parallel with any phase.

Real PSP, real POS and real SoftPOS are separate licensed tracks that need the user's accounts and partners; they run alongside, not inside, the build.

---

## 10. Five-line summary

1. **Core loop:** scan table QR → see live bill → split (full / equal / by item / custom) → tip → wallet or hosted card → e-receipt → review prompt.
2. **74 screens, 30 flows, ~40 entities** across guest web, dashboard, staff app, diner app and marketing site.
3. **Hardest parts:** concurrent payers and bill edits on one table (reservations + versioning + idempotent webhook ledger); POS sync behind an adapter; SoftPOS (UI only until certified).
4. **Out of scope:** PSP licensing/KYC, CBUAE and PCI scope, real POS and SoftPOS certification, the venue/offers network, bank offers, all qlub brand and content.
5. **Next step:** `/replica-architect`. Waiting for your go-ahead.
