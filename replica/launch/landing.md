# Landing page (built: `apps/web/src/app/index.tsx`, `/pricing`)

Brand voice: plain, warm, exact (`replica/brand.md`). No testimonials, logos, counts or ratings: we have none
yet, and reviewer quotes are research, not proof. The proof section stays empty until real venues agree to be named.

1. **Hero** — "Let guests pay at the table. Nothing added." Under it: the bill on the guest's phone, split it,
   tip if they want, pay in seconds; no fee for paying by phone, no tip picked for them, no sign-ups at the table.
   Buttons: Book a demo (primary), Try it now, no sign-up (the live demo). *Screenshot slot: S02 bill on a phone
   (`replica/clone-screens/S02-bill-phone-en.png`).*
2. **The problem** (paraphrased from the top themes, not quoted) — when paying by QR adds a fee or a tip the guest
   didn't choose, or signs them up to something, they ask for the card machine next time.
   Evidence: fee to pay by QR, 20 low-rated reviews, 3 sources; subscription trap, 20, 3 sources.
3. **How it works** — Connect (POS or standalone) → Print table QR codes and assign servers → Serve; the team is
   alerted when a table is paid.
4. **Features, fixes first** — no guest fee (F1); "No tip" is the default (F7); staff keep 100% of tips (F8);
   member discount and points come off the bill being paid (F4); then the product tiles (pay, order, menu, links,
   phone terminal, rewards).
5. **Pricing** — `/pricing`, see `pricing.md`.
6. **FAQ** — guest fees, POS compatibility, who holds the money, two guests paying at once, leaving.
7. **Final call to action** — "See it on your own menu": book a demo or try the live demo.

Contrast: the page uses the design tokens (54 pairs AA, 0 failures) and passes axe in `e2e/rtl-marketing.spec.ts`.
