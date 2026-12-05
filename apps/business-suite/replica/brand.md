# Brand

Status: **palette and voice applied; name proposed but not cleared, so the app keeps the working name "Suite"** (one file to change: `src/brand.ts`). The trademark, domain, store and handle checks below are marked "to run" because nobody has run them: a web search is not a clearance.

## 1. The name

Angle (from `fixes.md`): one simple app for a small UAE business (sales, shop, staff), in Arabic and English, one price.

Twenty candidates, cut to five by three filters (not like the reference vendors or any category product in sound, look or meaning; short and easy to say; fits the angle):

descriptive: Daftar, Mizan, Hisab · compound: Sahla Desk, Souq Desk, Staff and Shop · invented: Kulwa, Zahira, Nawra · metaphor: Hawsh, Majlis, Liwan, Rukn, Nabd, Tamam, Sahla, Halqa, Bayt, Wasl, Dar, Mawrid.

### Screening of the five finalists (public web search, 5 Dec 2026; excerpts only)

| Candidate | Meaning | What the search showed | Verdict |
| --- | --- | --- | --- |
| Tamam | "done, okay" | already used by several business tools: an HR attendance system, a POS, a store app, an order tool | rejected |
| Nabd | "pulse" | NABD System: a CRM and help-desk product | rejected (same category) |
| Rukn | "corner" | several business software products (ERP in Oman and Saudi Arabia, e-commerce, risk) | rejected |
| Daftar | "ledger, notebook" | one result for a very close sound-alike, Daftra, an ERP with CRM, invoicing and HR | rejected (confusingly close) |
| Liwan | "hall" | an HR workspace called Liwan and other software uses | rejected |
| **Hawsh** | "courtyard: the shared yard of a household or compound" | no business-software product with that name appeared in the results | **proposed**, provisional |

Why Hawsh: short, easy to say and spell in English, a real Arabic word (حوش) that means a shared yard where people, trade and work meet, which is the three-in-one idea. Risk: a search that returns nothing is weak evidence (the search engine is fuzzy and returned unrelated results). Hawsh may also read as "Hush" or a slang word to some listeners: ask five Arabic speakers from different countries.

### Checks (none run yet, do not write "available")

| Check | Where | Result |
| --- | --- | --- |
| UAE trademark | UAE Ministry of Economy trademark search, classes 9 and 42 | **to run** |
| US trademark | tmsearch.uspto.gov, classes 9 and 42 | **to run** |
| EU and global | EUIPO eSearch, WIPO Global Brand Database | **to run** |
| Domain | `.com`, `.ae` at a registrar | **to run** |
| App Store and Google Play | search the exact name in both | **to run** |
| Handles | X, Instagram, TikTok, LinkedIn, GitHub | **to run** |
| The web, "Hawsh" with "software" | public web search | done 5 Dec 2026: no matching product in the top results (weak evidence) |

A trademark lawyer in the UAE should do a proper search before any money goes into the name. Until then keep "Suite" in the app.

## 2. Palette

Own palette "oasis": deep teal on warm off-white, with a violet second chart colour. Applied through the same colour roles (`replica/design/build-tokens.mjs`), so only values changed.

| Role | Light | Dark |
| --- | --- | --- |
| accent | #0F766E | #5EEAD4 |
| accent-hover | #115E59 | #99F6E4 |
| accent-soft | #E6F5F2 | #12302D |
| on-accent-soft | #134E4A | #99F6E4 |
| focus ring | #0F766E | #5EEAD4 |
| chart 1 and 2 | #0F766E, #4338CA | #5EEAD4, #A5B4FC |

Result: 62 text and mark pairs checked, **0 AA failures** (`design/contrast-report.md`). The reference vendors' brand blues (#00A1E0, #0176D3, #032D60) are in `brand.json` so the sweep catches any that survive: none do.

## 3. Logo brief (not a logo)

- Idea: a courtyard seen from above: a square with one open side and a small dot (the people in it).
- Mark: symbol plus wordmark; the wordmark in English and Arabic.
- Must work at 16 px (favicon) and as a 1024 px app icon.
- Deliverables: SVG, 1024×1024 app icon with no transparency for iOS, favicon set, 1200×630 social image.
- Must not resemble any reference vendor's mark: no cloud, no shared shape or colour pair (their blue). Put their marks next to the drafts to check.
- Currently the app uses a plain letter tile as a placeholder (not a logo).

## 4. Voice

Three words: **plain, calm, local.**

- Plain, not childish: say what happened and what to do next.
- Calm, not casual: no exclamation marks, no jokes in errors.
- Local, not folksy: AED, "emirate", both languages equal, dates and numbers kept left-to-right inside Arabic.

| Do | Don't |
| --- | --- |
| "Nothing here yet. Add your first lead." | "Oops! Looks like it's empty 🙈" |
| "Not enough leave left (5.5 days)." | "Request rejected: balance exceeded." |
| "We never see your card number." | "Your payment is 100% safe!" |
| "This needs an accountant's review." | "Tax handled for you." |
| "Decline (a reason is required)." | "Deny" |

The ten most-seen strings (sign in, empty states, main buttons, confirmations, errors) were already written fresh in this voice during the build and are held in the screens with their Arabic pairs; none echo a reference product's wording. Recheck them with a native Arabic reviewer before launch: the Arabic was written, not professionally translated.

## 5. Sweep (done 5 Dec 2026)

Searched file contents and names under the app, packages and migrations (excluding `replica/`, build output and tests) for: the reference vendors' names and product terms, their domains and brand colours, and the earlier project names in this repository. **Result: clean, no matches.** Also checked by eye: page titles use the central name; no vendor icon, font or image is used (open fonts Inter and IBM Plex Sans Arabic, own icons from an open set); the placeholder bundle id `ae.example.businesssuite` still has to be replaced once the name is cleared (listed in `deploy.md`).
