# Pricing (placeholder, not final)

All numbers below are **placeholders for the owner to set**. Nothing here has been tested with customers, and the running costs (database, email, SMS, payment provider, support) have not been worked out. Do not publish before they are.

## What the reference vendors publish (read 5 Dec 2026)

| Product | Public price read | Source |
| --- | --- | --- |
| CRM reference, Starter plan | US$25 per user per month (monthly or annual) | https://www.salesforce.com/sales/pricing/ |
| CRM reference, Pro plan | US$100 per user per month; the API is an extra US$25 per user per month on that plan | https://www.salesforce.com/small-business/pricing/ |
| HR and business-suite reference, Custom plan | the page shows US$61.00 and US$76.20 per user per month (two figures; the page text we could read does not say which is annual and which is monthly) | https://www.odoo.com/pricing |
| Bundled small-business alternative | US$37 per employee per month on annual billing if every employee is licensed; US$90 per user per month for a flexible user count | https://www.zoho.com/one/pricing/ |
| HR-only alternative | US$1.25 to US$4.50 per user per month on annual billing, free for 5 users on its free plan | https://www.zoho.com/people/pricing-comparison.html |

Prices change; the date read is 5 Dec 2026. These were read from search excerpts, not from a signed quote, so they are a guide only. Currency: the dirham is pegged to the dollar at about 3.67.

## What reviewers said about price and billing (from `feedback.md`, thin sample)

- Price too high for small teams: 6 excerpts, 4 sources.
- Costly to customise and maintain: 2 excerpts.
- A paid seat per employee for self-service: 1 excerpt (a US setup).
- Unpredictable total cost with partner fees: 1 excerpt.

## The model (proposal)

- **Per company, not per seat.** Every employee and every shop staff member is included. This answers the seat and add-on complaints directly and is easy to explain.
- Three tiers by company size, named by who they are for. Annual billing gets two months free.
- A 30-day trial with no card.
- One price list: no add-on licences for the API, extra storage or support in these tiers (support is by email in all tiers; a paid onboarding session is optional and priced separately).

| Tier | For | People included | Placeholder price per month | Placeholder price per year (2 months free) |
| --- | --- | --- | --- | --- |
| Start | a shop, a studio, a very small team | up to 5 | AED 149 | AED 1,490 |
| Team | a growing company | up to 25 | AED 399 | AED 3,990 |
| Business | an established company | up to 100 | AED 899 | AED 8,990 |

For ten people, the references above come to roughly AED 920 a month (CRM Starter, sales only, 10 users at US$25), AED 3,670 (CRM Pro, 10 users at US$100) or AED 1,360 (all-employee bundle, 10 at US$37). The Team placeholder is AED 399 for up to 25 people. That gap is a bet, not a fact: it only works if the real cost to serve a company is far below it, which has to be checked before any price is announced.

All prices exclude 5% VAT, shown separately on the invoice.

## Billing promises to keep in the product (each is a fix for a reviewer complaint)

1. Cancel in one click from the account page; access continues to the end of the paid period.
2. A renewal email 14 days before every annual renewal, with the amount.
3. No automatic jump in price when the team grows within a tier; a tier change is a choice the owner confirms.
4. A plain invoice with VAT shown, in Arabic and English.

None of this exists yet: there is no billing in the app. See `deploy.md`.

## What to create at the payment provider (the owner creates it; Claude never does)

Choose a UAE-available card provider with hosted checkout and subscription billing. Then create: three products (Start, Team, Business), a monthly and a yearly price for each in AED, a customer portal for cancelling and invoices, and a webhook endpoint for the signed events (paid, failed, cancelled, refunded). Use test mode until the preflight in `deploy.md` passes.
