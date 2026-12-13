# Velto blueprint vs this app: gap analysis and build order

Source: Velto System Design (diagrams), Module Design (100 modules, 14 areas), BRD. The blueprint targets a Python/Odoo-style stack; this app is the Expo/web + Node + PostgreSQL suite, so each module is rebuilt here with the same behaviour, not the same code. Mock providers throughout (no real WhatsApp, Meta, SMS, payments or AI keys).

Legend: done = already in this app; build = built in this round; later = not built (reason).

| Area | Modules | Status |
| --- | --- | --- |
| 1 Core | 1 auth, 2 users/roles/permissions, 3 org settings, 4 teams, 5 multi-tenant | done (branches/holidays/prayer times: build 3b) |
| 2 Customer data | 6 contacts, 7 accounts | done |
| | 8 segments and tags | build 1 |
| | 9 duplicate detection and merge (real-time check done) | build 2 (review queue, merge, undo) |
| | 10 loyalty and membership | build 6 |
| 3 Pipeline | 11 leads, 12 deals, 13 pipelines, 17 forecasting | done |
| | 87 CPQ (bundles, discount limits) | build 3 (discount policy + approval) |
| 4 Products and orders | 14, 76, 15, 77, 16, 78, 79 | done (shop, price books, quotes, invoices, purchasing) |
| 5 Activities | 18 tasks, 19 notes, 20 email, 22 notifications | done |
| | 74 calls, 75 meetings, 98 team messages | build 7 |
| | 21 SMS and calling | build 9 (stand-in carrier; calls are logged in 7) |
| 6 Booking | 23 to 29 | build 4 |
| 7 Social and chatbot | 30 channels, 32 inbox, 33 templates, 31/36 chatbot flows, 34 lead capture | build 5 (fake channel) |
| | 35 AI assistant | done (LLM adapter); 96/97 later |
| 8 Brand studio | 37 to 48 | later: canvas editor and publishing need real channels; brand kit and asset library only if time allows |
| 9 Marketing | 49 campaigns | done |
| | 50 drip, 82 cadences, 51 forms and landing pages, 53 reviews | build 6b |
| | 52 promotions and coupons | done (shop) |
| 10 Support | 54 tickets, 55 SLA, 56 KB | done |
| 11 Automation | 57 workflow, 58 assignment, 59 scheduled jobs | done |
| | 84 approval processes, 86 territories | build 3 |
| 12 Reports | 60, 61, 63 | done |
| | 93 signals and smart alerts | build 7 |
| 13 Platform | 64 custom fields/layouts, 65 search, 66 import/export, 67 audit, 71 privacy | done |
| | 68 API and webhooks | build 7 |
| | 69 integrations hub, 100 MCP, 94 sandbox, 73 backup | build 9 (stand-in connections, read-only MCP endpoint, sample data, snapshot backups) |
| | 72 native app | build 9: EAS build profiles ready; building and store release need your Apple and Google accounts |


## Status (2026-12-12)

Built, tested (DB, demo store, stand-in database, HTTP server, e2e with axe) and committed:

| Slice | Modules | Commit |
| --- | --- | --- |
| 1 | 8 tags and segments | 30c5218 |
| 2 | 9 duplicate review, merge with 7-day undo | 0df6750 |
| 3 | 84 approval processes and 87 discount policy (quotes only) | a3d9131 |
| 4 | 23-29 services, staff, slot engine, bookings, calendar day view, public booking page, waitlist offers | 00dbb89 |

| 5 | 30-36 inbox, templates, keyword chatbot with lead capture (stand-in channel) | 7f9b5f8 |
| 6 | 50/82 follow-up cadences, 51 public forms that make leads, 53 customer review requests | 7689047 |
| 7 | 74/75/98 call log, meetings with action items, team chat | 8663798 |
| 9 | 21 SMS, 69 integrations hub, 100 MCP endpoint, 94 sandbox sample data, 73 backups with restore, server scheduler for cadences/alerts/webhooks/backups, EAS profiles, Arabic review of the new pages | this commit |
| 8 | 68 API keys + webhooks (simulated delivery), 93 smart alerts, 86 territories (city/industry rules, applied on demand) | 9c7ce15 |

Also built earlier in this round: 10 loyalty, 37-48 brand studio (design studio), per-module access with desktop install (PWA).

All 100 modules are now built against stand-in providers and demo data, except where noted. What still needs YOU (accounts, devices, hosting), because it cannot be faked honestly: a real SMS carrier and real WhatsApp, email, payment and calendar accounts behind the hub; Apple and Google developer accounts to build and publish the mobile app (profiles are in eas.json); a hosted server for the scheduler, MCP endpoint and database backups. Limits of what IS built: nothing is sent to WhatsApp, SMS or email; webhook delivery and calls are simulated or logged; chat refreshes every 5 seconds (no push); a module switched off on every channel (web, mobile and desktop) is closed for data too, administrators included (a module off on one channel only stays open, because the person can reach it from another). The gate covers module views (administrator-only ones too), staff functions that let administrators through on their role, and the public pages and links of the module (storefront and customer login, booking page, help portal, forms, review and e-signature links, API key reads); the marketing unsubscribe link keeps working on purpose. Not covered: setup screens shared by all modules (roles, stages, teams, page layouts), which an administrator needs to switch things back on; the desktop version is a web-app install (PWA), not a packaged Electron/Tauri app; backups cover leads, contacts and accounts only; the MCP tools are read-only; the scheduler runs only in the Node server (in demo mode use the buttons). Arabic right-to-left was reviewed by screenshot on the inbox, follow-ups, calls, alerts and platform pages.
