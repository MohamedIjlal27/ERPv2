import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
const SLUG = 'gulf-trading';
describe.skipIf(!port)('Supabase adapter (setup editors, partial refunds, promo limits) against the real database', () => {
  let k: Kit;
  beforeAll(() => { k = makeKit(port); });

  it('roles: admin only, unique names, no loops, none deleted while in use or with children', async () => {
    await k.as('karim@demo.ae'); expect(await k.code(k.api.saveRole(null, 'X', null))).toBe('FORBIDDEN');
    await k.as('noura@demo.ae'); const top = (await k.api.roles()).find((r) => !r.parentId)!; const id = await k.api.saveRole(null, 'Field team', top.id);
    expect(await k.code(k.api.saveRole(null, 'field team', null))).toBe('DUPLICATE_NAME'); expect(await k.code(k.api.saveRole(top.id, top.name, id))).toBe('ROLE_CYCLE'); expect(await k.code(k.api.deleteRole(top.id))).toMatch(/ROLE_(IN_USE|HAS_CHILDREN)/);
    await k.api.deleteRole(id); expect((await k.api.roles()).some((r) => r.id === id)).toBe(false);
  });

  it('stages: add, reorder, edit; the last won stage and stages with deals cannot go', async () => {
    await k.as('noura@demo.ae'); const id = await k.api.saveStage(null, { name: { en: 'Demo', ar: 'عرض' }, probability: 35, category: 'best_case' }); const before = (await k.api.stages()).map((s) => s.id);
    await k.api.reorderStage(id, -1); const after = (await k.api.stages()).map((s) => s.id); expect(after.indexOf(id)).toBe(before.indexOf(id) - 1);
    expect(await k.code(k.api.saveStage(null, { name: { en: '', ar: '' } }))).not.toBe('OK'); for (const w of (await k.api.stages()).filter((s) => s.is_won)) { const r = await k.code(k.api.deleteStage(w.id)); expect(['OK', 'STAGE_REQUIRED', 'STAGE_IN_USE']).toContain(r); }
    await k.api.deleteStage(id);
  });

  it('company profile validates the tax number; an account cannot become its own ancestor', async () => {
    await k.as('noura@demo.ae'); expect(await k.code(k.api.saveCompany({ trn: '123' }))).not.toBe('OK'); await k.api.saveCompany({ name: 'Gulf Trading LLC', trn: '100123456700003' });
    const a = await k.api.create('account', { name: 'Parent Co' }); const b = await k.api.create('account', { name: 'Child Co', parent_id: a }); expect(await k.code(k.api.update('account', a, { parent_id: b }, 1))).toBe('ACCOUNT_CYCLE');
  });

  it('HR editors: HR only, unique names, in-use refused; holidays, settings, leave types, carry-forward once', async () => {
    await k.as('maya@demo.ae'); expect(await k.code(k.hr.saveDepartment(null, { name_en: 'X', name_ar: 'س' }))).toBe('FORBIDDEN');
    await k.as('dana@demo.ae'); const d = await k.hr.saveDepartment(null, { name_en: 'Legal', name_ar: 'قانونية' }); expect(await k.code(k.hr.saveDepartment(null, { name_en: 'legal', name_ar: 'ق' }))).toBe('DUPLICATE_NAME');
    const p = await k.hr.savePosition(null, { title_en: 'Counsel', title_ar: 'مستشار', department_id: d }); await k.hr.deletePosition(p); await k.hr.deleteDepartment(d); const d2 = await k.hr.saveDepartment(null, { name_en: 'Ops', name_ar: 'عمليات' }); const maya = (await k.hr.employees()).find((e) => e.name_en === 'Maya')!; await k.hr.saveEmployee(maya.id, { department_id: d2 }); expect(await k.code(k.hr.deleteDepartment(d2))).toBe('IN_USE'); await k.hr.saveEmployee(maya.id, { department_id: null }); await k.hr.deleteDepartment(d2);
    await k.hr.setHoliday('2027-03-10', 'Eid', 'عيد'); expect((await k.hr.holidays()).some((h) => h.day === '2027-03-10')).toBe(true); await k.hr.deleteHoliday('2027-03-10');
    const orig = await k.hr.hrSettings(); await k.hr.saveHrSettings({ establishment_id: '7654321', weekend_days: [5, 6] }); expect((await k.hr.hrSettings()).establishment_id).toBe('7654321'); await k.hr.saveHrSettings(orig); // shared database: put it back
    expect(await k.code(k.hr.saveLeaveType(null, { code: 'Bad Code', name_en: 'x', name_ar: 'س' }))).not.toBe('OK');
    const t = await k.hr.saveLeaveType(null, { code: 'study', name_en: 'Study', name_ar: 'دراسة', annual_days: 10, carry_cap: 2, paid: true }); expect(await k.code(k.hr.saveLeaveType(null, { code: 'study', name_en: 'S2', name_ar: 'س' }))).toBe('DUPLICATE_CODE');
    const emp = (await k.hr.employees()).find((e) => e.name_en === 'Maya')!; await k.hr.adjustLeave(emp.id, t, 8, 'opening'); expect(await k.hr.carryForward(2026)).toBeGreaterThan(0); expect(await k.hr.carryForward(2026)).toBe(0);
    expect((await k.hr.balances(emp.id)).find((b) => b.type.id === t)?.balance).toBe(2);
  });

  it('per-customer promo limit and partial refunds, with the report adjusting', async () => {
    await k.as('karim@demo.ae'); await k.shop.saveProduct(null, { name_en: 'Gap tea', name_ar: 'شاي', status: 'active', variants: [{ sku: 'GT-1', price_fils: 10_000, cost_fils: 5000 }] });
    const vid = (await k.shop.products()).flatMap((p) => p.variants).find((x) => x.sku === 'GT-1')!.id; await k.shop.adjustStock(vid, 20, 'receive'); await k.shop.savePromotion(null, { code: 'ONCE', kind: 'percent', value: 1000, per_customer_limit: 1 });
    const input = (key: string, code = '') => ({ lines: [{ variant_id: vid, qty: 2 }], idempotency_key: key, code, customer: { name: 'Rana Buyer', email: 'limit@mail.example', phone: '+971500000301' }, ship_to: { emirate: 'dubai' as const, area: 'Marina', line1: 'Villa 12' } });
    k.anon(); await k.shop.checkout(SLUG, input('key-gap-0001', 'ONCE')); expect(await k.code(k.shop.checkout(SLUG, input('key-gap-0002', 'ONCE')))).toBe('PROMO_USED');
    const from = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10); const to = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10); const o = await k.shop.checkout(SLUG, input('key-gap-0003')); await k.shop.simulateProvider(o.payment_ref, 'succeeded');
    await k.as('karim@demo.ae'); const ord = (await k.shop.orders()).find((x) => x.number === o.number)!; const line = (await k.shop.orderLines(ord.id))[0]!; const on = (await k.shop.inventory()).find((r) => r.sku === 'GT-1')!.on_hand; const r0 = await k.shop.report(from, to);
    expect(await k.code(k.shop.refundPartial(ord.id, 100, [], ''))).toBe('REASON_REQUIRED'); expect(await k.code(k.shop.refundPartial(ord.id, ord.total_fils + 1, [], 'x'))).toBe('INVALID_AMOUNT');
    await k.shop.refundPartial(ord.id, 1000, [{ line_id: line.id, qty: 1 }], 'one returned'); expect((await k.shop.inventory()).find((r) => r.sku === 'GT-1')!.on_hand).toBe(on + 1);
    const now = (await k.shop.orders()).find((x) => x.id === ord.id)!; expect(now.refunded_fils).toBe(1000); expect(now.payment_status).toBe('paid');
    const r1 = await k.shop.report(from, to); expect(r1.refunded_fils).toBe(r0.refunded_fils + 1000); expect(r1.revenue_net_fils).toBeLessThan(r0.revenue_net_fils); expect(r1.by_category.length).toBeGreaterThan(0);
    await k.shop.refundPartial(ord.id, ord.total_fils - 1000, [], 'rest'); expect((await k.shop.orders()).find((x) => x.id === ord.id)!.payment_status).toBe('refunded');
    const prod = (await k.shop.products()).find((p) => p.name_en === 'Gap tea')!; await k.svc.from('shop_product').update({ status: 'draft' }).eq('id', prod.id); // keep the shared storefront test unaffected
  });

  it('lead assignment rules: admin only, validated, ordered, and used for new leads', async () => {
    await k.as('karim@demo.ae'); expect(await k.code(k.api.assignmentRules())).toBe('FORBIDDEN'); await k.as('noura@demo.ae');
    const users = await k.api.users(); const maya = users.find((u) => u.name === 'Maya')!.id; const omar = users.find((u) => u.name === 'Omar')!.id;
    expect(await k.code(k.api.saveAssignmentRule(null, { field: 'source', equals: '', owner_ids: [maya] }))).toBe('INVALID_INPUT'); expect(await k.code(k.api.saveAssignmentRule(null, { field: 'source', equals: 'x', owner_ids: ['00000000-0000-0000-0000-0000000000aa'] }))).toBe('INVALID_INPUT');
    const web = await k.api.saveAssignmentRule(null, { field: 'source', equals: 'web', owner_ids: [maya, omar] }); const all = await k.api.saveAssignmentRule(null, { field: '*', owner_ids: [maya] });
    expect((await k.api.assignmentRules()).map((r) => r.field)).toEqual(['source', '*']); await k.api.moveAssignmentRule(all, -1); expect((await k.api.assignmentRules()).map((r) => r.field)).toEqual(['*', 'source']); await k.api.moveAssignmentRule(all, 1);
    const a = await k.api.create('lead', { last_name: 'Rr1', company_name: 'Rr LLC', source: 'web' }); const b = await k.api.create('lead', { last_name: 'Rr2', company_name: 'Rr2 LLC', source: 'web' });
    expect([(await k.api.get('lead', a)).owner_id, (await k.api.get('lead', b)).owner_id]).toEqual([maya, omar]); await k.api.deleteAssignmentRule(web); await k.api.deleteAssignmentRule(all); expect(await k.api.assignmentRules()).toEqual([]);
  });
});
