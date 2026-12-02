# Feedback: what people say about qlub (and one competitor)

Collected 2026-12-02 with Firecrawl. **260 rows** in [reviews.csv](reviews.csv), every row verbatim with a link.

| source | rows | how |
| --- | --- | --- |
| App Store UAE, qlub diner app (id6736754041) | 182 | Apple's official customer-reviews RSS feed, all 4 pages |
| App Store Saudi Arabia, same app | 50 | same feed, page 1 (newest 50) |
| Reddit r/dubai, r/UAE, r/DubaiCentral | 16 | **verbatim search-result excerpts** with thread links (Firecrawl can't open Reddit pages; I did not use third-party Reddit scrapers because Reddit's terms forbid them) |
| App Store France, competitor sunday's staff app (id1630128947) | 12 | official RSS feed |

**Not reached:** Google Play (no official public review feed; the listing pages weren't readable), qlub's staff app (0 reviews in the feed), Trustpilot/G2/Capterra (no qlub pages found), qlub's public roadmap (none found).

**Bias warning:** 145 of the 182 UAE reviews are 5 stars, many from Oct–Nov 2026 and similar in tone, which is consistent with a review campaign. That's why complaints are weighted by low rating, not by share of all reviews. Low or unrated complaint rows: **92**.

## Themes (ranked by low-rated reviews, recency and source spread)

| # | theme | low-rated | recent (since Jun 2026) | sources | strength |
| --- | --- | --- | --- | --- | --- |
| 1 | **Subscription trap**: signed up while paying a bill without realising, "free month" not free, charged after cancelling, fee to cancel, can't cancel or manage in app | 20 | 6 | App Store AE, App Store SA, Reddit | strong |
| 2 | **A fee for paying the bill by QR**, on top of the restaurant's own service charge | 20 | 5 | App Store AE, App Store SA, Reddit (10 threads) | strong |
| 3 | **Points / cashback you can't use**: unclear how to redeem, restaurants refuse it, usable only on certain days or as a % of a discount, expires in 3 months | 25 (+1 by hand) | 7 | App Store SA only | strong count, **single source** |
| 4 | **Offers not honoured or not real**: "no real discount", vouchers claimed then vanish, time windows, discount limits | 9 | 3 | App Store AE, App Store SA | medium |
| 5 | **Bugs**: QR won't scan, OTP never arrives, verification loops, payment opens Safari | 8 (+1) | 4 | App Store AE, App Store SA, sunday | medium |
| 6 | **Tip preselected by default** (7%, 15%) so guests tip without noticing | 6 | 0 | Reddit, App Store SA | medium (older; one SA reviewer says it was later changed) |
| 7 | **No customer support** | 6 | 1 | App Store AE, App Store SA | medium |
| 8 | **Staff tip commission**: the platform takes a cut of waiters' tips without saying so clearly (competitor) | 5 | 4 | sunday App Store FR | thin (one competitor, one source) |
| 9 | **Double charge / charged without permission** | 4 | 1 | App Store AE | thin |
| 10 | **Restaurants push QR; guests want the card machine** | 4 | 0 | Reddit, App Store AE | thin, but echoes #2 |
| 11 | **Can't delete account / unclear data use** | 3 | 1 | App Store AE, App Store SA | thin |

Unmatched low ratings read by hand (13): 8 are one-line "useless / scam / نصب و احتيال" with no detail (counted as general distrust); one says points can't be used (added to #3); one says the app "takes you to a safari browser" to pay (added to #5); one Reddit excerpt is about asking for the card machine (added to #10); one sunday review describes a surprise "+1€" at payment (added to #2 as a competitor echo).

## What people like (keep it)

From 4–5 star reviews, in their words: "super quick bill splitting", "Really speeds up the time of paying the bill", "It’s convenient to pay through the QR code", discounts that "easily cover the subscription". The core loop is valued; the anger is about fees, sign-ups and points, not the idea.

## Requests in users' own words

- "Please I need to know how to redeem." ([SA](https://itunes.apple.com/sa/rss/customerreviews/id=6736754041/sortBy=mostRecent/json))
- "Il serait important que cette information soit affichée de façon beaucoup plus claire et transparente dans l’application afin que chacun sache exactement comment ses pourboires sont calculés." (sunday staff, FR)
- "In the app, there is no place to manage the subscriptions." (AE)
- "اما تحملوها للمطعم او تلغوها" ("either the restaurant carries it or cancel it", about the payment fee, SA)
