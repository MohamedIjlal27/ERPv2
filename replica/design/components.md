# Design system: components

Written 2026-11-28 by replica-design. Tokens: [tokens.json](tokens.json) → generated [tokens.css](tokens.css) (web) and
[tokens.ts](tokens.ts) (copied to `packages/ui/src/tokens.ts`). Contrast: [contrast-report.md](contrast-report.md),
**54 pairs, 0 AA failures**. Visual check page: [preview.html](preview.html).

## 0. Foundations

### Identity (placeholder until replica-brand)
- **Original, not measured.** `replica/screens/` is empty, so no colours, layouts or type were sampled from the
  reference. Only the *patterns* from recon.md (bill card, split chooser, tip chips…) are used, and those are generic
  to the category.
- **Accent:** deep green-teal `#0E6655` (dark mode `#3DB89F`). **Highlight:** saffron `#F2B544`, used only as a fill
  with dark text (tips, rewards, "new"), never as text on white.
- **Neutrals:** warm sand greys (6 steps: bg, surface, surface-2, border, border-input, text-muted).
- **Type:** IBM Plex Sans + IBM Plex Sans Arabic (one family, both scripts, OFL). Amounts always use `tabular-nums`.
- **Icons:** Lucide, 1.75 stroke, 20 px default. Directional icons (chevrons, arrows, back) mirror in RTL;
  logos, the checkmark, the QR icon, media and clock icons do **not** mirror.
- **Illustrations:** none bought or traced. Empty states use one Lucide icon in a soft-tinted circle until
  replica-brand commissions originals.

### Theming
- Light and dark from day one. Web: `prefers-color-scheme` + `data-theme` override. Native: `useColorScheme()` +
  user setting; `packages/ui` exposes `useTheme()` → `{ color, mode }`.
- **Components never use raw hex.** They read roles (`color.surface`, `color['text-muted']`).
- The guest page follows the phone's setting. A venue's branding may only override `accent` + `on-accent`, and only
  after passing the same contrast check (the dashboard runs it when a venue saves branding, and refuses failures).

### RTL and bilingual rules
| rule | how |
| --- | --- |
| Direction | `I18nManager.forceRTL` on native (app restart handled by `expo-updates` reload); `<html dir="rtl" lang="ar">` on web. Language switch on the guest page is instant on web (no reload) |
| Layout | Logical props only: `marginStart/End`, `paddingStart/End`, `start/end`, `textAlign: 'auto'`. Lint rule bans `marginLeft/Right`, `left/right` in `packages/ui` and apps |
| Numbers | Western digits (0-9) by default in both languages (most common on UAE receipts and card statements); setting to switch to Eastern Arabic digits for display. **Inputs accept both** and normalise |
| Amounts | `Intl.NumberFormat(locale, {style:'currency', currency:'AED'})`; wrap in a Unicode isolate (`<bdi>` / `⁨…⁩`) so "AED 120.50" never flips around inside Arabic text |
| Line height | Arabic uses the taller `lineHeight.arabic` scale (≈ +4–8 px) |
| Font size | Arabic body stays 16 px minimum on guest screens |
| Mixed names | Menu item names fall back to EN when no AR translation exists, marked with `lang="en"` so screen readers switch voice |
| Mirroring | Progress steppers, carousels, swipe actions and the back gesture follow reading direction |

### Accessibility floor (WCAG 2.2 AA)
- Text contrast ≥ 4.5:1, UI ≥ 3:1 (checked from tokens; CI fails on regression).
- Touch targets ≥ 44×44 pt (`size.touch-min`), including chips and steppers.
- Visible focus on web: 2 px `focus` ring, 2 px offset. Native: system focus + `accessible` props for switch/keyboard.
- Every icon-only button has `accessibilityLabel`/`aria-label`.
- Money announced as words by screen readers: `accessibilityLabel="120 dirhams 50 fils"` (helper in `i18n`).
- Live regions: remaining amount and bill-changed banner use `aria-live="polite"` / `accessibilityLiveRegion`.
- Respect reduced motion; nothing flashes; no time limits without warning (the 10-minute reservation shows a countdown only in the last 2 minutes, and extends on interaction).
- Text scales to 200% (native `allowFontScaling`, `maxFontSizeMultiplier` 1.6 on dense dashboard tables only).

### Performance (guest web)
- Fonts: Latin + Arabic subsets, `woff2`, `font-display: swap`, **only weights 400 and 600 preloaded**. System font fallback is metrically close; the page is usable before fonts load.
- No icon font: Lucide icons are tree-shaken SVG components.
- Skeletons are CSS-only. No images above the fold except the venue logo (≤ 8 KB, venue-supplied, resized on upload).

---

## 1. Primitives (`packages/ui`)

Each block: variants · sizes · states · tokens · a11y · used on (S-IDs from recon.md).

```
Text
  variants  display, h1(3xl), h2(2xl), h3(xl), body-lg(lg), body(md), label(sm/500), caption(xs), overline(xs/600 caps; caps only in Latin)
  tokens    font.size/lineHeight by script; color text | text-muted | accent | danger
  a11y      role=heading + level for h1-h3; lang prop for mixed content
  used on   all
```

```
AmountText
  variants  inline, total (xl/600), display (3xl/600, bill total), strike (old price), signed (+/- for refunds)
  props     minor: bigint, currency='AED', locale
  tokens    font numeric tabular-nums; text | success (refund) | danger (overdue)
  a11y      spoken label in words; wrapped in a bidi isolate
  used on   S02-S10, S18, S21, S33, S36-S40, S56-S59, S86
```

```
Button
  variants  primary (accent), secondary (surface + border), ghost, danger, highlight (saffron, rewards CTAs only)
  sizes     sm 36, md 44, lg 52 (guest main CTA = lg, full width, sticky bottom)
  states    default, hover (accent-hover), pressed (scale .98, 120ms), focus-visible (2px focus ring),
            disabled (40% opacity + not focusable for screen readers' actions), loading (spinner replaces icon, label kept for SR, width locked)
  tokens    radius md; label sm/600 (md/600 at lg); icon 20 start-aligned
  a11y      <button> on web / Pressable role=button; aria-busy while loading; double-tap guard 600ms
  used on   all
```

```
WalletButton
  variants  apple-pay, google-pay, card ("Pay by card" -> hosted checkout)
  rules     Apple/Google buttons follow the platforms' own brand guidelines (their artwork, black or white style, min height 44, no custom text).
            Shown only when the PSP adapter reports availability. Card button = our Button primary with a card icon.
  states    available, unavailable (hidden), processing
  used on   S08, S21, S81
```

```
IconButton
  sizes     36 / 44; states as Button; label required
  used on   headers, steppers, sheets
```

```
TextField / AmountInput / PhoneInput / OtpInput / TextArea / Select / Switch / Checkbox / Radio
  sizes     md 44 (lg 52 for AmountInput)
  states    default (border-input), hover, focus (focus ring + accent border), filled, error (danger border + message, aria-invalid, aria-describedby),
            disabled, read-only
  AmountInput  numeric keypad (inputMode="decimal"), accepts Eastern/Western digits, shows "max AED x" hint, clamps on blur, never auto-rounds silently
  PhoneInput   +971 default, country picker, formats as typed, LTR inside RTL
  OtpInput     6 cells, paste whole code, autofill one-time-code (iOS) / SMS retriever (Android), LTR always
  Checkbox     for consents: unchecked by default, label is the full sentence (PDPL: specific and informed)
  used on   S06, S08, S21, S30, S36, S54, S63, S64, S66, S80, S94
```

```
Chip / TipPresetChips
  variants  choice (single), filter (multi), status (read-only)
  TipPresetChips  3 presets from venue settings (shown as % and AED), Custom, No tip. No tip is a normal choice: same size, no guilt copy.
  states    default, selected (accent-soft bg + on-accent-soft text + check icon), focus, disabled
  sizes     min 44 tall; grid 3+2 on 360px phones
  a11y      radiogroup / radio, arrow-key navigation on web
  used on   S07, S38, S16 filters, D filters
```

```
SegmentedControl
  2-4 segments; selected = surface + shadow sm on surface-2 track; RTL mirrors order
  a11y      tablist/tab, arrows move
  used on   S03, S51 ranges, S56 filters
```

```
Stepper
  minus / value / plus; 44pt buttons; min/max disable; long-press repeats
  a11y      role=adjustable (native), spinbutton (web) with aria-valuenow/min/max
  used on   S04, S17, S18
```

```
Card / ListRow / Divider
  Card      surface, radius lg, border 1px border (light) / none + surface-2 (dark), padding 4-5; shadow sm only when raised
  ListRow   leading icon/avatar, title, subtitle (text-muted), trailing (amount / chevron / switch); min height 56; pressable state
  used on   all
```

```
Banner (inline)
  variants  info, success, warning, danger, offline (neutral surface-inverse)
  anatomy   icon, title, body, optional action, optional dismiss
  a11y      role=status (info/success) or alert (danger, bill changed); polite live region
  used on   S02 stale, S14, S08 lock lost, S21 expired, D mismatch
```

```
Toast
  bottom (mobile) / top-end (desktop), 4s, pausable, max 2 stacked, never the only way to learn about a failed payment
  used on   staff + dashboard actions
```

```
Sheet / Dialog
  Sheet     native bottom sheet with drag handle, snap points; on web ≤ 768 a bottom sheet, above that a centred dialog
  Dialog    title, body, 1-2 actions; destructive = danger button placed at the end
  a11y      focus trap, Esc/back closes (except mid-payment), returns focus, aria-modal
  used on   S14, S17 (web), S57 refund, S64 invite, S87 cancel
```

```
Skeleton / Spinner / ProgressBar
  Skeleton  skeleton colour, radius sm, shimmer off under reduced motion
  Spinner   20/24 px, accent; label "Loading" for SR
  used on   all loading states
```

```
EmptyState
  icon in accent-soft circle (56px), title (h3), one sentence (text-muted), one primary action
  used on   every list (see 3. Copy deck for texts)
```

```
ErrorState
  as EmptyState with danger-soft circle; shows a short error code (for support) and Retry
  used on   S20, any failed fetch
```

```
Avatar / Badge / StatusPill
  StatusPill  payment: captured(success) pending(warning) failed(danger) refunded(info) expired(neutral)
              table: free(neutral) open(info) part-paid(warning) paid(success) attention(danger)
              Always icon + text, never colour alone.
  used on   S32, S34, S56, S57, S63
```

```
Tabs / BottomTabBar / TopBar / SideNav
  BottomTabBar (staff, diner)  4-5 items, icon + label, role-gated items hidden (not disabled)
  SideNav (dashboard ≥1024)    248px, collapsible to icons; below 1024 becomes a drawer
  TopBar                       56px; title, back (mirrors), venue switcher, language toggle
```

```
DataTable (dashboard)
  sticky header, sortable columns (aria-sort), row selection, pagination (cursor), density toggle,
  column for amounts end-aligned; empty, loading (skeleton rows), error rows; horizontal scroll under 768px with first column pinned
  used on   S52-S68
```

```
KpiTile / Chart
  KpiTile   label, AmountText/number, delta vs previous period (icon + text, success/danger), sparkline optional
  Chart     line/bar via a light chart lib on dashboard only (never on guest routes); colour roles accent, highlight, info; legend + table fallback
  used on   S44, S51, S70
```

```
DateRangePicker
  presets Today, Yesterday, 7 days, 30 days, This month, Custom; business-day aware (day-end setting)
  used on   S51, S56, S58, S59, S67
```

```
LangToggle
  "EN | عربي", each label in its own script and lang; persists per device
  used on   S01, TopBar, S80
```

```
QrPreview / QrSheet
  QR rendered as SVG (quiet zone 4 modules), table label under it, short URL fallback text; sheet = A4 grid 2x3 for print
  used on   S53
```

## 2. Domain components

```
VenueHeader          logo (or initials disc), venue name in current script, table label, LangToggle            S01, S02, S16, S21
BillLineItem         qty × name, modifiers (text-muted, sm), line amount end-aligned; variants read | selectable (checkbox + qty splitter) | claimed (strike + "paid" pill) | voided   S02, S05, S33
TotalsBlock          rows: Subtotal · each charge (label from venue) · Discount · VAT 5% (shown as "incl." when prices include VAT) · Total · Paid by others · Remaining (h2). Remaining is a live region   S02, S08, S10, S33
PaidByOthersBanner   "AED x already paid · AED y left", progress bar (accent on surface-2)                      S02, S08
SplitChooser         SegmentedControl Full | Equally | Items | Custom + the matching panel below; sticky footer shows "You pay AED x"   S03-S06
ShareStepper         two steppers: people at table / shares you pay; live amount; last share absorbs leftover fils (explained in a caption)   S04
TipPanel             TipPresetChips + "Goes to {staff first name}" when the venue allows it + optional message   S07, S38
CheckoutSummary      your share, tip, discount (highlight pill "Member"), total to pay (display), WalletButtons, receipt email (optional)   S08
BillChangedSheet     diff list: + added items (success), − removed (danger), new remaining; CTA "Review new amount"   S14
ReceiptCard          venue legal name, TRN, receipt no., date/time (venue tz), lines, VAT, tip, method (brand ••1234), Download PDF, Send   S10, S22, S40
ReviewPrompt         5 stars (44pt each, radio group), optional comment shown after a rating ≤ threshold; external link button after ≥ threshold   S11
CategoryTabs         sticky horizontal chips; scroll-spy; RTL scroll starts at the end; "jump to" sheet when > 8 categories   S16
MenuItemCard         name, 2-line description, price, tags (vegan/spicy as icon + text), image (optional, 72px, lazy), sold-out state (muted + pill, not hidden)   S16
ModifierGroup        title + rule caption ("Choose 1", "Up to 3"), radio or checkbox rows with price delta; error if min unmet on Add   S17
AllergenChips        icon + text per allergen; "Ask staff about allergies" caption always shown   S17
CartBar              sticky bottom: item count + total + "View order"                                          S16, S17
OrderStatusStepper   placed → accepted → preparing → served; rejected/cancelled terminal states                S19
PaymentLinkCard      title, description, amount or "you choose", due/expiry with relative time, status pill    S21, S63
TableTile            label, status pill, remaining amount, minutes open, waiter initials; 4 states + attention pulse (off under reduced motion)   S32
TerminalAmountPad    big keypad (64pt keys), AED display, clear/backspace (mirrors), confirm                  S36
TapToPayPanel        amount (display), animated contactless glyph (original SVG), "Hold card or phone near the top of this device", Cancel; FAKE adapter shows a persistent "Demo terminal: no real payment" warning banner   S39
NotificationRow      type icon + StatusPill colour, title, venue, time ago, unread dot                       S34
TipSummaryCard       today / this week, count of tipped payments, average tip                                S41, S59
MissionCard          metric, progress bar, days left                                                          S42
OfferCard            venue image/initials, offer title ("20% off the bill"), area, member-only badge (highlight)   S82, S83
VoucherCard          ticket shape (notches via mask), status claimed/redeemed/expired                        S84
SubscriptionCard     plan, status, trial end / renews on, Cancel (secondary)                                 S81, S87
ConsentList          one Checkbox/Switch per purpose with a plain one-line explanation and "Learn more"     S80, S88, S23
ReconRow             date, gross, refunds, tips, fees, net, POS total, PSP payout, status matched/mismatch   S58
RefundDialog         amount (default = refundable), split tip/share, reason select + note, confirm with exact amount in the button label   S57
ScheduleEditor       day chips + time range rows; "Always available" toggle                                  S54
DevFakeBanner        striped warning bar on any FakeProvider / FakePOS / FakeTerminal screen and on non-production builds   all (dev)
```

## 3. Copy deck (original, starter set)

Tone: short, warm, plain. No guilt around tipping. Arabic strings are **drafts for a native UAE copywriter to review**.

| key | EN | AR (draft) |
| --- | --- | --- |
| guest.viewBill | View the bill | عرض الفاتورة |
| guest.viewMenu | See the menu | تصفح القائمة |
| split.full | Pay it all | ادفع الكل |
| split.equal | Split evenly | قسّم بالتساوي |
| split.items | Pay for my items | ادفع لطلباتي |
| split.custom | Choose an amount | اختر مبلغًا |
| tip.title | Add a tip? | هل تود إضافة إكرامية؟ |
| tip.none | Not this time | ليس هذه المرة |
| tip.forStaff | Goes to {name} | تذهب إلى {name} |
| pay.cta | Pay {amount} | ادفع {amount} |
| pay.remaining | {amount} left to pay | المتبقي {amount} |
| bill.changed.title | The bill was updated | تم تحديث الفاتورة |
| bill.changed.body | Something was added or removed. Check the new amount before you pay. | تمت إضافة أو إزالة عنصر. راجع المبلغ الجديد قبل الدفع. |
| pay.failed.title | That payment didn't go through | لم تتم عملية الدفع |
| pay.failed.body | You haven't been charged. Try again or use another method. | لم يتم خصم أي مبلغ. حاول مرة أخرى أو استخدم وسيلة أخرى. |
| offline | You're offline. The bill may be out of date, and paying is paused. | أنت غير متصل. قد لا تكون الفاتورة محدّثة، والدفع متوقف مؤقتًا. |
| settled | All paid. Thank you! | تم دفع الفاتورة بالكامل. شكرًا لك! |
| review.ask | How was everything? | كيف كانت تجربتك؟ |
| link.expired | This payment link has expired. Contact {venue} for a new one. | انتهت صلاحية رابط الدفع هذا. تواصل مع {venue} للحصول على رابط جديد. |
| empty.payments | No payments yet. They'll show up here the moment a guest pays. | لا توجد مدفوعات بعد. ستظهر هنا فور دفع أي ضيف. |
| empty.menu | Your menu is empty. Add a category to get started. | قائمتك فارغة. أضف فئة للبدء. |
| empty.tips | No tips yet today. | لا توجد إكراميات اليوم بعد. |
| terminal.demo | Demo terminal: no real payment is taken | جهاز تجريبي: لا يتم تحصيل أي مبلغ فعلي |
| perm.camera | Allow camera access to scan the table code, or type the code instead. | اسمح بالوصول إلى الكاميرا لمسح رمز الطاولة، أو أدخل الرمز يدويًا. |
| perm.denied | You don't have access to this page. Ask your manager. | ليست لديك صلاحية الوصول إلى هذه الصفحة. تواصل مع مديرك. |

## 4. Layout

| surface | grid |
| --- | --- |
| Guest web | single column, max 480 px, centred on desktop with `bg` around a `surface` column; sticky bottom CTA with safe-area padding; 16 px side gutter |
| Staff app | bottom tabs; tablet: two-pane (floor + table detail) at ≥ 768 |
| Dashboard | SideNav 248 + content max 1200; 12-col grid, 24 px gutters; drawer nav < 1024; usable down to 768 |
| Diner app | bottom tabs; Discover list/map toggle |
| Marketing | 1200 max, 12-col, sections 64–96 px apart |

## 5. Primitives build status

**Not built in code yet.** The monorepo doesn't exist until replica-build M0, so `packages/ui` primitives are
the first task of the build (an internal `/dev/design` route renders every component in light/dark × EN/AR as the
visual check). For now, [preview.html](preview.html) uses the generated `tokens.css` to show the palette, type in both
scripts, buttons, tip chips, the bill card and banners in light/dark and LTR/RTL.
