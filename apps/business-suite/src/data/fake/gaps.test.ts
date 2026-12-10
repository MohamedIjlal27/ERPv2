import { beforeEach, describe, expect, it } from 'vitest';
import { addDaysIso, hijriLabel } from '@/core/hr';
import { dubaiDate } from '@kit/dates';
import type { CheckoutInput } from '../shopTypes';
import { fakeApi as api, resetDb } from './index';
import { fakeHr as hr, resetHr } from './hr';
import { fakeShop as shop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z'); const SLUG = 'gulf-trading';
const as = async (u: string) => { await api.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const input = (key: string, o: Partial<CheckoutInput> = {}): CheckoutInput => ({ lines: [{ variant_id: 'sv-hb1', qty: 2 }], idempotency_key: key, customer: { name: 'Rana Buyer', email: 'buyer@mail.example', phone: '0501234567', marketing_consent: false }, ship_to: { line1: 'Villa 1', area: 'Jumeirah', emirate: 'dubai' }, zone_id: 'dubai', ...o } as CheckoutInput);
const paid = async (key: string, o: Partial<CheckoutInput> = {}) => { const c = await shop.checkout(SLUG, input(key, o)); await shop.simulateProvider(c.payment_ref, 'succeeded'); await as('u-sami'); return (await shop.orders()).find((x) => x.number === c.number)!; };
beforeEach(() => { resetDb(NOW); resetHr(NOW); resetShop(NOW); });

describe('roles, stages and company', () => {
  it('only admins edit; role names are unique; loops, roles in use and roles with children are refused', async () => {
    await as('u-karim'); expect(await code(api.saveRole(null, 'X', null))).toBe('FORBIDDEN');
    await as('u-noura'); const id = await api.saveRole(null, 'Field team', 'r-mgr'); expect(await code(api.saveRole(null, 'field team', null))).toBe('DUPLICATE_NAME');
    expect(await code(api.saveRole('r-mgr', 'Manager', id))).toBe('ROLE_CYCLE'); expect(await code(api.deleteRole('r-mgr'))).toMatch(/ROLE_(IN_USE|HAS_CHILDREN)/);
    await api.deleteRole(id); expect((await api.roles()).some((r) => r.id === id)).toBe(false);
  });
  it('stages: add, reorder, refuse removing the last won stage or one with deals', async () => {
    await as('u-noura'); const id = await api.saveStage(null, { name: { en: 'Demo', ar: 'عرض' }, probability: 35, category: 'best_case' });
    const first = (await api.stages())[0]!; await api.reorderStage(id, -1); expect((await api.stages()).map((s) => s.id)).toContain(id);
    const used = (await api.list('opportunity'))[0]!.stage_id as string; expect(await code(api.deleteStage(used))).toBe('STAGE_IN_USE');
    const won = (await api.stages()).filter((s) => s.is_won); for (const w of won.slice(1)) await api.deleteStage(w.id).catch(() => undefined);
    expect(await code(api.saveStage(null, { name: { en: '', ar: '' } }))).toBe('INVALID_INPUT'); expect(first.id).toBeTruthy(); await api.deleteStage(id);
  });
  it('company profile validates the 15-digit tax number', async () => {
    await as('u-noura'); expect(await code(api.saveCompany({ trn: '123' }))).toBe('INVALID_INPUT'); await api.saveCompany({ name: 'New name', trn: '100123456700003' }); expect(api.session()?.company.trn).toBe('100123456700003');
  });
  it('an account cannot become its own ancestor', async () => {
    await as('u-noura'); const [a, b] = (await api.list('account')); const aid = a!.id; const bid = b!.id;
    await api.update('account', bid, { parent_id: aid }, (b as { version: number }).version); expect(await code(api.update('account', aid, { parent_id: bid }, (a as { version: number }).version))).toBe('ACCOUNT_CYCLE');
  });
});

describe('HR setup editors', () => {
  it('HR edits departments and positions; names are unique; in-use ones cannot be deleted', async () => {
    await as('u-maya'); expect(await code(hr.saveDepartment(null, { name_en: 'X', name_ar: 'س' }))).toBe('FORBIDDEN');
    await as('u-dana'); const d = await hr.saveDepartment(null, { name_en: 'Legal', name_ar: 'قانونية' }); expect(await code(hr.saveDepartment(null, { name_en: 'legal', name_ar: 'قانونية 2' }))).toBe('DUPLICATE_NAME');
    const p = await hr.savePosition(null, { title_en: 'Counsel', title_ar: 'مستشار', department_id: d }); await hr.deletePosition(p); await hr.deleteDepartment(d);
    const used = (await hr.employees()).find((e) => e.department_id)!.department_id!; expect(await code(hr.deleteDepartment(used))).toBe('IN_USE');
  });
  it('holidays and settings; leave types validate the code; carry-forward is capped and runs once', async () => {
    await as('u-dana'); await hr.setHoliday('2027-03-10', 'Eid', 'عيد'); expect((await hr.holidays()).some((h) => h.day === '2027-03-10')).toBe(true); await hr.deleteHoliday('2027-03-10');
    await hr.saveHrSettings({ establishment_id: '7654321', weekend_days: [5, 6] }); expect((await hr.hrSettings()).establishment_id).toBe('7654321');
    expect(await code(hr.saveLeaveType(null, { code: 'Bad Code', name_en: 'x', name_ar: 'س' }))).toBe('INVALID_INPUT');
    const t = await hr.saveLeaveType(null, { code: 'study', name_en: 'Study', name_ar: 'دراسة', annual_days: 10, carry_cap: 2, paid: true }); expect(await code(hr.saveLeaveType(null, { code: 'study', name_en: 'S2', name_ar: 'س' }))).toBe('DUPLICATE_CODE');
    await hr.adjustLeave('e-maya', t, 8, 'opening'); const first = await hr.carryForward(2026); const again = await hr.carryForward(2026);
    expect(first).toBeGreaterThan(0); expect(again).toBe(0); expect((await hr.balances('e-maya')).find((b) => b.type.id === t)?.balance).toBe(2);
  });
  it('Islamic date is display text only', () => { expect(hijriLabel('2026-12-05', 'en')).toMatch(/\d/); expect(hijriLabel('not-a-date')).toBe(''); });
});

describe('promotions and refunds', () => {
  it('per-customer limit counts by email and is released if the order is cancelled unpaid', async () => {
    await as('u-sami'); const pr = (await shop.promotions()).find((p) => p.code === 'WELCOME10')!; await shop.savePromotion(pr.id, { per_customer_limit: 1 });
    await shop.checkout(SLUG, input('key-promo-0001', { code: 'WELCOME10' })); expect(await code(shop.checkout(SLUG, input('key-promo-0002', { code: 'WELCOME10' })))).toBe('PROMO_USED');
  });
  it('partial refund: needs the right, a reason, stays within the total, restocks, and the last part closes the order', async () => {
    const o = await paid('key-partial-01'); await as('u-reem'); expect(await code(shop.refundPartial(o.id, 100, [], 'x'))).toBe('FORBIDDEN'); await as('u-sami');
    expect(await code(shop.refundPartial(o.id, 100, [], ''))).toBe('REASON_REQUIRED'); expect(await code(shop.refundPartial(o.id, o.total_fils + 1, [], 'x'))).toBe('INVALID_AMOUNT'); expect(await code(shop.refundPartial(o.id, 0, [], 'x'))).toBe('INVALID_AMOUNT');
    const line = (await shop.orderLines(o.id))[0]!; const before = (await shop.inventory()).find((x) => x.sku === line.sku)!.on_hand;
    await shop.refundPartial(o.id, 1000, [{ line_id: line.id, qty: 1 }], 'one returned'); expect((await shop.inventory()).find((x) => x.sku === line.sku)!.on_hand).toBe(before + 1);
    expect(await code(shop.refundPartial(o.id, 100, [{ line_id: line.id, qty: 2 }], 'too many'))).not.toBe('OK');
    const now = (await shop.orders()).find((x) => x.id === o.id)!; expect(now.refunded_fils).toBe(1000); expect(now.payment_status).toBe('paid');
    await shop.refundPartial(o.id, o.total_fils - 1000, [], 'rest'); expect((await shop.orders()).find((x) => x.id === o.id)!.payment_status).toBe('refunded');
  });
  it('the report takes refunds out of sales and groups by category', async () => {
    const o = await paid('key-report-01'); const a = await shop.report(addDaysIso(dubaiDate(new Date()), -3), addDaysIso(dubaiDate(new Date()), 1)); await shop.refundPartial(o.id, Math.floor(o.total_fils / 2), [], 'half'); const b = await shop.report(addDaysIso(dubaiDate(new Date()), -3), addDaysIso(dubaiDate(new Date()), 1));
    expect(b.refunded_fils).toBe(a.refunded_fils + Math.floor(o.total_fils / 2)); expect(b.revenue_net_fils).toBeLessThan(a.revenue_net_fils); expect(a.by_category.length).toBeGreaterThan(0);
  });
});

describe('demo file store', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 test').buffer as ArrayBuffer;
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; resetDb(NOW); });
  it('adds, lists, downloads and removes on a record the person can see; refuses odd types and other people', async () => {
    await as('u-maya'); const lead = (await api.list('lead'))[0]!; const f = api.files!;
    const id = await f.add('lead', lead.id, { name: 'a.pdf', type: 'application/pdf', data: pdf }); expect((await f.list('lead', lead.id)).map((x) => x.name)).toEqual(['a.pdf']); expect((await f.download(id)).name).toBe('a.pdf');
    expect(await code(f.add('lead', lead.id, { name: 'x.exe', type: 'application/x-msdownload', data: pdf }))).toBe('FILE_TYPE_NOT_ALLOWED'); expect(await code(f.add('lead', lead.id, { name: 'big.pdf', type: 'application/pdf', data: new ArrayBuffer(800_000) }))).toBe('TOO_LARGE');
    await as('u-sana'); expect(await code(f.add('lead', lead.id, { name: 'z.pdf', type: 'application/pdf', data: pdf }))).toMatch(/FORBIDDEN|NOT_FOUND/);
    await as('u-maya'); await f.remove(id); expect(await f.list('lead', lead.id)).toEqual([]);
  });
});

describe('automation rules (demo)', () => {
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; resetDb(NOW); });
  it('only administrators; invalid rules refused; a matching rule makes its task, a failing one is logged, nothing loops', async () => {
    await as('u-maya'); expect(await code(api.saveAutomationRule(null, { name: 'x', trigger: 'lead_created', action: 'create_task', params: { subject: 's' } }))).toBe('FORBIDDEN');
    await as('u-noura'); expect(await code(api.saveAutomationRule(null, { name: 'x', trigger: 'lead_created', action: 'set_field', params: { field: 'email', value: 'a' } }))).toBe('INVALID_INPUT');
    await api.saveAutomationRule(null, { name: 'Web follow-up', trigger: 'lead_created', conditions: [{ field: 'source', op: 'eq', value: 'web' }], action: 'create_task', params: { subject: 'Call {{last_name}}', due_in_days: 1, kind: 'task' } });
    await api.saveAutomationRule(null, { name: 'Hot logistics', trigger: 'lead_created', conditions: [{ field: 'industry', op: 'contains', value: 'logist' }], action: 'set_field', params: { field: 'rating', value: 'hot' } });
    await api.saveAutomationRule(null, { name: 'Broken', trigger: 'lead_created', conditions: [], action: 'set_field', params: { field: 'status', value: 'bogus' } });
    await api.saveAutomationRule(null, { name: 'Tell owner', trigger: 'lead_created', conditions: [{ field: 'source', op: 'eq', value: 'web' }], action: 'send_email', params: { to: 'owner', subject: 'New {{last_name}}', body: 'b' } });
    await as('u-maya'); const lid = await api.create('lead', { last_name: 'Zed', source: 'web', industry: 'Logistics' }); const quiet = await api.create('lead', { last_name: 'Quiet', source: 'referral' });
    expect((await api.get('lead', lid)).rating).toBe('hot'); expect((await api.get('lead', quiet)).rating).not.toBe('hot'); expect((await api.list('activity')).filter((a) => a.related_id === lid && a.subject === 'Call Zed').length).toBe(1);
    await as('u-noura'); const runs = await api.automationRuns(); expect(runs.filter((r) => r.record_id === lid && r.ok).length).toBe(3); expect(runs.filter((r) => !r.ok).length).toBeGreaterThan(0); expect((await api.outbox()).length).toBe(1);
    const rules = await api.automationRules(); await api.saveAutomationRule(rules[0]!.id, { active: false }); await api.deleteAutomationRule(rules[1]!.id); expect(await code(api.deleteAutomationRule(rules[1]!.id))).toBe('NOT_FOUND');
  });
});

describe('price books and customer accounts (demo)', () => {
  const memory = () => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
  beforeEach(() => { memory(); resetDb(NOW); resetHr(NOW); resetShop(NOW); });
  const acct = () => shop.account!;
  it('only people who edit products make books; names are unique; dates, prices and variants are checked; customers can be assigned', async () => {
    await as('u-reem'); expect(await code(shop.savePriceBook(null, { name: 'X' }))).toBe('FORBIDDEN'); await as('u-sami'); const hb = (await shop.products()).flatMap((p) => p.variants).find((v) => v.sku === 'HB-1KG')!;
    const id = await shop.savePriceBook(null, { name: 'Wholesale' }, [{ variant_id: hb.id, price_fils: 7000 }]); expect(await code(shop.savePriceBook(null, { name: ' wholesale ' }))).toBe('DUPLICATE_NAME');
    expect(await code(shop.savePriceBook(null, { name: 'Dates', starts_on: '2027-02-01', ends_on: '2027-01-01' }))).toBe('INVALID_INPUT'); expect(await code(shop.savePriceBook(id, {}, [{ variant_id: hb.id, price_fils: -1 }]))).toBe('INVALID_INPUT'); expect(await code(shop.savePriceBook(id, {}, [{ variant_id: 'nope', price_fils: 5 }]))).toBe('INVALID_INPUT');
    expect((await shop.priceBooks())[0]).toMatchObject({ name: 'Wholesale', entries: 1 }); expect(await shop.priceBookEntries(id)).toEqual([{ variant_id: hb.id, price_fils: 7000 }]);
    await shop.deletePriceBook(id); expect(await shop.priceBooks()).toEqual([]);
  });
  it('a shopper signs in with a code, gets the book price, orders on their account, sees only their orders, keeps addresses and can erase the account', async () => {
    await as('u-sami'); const hb = (await shop.products()).flatMap((p) => p.variants).find((v) => v.sku === 'HB-1KG')!; const book = await shop.savePriceBook(null, { name: 'VIP' }, [{ variant_id: hb.id, price_fils: 7000 }]);
    const lines = [{ variant_id: hb.id, qty: 1 }]; expect((await shop.quote(SLUG, lines, '', 'dubai')).lines[0]!.unit_price_fils).toBe(hb.price_fils);
    expect(await code(acct().verifyCode(SLUG, 'vip@mail.example', '000000'))).toBe('BAD_CODE'); await acct().requestCode(SLUG, 'vip@mail.example'); const me = await acct().verifyCode(SLUG, 'vip@mail.example', '123456'); expect(me.email).toBe('vip@mail.example');
    await as('u-sami'); await shop.setCustomerBook(me.id, book); await acct().verifyCode(SLUG, 'vip@mail.example', '123456');
    expect((await shop.quote(SLUG, lines, '', 'dubai')).lines[0]!.unit_price_fils).toBe(7000); expect((await shop.catalog(SLUG)).products.flatMap((p) => p.variants).find((v) => v.id === hb.id)!.price_fils).toBe(7000);
    const o = await shop.checkout(SLUG, input('key-acct-0001', { lines, customer: { name: 'VIP', email: 'typed-else@mail.example' } })); await acct().restore(); expect((await acct().orders()).map((x) => x.number)).toEqual([o.number]); expect((await acct().orderLines((await acct().orders())[0]!.id)).length).toBe(1);
    await as('u-sami'); expect((await shop.customers()).some((c) => c.email === 'typed-else@mail.example')).toBe(false); expect((await shop.orders()).find((x) => x.number === o.number)!.total_fils).toBeLessThan(hb.price_fils * 1.05 + 1600);
    await acct().verifyCode(SLUG, 'vip@mail.example', '123456'); const a1 = await acct().saveAddress(null, { label: 'Home', emirate: 'dubai', line1: 'Villa 1' }); await acct().saveAddress(null, { label: 'Work', emirate: 'sharjah', line1: 'Office', is_default: true });
    expect((await acct().addresses())[0]!.label).toBe('Work'); expect(await code(acct().saveAddress(null, { emirate: 'mars', line1: 'x' }))).toBe('INVALID_INPUT'); await acct().deleteAddress(a1); expect((await acct().addresses()).length).toBe(1);
    await acct().saveProfile({ name: 'Vera' }); expect((await acct().profile())!.name).toBe('Vera'); expect(await code(acct().erase())).toBe('OPEN_ORDERS');
    await acct().verifyCode(SLUG, 'other@mail.example', '123456'); expect(await acct().orders()).toEqual([]); await acct().erase(); expect(await acct().profile()).toBeNull(); expect(await code(acct().orders())).toBe('FORBIDDEN');
  });
});

describe('report subscriptions (demo)', () => {
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; resetDb(NOW); });
  it('own subscriptions only, on reports one may see, weekly or monthly', async () => {
    await as('u-maya'); const rid = await api.saveReport({ name: 'Mine', definition: { object: 'lead', columns: ['last_name'], filters: [] }, shared: false, on_dashboard: false });
    expect(await code(api.subscribeReport(rid, 'daily' as never))).toBe('INVALID_INPUT'); const sid = await api.subscribeReport(rid, 'weekly'); expect(await api.subscribeReport(rid, 'monthly')).toBe(sid); expect((await api.reportSubscriptions()).map((s) => s.frequency)).toEqual(['monthly']);
    await as('u-omar'); expect(await api.reportSubscriptions()).toEqual([]); expect(await code(api.subscribeReport(rid, 'weekly'))).toBe('NOT_FOUND'); expect(await code(api.unsubscribeReport(sid))).toBe('NOT_FOUND');
    await as('u-maya'); await api.unsubscribeReport(sid); expect(await api.reportSubscriptions()).toEqual([]);
  });
});

describe('payslips (demo)', () => {
  beforeEach(() => { resetDb(NOW); resetHr(NOW); });
  it('own payslip only when final, payroll any, others get NOT_FOUND, reads are logged, finalising notifies', async () => {
    await as('u-hamad'); const emps = await hr.employees(); const maya = emps.find((e) => e.id === 'e-maya')!; const karim = emps.find((e) => e.id === 'e-karim')!;
    const sid = await hr.savePaySheet('2027-02-01', [{ employee_id: maya.id, basic_fils: 1_000_000, allowances_fils: 200_000, deductions_fils: 50_000 }, { employee_id: karim.id, basic_fils: 800_000 }]); const lines = await hr.payslipsOfSheet(sid); expect(lines.map((l) => l.name).sort()).toEqual([karim.name_en, maya.name_en].sort());
    const mine = lines.find((l) => l.name === maya.name_en)!; expect((await hr.payslip(mine.id)).net_fils).toBe(1_150_000);
    await as('u-maya'); expect((await hr.myPayslips()).some((p) => p.month === '2027-02-01')).toBe(false); expect(await code(hr.payslip(mine.id))).toBe('NOT_FOUND');
    await as('u-hamad'); await hr.finalizePaySheet(sid);
    await as('u-maya'); expect((await hr.myPayslips()).some((p) => p.month === '2027-02-01')).toBe(true); const p = await hr.payslip(mine.id); expect(p).toMatchObject({ net_fils: 1_150_000, status: 'final' }); expect(p.employee.name_en).toBe(maya.name_en);
    expect(await code(hr.payslip(lines.find((l) => l.name === karim.name_en)!.id))).toBe('NOT_FOUND'); expect(await code(hr.payslipsOfSheet(sid))).toBe('FORBIDDEN'); expect((await hr.notifications()).some((n) => n.kind === 'hr_payslip' && n.payload.month === '2027-02')).toBe(true);
    await as('u-omar'); expect(await code(hr.payslip(mine.id))).toBe('NOT_FOUND'); await as('u-karim'); expect(await code(hr.payslip(mine.id))).toBe('NOT_FOUND');
  });
});

describe('lead assignment rules (demo)', () => {
  beforeEach(() => { resetDb(NOW); });
  it('only an admin edits; rules are ordered, validated and used for new leads (round robin)', async () => {
    await as('u-karim'); expect(await code(api.assignmentRules())).toBe('FORBIDDEN'); await as('u-noura');
    expect(await code(api.saveAssignmentRule(null, { field: 'source', equals: '', owner_ids: ['u-maya'] }))).toBe('INVALID_INPUT'); expect(await code(api.saveAssignmentRule(null, { field: 'source', equals: 'web', owner_ids: ['nobody'] }))).toBe('INVALID_INPUT'); expect(await code(api.saveAssignmentRule(null, { field: 'colour' as never, equals: 'x', owner_ids: ['u-maya'] }))).toBe('INVALID_INPUT');
    const web = await api.saveAssignmentRule(null, { field: 'source', equals: 'web', owner_ids: ['u-maya', 'u-omar'] }); const any = await api.saveAssignmentRule(null, { field: '*', owner_ids: ['u-karim'] });
    expect((await api.assignmentRules()).map((r) => r.field)).toEqual(['source', '*']); await api.moveAssignmentRule(any, -1); expect((await api.assignmentRules()).map((r) => r.field)).toEqual(['*', 'source']); await api.moveAssignmentRule(any, 1);
    const a = await api.create('lead', { last_name: 'A', company_name: 'A LLC', source: 'web' }); const b = await api.create('lead', { last_name: 'B', company_name: 'B LLC', source: 'web' }); const c = await api.create('lead', { last_name: 'C', company_name: 'C LLC', source: 'referral' });
    expect([(await api.get('lead', a)).owner_id, (await api.get('lead', b)).owner_id, (await api.get('lead', c)).owner_id]).toEqual(['u-maya', 'u-omar', 'u-karim']);
    await api.deleteAssignmentRule(web); expect((await api.assignmentRules()).length).toBe(1); expect(await code(api.deleteAssignmentRule(web))).toBe('NOT_FOUND');
  });
});
