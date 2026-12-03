# Visual redesign (v2), 2026-12-03

Before / after screenshots: `before/` and `after/` (same viewports: 1366×900 desktop, iPhone 13 phone, 1280×860 tablet).

## What changed

| Area | Before | After |
|---|---|---|
| Palette | warm beige, teal-green | cool neutrals (`#F6F7F9` page, white cards, slate text `#0F172A`), deeper emerald `#047857`; dark mode rebuilt to match. 54 contrast pairs, 0 failures |
| Type | IBM Plex Sans, large headings | Inter (Latin) + IBM Plex Sans Arabic; tighter scale (h1 24, h2 20, display 44+), bold headings with tighter tracking; fixed-width figures only on amounts |
| Shape | flat cards, 16–24 px radii | 10–14 px radii, hairline borders + soft shadows, focus rings on inputs, pressed state on buttons |
| Tabs | wrapped into 2-row grey blocks | one-row segmented control (scrolls only if needed); 2×2 choice cards for the guest split chooser |
| Guest pages | heavy blue demo card, flat footer | slim demo strip, raised bottom sheet for the pay button |
| Marketing | text-only hero, plain header | two-column hero with a phone preview built from the real tokens, brand mark, sticky header, icon tiles, green call-to-action band |
| Dashboard | numbers broke mid-figure, heavy bars | single-line figures, lighter bar chart with gridlines and day labels, payment-mix bars, brand mark, compact nav and venue switcher |
| POS | — | inherits the new tokens (dark header, cleaner tiles) |

## Bugs fixed on the way

- Dark mode was only half applied on pre-rendered pages (page background stayed light): the theme now switches after hydration, like the language.
- Hyphens and letters were spaced oddly because every text used fixed-width figures.

## Checks

86/86 e2e (axe on 40+ screens, phone and desktop), 76/76 unit, 100/100 DB. Contrast report: `replica/design/contrast-report.md`.
The brand mark is still the interim one (`replica/brand/mark.svg`); a designer's mark replaces it later.
