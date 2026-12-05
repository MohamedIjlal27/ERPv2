# Sources (business-suite recon)

Date: 2026-12-04. Public pages only, read as text, one page per need, no crawling. Nothing was behind a login or a
paywall. Every row says what it gave. "Read" means I read it in this recon; "to review" means listed for a later pass
and not yet read.

## Shared / legal

| source | URL | gave | status |
|---|---|---|---|
| Salesforce legal index | https://www.salesforce.com/company/legal/ | where the agreements live | read |
| Salesforce master subscription terms (older public copy, quoted in a regulatory filing) | https://www.sec.gov/Archives/edgar/data/1428669/000119312508062588/dex1028.htm | competitor and benchmarking limits | read (excerpt); **the current agreement must be re-checked** |
| Salesforce partner program agreement | https://partners.salesforce.com/s/PY20_Salesforce_Partner_Agreement_2019-06-01.pdf | "no access to build a competitive product" clause | read (excerpt) |
| Odoo licences | https://www.odoo.com/documentation/20.0/legal/licenses.html | Community edition LGPLv3; Enterprise under its own licence | read (excerpt) |
| Odoo Enterprise subscription agreement | https://www.odoo.com/documentation/20.0/legal/terms/enterprise.html | licence appendix | read (excerpt) |
| UAE PDPL (Federal Decree-Law 45/2021) | https://uaelegislation.gov.ae/en/legislations/1972/download | consent proof, withdrawal, marketing | read (excerpt) |
| UAE government data-protection page | https://u.ae/en/about-the-uae/digital-uae/data/data-protection-laws | official pointer to the law | read (excerpt) |

## Module 1: CRM (reference: Salesforce Sales Cloud)

| source | URL | gave | status |
|---|---|---|---|
| Sales Cloud product page | https://www.salesforce.com/sales/cloud/ | module list: account and opportunity management, forecasting, reports | read (excerpt) |
| Sales Cloud guide | https://www.salesforce.com/sales/cloud/guide/ | positioning and feature areas | read (excerpt) |
| Sales pricing | https://www.salesforce.com/sales/pricing/ | editions, what is gated | read (excerpt) |
| Small-business pricing | https://www.salesforce.com/small-business/pricing-v2/ | entry edition price point | read (excerpt) |
| Object reference: Lead | https://developer.salesforce.com/docs/platform/object-reference/references/standard-objects/object-lead.html | full field list (data model) | read |
| Object reference: Account | .../object-account.html | field list, person accounts | read |
| Object reference: Opportunity | .../object-opportunity.html | stage, forecast category, probability | read |
| Object reference: Quote | .../object-quote.html | quote, pricing, tax fields | read |
| Object reference: Contact, Task, Event, Product2, Pricebook2, OpportunityLineItem, QuoteLineItem, Campaign | same folder | remaining data model | to review (design from the four above plus common sense) |
| Sales Cloud help articles (lead conversion, forecasting, reports, permission sets) | https://help.salesforce.com/ | behaviour and settings | to review before the CRM build |
| Public demo / walkthrough videos | Salesforce YouTube and salesforce.com/plus | real flows, click by click | to review (not watched in this recon) |

## Module 2: Commerce (reference: Salesforce Commerce Cloud, B2C)

Product naming note: the vendor's own help says Commerce Cloud is being renamed "Agentforce Commerce". Both names appear.

| source | URL | gave | status |
|---|---|---|---|
| B2C Commerce getting started (Business Manager tasks) | https://help.salesforce.com/s/articleView?id=cc.b2c_getting_started.htm | back-office task list | read (excerpt) |
| Inventory management | https://help.salesforce.com/s/articleView?id=cc.b2c_inventory_management.htm | inventory lists, records, store inventory | read (excerpt) |
| Product promotions | https://help.salesforce.com/s/articleView?id=cc.b2c_product_promotions.htm | promotion model | read (excerpt) |
| Promotion priority rules | https://help.salesforce.com/s/articleView?id=cc.b2c_promotion_priority_rules.htm | order in which discounts apply | read (excerpt) |
| Recommendations | https://help.salesforce.com/s/articleView?id=cc.b2c_recommendations.htm | explicit related products | read (excerpt) |
| Shopper Products API | https://developer.salesforce.com/docs/commerce/commerce-api/references/shopper-products | product, variation, price, inventory shape | read (excerpt) |
| Shopper Baskets / Orders APIs | .../shopper-baskets, .../shopper-orders | basket to order flow, payment instruments | read (excerpt) |
| Orders (admin) API | .../references/orders | order and payment status updates | read (excerpt) |
| Shopper Search, Delivery Estimates | .../shopper-search, .../shopper-delivery-estimates | search and shipping estimate | read (excerpt) |
| Product catalog and Business Manager videos | https://www.youtube.com/watch?v=-Adk-2qBWTI | catalog management walkthrough | to review (not watched) |

## Module 3: HR (reference: Odoo HR, cross-check: SAP SuccessFactors)

| source | URL | gave | status |
|---|---|---|---|
| Odoo HR docs index | https://www.odoo.com/documentation/20.0/applications/hr.html | app and menu structure | read (excerpt) |
| Odoo Employees | .../applications/hr/employees.html and .../employees/new_employee.html | employee form tabs, approvers, schedules | read (excerpt) |
| Odoo Time Off | .../applications/hr/time_off.html and .../time_off/time_off_types.html | types, requests, balances, approvals, calendar | read (excerpt) |
| Odoo Recruitment | .../applications/hr/recruitment.html | stages, statuses, templates, job positions | read (full page) |
| Odoo Attendances | .../applications/hr/attendances.html | check in/out, kiosk, validation, overtime, access rights | read (full page) |
| Odoo Expenses | .../applications/finance/expenses.html | claim lifecycle, categories, reimbursement | read (outline) |
| Odoo Payroll | .../applications/hr/payroll.html and odoo.com/app/payroll-features | pay runs, salary rules, work entries | read (excerpt) |
| SuccessFactors Employee Central (implementation guide) | https://help.sap.com/doc/cc751d98800d414ca72fc4695a9bf3e7/2611/en-US/SF_EC_Master_Impl.pdf | employment types, multiple employments (cross-check) | read (excerpt) |
| SuccessFactors Employee Central Payroll | https://help.sap.com/docs/successfactors-employee-central-payroll | payroll scope, country specifics (cross-check) | read (excerpt) |
| UAE WPS / SIF explainers | https://www.majabooks.com/help/payroll-wps-employer-details, https://mindcat.ai/tools/wps-file-checker | file shape: employer line + one line per employee; 13-digit establishment ID; 9-digit routing code | read (excerpt, **secondary sources**: the MOHRE specification itself must be checked) |
| UAE gratuity explainers | https://yalhamed.com/gratuity-calculation-under-the-new-uae-labour-law/ | 21 days per year for years 1-5, 30 after, on basic pay (Decree-Law 33/2021, Art. 51) | read (excerpt, **secondary sources**) |

## Terms: what limits using these vendors to build a competing product

| vendor | finding | what we do |
|---|---|---|
| Salesforce | Published subscription and partner agreements bar competitors from accessing the service and bar access "for benchmarking or competitive purposes" and "to build a competitive product". The copies I read are older excerpts; the current terms must be re-read. | **Public pages and public API docs only. No trial org, no developer org, no Trailhead playground, no partner account.** If you ever want live exploration, use only an account you hold lawfully and check the current terms first. |
| Odoo | Community edition code is LGPLv3; Enterprise edition has its own licence. Its user documentation is public. | **Docs read for features only. No source code read or reused, no Enterprise module studied.** No text, screenshots or icons copied; wording is ours. |
| SAP | Public help portal pages only; product terms not reviewed beyond that. | Cross-check only; nothing copied. |

This is not legal advice. A lawyer should confirm before launch that a clean-room rebuild from public documentation is fine in the markets you sell to.
