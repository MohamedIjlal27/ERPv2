# UAE launch plan

**Not ready to launch** until replica-deploy's gate passes (PSP live, Supabase production, OTP, store review).
This plan starts the parts that take time now.

## Before launch (weeks −8 to 0)

| When | What | Owner |
|---|---|---|
| now | Trademark search by a UAE lawyer (classes 9, 36, 42); register halabill.ae and .com if clear | you |
| now | Pick the payment partner; start merchant/partner onboarding (weeks) | you |
| now | SMS sender ID registration for OTP (TDRA process via your SMS provider; weeks) | you |
| −8 | Waitlist on the site: the demo form already stores leads with consent; add a "join the pilot" option | us |
| −6 | Pilot list: 10 venues in Dubai (JLT, Business Bay, Al Quoz) and Abu Dhabi, mixed café / full service, at least 3 with no POS integration need | you |
| −4 | Analytics (privacy-respecting, cookieless on guest pages) and error tracking (Sentry or similar) live; dashboards for pay success rate, time to pay, card-machine requests | us + you |
| −2 | Store submissions: staff app, then Rewards app (review notes + demo build) | you |
| 0 | Pilot venues live, with someone on site for the first evening service | you |

## Where unhappy guests already talk (from the research)

- Reddit r/dubai threads about QR payment fees and being "forced" to pay by QR (10 threads in `replica/reviews.csv`).
  Do not astroturf. If you post, post as the founder, say what you built and why, and answer questions.
- App Store reviews (AE, SA) of pay-at-table and dining-membership apps: research only, never quote as testimonials,
  never contact reviewers through the stores.

## Launch posts that lead with the fix

- r/dubai (founder post, within the sub's rules): "We built pay-at-table where nothing is added to the guest's bill.
  No fee, no tip picked for you, no sign-up. Try the demo." Link to `/demo`.
- LinkedIn (UAE F&B operators, hospitality groups): the venue story: fewer card-machine trips, faster table turns,
  tips that reach the right person. Use pilot numbers only once you have them.
- Product Hunt: optional; the buyers are UAE venues, so local F&B channels matter more.

## First 10 conversations by hand

1–4: owners of the pilot venues (weekly). 5–7: waiters at pilot venues (tips screen, alerts; what slows them down).
8–10: guests at pilot venues after paying (ask: did anything surprise you?). Write each down in `replica/feedback.md`
under a new "pilot" source, with permission, and never use them as testimonials without written consent.

## Measures for the first month

- Payment success rate ≥ 97% of started checkouts (excluding guest cancels)
- Median time from scan to paid
- Share of tables paid by phone vs card machine, per venue
- Card-machine requests from the guest page (the F5 button) — a high number means something is off
- Guest cases opened per 1,000 payments, and time to resolve
- Membership: trial → paid conversion, cancellations within 48 h (refunds issued)
