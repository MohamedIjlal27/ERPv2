# Bugs (replica-test)

Date: 2026-12-02. Only reproduced bugs are listed. Evidence = the failing test or the probe that showed it;
each fix keeps a regression test. Severity: S1 data loss / security / payments wrong / core flow blocked,
S2 feature broken no workaround, S3 broken with workaround or visibly wrong, S4 cosmetic.

| ID | Sev | Area | Summary | Status |
|---|---|---|---|---|
| BUG-005 | S1 | backend | `card-machine` let any signed-in user page the server of any table | fixed |
| BUG-002 | S2 | pay | Two payers: the second guest's checkout silently drops to "AED 0.00" with Pay buttons live; tapping does nothing | fixed |
| BUG-003 | S3 | pay | A tap on Continue within ~0.6 s of the tip screen appearing is lost | fixed |
| BUG-001 | S3 | pay | After paying the whole bill, the bill page says "Nothing on the bill yet" instead of "All paid" | fixed |
| BUG-006 | S3 | i18n | Arabic users hit a hydration mismatch (React #418) on every page load; page re-renders from scratch | fixed |
| BUG-007 | S3 | marketing | Hydration mismatch (React #418) on desktop width: nav rendered from window width during static render | fixed |
| BUG-008 | S3 | a11y | Menu category tabs have no `tablist` parent (axe critical) | fixed |
| BUG-009 | S3 | a11y | Sold-out menu items fail contrast (whole card at 60% opacity); item buttons' names don't match visible text | fixed |
| BUG-010 | S3 | a11y | Wide dashboard tables scroll sideways but can't be reached by keyboard | fixed |
| BUG-004 | S4 | a11y | Marketing pages have 2–5 `h1`s (CTA band and every section) | fixed |
| BUG-011 | S4 | copy | When another guest holds the bill, the sheet said "Something was added or removed" | fixed ("Someone at your table is paying now") |
| BUG-013 | S3 | ui | Tapping the same button again right after its action failed (e.g. Connect after an error) was ignored for 0.6 s | fixed (guard resets when `loading` ends); covered by POS-H1 |
| BUG-012 | S4 | i18n | Bill item modifiers ("Extra nuts") stay English on the Arabic bill (no `name_ar` on modifiers) | open |
| BUG-014 | S2 | ops | Tables added in the dashboard got QR tokens the guest side could not resolve: their QR codes showed "not found" in the demo | fixed (tokens carry the venue prefix); covered by PICK-1 |
| BUG-015 | S2 | backend | Option groups and options had row security on but **no policy** (the first migration only said "same pattern one level deeper"): staff reading them directly got nothing | fixed in migration 0010; SQL check "option ids stay the same when edited" reads them as the owner |
| BUG-016 | S2 | backend | Pairing-code guesses were never actually limited: a failed attempt raised an error, which rolled back the attempt counter | fixed: a wrong code returns null so the count survives; SQL check "too many wrong codes: locked" |
| BUG-017 | S3 | ops | In an equal tip pool owners and managers shared tips because role shares were ignored | fixed: only roles with a share above 0 are in any pool; tests in core, demo backend and SQL |
| BUG-018 | S3 | a11y | Register tile for an item outside its time window said "Not now" on screen but its spoken name said something else (WCAG 2.5.3) | fixed; caught by axe in POS-2, POS-3, POS-4 |
| BUG-019 | S4 | ux | Saving an empty item form only complained about the price, not the missing name | fixed; MENU-1 |

## Details

**BUG-005 (S1) card-machine authorisation.** Steps: as any anonymous user, POST `card-machine` with another
venue's table id. Expected: 403. Actual (handler as written): notification inserted for that table's server.
Found reading the handler while writing the Supabase repo. Fix: `guest_bound()` SQL + handler check.
Tests: `server.test.ts` "only a guest bound to the table can page its server"; `40_guest.sql` guest_bound.

**BUG-002 (S2) silent re-pricing in the two-payer race (F05).** Steps: open `/t/demo-3/pay` in two tabs,
both "Pay it all" → Continue to "Check and pay". Tab A taps Pay by card (holds AED 71.50). Tab B: "Total to
pay AED 0.00", Pay buttons enabled; tapping does nothing, no message. Expected: B is told the bill changed
and sees what is left. Money was never at risk (the reservation check refused B). Fix: share locked when the
guest leaves the split step; any later change opens the "bill was updated" sheet; Pay never returns silently.
Test: `pay-at-table.spec` F05-H1.

**BUG-003 (S3) lost tap.** Probe: tap Continue on the tip step 0/200/400 ms after it appears → ignored; 700 ms →
works. Cause: the Button's 600 ms double-tap guard is per instance and the pay footer button is reused across
steps. Fix: guard keyed by label (repeat of the same action only). Side effect accepted: a fast double tap on
"You pay" now lands on the tip step's Continue and goes to checkout with no tip (no money moves; guest still
chooses how to pay). Test: TC-BUG-003.

**BUG-001 (S3) settled screen never shown.** Steps: pay the full bill on table 3 → "Back to the bill".
Expected "All paid. Thank you!" (S15). Actual "Nothing on the bill yet". Cause: a paid bill is removed from the
table's open-bill map, so the settled branch could not be reached. Fix: bills settled in the last 30 minutes
are still returned (fake and Supabase adapter). Test: F01-H1 last step.

**BUG-006 / BUG-007 (S3) hydration.** Evidence: `pageerror: Minified React error #418` on `/book-demo`,
`/legal/privacy` (desktop) and on every guest page after choosing Arabic. Fix: locale applied after hydration;
marketing shell starts narrow and widens after mount. Tests: the console guard in every spec.

**BUG-008/009/010/004 (S3/S4) accessibility.** Evidence: axe in F12-H1, F21-H1 and W-a11y. Fixes: `tablist`
wrapper, sold-out card uses a muted surface instead of opacity, item buttons take their name from content,
table scroll region focusable, `Section hero` is the page's only h1.

## Results (2026-12-03)

| Suite | Cases | Passed | Failed |
|---|---|---|---|
| Playwright e2e (36 specs × phone + desktop, axe on 40+ screens) | 72 | 72 | 0 |
| vitest unit (core, api fake, server) | 62 | 62 | 0 |
| SQL on local Postgres 16 (money, RLS, helpers, guest reads, POS) | 81 | 81 | 0 |

Bugs found: 13 (S1 1, S2 1, S3 7, S4 4). Fixed: 12. Open: 1 (S4). **No open S1 or S2.**
Screenshots: `replica/clone-screens/` (36: phone + desktop, EN + AR, dashboard).

## Results (2026-12-04, after the "complete system" round)

| Suite | Cases | Passed | Failed |
|---|---|---|---|
| Playwright e2e (phone + desktop, axe on every new screen) | 120 | 120 | 0 |
| vitest unit (core, demo backend, server, Supabase adapter) | 154 | 154 | 0 |
| SQL on local Postgres 16 | 265 | 265 | 0 |

Six more bugs found and fixed (BUG-014 to BUG-019). No open S1 or S2.

## Test-harness notes


- The Button ignores a second tap of the same label within 600 ms (double-tap guard). E2E steps that fail validation and immediately retry the same button wait 700 ms first; a person never taps that fast.
- Playwright tracing (`trace: retain-on-failure`) hangs on these React Native Web pages: tests sat 15 min in teardown.
  Tracing is off; screenshots on failure instead. With that, the full suite runs in ~1.2 min on 3 workers.

## To check (not reproduced)

- The phone project reuses Chromium with an iPhone viewport, not WebKit; Safari-specific issues are not covered.
- Static export pre-renders guest pages with fake data at build time; with `EXPO_PUBLIC_DATA=supabase` the first paint
  shows a skeleton instead. Not measured.
- Bundle: guest entry ~295 KB gzip vs the 120 KB budget in architecture.md (open decision, not a bug).
