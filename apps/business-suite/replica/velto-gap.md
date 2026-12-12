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
| | 21 SMS and calling | later: needs a provider; fake SMS adapter in 7 |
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
| | 69 integrations hub, 100 MCP, 94 sandbox, 72 native app, 73 backup | later (accounts, devices, hosting) |


## Status (2026-12-12)

Built, tested (DB, demo store, stand-in database, HTTP server, e2e with axe) and committed:

| Slice | Modules | Commit |
| --- | --- | --- |
| 1 | 8 tags and segments | 30c5218 |
| 2 | 9 duplicate review, merge with 7-day undo | 0df6750 |
| 3 | 84 approval processes and 87 discount policy (quotes only) | a3d9131 |
| 4 | 23-29 services, staff, slot engine, bookings, calendar day view, public booking page, waitlist offers | 00dbb89 |

Not built, and why: 86 territories (the existing role hierarchy and teams already cover record visibility; a separate territory model was not added), 10 loyalty, 30-36 inbox, templates and chatbot (a fake channel would be a demo with no real traffic), 50/82/51/53 drip, forms, reviews, 74/75/98 calls, meetings, team messages, 68 API and webhooks, 93 signals, 37-48 brand studio, 69/100/94/72/73 and 21 SMS (need real providers, devices or hosting). Booking limits are listed in features.csv.
