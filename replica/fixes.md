# Fixes: what to do about it

From [feedback.md](feedback.md) (260 reviews, 92 complaint rows, 4 source groups). Quotes are verbatim; links go to the review feed entry or thread.

## 1. What they hate (things the product does)

1. **Signing guests up for a paid plan at the table; hard to cancel; charged after cancelling.** 20 low reviews, 3 sources.
   “Apparently, when you pay for something at a restaurant, they offer you a discount at the restaurant on the basis that you sign up. They do not mention that you will have to pay for a subscription.” ([app_store_ae, 2026-04-22](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-13984465065))
   “Subscribed, paid AED 15. Unsubscribed 10 minutes later and was charged another AED 15” ([app_store_ae, 2026-01-03](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-13592695656))
2. **A fee for paying the bill by phone**, on top of the restaurant's service charge. 20 low reviews, 3 sources.
   “Why should I pay extra for the opportunity to pay.” ([reddit_excerpt, thread](https://www.reddit.com/r/dubai/comments/1xw4d2z/do_you_pay_to_qlub/))
   “اضافة رسوم لدفع الفاتورة فكرة سيئة” ([app_store_sa, 2026-11-06](https://itunes.apple.com/sa/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14760116225))
3. **Points/cashback that can't be spent.** 26 low reviews, 1 source (Saudi App Store). Strong but single-source.
   “Not sure how can we redeem points or cash. Every restaurant we go to they don’t accept payment though qlub only collect points.” ([app_store_sa, 2025-11-19](https://itunes.apple.com/sa/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-13416931714))
4. **Tip preselected by default.** 6, 2 sources (older).
   “Qlub.io automatically chooses a 7% tip by default when you are checking out. You needed to unselect it to not tip. It is very sneaky.” ([reddit_excerpt, thread](https://www.reddit.com/r/dubai/comments/1fbrzs1/charged_automatically_on_black_tap_marina_in_dubai/))
5. **Offers that don't materialise; vouchers that vanish.** 9, 2 sources.
   “please stop showing  claim vouchers which doesn’t exist. Claimed ten different time never seen after that.” ([app_store_ae, 2026-09-27](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14598852285))

## 2. What is missing (asked for by name)

1. **A place to manage/cancel the subscription in the app.** “In the app, there is no place to manage the subscriptions.” ([app_store_ae, 2026-08-10](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14412778889))
2. **Clear redemption of points.** “Please I need to know how to redeem. Thanks” ([app_store_sa, 2025-11-14](https://itunes.apple.com/sa/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-13397108809))
3. **Account deletion and a clear answer on data.** “No option to delete account” ([app_store_ae, 2026-02-15](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-13751620788)) (thin: 3)
4. **Real customer support.** “they have no professional support team to help” ([app_store_ae, 2026-07-01](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14248637280)) (6)
5. **Paying inside the app instead of a browser.** “it takes you to a safari browser” ([app_store_ae, 2026-07-21](https://itunes.apple.com/ae/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14329909394)) (thin: 1)

## 3. What is unsolved (jobs and groups ignored) → positioning

1. **Guests who want to pay the bill by phone without being upsold or charged extra.** The QR flow is liked ("super quick bill splitting") but trust is broken by fees, preselected tips and sign-ups. Reddit threads show guests now ask for the card machine instead, which defeats the restaurant's reason to buy. (themes 1, 2, 4, 10)
2. **Waiters who want to know exactly what they earn.** The competitor takes a cut of tips and doesn't say so. “mais delà à prendre 18% de mes pourboires” ([app_store_fr (sunday), 2026-10-13](https://itunes.apple.com/fr/rss/customerreviews/id=1630128947/sortBy=mostRecent/json#review-14661846319)) (thin: one competitor, but it is the staff side of the same trust problem)
3. **Restaurants that don't want their brand blamed for a platform's fees.** “when I see this app on their table, I start to doubt the restaurant or café itself.” ([app_store_sa, 2026-05-14](https://itunes.apple.com/sa/rss/customerreviews/id=6736754041/sortBy=mostRecent/json#review-14063685488))

## 4. Fix plan (evidence × cheapness)

| # | change | where in the replica | size | skill | evidence |
| --- | --- | --- | --- | --- | --- |
| F1 | **No guest-paid platform fee, ever**, stated on the bill and checkout ("No extra fee for paying by phone"). The venue's own service charge stays a visible bill line. Pricing is paid by the restaurant (launch). | guest S02/S08 copy; no fee setting exists in the schema; launch pricing | S | build + launch | theme 2: 20 low, 3 sources |
| F2 | **Tip never preselected**: "No tip" is the default state, presets need a tap; the venue cannot turn on a default tip. Guard test. | guest S07 (already defaults to none), settings S66 copy, test | S | build + test | theme 4: 6, 2 sources |
| F3 | **No subscription sign-up in the payment flow.** Membership only starts in the rewards app on its own screen; the guest page shows member pricing only to signed-in members. **Reminder 3 days before the first charge**, **cancel in one tap with no fee**, **full refund if cancelled within 48 h of a charge**. | diner S81/S87, fake rewards (reminder + refund rule), guest S08 copy | M | build + backend | theme 1: 20 low, 3 sources |
| F4 | **Points you can spend**: redeem at checkout at any partner, any day, 100 points = AED 1, shown as a line before paying; points last 12 months; clear "how points work" card. | guest S08 member box, diner S86, fake rewards | M | build | theme 3: 26 low (single source) |
| F5 | **"Ask for the card machine" button** on the guest bill that alerts the table's server; guests are never forced into QR. | guest S02, staff alerts | S | build | themes 2+10 |
| F6 | **Report a problem with this payment** on the receipt: creates a case with a reference, alerts managers, visible in the dashboard; diner app Help screen with the same. | guest S10, dashboard, diner profile | S | build | theme 7: 6, 2 sources |
| F7 | **100% of tips to staff, shown in the staff app** ("Card fees on tips are paid by the venue"), per-payment tip breakdown. | staff S41, dashboard S59 copy | S | build | theme 8 (thin, competitor) |
| F8 | **Offer windows shown before you go** ("Valid now" / "Weekdays 12–17"), and the discount applies automatically without staff action. | diner S83, fake offers schedule | S | build | theme 5: 9, 2 sources |

Already handled by the build (not re-done): account deletion + data export (S88), cancel in app (S87), manual table-code entry when scanning fails (S85), automatic server-side member discount (no staff action).

Pricing and billing complaints (fee to pay, subscription price, cancellation fee) also go to **replica-launch**.

## 5. Positioning

**A.** For UAE restaurants whose guests have started asking for the card machine because QR payments come with fees, preselected tips and surprise sign-ups, **[our app] is pay-at-table with nothing added: no guest fee, no default tip, no sign-up at the table.**
Evidence: themes 1, 2, 4, 10, 50 low-rated reviews and excerpts across 3 sources.

**B.** For waiters who don't know what they'll take home, **[our app] gives staff 100% of their tips and shows every dirham in real time.**
Evidence: theme 8, 5 low reviews, 1 source (thin); positives on live tip tracking in the same source.

**C.** For diners tired of points they can never spend, **[our app]'s membership takes money off the bill you're paying, at any partner, any day.**
Evidence: theme 3, 26 low reviews, 1 source.

**Recommended: A.** It has the most evidence across the most sources, it speaks to the buyer (the restaurant) through the thing that is hurting them (guests refusing QR), and B and C fit under it as proof points: "honest for guests, honest for staff, honest rewards". It drives replica-brand's name and voice and replica-launch's hero. Do not use qlub's name in our name, ads or store listing; a factual comparison page needs a UAE lawyer first.
