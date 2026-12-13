import { addDays, dubaiDate, quarterOf } from '@kit/dates';
import type { AuditEntry } from '@/core/audit';
import type { CustomFieldDef } from '@/core/customFields';
import type { PermissionSet, Role } from '@/core/permissions';
import { DEFAULT_STAGES, expectedRevenue, type StageDef } from '@/core/pipeline';
import { quoteTotals } from '@/core/quote';
import type { Account, Activity, AssignmentRule, Company, Consent, Contact, EmailLog, ForecastQuota, Lead, Note, Opportunity, PriceList, Product, Quote, QuoteLine, StageHistory } from '@/core/records';
import type { SegmentRule } from '@/core/segments';
import type { ModuleFlags, ModuleKey, SavedReport, UserRow } from '../types';

export interface Db {
  layouts?: { id: string; object: string; role_id: string | null; fields: { key: string; hidden?: boolean; required?: boolean; heading_en?: string; heading_ar?: string }[]; version: number }[];
  tags?: { id: string; name: string; color: string }[]; recordTags?: { tag_id: string; object: string; record_id: string }[]; segments?: { id: string; name: string; object: string; kind: 'static' | 'dynamic'; rules: SegmentRule[]; members: string[]; version: number }[];
  mergeLog?: { id: string; object: 'contact' | 'account'; master_id: string; loser_id: string; master_before: Record<string, unknown>; loser: Record<string, unknown>; taken: string[]; moved: { t: string; id: string; f: string }[]; dropped: number; merged_by: string; merged_at: string; undone_at: string | null }[]; dismissed?: string[];
  approvalRules?: { id: string; name: string; min_discount_bp: number | null; min_total_fils: number | null; approver_kind: 'manager' | 'admin' | 'user'; approver_user_id: string | null; active: boolean }[]; approvals?: { id: string; rule_id: string | null; record_id: string; quote_version: number; requested_by: string; reason: string; status: 'pending' | 'approved' | 'rejected' | 'recalled'; decided_by: string | null; decided_at: string | null; decision_note: string; created_at: string }[];
  lo?: import('./loyalty').LoDb;
  gr?: import('./growth').GrDb;
  st?: import('./studio').StDb;
  bk?: import('./booking').BkDb;
  teams?: { id: string; name: string; sharing: boolean; memberIds: string[] }[];
  v: 4; seq: number; session: string | null; companyModules?: Partial<Record<ModuleKey, ModuleFlags>>; company: Company; users: UserRow[]; roles: Role[]; sets: PermissionSet[]; defs: CustomFieldDef[]; stages: StageDef[];
  leads: Lead[]; accounts: Account[]; contacts: Contact[]; opportunities: Opportunity[]; history: StageHistory[]; products: Product[]; priceLists: PriceList[];
  quotes: Quote[]; quoteLines: QuoteLine[]; activities: Activity[]; notes: Note[]; emails: EmailLog[]; consents: Consent[]; quotas: ForecastQuota[]; rules: AssignmentRule[];
  counters: Record<string, number>; quoteSeq: Record<string, number>; audit: AuditEntry[]; reports: SavedReport[];
  deletions: { id: string; subject_type: string; subject_id: string; status: string; requested_at: string }[]; aiCalls: { at: string; kind: string; ok: boolean }[];
}

const CO = 'co-gulf';
const base = (id: string, owner: string | null, at: string) => ({ id, company_id: CO, owner_id: owner, created_at: at, updated_at: at, custom: {} as Record<string, unknown>, version: 1 });

/** Invented demo data (no real people or companies). Phone numbers use the 0500000xxx pattern. */
export function seed(now = new Date()): Db {
  const today = dubaiDate(now);
  const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString();
  const roles: Role[] = [
    { id: 'r-ceo', name: 'CEO', parentId: null }, { id: 'r-mgr', name: 'Sales manager', parentId: 'r-ceo' },
    { id: 'r-mgr2', name: 'Key accounts manager', parentId: 'r-ceo' }, { id: 'r-rep', name: 'Sales rep', parentId: 'r-mgr' },
    { id: 'r-hr', name: 'HR manager', parentId: 'r-ceo' }, { id: 'r-shop', name: 'Shop team', parentId: 'r-ceo' },
  ];
  const money = ['lead', 'account', 'opportunity', 'quote'];
  const fieldsFor = (withTrn: boolean) => Object.fromEntries(
    [['lead', 'annual_revenue'], ['lead', 'rating'], ['lead', 'score'], ['account', 'annual_revenue'], ...(withTrn ? [['account', 'trn']] : []), ['opportunity', 'amount'], ['opportunity', 'expected_revenue'], ['quote', 'grand_total'], ['quote', 'discount_bp']]
      .map(([o, f]) => [`${o}.${f}`, { read: true, edit: true }]));
  const full = (objs: string[], extra: Partial<Record<string, boolean>> = {}) => Object.fromEntries(objs.map((o) => [o, { read: true, create: true, edit: true, ...extra }]));
  const sets: PermissionSet[] = [
    { id: 'ps-rep', name: 'Sales rep', grants: { ...full(['lead', 'account', 'contact', 'opportunity', 'quote']), product: { read: true }, activity: { read: true, create: true, edit: true, delete: true } }, fields: fieldsFor(false) },
    { id: 'ps-mgr', name: 'Sales manager', grants: { ...full(['lead', 'account', 'contact', 'opportunity', 'quote', 'product'], { delete: true }), activity: { read: true, create: true, edit: true, delete: true } }, fields: { ...fieldsFor(true), 'product.cost': { read: true, edit: true } } },
    { id: 'ps-hr', name: 'HR admin', grants: { employee: { read: true, create: true, edit: true, delete: true, view_all: true }, hr_private: { read: true, edit: true }, recruitment: { read: true, edit: true }, leave: { view_all: true } }, fields: {} },
    { id: 'ps-pay', name: 'Payroll', grants: { payroll: { read: true, edit: true }, hr_private: { read: true } }, fields: {} },
    { id: 'ps-shop', name: 'Shop manager', grants: { shop_catalog: { read: true, create: true, edit: true, delete: true }, shop_cost: { read: true, edit: true }, shop_inventory: { edit: true }, shop_order: { read: true, edit: true, refund: true }, shop_customer: { read: true, edit: true, delete: true }, shop_promo: { edit: true }, shop_report: { read: true }, shop_settings: { edit: true }, contact: { read: true }, lead: {}, account: {} }, fields: {} },
    { id: 'ps-shopstaff', name: 'Shop staff', grants: { shop_catalog: { read: true }, shop_inventory: { edit: true }, shop_order: { read: true, edit: true }, shop_customer: { read: true } }, fields: {} },
    { id: 'ps-support', name: 'Support agent', grants: { kb: { read: true }, ticket: { read: true, create: true, edit: true }, account: { read: true }, contact: { read: true } }, fields: {} },
    { id: 'ps-supportlead', name: 'Support lead', grants: { kb: { read: true, create: true, edit: true }, ticket: { read: true, create: true, edit: true, view_all: true }, account: { read: true }, contact: { read: true } }, fields: {} },
    { id: 'ps-buyer', name: 'Buyer', grants: { purchasing: { read: true, create: true, edit: true }, shop_catalog: { read: true } }, fields: {} },
    { id: 'ps-stores', name: 'Stores', grants: { purchasing: { read: true, receive: true }, shop_catalog: { read: true }, shop_inventory: { edit: true } }, fields: {} },
    { id: 'ps-purchmgr', name: 'Purchasing manager', grants: { purchasing: { read: true, create: true, edit: true, receive: true, pay: true }, shop_catalog: { read: true } }, fields: {} },
    { id: 'ps-accountant', name: 'Accountant', grants: { accounting: { read: true, post: true, admin: true }, invoice: { read: true, create: true, edit: true, issue: true, pay: true } }, fields: {} },
    { id: 'ps-frontdesk', name: 'Front desk', grants: { booking: { read: true, create: true, edit: true }, contact: { read: true, create: true } }, fields: {} },
    { id: 'ps-designer', name: 'Designer', grants: { studio: { read: true, create: true, edit: true } }, fields: {} },
    { id: 'ps-loyalty', name: 'Loyalty desk', grants: { loyalty: { read: true, create: true } }, fields: {} },
    { id: 'ps-outreach', name: 'Outreach', grants: { outreach: { read: true, create: true }, lead: { read: true }, contact: { read: true } }, fields: {} },
    { id: 'ps-automation', name: 'Automation desk', grants: { automation: { read: true, create: true }, lead: { read: true }, opportunity: { read: true } }, fields: {} },
    { id: 'ps-collab', name: 'Team collaboration', grants: { collab: { read: true, create: true }, lead: { read: true }, contact: { read: true } }, fields: {} },
    { id: 'ps-inbox', name: 'Inbox agent', grants: { inbox: { read: true, create: true }, contact: { read: true } }, fields: {} },
    { id: 'ps-esign', name: 'E-signature', grants: { esign: { read: true, create: true }, quote: { read: true } }, fields: {} },
    { id: 'ps-billing', name: 'Billing', grants: { invoice: { read: true, create: true, edit: true, issue: true, pay: true }, account: { read: true }, quote: { read: true } }, fields: {} },
    { id: 'ps-billview', name: 'Billing viewer', grants: { invoice: { read: true } }, fields: {} },
    { id: 'ps-acctview', name: 'Accounts viewer', grants: { accounting: { read: true } }, fields: {} },
    { id: 'ps-planner', name: 'Production planner', grants: { manufacturing: { read: true, create: true, edit: true }, shop_catalog: { read: true } }, fields: {} },
    { id: 'ps-floor', name: 'Production floor', grants: { manufacturing: { read: true, complete: true }, shop_catalog: { read: true } }, fields: {} },
    { id: 'ps-projmember', name: 'Project member', grants: { project: { read: true, log: true }, account: { read: true } }, fields: {} },
    { id: 'ps-projmgr', name: 'Project manager', grants: { project: { read: true, log: true, create: true, edit: true, view_all: true }, account: { read: true } }, fields: {} },
    { id: 'ps-marketer', name: 'Marketer', grants: { campaign: { read: true, create: true, edit: true }, contact: { read: true }, lead: { read: true } }, fields: {} },
    { id: 'ps-marketmgr', name: 'Marketing manager', grants: { campaign: { read: true, create: true, edit: true, send: true }, contact: { read: true }, lead: { read: true } }, fields: {} },
    { id: 'ps-ro', name: 'Read only', grants: Object.fromEntries([...money, 'contact', 'product', 'activity'].map((o) => [o, { read: true, view_all: o !== 'product' }])), fields: {} },
  ];
  const u = (id: string, name: string, role: string | null, admin: boolean, setIds: string[]): UserRow => ({ id, name, email: `${name.toLowerCase()}@demo.example`, role_id: role, is_admin: admin, active: true, set_ids: setIds });
  const users: UserRow[] = [
    u('u-noura', 'Noura', 'r-ceo', true, []), u('u-hamad', 'Hamad', 'r-ceo', false, ['ps-mgr', 'ps-pay', 'ps-accountant']), u('u-karim', 'Karim', 'r-mgr', false, ['ps-supportlead', 'ps-mgr', 'ps-buyer', 'ps-projmgr', 'ps-marketmgr', 'ps-esign']), u('u-layla', 'Layla', 'r-mgr2', false, ['ps-mgr']),
    u('u-maya', 'Maya', 'r-rep', false, ['ps-support', 'ps-rep', 'ps-projmember', 'ps-marketer', 'ps-designer', 'ps-loyalty', 'ps-inbox', 'ps-outreach', 'ps-collab', 'ps-automation']), u('u-omar', 'Omar', 'r-rep', false, ['ps-support', 'ps-rep', 'ps-projmember']), u('u-sana', 'Sana', 'r-rep', false, ['ps-ro']), u('u-dana', 'Dana', 'r-hr', false, ['ps-hr']),
    u('u-sami', 'Sami', 'r-shop', false, ['ps-shop', 'ps-purchmgr', 'ps-acctview', 'ps-planner', 'ps-billview']), u('u-reem', 'Reem', 'r-shop', false, ['ps-shopstaff', 'ps-stores', 'ps-floor']),
  ];
  const defs: CustomFieldDef[] = [
    { id: 'cf-1', object: 'account', key: 'tier', label: { en: 'Customer tier', ar: 'فئة العميل' }, type: 'picklist', required: false, options: ['gold', 'silver', 'bronze'], sensitive: false },
    { id: 'cf-2', object: 'lead', key: 'budget_aed', label: { en: 'Budget (AED)', ar: 'الميزانية (درهم)' }, type: 'currency', required: false, sensitive: true },
  ];
  const stages: StageDef[] = DEFAULT_STAGES.map((s, i) => ({ ...s, id: `st-${i + 1}` }));
  const created = day(-20);

  const L = (n: number, owner: string, p: Partial<Lead>): Lead => ({
    ...base(`ld-${n}`, owner, day(-n * 2)), first_name: '', last_name: '', company_name: '', title: '', email: '', phone: '', mobile: '', source: 'web', status: 'new', rating: null, industry: '', employees: null,
    annual_revenue: null, country: 'AE', city: 'Dubai', description: '', score: null, do_not_call: false, email_opt_out: false, converted_at: null, converted_account_id: null, converted_contact_id: null, converted_opportunity_id: null, ...p,
  });
  const leads: Lead[] = [
    L(1, 'u-maya', { first_name: 'Sara', last_name: 'Al Mansoori', company_name: 'Desert Rose Trading LLC', title: 'Procurement lead', email: 'sara@desertrose.example', mobile: '0500000101', source: 'referral', status: 'working', rating: 'hot', industry: 'Retail', employees: 120, annual_revenue: 18_000_000_00 }),
    L(2, 'u-maya', { first_name: 'Ahmed', last_name: 'Al Ali', company_name: 'Falcon Logistics LLC', title: 'Operations manager', email: 'ahmed@falcon.example', phone: '0500000102', source: 'web', status: 'new', industry: 'Logistics', employees: 60, annual_revenue: 7_500_000_00 }),
    L(3, 'u-omar', { first_name: 'Fatima', last_name: 'Hassan', company_name: 'Palm Dental Clinics', title: 'Owner', email: 'fatima@palmdental.example', mobile: '0500000103', source: 'event', status: 'working', rating: 'warm', industry: 'Healthcare', employees: 25, city: 'Abu Dhabi' }),
    L(4, 'u-omar', { first_name: 'Rashid', last_name: 'Khan', company_name: 'Khan Building Materials', email: 'rashid@gmail.example', phone: '', source: 'list', status: 'nurturing', rating: 'cold', industry: 'Construction', employees: 8 }),
    L(5, 'u-maya', { first_name: 'Layan', last_name: 'Saeed', company_name: 'Blue Wave Marine', title: 'Director', email: 'layan@bluewave.example', mobile: '0500000105', source: 'referral', status: 'qualified', rating: 'hot', industry: 'Marine', employees: 90, annual_revenue: 12_000_000_00, city: 'Sharjah' }),
    L(6, 'u-karim', { first_name: 'Yousef', last_name: 'Nasser', company_name: 'Oasis Foods FZ-LLC', title: 'CFO', email: 'yousef@oasisfoods.example', mobile: '0500000106', source: 'web', status: 'new', industry: 'Food', employees: 200, annual_revenue: 40_000_000_00 }),
    L(7, 'u-omar', { first_name: 'Mariam', last_name: 'Ibrahim', company_name: 'Sand Dune Tours', email: '', phone: '0500000107', source: 'web', status: 'unqualified', industry: 'Tourism', employees: 5 }),
    L(8, 'u-layla', { first_name: 'Tariq', last_name: 'Rahman', company_name: 'Gulf Steel Works', title: 'Buyer', email: 'tariq@gulfsteel.example', mobile: '0500000108', source: 'referral', status: 'working', rating: 'warm', industry: 'Manufacturing', employees: 340, annual_revenue: 90_000_000_00, city: 'Ajman' }),
  ];
  const A = (n: number, owner: string, name: string, p: Partial<Account> = {}): Account => ({ ...base(`ac-${n}`, owner, day(-40 + n)), name, parent_id: null, type: 'customer', industry: '', employees: null, annual_revenue: null, website: '', phone: '', billing_city: 'Dubai', billing_country: 'AE', trn: '', anonymised_at: null, ...p });
  const accounts: Account[] = [
    A(1, 'u-maya', 'Al Noor Hypermarkets', { industry: 'Retail', employees: 450, annual_revenue: 220_000_000_00, website: 'alnoor.example', trn: '100234567800003', custom: { tier: 'gold' } }),
    A(2, 'u-maya', 'Marina Bay Hotels', { industry: 'Hospitality', employees: 300, annual_revenue: 95_000_000_00, website: 'marinabay.example', trn: '100345678900003', custom: { tier: 'gold' } }),
    A(3, 'u-omar', 'Capital Clinics Group', { industry: 'Healthcare', employees: 150, annual_revenue: 30_000_000_00, billing_city: 'Abu Dhabi', website: 'capitalclinics.example', custom: { tier: 'silver' } }),
    A(4, 'u-omar', 'Zayed Construction', { industry: 'Construction', employees: 800, annual_revenue: 310_000_000_00, billing_city: 'Abu Dhabi', website: 'zayedbuild.example', custom: { tier: 'silver' } }),
    A(5, 'u-karim', 'Corniche Traders', { industry: 'Trading', employees: 40, annual_revenue: 6_000_000_00, billing_city: 'Sharjah', custom: { tier: 'bronze' } }),
    A(6, 'u-layla', 'Gulf Airways Catering', { industry: 'Aviation', employees: 900, annual_revenue: 480_000_000_00, website: 'gulfcatering.example', custom: { tier: 'gold' } }),
  ];
  const C = (n: number, owner: string, acc: string | null, f: string, l: string, title: string, p: Partial<Contact> = {}): Contact => ({ ...base(`ct-${n}`, owner, day(-30 + n)), account_id: acc, first_name: f, last_name: l, title, email: `${f.toLowerCase()}@${acc ? 'account' : 'mail'}${n}.example`, phone: '', mobile: `050000020${n}`, reports_to_id: null, do_not_call: false, email_opt_out: false, anonymised_at: null, ...p });
  const contacts: Contact[] = [
    C(1, 'u-maya', 'ac-1', 'Khalid', 'Al Suwaidi', 'Head of purchasing'), C(2, 'u-maya', 'ac-1', 'Noor', 'Haddad', 'Finance manager'), C(3, 'u-maya', 'ac-2', 'Hessa', 'Al Falasi', 'General manager'),
    C(4, 'u-omar', 'ac-3', 'Dr. Ali', 'Karimi', 'Medical director'), C(5, 'u-omar', 'ac-4', 'Majid', 'Al Dhaheri', 'Procurement'), C(6, 'u-karim', 'ac-5', 'Iman', 'Farouk', 'Owner'), C(7, 'u-layla', 'ac-6', 'Salem', 'Al Mazrouei', 'Supply chain director'),
  ];
  const stageOf = (name: string) => stages.find((s) => s.name.en === name)!;
  const O = (n: number, owner: string, acc: string, name: string, stage: string, amount: number, closeIn: number, p: Partial<Opportunity> = {}): Opportunity => {
    const st = stageOf(stage);
    return { ...base(`op-${n}`, owner, day(-30 + n)), account_id: acc, primary_contact_id: null, name, stage_id: st.id, amount, expected_revenue: expectedRevenue(amount, st.probability), close_date: addDays(today, closeIn), probability: st.probability, forecast_category: st.category, type: 'new', lead_source: 'referral', next_step: '', is_closed: st.is_closed, is_won: st.is_won, lost_reason: '', last_stage_change_at: day(-(n % 9) - 1), price_list_id: 'pl-1', synced_quote_id: null, ...p };
  };
  const opportunities: Opportunity[] = [
    O(1, 'u-maya', 'ac-1', 'Al Noor: store systems rollout', 'Negotiation', 480_000_00, 12, { primary_contact_id: 'ct-1' }),
    O(2, 'u-maya', 'ac-2', 'Marina Bay: annual supply', 'Proposal', 210_000_00, 25, { primary_contact_id: 'ct-3' }),
    O(3, 'u-omar', 'ac-3', 'Capital Clinics: equipment', 'Qualification', 95_000_00, 40, { primary_contact_id: 'ct-4' }),
    O(4, 'u-omar', 'ac-4', 'Zayed: site materials', 'Prospecting', 650_000_00, 60, { primary_contact_id: 'ct-5' }),
    O(5, 'u-karim', 'ac-5', 'Corniche: starter pack', 'Closed won', 38_000_00, -3, { primary_contact_id: 'ct-6' }),
    O(6, 'u-layla', 'ac-6', 'Gulf Catering: framework deal', 'Negotiation', 1_250_000_00, 18, { primary_contact_id: 'ct-7' }),
    O(7, 'u-maya', 'ac-1', 'Al Noor: renewal', 'Closed won', 120_000_00, -9, { primary_contact_id: 'ct-2' }),
    O(8, 'u-omar', 'ac-3', 'Capital Clinics: training', 'Closed lost', 22_000_00, -15, { lost_reason: 'Budget frozen' }),
    O(9, 'u-maya', 'ac-2', 'Marina Bay: lobby refit', 'Qualification', 340_000_00, 55, { last_stage_change_at: day(-26) }),
  ];
  const history: StageHistory[] = opportunities.map((o, i) => ({ id: `sh-${i + 1}`, company_id: CO, opportunity_id: o.id, from_stage_id: null, to_stage_id: stages[0]!.id, amount: o.amount, close_date: o.close_date, at: o.created_at, by: o.owner_id }));
  const P = (n: number, sku: string, en: string, ar: string, price: number, cost: number, family: string): Product => ({ ...base(`pr-${n}`, 'u-karim', created), company_id: CO, sku, name_en: en, name_ar: ar, family, unit_price: price, cost, active: true });
  const products: Product[] = [P(1, 'SYS-100', 'Store system, per site', 'نظام متجر، لكل موقع', 85_000_00, 52_000_00, 'Systems'), P(2, 'SUP-12', 'Annual support plan', 'خطة دعم سنوية', 12_000_00, 4_000_00, 'Services'), P(3, 'TRN-1', 'Staff training day', 'يوم تدريب للموظفين', 3_500_00, 1_200_00, 'Services'), P(4, 'HW-20', 'Handheld scanner', 'جهاز مسح يدوي', 1_450_00, 900_00, 'Hardware')];
  const mkQuote = (n: number, opp: Opportunity, status: Quote['status'], lines: { p: string; qty: number; price: number; disc: number }[], disc: number, ship: number): { q: Quote; l: QuoteLine[] } => {
    const t = quoteTotals({ lines: lines.map((x) => ({ qty: x.qty, unit_price: x.price, discount_bp: x.disc })), discount_bp: disc, shipping_fils: ship });
    return {
      q: { ...base(`qt-${n}`, opp.owner_id, day(-8 + n)), opportunity_id: opp.id, account_id: opp.account_id, contact_id: opp.primary_contact_id, number: `Q-${now.getUTCFullYear()}-${String(n).padStart(6, '0')}`, status, expires_on: addDays(today, 14), discount_bp: disc, shipping_fils: ship, subtotal: t.subtotal, discount_total: t.discount_total, net: t.net, vat: t.vat, grand_total: t.grand_total, notes: '', language: 'both' },
      l: lines.map((x, i) => ({ id: `ql-${n}-${i}`, company_id: CO, quote_id: `qt-${n}`, product_id: x.p, description: products.find((p) => p.id === x.p)?.name_en ?? '', qty: x.qty, unit_price: x.price, discount_bp: x.disc, line_net: t.line_nets[i]! })),
    };
  };
  const q1 = mkQuote(1, opportunities[0]!, 'sent', [{ p: 'pr-1', qty: 5, price: 85_000_00, disc: 500 }, { p: 'pr-2', qty: 5, price: 12_000_00, disc: 0 }, { p: 'pr-3', qty: 4, price: 3_500_00, disc: 0 }], 0, 2_500_00);
  const q2 = mkQuote(2, opportunities[1]!, 'draft', [{ p: 'pr-4', qty: 40, price: 1_450_00, disc: 0 }], 300, 0);
  const A_ = (n: number, owner: string, kind: Activity['kind'], subject: string, rt: Activity['related_type'], rid: string, due: number | null, done: boolean): Activity => ({ ...base(`av-${n}`, owner, day(-n)), kind, subject, due_date: due === null ? null : addDays(today, due), done_at: done ? day(-n) : null, related_type: rt, related_id: rid, description: '', idempotency_key: null });
  const activities: Activity[] = [
    A_(1, 'u-maya', 'call', 'Intro call with Sara', 'lead', 'ld-1', null, true), A_(2, 'u-maya', 'task', 'Send price list to Sara', 'lead', 'ld-1', 1, false), A_(3, 'u-maya', 'meeting', 'Site visit at Al Noor', 'opportunity', 'op-1', 3, false),
    A_(4, 'u-maya', 'call', 'Review draft contract', 'opportunity', 'op-1', -1, false), A_(5, 'u-omar', 'task', 'Follow up with Dr. Ali', 'opportunity', 'op-3', 2, false), A_(6, 'u-omar', 'call', 'Qualify Fatima', 'lead', 'ld-3', null, true),
    A_(7, 'u-layla', 'meeting', 'Framework terms with Salem', 'opportunity', 'op-6', 5, false), A_(8, 'u-maya', 'email', 'Sent proposal to Hessa', 'opportunity', 'op-2', null, true), A_(9, 'u-karim', 'task', 'Approve discount for Q-1', 'quote', 'qt-1', 0, false),
  ];
  const notes: Note[] = [
    { id: 'nt-1', company_id: CO, related_type: 'opportunity', related_id: 'op-1', body: 'They want phased go-live: three sites in January, two in March.', author_id: 'u-maya', created_at: day(-4), idempotency_key: null },
    { id: 'nt-2', company_id: CO, related_type: 'lead', related_id: 'ld-1', body: 'Referred by Khalid at Al Noor. Prefers WhatsApp.', author_id: 'u-maya', created_at: day(-6), idempotency_key: null },
  ];
  const emails: EmailLog[] = [{ id: 'em-1', company_id: CO, related_type: 'contact', related_id: 'ct-1', direction: 'in', from_addr: 'khalid@account1.example', to_addr: 'maya@demo.example', subject: 'Re: store systems proposal', body: 'Thanks Maya, we can start the pilot in January.', message_id: 'seed-1', at: day(-3), matched: true }];
  const consents: Consent[] = [{ id: 'cn-1', company_id: CO, subject_type: 'lead', subject_id: 'ld-1', purpose: 'marketing', granted: true, proof: 'Ticked the box on the website contact form', at: day(-9), withdrawn_at: null }];
  const quotas: ForecastQuota[] = [];
  for (const [uid, amount] of [['u-maya', 600_000_00], ['u-omar', 500_000_00], ['u-karim', 200_000_00], ['u-layla', 1_500_000_00]] as const) for (const period of [quarterOf(today), quarterOf(addDays(today, 92))]) quotas.push({ id: `qq-${uid}-${period}`, company_id: CO, user_id: uid, period, amount });
  const reports: SavedReport[] = [
    { id: 'rp-1', name: 'Pipeline by stage', shared: true, on_dashboard: true, owner_id: 'u-karim', definition: { object: 'opportunity', columns: [], filters: [{ field: 'is_closed', op: 'eq', value: false }], group_by: 'stage_id', aggregate: { fn: 'sum', field: 'amount' }, chart: 'bar' } },
    { id: 'rp-2', name: 'Leads by source', shared: true, on_dashboard: true, owner_id: 'u-karim', definition: { object: 'lead', columns: [], filters: [], group_by: 'source', aggregate: { fn: 'count' }, chart: 'bar' } },
    { id: 'rp-3', name: 'Won deals by month', shared: true, on_dashboard: true, owner_id: 'u-karim', definition: { object: 'opportunity', columns: [], filters: [{ field: 'is_won', op: 'eq', value: true }], group_by: 'close_date:month', aggregate: { fn: 'sum', field: 'amount' }, chart: 'line' } },
  ];
  return {
    v: 4, seq: 1000, session: null, company: { id: CO, name: 'Gulf Trading LLC (demo)', trn: '100000000000003', default_lang: 'en', settings: { ai_enabled: false, email_logging: true, commerce_crm_link: false } },
    users, roles, sets, defs, stages, leads, accounts, contacts, opportunities, history, products, priceLists: [{ id: 'pl-1', company_id: CO, name: 'Standard (AED)', is_default: true, active: true }],
    quotes: [q1.q, q2.q], quoteLines: [...q1.l, ...q2.l], activities, notes, emails, consents, quotas, rules: [], counters: {}, quoteSeq: { [String(now.getUTCFullYear())]: 2 }, audit: [], reports, deletions: [], aiCalls: [],
  };
}
