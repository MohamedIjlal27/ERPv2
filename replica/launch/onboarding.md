# Restaurant onboarding

Goal: a venue takes its first real guest payment the same week it signs, without changing its POS.
Steps marked **(built)** exist in the clone today; others are process or later work.

| # | Step | Who | Where | Status |
|---|---|---|---|---|
| 1 | Demo request (name, venue, phone, city, tables, POS, consent) | venue | `/book-demo` → `lead-create` | built |
| 2 | 20-minute call: their menu on a sample table, paid from their phone | us | live demo `/demo` | built (demo) |
| 3 | Merchant onboarding with the payment partner (trade licence, Emirates ID of owner, bank letter, VAT TRN) | venue + PSP | PSP's own portal / KYB | **not ours**: licensed PSP does KYB |
| 4 | Owner account, venue profile, VAT/TRN, service charge, tip presets, review link | owner | dashboard → Settings | built (fake); real sign-in = OTP to build |
| 5 | Menu: import from POS, or enter / photograph | manager | dashboard → Menu | partial: 86 + prices; create/import later |
| 6 | Staff: invite by phone, set roles | owner | dashboard → Staff | built (fake invite) |
| 7 | Tables & QR: create areas/tables, assign servers, print the QR sheet | manager | dashboard → Tables & QR | built |
| 8 | POS: connect (per partner) or standalone bill builder in the staff app | us + venue | dashboard (S65 to build) / staff app | standalone built; POS stubs only |
| 9 | Test payment of AED 1 in PSP test mode, then one live payment refunded | us + manager | guest page + dashboard refunds | flow built; real PSP needed |
| 10 | Staff training (15 min): floor, alerts, "card machine" requests, tips screen | us | staff app | built |
| 11 | Go live: table tents, staff script ("Scan to pay, nothing added") | venue | — | process |
| 12 | Day 7 check-in: reconciliation for the week, tips per staff, any guest cases | us + owner | dashboard → Reconciliation, Cases | built (simulated payouts) |

Table tent copy (EN/AR): "Pay at your table. Nothing added." / "ادفع على طاولتك. بدون إضافات."
