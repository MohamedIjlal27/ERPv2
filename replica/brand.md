# Brand (replica-brand)

Date: 2026-12-03. Angle from `replica/fixes.md`: **pay at the table with nothing added** (no guest fee, no
preselected tip, no sign-up at the table).

## Name: **Halabill** (Arabic display: هلا بِل)

"Hala" (هلا) is the everyday Gulf welcome; "bill" is the job. Warm and local, says what it does, short,
spellable after hearing it once in English and Arabic. Not similar in sound, look or meaning to the reference
or the other pay-at-table apps we found.

**Status: screening only.** Not legal clearance. A UAE trademark lawyer should search classes 9, 36 and 42
before you register a domain, file, or print anything.

### Candidates (20) and how they were cut

| Style | Candidates |
|---|---|
| descriptive | Plainbill, Evenbill, Openbill, Clearbill |
| compound | Billwell, Fairtable, Tablelight, Settlo |
| invented | Tallo, Nilo, Velvi, Muno |
| metaphor / local | Falaj, Sufra, Wasla, Khalas, Mazeed |
| bilingual | Halabill, Sahla, Tamam |

Cut after web screening (2026-12-03, Firecrawl search): **Settlo** (POS and payments company, Tanzania),
**Billwell** (bill-reminder app), **Evenbill** ("Even Bill Split" app), **Openbill** (restaurant billing app),
**Fairtable** (restaurant software, booking tools), **Khalas** (khalas.ae UAE marketplace, Khalas payments
chat app), **Wasla** (BNPL, POS, browser companies), **Mazeed** (Dubai fintech), **Sufra** (food-ordering apps
in UAE and KSA), **Tallo** (jobs platform, restaurants), **Nilo** (restaurant names), **Falaj** (place names,
a security product), **Tamam** (Saudi lending app, from prior knowledge, not re-checked). Not checked:
Clearbill, Velvi, Muno, Sahla.

### Finalists and checks

| Check | Halabill | Plainbill | Tablelight |
|---|---|---|---|
| Web, name + category | 2026-12-03: no product or company in payments or restaurants. Personal pages only | 2026-12-03: no results for the exact name | 2026-12-03: a hackathon reservation demo; lighting products |
| Domain .com | 2026-12-03 whois: **not registered** | 2026-12-03: registered 2014, hosts a billing sign-in page ("Superbill"); getplainbill.com registered Jul 2026, paused site | to run |
| Domain .ae | 2026-12-03 whois: **no data (likely free)** | 2026-12-03 whois: no data (likely free) | to run |
| App Store / Play exact name | to run (web search showed no store listing) | to run (no listing in web search) | to run |
| UAE trademark (Ministry of Economy) | to run | to run | to run |
| GCC / WIPO Global Brand Database | to run | to run | to run |
| US (USPTO, classes 9/36/42) | to run | to run | to run |
| EU (EUIPO / TMview) | to run | to run | to run |
| Handles: Instagram, X, TikTok | to run | to run | to run |
| Handles: YouTube, Shopee | taken by unrelated personal accounts (2026-12-03) | — | — |
| Risk notes | "Hala" also appears in Dubai mobility branding (Hala taxi); check with the lawyer | someone may be building under getplainbill.com | weak link to the job; lamp brand |

**Pick: Halabill.** Plainbill fits the angle best in English but the .com is taken and a new site sits on
getplainbill.com. Tablelight says less.

Bundle IDs now `ae.halabill.staff` and `ae.halabill.rewards`, URL schemes `halabill`, `halabill-staff`,
`halabill-rewards`. **Register halabill.ae / halabill.com before the first store submission** so the reverse-DNS
IDs match a domain you own.

## Palette

**v2 (2026-12-03):** cool neutrals with a deeper emerald, Inter + IBM Plex Sans Arabic (see `replica/redesign/`).
Same token roles; 54 contrast pairs, 0 failures (`replica/design/contrast-report.md`).

| Role | Light | Dark | Note |
|---|---|---|---|
| accent (brand) | `#047857` emerald | `#34D399` | trust, money, hospitality |
| surface / bg | `#FFFFFF` / `#F6F7F9` | `#111827` / `#0B1120` | |
| highlight | `#F5B841` amber | same | sparingly: offers, member savings |
| text | `#0F172A` | `#F1F5F9` | |

**Different family from the reference:** the reference's primary is violet `#7D00D4` (accent `#7E22CE`), with
Poppins/Plus Jakarta Sans and pill-shaped buttons (read 2026-12-03 from its public home page, for this avoid list
only). Ours is emerald with cool neutrals, Inter + IBM Plex Sans Arabic, 10–14 px rounded rectangles (the reference uses Poppins/Plus Jakarta Sans and pill buttons).
The reference colours are in `brand.json` → `avoid.colors` for the sweep.

## Logo brief

- **Idea:** an empty plate seen from above, holding a lowercase "h". The bill, with nothing added.
- **Mark type:** symbol + wordmark ("Halabill" in a humanist sans; Arabic "هلا بِل" lockup with matching weight).
- **Works at:** 16 px favicon (plate + h only, no ring), 1024 px app icon.
- **Deliverables:** SVG (mark, wordmark, EN and AR lockups), iOS app icon 1024×1024 with no transparency, Android
  adaptive icon (foreground + background), favicon set (16, 32, 48, 180, 512), social image 1200×630.
- **Must not resemble the reference:** no violet, no dot clusters or dot grids, no lowercase rounded geometric
  wordmark with a dot motif, no pill-shaped lockup. Put the reference logo beside each draft and check.
- **Interim mark** (so nothing ships with a template icon): `replica/brand/mark.svg`, rendered to every app's
  icon, splash and favicon. Replace with the designer's mark.

## Voice: plain, warm, exact

| Word | Means | Does not mean |
|---|---|---|
| plain | short sentences, everyday words, the number first | blunt or cold |
| warm | sounds like good front-of-house staff | chummy, emoji, exclamation marks |
| exact | says what happens to the guest's money, every time | legalese |

| Do | Don't |
|---|---|
| "Nothing added for paying by phone." | "Seamless contactless experience!" |
| "Someone at your table is paying now." | "Error: amount unavailable" |
| "You haven't been charged." | "Transaction could not be processed." |
| "Not this time" (tip) | Preselect 15% and call it "suggested" |
| Name the server who gets the tip | "Tip the team" with no detail |

### Most-seen strings (EN / AR), now in this voice

| Where | String |
|---|---|
| Landing | View the bill / عرض الفاتورة |
| Bill + checkout promise | Nothing added for paying by phone. / لا إضافات على الدفع عبر الهاتف. *(rewritten)* |
| Main button | Pay · AED 71.50 / ادفع |
| Split | You pay AED 71.50 / ستدفع |
| Tip | Add a tip? · Not this time / هل تود إضافة إكرامية؟ · ليس هذه المرة |
| Checkout | Check and pay / راجع وادفع |
| Confirmation | Paid. Thank you. · Your receipt is below. You can leave whenever you like. *(rewritten)* |
| Failure | That payment didn't go through · You haven't been charged. Try again or use another method. |
| Someone else paying | Someone at your table is paying now *(new, replica-test)* |
| Empty bill | Nothing on the bill yet |

## Sweep (2026-12-03)

Searched file contents (case-insensitive) outside `node_modules`, build output, `.git` and `replica/` for the
reference's name, its colours `#7D00D4` `#7E22CE`, its fonts (Poppins, Plus Jakarta Sans), and the placeholders
`TablePay`, `com.example`, "working name" (EN/AR): **0 hits**. File names: 0 hits. By eye: page `<title>`, favicon,
app icons, splash replaced; no OG image or email templates exist yet (add when built, from the brief).
`replica/` keeps the reference's name on purpose (research notes, reviews, parity).
