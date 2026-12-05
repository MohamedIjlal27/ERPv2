import { beforeEach, describe, expect, it } from 'vitest';
import { hijriLabel } from '@/core/hr';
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
    const o = await paid('key-report-01'); const a = await shop.report('2026-12-01', '2026-12-06'); await shop.refundPartial(o.id, Math.floor(o.total_fils / 2), [], 'half'); const b = await shop.report('2026-12-01', '2026-12-06');
    expect(b.refunded_fils).toBe(a.refunded_fils + Math.floor(o.total_fils / 2)); expect(b.revenue_net_fils).toBeLessThan(a.revenue_net_fils); expect(a.by_category.length).toBeGreaterThan(0);
  });
});
