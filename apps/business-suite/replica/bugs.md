# Bugs: foundation and CRM

Only reproduced issues. Severity: S1 data loss or security, S2 feature broken, S3 workaround exists or visibly wrong, S4 cosmetic.

| ID | Sev | Found by | Problem | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| BS-001 | S2 | SQL tests | `text[] || 'literal'` was read as an array literal, so the permission-change audit text was wrong | `array_append` | fixed, test kept |
| BS-002 | S2 | SQL tests | Forecast sums overflowed `integer` for large pipelines | cast to `bigint` | fixed, test kept |
| BS-003 | S1 | design review + unit test | Protected custom fields were only hidden if the viewer's context already knew the field was protected, so an unknown field could leak | `AccessContext.securable` used by `fieldAccess` and `maskRecord` | fixed, test kept |
| BS-004 | S2 | SQL tests | Reports could aggregate any column | numeric-field whitelist, error `BAD_AGGREGATE` | fixed, test kept |
| BS-005 | S3 | review | `RecordList` rebuilt its pending-create object on every render, so "Create anyway" could use stale values | `useRef` | fixed |
| BS-006 | S3 | e2e axe | Product rows: button `aria-label` did not contain its visible text (WCAG 2.5.3) | removed the label; the visible name is the accessible name | fixed, covered by smoke spec |
| BS-007 | S3 | e2e axe | Horizontally scrolling stage path and tab bar were not keyboard-focusable (`scrollable-region-focusable`) | `tabIndex=0` on both scroll containers | fixed, covered by F03 at 390 px |
| BS-008 | S3 | e2e | On a phone the pipeline opened on the empty first stage | opens on the first stage that has deals | fixed, covered by F05 at 390 px |
| BS-009 | S4 | run | Root script `suite:test` resolved its config path twice and could not start | delegates to the workspace test script | fixed |
| BS-010 | S3 | test harness | psql parse errors were hidden by a case-sensitive filter, so some SQL checks were not running | case-insensitive filter, rerun, 189 checks | fixed |
| BS-025 | S3 | adapter integration tests | Role and department names were unique only by exact spelling in the database ("Sales" and "sales" both allowed), while the demo refused the second | unique index on the lower-cased, trimmed name (migration 006); test added | fixed |
| BS-026 | S4 | adapter integration tests | The test stand-in turned an empty list argument into a Postgres array literal, so a partial refund with no restock failed there (the real client sends JSON) | stand-in sends `[]` for empty lists | fixed |

Open S1 or S2: none known. Open items are gaps, not bugs, and are listed in `parity.md`.

## To check (not reproduced)

- Chrome on Android: native `<select>` inside the dialog on very small heights.
- Arabic print layout of the quote in browsers other than Chrome.

---

# HR round (5 Dec 2026)

| ID | Sev | Found by | Problem | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| BS-011 | S2 | SQL tests | `err('CODE')` with no detail raised "RAISE option cannot be null" instead of the intended code, hiding real errors | `coalesce(detail, '')` | fixed, covered by the HR tests |
| BS-012 | S2 | SQL tests | Variables named `id` and `half` clashed with column names inside several functions ("ambiguous") so leave and recruitment calls failed | renamed variables | fixed, covered |
| BS-013 | S2 | e2e | Showing the Sensitive tab read the salary on every screen refresh, and logging a read made the screen refresh again: an endless loop of audit entries | the estimate is now a button, and writing an audit entry no longer notifies screens | fixed, unit test added |
| BS-014 | S3 | e2e axe | Org chart: nested tree items were not inside a group (aria-required-parent) | wrapped in `role=group` | fixed |
| BS-015 | S3 | e2e | "Fill basic pay from salary records" said it worked when the payroll person could not read salaries | payroll set may now read salaries; the message counts what was filled and warns if none | fixed |
| BS-016 | S4 | screenshot | Tables were narrower than their card on wide screens | table fills the card | fixed |
| BS-017 | S3 | e2e | Audit filter had no entries for HR objects | added | fixed |

Open S1 or S2: none known.

## To check (not reproduced)

- Leave dates are typed as YYYY-MM-DD; a date picker would be friendlier on a phone.
- Arabic-Indic digits in date fields are not accepted (only Western digits).

---

# Commerce round (5 Dec 2026)

| ID | Sev | Found by | Problem | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| BS-018 | S2 | SQL tests | Changing a company setting (for example switching the CRM link on) failed: the audit trigger on `company` assumed a `company_id` column that table does not have. Any real settings change would have errored | the trigger falls back to the row id | fixed, test kept |
| BS-019 | S3 | e2e axe | Storefront home link had an accessible name that did not contain its visible text | removed the label | fixed |
| BS-020 | S3 | e2e axe | A long, read-only order page on a phone had a scrolling area with nothing to tab to | added an "All orders" link at the top (useful anyway) | fixed |
| BS-021 | S4 | screenshot | The privacy and VAT footer was pinned to the bottom of the phone screen and used a fifth of it | footer now sits at the end of the page | fixed |

Open S1 or S2: none known.

## To check (not reproduced)

- The shop manager role sees no CRM contacts unless someone gives it CRM access, so only an administrator or a CRM user can pick the contact for the optional link. This is by design but may surprise people.
- Prices are typed in AED with up to two decimals; very large prices are not limit-tested.

---

# Adapter round (5 Dec 2026)

| ID | Sev | Found by | Problem | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| BS-022 | S2 | adapter integration tests | A delivery zone with an empty list of emirates was accepted: the database check used `array_length`, which is null for an empty list, and a null check passes | `coalesce(array_length(...), 0) >= 1`; SQL test added | fixed |
| BS-023 | S3 | adapter integration tests | The public catalogue mapped a `cost_fils: null` into every variant, so the word "cost" appeared in what a shopper's browser receives (the value was null, but the field should not exist) | field no longer added | fixed |
| BS-024 | S4 | bundle check | The first live build still contained the demo data layer and demo secrets because of how the choice was written | if/else on a literal so the unused layer is dropped; bundle checked | fixed |

Open S1 or S2: none known.

## To check (not reproduced)
- The first run against a real Supabase project: PostgREST handles a few things (error shapes, array parameters, date formats) the stand-in only imitates.
