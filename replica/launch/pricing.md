# Pricing (placeholder, with the reasoning)

**All numbers are placeholders.** The per-payment rate cannot be final until a payment partner quotes its cost
for your entity (Network International, Checkout.com, Stripe if available, or another licensed PSP).

## What others charge (public pages, read 2026-12-03)

| Product | Public pricing | Source |
|---|---|---|
| Reference (UAE pay-at-table) | No public price list. Markets "up to 1% lower processing fees". Guests report a platform fee added to their payment (one public post: AED 3.54 on AED 225; a Reddit thread: about 1%) | qlub.io/us/en/pay-at-table; linkedin.com post (Mahmood Abdulla); reddit.com/r/dubai/comments/172p4gz |
| sunday (pay-at-table, EU/US) | Plans listed at $199/month (US page); third-party write-ups describe per-transaction commission on top of processing | sundayapp.com/pricing; usevolio.com/blog/sunday-app-cost |
| Foodics (POS, UAE) | Starter AED 199/month billed annually | foodics.com/foodics-pricing-uae |

Third-party write-ups are secondary sources; check the vendors' own pages before quoting them anywhere public.
A comparison page naming competitors is a legal question for a UAE lawyer.

## What reviewers said about price and billing (`replica/feedback.md`)

- Fee to pay the bill by QR: 20 low-rated reviews, 3 sources.
- Subscription trap (signed up while paying, charged after cancelling, hard to cancel): 20, 3 sources.
- Points you can't use: 25, one source (App Store SA) — thin by source.

## The model

- **The venue pays, the guest never does.** No guest fee, ever. This is the brand promise, so it is not a toggle.
- Two parts: a monthly plan + a per-payment rate. Annual = 2 months free. No setup fee, no contract on monthly.
- Three tiers named by who they are for:

| Tier | Monthly (placeholder) | Rate (placeholder) | For |
|---|---|---|---|
| Café | AED 0 | 2.5% | counters, small cafés; lowest commitment to try |
| Restaurant | AED 199 | 2.2% | full service, one location; ordering, POS, reconciliation |
| Group | quoted | on volume | multi-venue, terminal when certified |

Why these shapes: AED 199 sits at the same monthly anchor UAE venues already pay for a POS plan (Foodics
Starter), so it reads as normal, and the free Café plan removes the trial question. The rate is placeholder
2.2–2.5% because UAE card acceptance for small merchants commonly lands around 2–3% plus a fixed fee
(raqma.ai fees explainer, read 2026-12-03, secondary); the margin above PSP cost is what pays for the product.
The code already uses `PLACEHOLDER_FEE_BP = 250` (2.5%) for reconciliation estimates.

**Diner membership** (Rewards app): AED 19/month placeholder after a free trial; one tap to cancel; refund if
cancelled within 48 hours of a charge (built, F2); a renewal reminder before each charge (banner built; email/push
needs the email provider and EAS, F3 partial).

## Billing complaints fixed in the product

- No sign-up at the table: membership lives only in the Rewards app, never in the pay flow.
- One-tap cancel, 48-hour refund rule, trial only once per phone number (hashed).
- Venue plans: cancel from the dashboard (to build with the billing integration), no per-seat pricing, so no
  surprise jumps when staff are added.

## Products and prices for you to create (in your PSP's billing, not done by us)

| Product | Price IDs to create |
|---|---|
| Venue · Restaurant plan | monthly AED 199, annual AED 1,990 |
| Venue · Group | per contract (invoice) |
| Diner membership | monthly AED 19 with free trial (length to decide) |
