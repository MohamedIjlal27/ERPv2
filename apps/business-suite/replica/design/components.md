# Components (business-suite)

Original system for a dense admin suite. Roles in `tokens.json`; values are placeholders until the brand step. Open fonts
(Inter, IBM Plex Sans Arabic) and Lucide icons only. No vendor look, icon or wording. Tailwind mapping is **not** produced: the
app is React Native Web, so tokens go to `src/ui/tokens.ts` (and `tokens.css` for static pages). All sizes in px.

Global rules: real elements and roles (button, link, table, tab, dialog); visible focus (2px `focus` ring, 2px offset); touch targets
at least 44; text never below 12; logical properties so RTL mirrors layout, not numbers (digits stay Western, amounts use a left-to-right isolate);
loading keeps the label for screen readers (`aria-busy`); every colour pair is in `contrast-report.md`; dark mode uses the dark column of the same roles.

| Component | Variants / sizes | States | Tokens | a11y and keyboard | Used on |
|---|---|---|---|---|---|
| **Button** | primary, secondary, ghost, danger; sm 32, md 40, lg 48 | default, hover, active, focus, disabled, loading | accent / on-accent, radius md, sm/600 | `button`; Enter and Space; 600 ms double-press guard keyed by label | all |
| **Icon button** | 40 / 44 touch | same | text-muted, hover surface-2 | needs `aria-label` | headers, rows |
| **Text field, textarea** | default, with hint, with error | focus, error, disabled, read-only | border-input, surface, radius md | label always visible; error linked with `aria-describedby` | forms |
| **Currency field (AED)** | fils underneath, major units shown | error for bad number | same + mono digits | `inputMode=decimal`; accepts Arabic-Indic digits and converts | quotes, opportunities |
| **Picklist (select)** | single, multi | open, selected, empty | surface, border | listbox; type to search; Esc closes | forms, filters |
| **Lookup** | record picker with search | no results, loading | as picklist | combobox; arrow keys; shows recent | account on contact, etc. |
| **Checkbox, switch, radio** | | checked, mixed, disabled | accent | native semantics; label click | forms, settings |
| **Date field** | date only (close date, due date) | invalid | | native date on mobile; typed entry on web | forms |
| **Tabs** | underline | selected, focus | accent | `tablist`; arrows move, Enter selects | records, settings |
| **Table (data grid)** | dense 40 / touch 48; sticky header; sortable | empty, loading skeleton, selected, filtered | surface, border, text | `table` with captions; sort buttons in headers; arrow-key row focus; bulk-select checkbox column; horizontal scroll region is focusable | all lists |
| **List-view picker** | dropdown of saved views + "New view" | | | combobox | list pages |
| **Filter bar** | chips with operators | active, none | accent-soft | each chip a button with value in its name | list pages, reports |
| **Path (stepper)** | status path for leads, stage path for opportunities | current, done, lost | accent, success, danger | `list` with `aria-current=step`; each step a button when editable | S03, S11 |
| **Kanban board** | columns with totals; cards | dragging, drop target, empty column, error toast, stale card | surface-2 columns, surface cards, shadow sm | **drag with mouse or touch hold; keyboard alternative: card menu "Move to…"**; live region announces moves | S10 |
| **Record header** | name, key facts (3–5), actions | loading | | `h1` is the record name; actions in a toolbar | detail pages |
| **Related list** | title, count, rows, "Add" | empty, loading | | collapsible with `aria-expanded` | account, contact, opportunity |
| **Timeline** | activities, notes, emails, stage changes | empty, load more | | `list`; times with date and zone | records |
| **Inline field** | read, edit | saving, error, read-only (no permission) | | Enter saves, Esc cancels; hidden-field state shows "No access" not blank | records |
| **Badge / pill** | neutral, info, success, warning, danger | | `*-soft` backgrounds with strong text | text, not colour alone | status, stage |
| **Banner** | info, success, warning, danger | | | `role=status` or `alert` | errors, hints |
| **Toast** | success, error, undo | auto-dismiss 6 s, pause on hover/focus | | `role=status`; focusable action | saves, moves |
| **Dialog** | sm 440, md 640, full sheet on phone | open, submitting | overlay | focus trap, Esc, returns focus; `aria-modal` | convert lead, log call |
| **Side panel** | right (left in RTL), 360 | open | | non-modal complementary region; closable | AI suggestions, filters |
| **Stat card / chart widgets** | number, bar, line, funnel, table | loading, empty, error | chart-1…6 | each chart has a data table alternative and a text summary; marks have 3:1 contrast; no colour-only legends | dashboards, forecast |
| **Report builder panels** | object, columns, filters, group, chart | invalid definition | | steps as a list; every control labelled | S20 |
| **Import mapper** | file → map → dry run → result | each step, errors | | column mapping as labelled selects; error file download | FND-S08 |
| **App shell** | sidebar 232 (collapses to 64), header 52; bottom bar on phone | collapsed, RTL | | landmarks (nav, main); skip link; language and theme switches | all |
| **Empty state** | icon, one line, one action | | | | every list |
| **Permission-denied state** | explains which permission is missing | | | never shows the data | all |

## Layout

Content max 1280; breakpoints phone < 768, tablet 768–1099, desktop ≥ 1100. At 390 wide: tables become card lists with the first two fields,
detail pages stack tabs, the pipeline shows one column at a time with swipe or a stage picker, dialogs become full sheets.

## Checks

- Contrast: `contrast-report.md`, zero AA failures (62 pairs, both modes).
- Primitives are built in code in the app (`src/ui`) and shown on a `/design` route before any screen; screenshots of that page are the design-system check.
