# Build log

All data runs on the in-browser fake (`packages/api/src/fake`), which mirrors the SQL money rules.
Nothing is connected to Supabase or a PSP yet. Verified in the browser at 390 px unless noted.

## 2026-11-28: session 1 (M0 + M1, parts of M2/M4/M6)

| ID | screen | status | notes / what's missing | harder than expected |
| --- | --- | --- | --- | --- |
| M0 | Monorepo scaffold | done | npm workspaces (pnpm not installed; no global changes); Expo SDK 58.1, expo-router 58, TS 6 strict; packages core / api / i18n / ui; 21 unit tests | TS 6 drops `baseUrl`; generated token keys are strings, so added `sp()` |
| S01 | Table landing | done | loading skeleton, invalid code, paused, error + retry; EN/AR toggle. "Order from your phone" card hidden until M5 | |
| S02 | Bill | done | live via BroadcastChannel; empty, no bill, error + retry, stale banner, offline (pay disabled), paid-by-others progress (mirrors in RTL) | |
| S03-S06 | Split | done | full / equal (people + shares) / by item (portions, paid items locked) / custom (Arabic digits) with inline errors | Item portions needed fractional claims in core + fake |
| S07 | Tip | done | presets from venue, custom, "Not this time" equal weight, "Goes to {server}" | |
| S08 | Checkout | done | summary, receipt email, Apple Pay / Google Pay / card buttons → FakePSP; offline blocks paying; idempotency key per visit | Real wallet buttons must come from the PSP SDK (brand rules) |
| S09/S10/S13 | Return | done | polls attempt; success + receipt (TRN, VAT content, no.), failed (retry), still checking (PSP timeout), cancelled by bill change | Receipt PDF not built |
| S11 | Review | done | 5 stars, ≥4 → external review link, <4 → private comment | Staff alert on low rating needs the staff app |
| S14 | Bill changed | done | verified: FakePOS in a second tab adds an item → sheet with new remaining | |
| S15 | Settled | done | | |
| S16 | Menu | partial | categories, search, sold out, tags, allergens note, EN/AR. No dietary filter | |
| S17 | Item detail | partial | read-only modifiers / allergens; selection + add-to-order is M5 | |
| S18/S19 | Cart / order status | not started | M5 | |
| S20 | Errors | done | shared StateView with reference code | |
| S21/S22 | Payment link + result | done | fixed and open amount, min amount, name/phone, expired / paid / cancelled / not found; verified paying a link through FakePSP | Link creation is a dashboard screen (M6 rest) |
| S23 | Manage my data | not started | M9 | |
| dev | Fake PSP / Fake POS | done | approve, decline, timeout, duplicate webhook / add, void, discount, close, reset | |
| S30-S44 | Staff app | not started | M7/M8 | |
| S50-S70 | Dashboard | not started | M3 | |
| S80-S88 | Diner app | not started | M9 | |
| S90-S99 | Marketing | stub | S90 is a demo index page only | |

### Issues found and fixed this session
- Missing React list keys in bill charge lines.
- Field ids from a module counter could mismatch between SSR HTML and hydration → `useId`.
- Duplicate heading on the tip step; menu search icon misaligned.

### Open issues (carry to replica-test)
1. **Guest JS budget not met.** Static export with tree shaking: entry 287 KB + common 41 KB gzip (~330 KB) vs the 120 KB target. The size is the framework baseline (expo-router ≈ react-navigation, react-native-web, react-dom); app code is small. The pre-rendered HTML paints header + skeleton before JS, so first paint is fast, but time-to-interactive on slow 3G is not. Options: (a) accept and measure real TTI, (b) trim expo-router/web deps, (c) render guest routes with a lighter web-only stack (breaks "one codebase" for those routes). **Needs your decision.**
2. Tree shaking relies on `EXPO_UNSTABLE_*` flags (set in the `export` script). Without them the shared chunk is 263 KB gzip.
3. Static HTML renders in light mode; dark-mode users may see a light flash before hydration.
4. Fonts load from Google Fonts in dev; self-host subsetted woff2 before launch.
5. Screenshots for replica-diff not saved to `replica/clone-screens/` (the browser tool doesn't write files); Playwright in replica-test will capture them.
6. Production rewrite rules needed: `/t/*` → `/t/[token].html` family, `/l/*` → `/l/[code].html`.
7. `/dev/*` routes must be excluded from production builds.
