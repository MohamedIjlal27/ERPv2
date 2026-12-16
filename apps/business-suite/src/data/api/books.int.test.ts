import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';
import { bookingScenario } from '../booking.scenario';
import { loyaltyScenario } from '../loyalty.scenario';
import { inboxScenario } from '../inbox.scenario';
import { outreachScenario } from '../outreach.scenario';
import { collabScenario } from '../collab.scenario';
import { automationScenario } from '../automation.scenario';
import { platformScenario } from '../platform.scenario';
import { accessScenario } from '../access.scenario';
import { studioScenario } from '../studio.scenario';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port)('SQL adapter (purchasing and accounting) against the real database', () => {
  let k: Kit; const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);   // the database books by the Dubai date
  beforeAll(async () => { k = makeKit(port); await k.as('karim@demo.ae'); await k.shop.saveProduct(null, { name_en: 'Books beans', status: 'draft', variants: [{ sku: 'BK-1', price_fils: 9000 }] }); });

  it('purchasing: buyer orders, stores receive, manager pays; each right separate; stock goes up; the ledger posts itself', async () => {
    await k.as('maya@demo.ae'); expect((await k.purchasing.me()).canCreate).toBe(true); const sid = await k.purchasing.saveSupplier(null, { name: 'Books Supplier LLC', trn: '100123456700003', payment_days: 30 });
    expect(await k.code(k.purchasing.saveSupplier(null, { name: ' books supplier llc ' }))).toBe('DUPLICATE_NAME'); const v = (await k.purchasing.variants()).find((x) => x.sku === 'BK-1')!;
    const id = await k.purchasing.saveOrder(null, { supplier_id: sid, lines: [{ variant_id: v.id, qty: 10, unit_cost_fils: 5000 }] }); let o = (await k.purchasing.orders()).find((x) => x.id === id)!; expect([o.subtotal_fils, o.vat_fils, o.total_fils]).toEqual([50000, 2500, 52500]);
    await k.purchasing.setStatus(id, 'sent', o.version); const line = (await k.purchasing.lines(id))[0]!; expect(await k.code(k.purchasing.receive(id, [{ line_id: line.id, qty: 4 }]))).toBe('FORBIDDEN');
    await k.as('omar@demo.ae'); expect(await k.code(k.purchasing.saveSupplier(null, { name: 'Nope' }))).toBe('FORBIDDEN'); expect(await k.code(k.purchasing.receive(id, [{ line_id: line.id, qty: 11 }]))).toBe('INVALID_INPUT'); await k.purchasing.receive(id, [{ line_id: line.id, qty: 4 }]); await k.purchasing.receive(id, [{ line_id: line.id, qty: 6 }]);
    expect(await k.code(k.purchasing.pay(id, 100, 'bank', ''))).toBe('FORBIDDEN'); await k.as('karim@demo.ae'); expect(await k.code(k.purchasing.pay(id, 99_999, 'bank', ''))).toBe('INVALID_AMOUNT'); await k.purchasing.pay(id, 20000, 'bank', 'TRX');
    o = (await k.purchasing.orders()).find((x) => x.id === id)!; expect([o.status, o.received_value_fils, o.paid_fils]).toEqual(['received', 52500, 20000]); expect((await k.shop.inventory()).find((i) => i.sku === 'BK-1')!.on_hand).toBe(10); expect((await k.purchasing.payments(id)).length).toBe(1);
    const bs = await k.accounting.balanceSheet(today()); expect(bs.balanced).toBe(true); expect(bs.liabilities.find((x) => x.code === '2000')!.amount_fils).toBe(32500); const vat = await k.accounting.vatSummary(today(), today()); expect(vat.input_vat_fils).toBe(2500);
    const es = await k.accounting.entries(); expect(es.filter((e) => e.source === 'receipt').length).toBeGreaterThanOrEqual(2); expect(es.some((e) => e.source === 'supplier_payment')).toBe(true);
    await k.as('sana@demo.ae'); expect(await k.purchasing.orders().catch(() => 'x')).toEqual([]); await k.as('bea@other.ae'); expect(await k.purchasing.suppliers()).toEqual([]);
  });

  it('accounting: manual journal checked, reversed once, period locked, chart edited, reports consistent, viewers read only', async () => {
    await k.as('karim@demo.ae'); const accts = await k.accounting.accounts(); const bank = accts.find((a) => a.system_key === 'bank')!; const eq = accts.find((a) => a.system_key === 'equity')!;
    expect(await k.code(k.accounting.postJournal(today(), 'bad', [{ account_id: bank.id, debit_fils: 100 }, { account_id: eq.id, credit_fils: 90 }]))).toBe('UNBALANCED'); expect(await k.code(k.accounting.postJournal(today(), 'one', [{ account_id: bank.id, debit_fils: 100 }]))).toBe('INVALID_INPUT');
    const je = await k.accounting.postJournal(today(), 'Opening capital', [{ account_id: bank.id, debit_fils: 10_000_000 }, { account_id: eq.id, credit_fils: 10_000_000 }]); expect((await k.accounting.entryLines(je)).length).toBe(2);
    const rev = await k.accounting.reverse(je); expect(await k.code(k.accounting.reverse(je))).toBe('ALREADY_REVERSED'); expect(await k.code(k.accounting.reverse(rev))).toBe('INVALID_STATE');
    const t = await k.accounting.trialBalance(today()); expect(t.reduce((s, r) => s + Number(r.debit_fils), 0)).toBe(t.reduce((s, r) => s + Number(r.credit_fils), 0));
    const pl = await k.accounting.profitAndLoss(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), today()); expect(pl.profit_fils).toBe(pl.income_fils - pl.expenses_fils); const gl = await k.accounting.ledger(bank.id, today(), today()); expect(gl.lines.length).toBeGreaterThan(1);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); await k.accounting.lock(yesterday); expect(await k.accounting.lockedUntil()).toBe(yesterday); expect(await k.code(k.accounting.postJournal(new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), 'old', [{ account_id: bank.id, debit_fils: 1 }, { account_id: eq.id, credit_fils: 1 }]))).toBe('PERIOD_LOCKED'); await k.accounting.lock(null);
    const id = await k.accounting.saveAccount(null, { code: '6250', name_en: 'Rent', type: 'expense' }); expect(await k.code(k.accounting.saveAccount(null, { code: '6250', name_en: 'Dup', type: 'expense' }))).toBe('DUPLICATE_CODE'); expect(await k.code(k.accounting.saveAccount(bank.id, { active: false }))).toBe('SYSTEM_ACCOUNT');
    await k.accounting.postJournal(today(), 'Rent', [{ account_id: id, debit_fils: 100 }, { account_id: bank.id, credit_fils: 100 }]); expect(await k.code(k.accounting.saveAccount(id, { type: 'asset' }))).toBe('ACCOUNT_IN_USE');
    await k.as('omar@demo.ae'); expect((await k.accounting.entries()).length).toBeGreaterThan(0); expect(await k.code(k.accounting.postJournal(today(), 'x', [{ account_id: bank.id, debit_fils: 1 }, { account_id: eq.id, credit_fils: 1 }]))).toBe('FORBIDDEN'); expect(await k.code(k.accounting.lock(null))).toBe('FORBIDDEN');
    await k.as('sana@demo.ae'); expect(await k.accounting.entries().catch(() => [])).toEqual([]); expect(await k.code(k.accounting.trialBalance(today()))).toBe('FORBIDDEN'); await k.as('bea@other.ae'); expect(await k.accounting.entries()).toEqual([]);
  });
});

describe.skipIf(!port)('SQL adapter (manufacturing) against the real database', () => {
  let k: Kit;
  beforeAll(async () => { k = makeKit(port); await k.as('karim@demo.ae'); for (const [n, s] of [['Mf box', 'IM-BOX'], ['Mf bean', 'IM-BEAN'], ['Mf tin', 'IM-TIN']] as const) await k.shop.saveProduct(null, { name_en: n, status: 'draft', variants: [{ sku: s, price_fils: 1000, cost_fils: s === 'IM-BOX' ? null : 100 }] }); });
  it('planner makes a recipe and an order, the floor confirms it; stock and cost follow; rights are separate', async () => {
    await k.as('karim@demo.ae'); const vs = await k.manufacturing.variants(); const id = (sku: string) => vs.find((v) => v.sku === sku)!.id; await k.shop.adjustStock(id('IM-BEAN'), 100, 'receive'); await k.shop.adjustStock(id('IM-TIN'), 100, 'receive');
    expect(await k.code(k.manufacturing.saveBom(null, { variant_id: id('IM-BOX'), lines: [{ variant_id: id('IM-BOX'), qty: 1 }] }))).toBe('INVALID_INPUT'); const bom = await k.manufacturing.saveBom(null, { variant_id: id('IM-BOX'), yield_qty: 2, lines: [{ variant_id: id('IM-BEAN'), qty: 3 }, { variant_id: id('IM-TIN'), qty: 1 }] });
    expect(await k.code(k.manufacturing.saveBom(null, { variant_id: id('IM-BOX'), lines: [{ variant_id: id('IM-BEAN'), qty: 1 }] }))).toBe('DUPLICATE_BOM'); const mo = await k.manufacturing.saveOrder(null, { bom_id: bom, runs: 5 }); let o = (await k.manufacturing.orders()).find((x) => x.id === mo)!; await k.manufacturing.setStatus(mo, 'released', o.version);
    expect(await k.code(k.manufacturing.complete(mo))).toBe('FORBIDDEN'); await k.as('omar@demo.ae'); expect(await k.code(k.manufacturing.saveBom(null, {}))).toBe('FORBIDDEN'); await k.manufacturing.complete(mo); expect(await k.code(k.manufacturing.complete(mo))).toBe('INVALID_STATE');
    await k.as('karim@demo.ae'); o = (await k.manufacturing.orders()).find((x) => x.id === mo)!; expect([o.status, o.produced_qty, o.cost_fils]).toEqual(['done', 10, 5 * (3 * 100 + 100)]); const inv = await k.shop.inventory(); expect(inv.find((i) => i.sku === 'IM-BOX')!.on_hand).toBe(10); expect(inv.find((i) => i.sku === 'IM-BEAN')!.on_hand).toBe(85);
    const big = await k.manufacturing.saveOrder(null, { bom_id: bom, runs: 5000 }); const ob = (await k.manufacturing.orders()).find((x) => x.id === big)!; await k.manufacturing.setStatus(big, 'released', ob.version); await k.as('omar@demo.ae'); expect(await k.code(k.manufacturing.complete(big))).toBe('SHORT_OF_STOCK');
    await k.as('sana@demo.ae'); expect(await k.manufacturing.boms().catch(() => [])).toEqual([]); await k.as('bea@other.ae'); expect(await k.manufacturing.orders()).toEqual([]);
  });
});

describe.skipIf(!port)('SQL adapter (projects) against the real database', () => {
  let k: Kit; const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);   // the database books by the Dubai date
  beforeAll(() => { k = makeKit(port); });
  it('manager runs a project, members log only their own time, the rate stays hidden, closed projects take no time', async () => {
    await k.as('karim@demo.ae'); const users = await k.api.users(); const maya = users.find((u) => u.name === 'Maya')!.id; expect(await k.code(k.projects.saveProject(null, { name: ' ' }))).toBe('INVALID_INPUT');
    const pid = await k.projects.saveProject(null, { name: 'Int rollout', status: 'active', budget_minutes: 600, hourly_rate_fils: 15000 }); const t1 = await k.projects.saveTask(null, { project_id: pid, title: 'Install tills', assignee_id: maya }); const t2 = await k.projects.saveTask(null, { project_id: pid, title: 'Train staff' });
    await k.as('maya@demo.ae'); expect(await k.code(k.projects.saveProject(null, { name: 'Nope' }))).toBe('FORBIDDEN'); expect((await k.projects.projects()).find((p) => p.id === pid)!.hourly_rate_fils).toBeNull(); await k.projects.setTaskStatus(t1, 'doing'); expect(await k.code(k.projects.setTaskStatus(t2, 'done'))).toBe('FORBIDDEN');
    await k.projects.logTime(pid, t1, today(), 120, 'tills', true); await k.projects.logTime(pid, null, today(), 60, 'meeting', false); expect(await k.code(k.projects.logTime(pid, null, today(), 0, '', true))).toBe('INVALID_INPUT'); expect((await k.projects.summary(pid)).billable_fils).toBeNull();
    await k.as('karim@demo.ae'); const s = await k.projects.summary(pid); expect([s.minutes, s.billable_minutes, s.billable_fils]).toEqual([180, 120, 30000]); expect((await k.projects.time(pid)).length).toBe(2);
    await k.projects.saveProject(pid, { status: 'done' }); await k.as('maya@demo.ae'); expect(await k.code(k.projects.logTime(pid, null, today(), 30, '', true))).toBe('PROJECT_CLOSED'); await k.as('sana@demo.ae'); expect(await k.projects.projects().catch(() => [])).toEqual([]); await k.as('bea@other.ae'); expect(await k.projects.projects()).toEqual([]);
  });
});

describe.skipIf(!port)('SQL adapter (marketing) against the real database', () => {
  let k: Kit;
  beforeAll(() => { k = makeKit(port); });
  it('consent decides who is emailed, rights are separate, unsubscribe works without signing in', async () => {
    await k.as('karim@demo.ae'); const lead = await k.api.create('lead', { last_name: 'Mkt', company_name: 'Mkt Co', email: 'mkt.lead@example.test' }); await k.api.setConsent('lead', lead, 'marketing', true, 'web form');
    const nolead = await k.api.create('lead', { last_name: 'NoConsent', company_name: 'No Co', email: 'noconsent@example.test' }); void nolead;
    await k.as('maya@demo.ae'); const c = await k.marketing.saveCampaign(null, { name: 'Int campaign', subject: 'Hello', body: 'Offer', audience: 'leads' }); expect(await k.code(k.marketing.saveCampaign(null, { name: ' ' }))).toBe('INVALID_INPUT'); const a = await k.marketing.audience(c); expect(a.eligible).toBeGreaterThanOrEqual(1); expect(await k.code(k.marketing.launch(c))).toBe('FORBIDDEN');
    await k.as('karim@demo.ae'); const n = await k.marketing.launch(c); expect(n).toBe(a.eligible); expect(await k.code(k.marketing.launch(c))).toBe('INVALID_STATE'); expect(await k.code(k.marketing.saveCampaign(c, { name: 'x' }))).toBe('LOCKED');
    const sent = await k.svc.from('email_event').select('*').eq('kind', 'campaign'); const row = (sent.data as { to_email: string; payload: { token: string; campaign_id: string } }[]).find((r) => r.to_email === 'mkt.lead@example.test' && r.payload.campaign_id === c)!; expect(row).toBeTruthy();
    k.anon(); await k.marketing.unsubscribe(row.payload.token); await k.marketing.unsubscribe(row.payload.token); expect(await k.code(k.marketing.unsubscribe('nope'))).toBe('NOT_FOUND');
    await k.as('karim@demo.ae'); expect((await k.marketing.campaigns()).find((x) => x.id === c)!.unsubscribed).toBe(1); expect((await k.api.consents('lead', lead)).some((x) => x.purpose === 'marketing' && x.granted && !x.withdrawn_at)).toBe(false);
    const c2 = await k.marketing.saveCampaign(null, { name: 'Second', subject: 's', body: 'b', audience: 'leads' }); expect((await k.marketing.audience(c2)).eligible).toBe(a.eligible - 1); await k.marketing.cancel(c2);
    await k.as('sana@demo.ae'); expect(await k.marketing.campaigns().catch(() => [])).toEqual([]); await k.as('bea@other.ae'); expect(await k.marketing.campaigns()).toEqual([]);
  });
});

describe.skipIf(!port)('SQL adapter (help portal) against the real database', () => {
  let k: Kit;
  beforeAll(() => { k = makeKit(port); });
  it('an administrator opens the portal; a customer opens, follows and replies with a private link; staff see it; limits and closing hold', async () => {
    await k.as('karim@demo.ae'); expect(await k.code(k.desk.savePortal(true, 'int-help'))).toBe('FORBIDDEN'); await k.as('noura@demo.ae'); expect(await k.code(k.desk.savePortal(true, ''))).toBe('INVALID_INPUT'); await k.desk.savePortal(true, 'int-help'); expect((await k.desk.portal()).slug).toBe('int-help');
    k.anon(); const v = { name: 'Int Customer', email: 'Int.Customer@Example.Test', subject: 'Cannot print', message: 'The printer jams.' }; expect(await k.code(k.portal.create('nope', v))).toBe('PORTAL_CLOSED'); expect(await k.code(k.portal.create('int-help', { ...v, email: 'x' }))).toBe('INVALID_INPUT');
    const r = await k.portal.create('int-help', v); expect(r.token).toMatch(/^[0-9a-f]{32}$/); expect((await k.portal.status('int-help', r.number, r.token)).status).toBe('open'); expect(await k.code(k.portal.status('int-help', r.number, '0'.repeat(32)))).toBe('NOT_FOUND');
    await k.portal.reply('int-help', r.number, r.token, 'It is the left tray.'); expect((await k.portal.status('int-help', r.number, r.token)).replies.length).toBe(1); expect(await k.code(k.portal.reply('int-help', r.number, '1'.repeat(32), 'x'))).toBe('NOT_FOUND');
    for (let i = 0; i < 4; i++) await k.portal.create('int-help', { ...v, subject: `again ${i}` }); expect(await k.code(k.portal.create('int-help', v))).toBe('RATE_LIMITED');
    await k.as('karim@demo.ae'); const t = (await k.desk.tickets()).find((x) => x.number === r.number)!; expect([t.requester_name, t.requester_email]).toEqual(['Int Customer', 'int.customer@example.test']); expect((await k.desk.comments(t.id)).some((c) => c.from_customer)).toBe(true);
    await k.desk.addComment(t.id, 'Please try the left tray.', false); k.anon(); expect((await k.portal.status('int-help', r.number, r.token)).replies.length).toBe(2);
    await k.as('karim@demo.ae'); await k.desk.saveTicket(t.id, { status: 'closed' }, t.version); k.anon(); expect(await k.code(k.portal.reply('int-help', r.number, r.token, 'thanks'))).toBe('TICKET_CLOSED');
    await k.as('noura@demo.ae'); await k.desk.savePortal(false, 'int-help'); k.anon(); expect(await k.code(k.portal.create('int-help', v))).toBe('PORTAL_CLOSED');
  });
});

describe.skipIf(!port)('SQL adapter (warehouses) against the real database', () => {
  it('extra warehouse, transfers keep the total, nothing moves that is not there, stock held elsewhere cannot be sold, rights separate', async () => {
    const k = makeKit(port); await k.as('karim@demo.ae'); await k.shop.saveProduct(null, { name_en: 'Int warehouse item', status: 'draft', variants: [{ sku: 'IW-1', price_fils: 4000 }] });
    const id = (await k.warehouses.variants()).find((v) => v.sku === 'IW-1')!.id; await k.shop.adjustStock(id, 30, 'receive'); const main = (await k.warehouses.warehouses()).find((w) => w.is_main)!; const dxb = await k.warehouses.saveWarehouse(null, { code: 'iw-dxb', name_en: 'Int Dubai' });
    expect(await k.code(k.warehouses.saveWarehouse(null, { code: 'IW-DXB', name_en: 'again' }))).toBe('DUPLICATE_CODE'); const t = await k.warehouses.transfer({ from_id: main.id, to_id: dxb, lines: [{ variant_id: id, qty: 12 }] });
    const q = async (w: string) => (await k.warehouses.stock(id)).find((s) => s.warehouse_id === w)?.qty; expect([await q(main.id), await q(dxb)]).toEqual([18, 12]); expect((await k.warehouses.transfers()).find((x) => x.id === t)!.lines).toEqual([{ variant_id: id, qty: 12 }]);
    expect((await k.shop.inventory()).find((i) => i.sku === 'IW-1')!.on_hand).toBe(30); expect(await k.code(k.warehouses.transfer({ from_id: dxb, to_id: main.id, lines: [{ variant_id: id, qty: 13 }] }))).toBe('INSUFFICIENT_STOCK');
    expect(await k.code(k.warehouses.saveWarehouse(dxb, { active: false }))).toBe('IN_USE'); expect(await k.code(k.shop.adjustStock(id, -20, 'adjust'))).not.toBe('OK');
    await k.warehouses.transfer({ from_id: dxb, to_id: main.id, lines: [{ variant_id: id, qty: 12 }] }); await k.warehouses.saveWarehouse(dxb, { active: false });
    await k.as('sana@demo.ae'); expect(await k.warehouses.transfers()).toEqual([]); expect(await k.code(k.warehouses.transfer({ from_id: main.id, to_id: dxb, lines: [{ variant_id: id, qty: 1 }] }))).toBe('FORBIDDEN');
    await k.as('bea@other.ae'); expect((await k.warehouses.warehouses()).every((w) => w.code !== 'IW-DXB')).toBe(true);
  });
});

describe.skipIf(!port)('SQL adapter (selling from a warehouse) against the real database', () => {
  it('shoppers can buy only what the selling warehouse holds; a sale takes from it; moving reserved stock out is refused; switching back restores the main warehouse', async () => {
    const k = makeKit(port); await k.as('karim@demo.ae'); const pid = await k.shop.saveProduct(null, { name_en: 'Int sell-from item', status: 'active', variants: [{ sku: 'IS-1', price_fils: 4000 }] });
    const id = (await k.warehouses.variants()).find((v) => v.sku === 'IS-1')!.id; await k.shop.adjustStock(id, 10, 'receive'); const main = (await k.warehouses.warehouses()).find((w) => w.is_main)!;
    const sw = await k.warehouses.saveWarehouse(null, { code: 'is-sell', name_en: 'Int sell store' }); await k.warehouses.transfer({ from_id: main.id, to_id: sw, lines: [{ variant_id: id, qty: 4 }] });
    const avail = async () => { k.anon(); const a = (await k.shop.catalog('gulf-trading')).products.flatMap((p) => p.variants).find((v) => v.id === id)!.available; await k.as('karim@demo.ae'); return a; };
    // unpaid orders left by other tests would (rightly) block the switch: release them first
    await (k as unknown as { db?: { owner: (f: (q: (s: string) => Promise<unknown>) => Promise<unknown>) => Promise<unknown> } }).db?.owner((q) => q('update inventory set reserved = 0'));
    expect(await avail()).toBe(6); await k.warehouses.setSellWarehouse(sw); expect(await k.warehouses.sellWarehouse()).toBe(sw); expect(await avail()).toBe(4);
    k.anon(); const o = await k.shop.checkout('gulf-trading', { lines: [{ variant_id: id, qty: 3 }], idempotency_key: 'int-sellfrom-0001', customer: { name: 'Rana Buyer', email: 'sell@mail.example', phone: '+971500000302' }, ship_to: { emirate: 'dubai', area: 'Marina', line1: 'Villa 12' } }); await k.as('karim@demo.ae');
    expect(await avail()).toBe(1); expect(await k.code(k.warehouses.transfer({ from_id: sw, to_id: main.id, lines: [{ variant_id: id, qty: 2 }] }))).toBe('BELOW_RESERVED');
    k.anon(); await k.shop.simulateProvider(o.payment_ref, 'succeeded'); await k.as('karim@demo.ae'); expect((await k.warehouses.stock(id)).find((s) => s.warehouse_id === sw)?.qty).toBe(1);
    await k.warehouses.setSellWarehouse(null); expect(await k.warehouses.sellWarehouse()).toBeNull(); expect(await avail()).toBe(6);
    await k.as('sana@demo.ae'); expect(await k.code(k.warehouses.setSellWarehouse(sw))).toBe('FORBIDDEN');
    await k.as('karim@demo.ae'); await k.shop.saveProduct(pid, { name_en: 'Int sell-from item', status: 'draft' }); // other tests list the active products
  });
});

describe.skipIf(!port)('SQL adapter (payroll in the ledger) against the real database', () => {
  it('finalising a pay sheet books the month in the ledger by itself, as totals only', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const emps = await k.hr.employees(); const maya = emps.find((e) => e.name_en === 'Maya')!; const karim = emps.find((e) => e.name_en === 'Karim')!;
    const id = await k.hr.savePaySheet('2027-05-01', [{ employee_id: maya.id, basic_fils: 1_000_000, allowances_fils: 200_000, deductions_fils: 50_000 }, { employee_id: karim.id, basic_fils: 800_000 }]);
    expect((await k.accounting.entries()).some((e) => e.source === 'payroll' && e.source_id === id)).toBe(false); await k.hr.finalizePaySheet(id);
    const e = (await k.accounting.entries()).find((x) => x.source === 'payroll' && x.source_id === id)!; expect(e.entry_date).toBe('2027-05-31'); const ls = await k.accounting.entryLines(e.id); expect(ls.reduce((n, l) => n + l.debit_fils, 0)).toBe(2_000_000); expect(ls.reduce((n, l) => n + l.credit_fils, 0)).toBe(2_000_000);
    expect((await k.accounting.balanceSheet('2027-05-31')).balanced).toBe(true); await k.as('sana@demo.ae'); expect(await k.accounting.entries().catch(() => [])).toEqual([]);
  });
});

describe.skipIf(!port)('SQL adapter (fixed assets) against the real database', () => {
  it('register, depreciate with catch-up, dispose with a loss; the ledger follows and balances; viewers read only', async () => {
    const k = makeKit(port); await k.as('karim@demo.ae'); expect(await k.code(k.assets.register({ name: '', cost_fils: 100, purchased_on: '2027-10-01', life_months: 5 }))).toBe('INVALID_INPUT');
    const id = await k.assets.register({ name: 'Int van', cost_fils: 1_200_000, purchased_on: '2027-10-15', life_months: 12, paid_from: 'bank', vat_fils: 60_000 }); expect((await k.accounting.entries()).some((e) => e.source === 'asset_purchase' && e.source_id === id)).toBe(true);
    expect(await k.assets.depreciate('2027-11-30')).toBe(2); expect(await k.assets.depreciate('2027-11-30')).toBe(0); expect((await k.assets.assets()).find((a) => a.id === id)!.accumulated_fils).toBe(200_000); expect(await k.code(k.assets.dispose(id, '2028-03-01', 0, 'bank'))).toBe('DEPRECIATION_DUE');
    await k.assets.dispose(id, '2027-12-10', 900_000, 'bank'); expect(await k.code(k.assets.dispose(id, '2027-12-11', 0, 'bank'))).toBe('INVALID_STATE'); expect((await k.accounting.balanceSheet('2027-12-31')).balanced).toBe(true);
    await k.as('sana@demo.ae'); expect(await k.assets.assets()).toEqual([]); expect(await k.code(k.assets.register({ name: 'x', cost_fils: 100, purchased_on: '2027-10-01', life_months: 5 }))).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (bank reconciliation) against the real database', () => {
  it('import skips repeats; match, auto-match, book a charge; summary; viewers read only', async () => {
    const k = makeKit(port); await k.as('karim@demo.ae'); const accts = await k.accounting.accounts(); const bankA = accts.find((a) => a.system_key === 'bank')!; const eq = accts.find((a) => a.system_key === 'equity')!; const opex = accts.find((a) => a.system_key === 'opex')!;
    const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10); await k.accounting.postJournal(d(5), 'Int bank transfer', [{ account_id: bankA.id, debit_fils: 777_700 }, { account_id: eq.id, credit_fils: 777_700 }]);
    const rows = [{ date: d(4), description: 'INT TRANSFER IN', reference: '', amount_fils: 777_700 }, { date: d(3), description: 'INT CHARGE', reference: '', amount_fils: -1_234 }];
    expect(await k.bank.import(rows)).toEqual({ added: 2, skipped: 0 }); expect(await k.bank.import(rows)).toEqual({ added: 0, skipped: 2 }); expect(await k.code(k.bank.import([{ date: 'nope', description: '', reference: '', amount_fils: 5 }]))).toBe('INVALID_INPUT');
    const find = async (t: string) => (await k.bank.lines()).find((l) => l.description === t)!; const tin = await find('INT TRANSFER IN'); expect((await k.bank.candidates(tin.id)).length).toBeGreaterThanOrEqual(1); expect(await k.bank.autoMatch()).toBeGreaterThanOrEqual(1); expect((await find('INT TRANSFER IN')).status).toBe('matched');
    const fee = await find('INT CHARGE'); expect(await k.code(k.bank.match(fee.id, (await find('INT TRANSFER IN')).journal_line_id!))).toBe('AMOUNT_MISMATCH'); await k.bank.book(fee.id, opex.id, 'Bank charge'); expect((await find('INT CHARGE')).status).toBe('matched');
    expect((await k.accounting.balanceSheet(d(0))).balanced).toBe(true); expect((await k.bank.summary(d(0))).unmatched_statement_count).toBeGreaterThanOrEqual(0);
    await k.as('sana@demo.ae'); expect(await k.bank.lines()).toEqual([]); expect(await k.code(k.bank.autoMatch())).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (invoicing) against the real database', () => {
  it('draft, issue (numbered, booked), receipts, void, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); await k.api.saveCompany({ trn: '100000000000003' }); expect(await k.code(k.invoicing.save(null, { customer_name: 'x', lines: [] }))).toBe('INVALID_INPUT');
    const id = await k.invoicing.save(null, { customer_name: 'Int Customer', lines: [{ description: 'Consulting', qty: 10, unit_price_fils: 50_000, discount_bp: 1000 }, { description: 'Travel', qty: 1, unit_price_fils: 25_000 }] }); let i = (await k.invoicing.invoices()).find((x) => x.id === id)!; expect([i.subtotal_fils, i.vat_fils, i.total_fils, i.number]).toEqual([475_000, 23_750, 498_750, null]);
    const num = await k.invoicing.issue(id); expect(num).toMatch(/^INV-\d{4}-\d{6}$/); expect(await k.code(k.invoicing.save(id, { notes: 'x' }))).toBe('LOCKED'); expect((await k.accounting.entries()).some((e) => e.source === 'invoice' && e.source_id === id)).toBe(true);
    expect(await k.code(k.invoicing.pay(id, 498_751, 'bank'))).toBe('INVALID_AMOUNT'); await k.invoicing.pay(id, 200_000, 'bank', 'TT-1'); expect(await k.code(k.invoicing.void(id, 'oops'))).toBe('INVALID_STATE'); await k.invoicing.pay(id, 298_750, 'cash'); i = (await k.invoicing.invoices()).find((x) => x.id === id)!; expect([i.status, i.paid_fils]).toEqual(['paid', 498_750]);
    const id2 = await k.invoicing.save(null, { customer_name: 'Void Co', lines: [{ description: 'Item', qty: 1, unit_price_fils: 10_000 }] }); await k.invoicing.issue(id2); expect(await k.code(k.invoicing.void(id2, ''))).toBe('REASON_REQUIRED'); await k.invoicing.void(id2, 'Issued in error'); expect((await k.invoicing.invoices()).find((x) => x.id === id2)!.status).toBe('void');
    expect((await k.accounting.balanceSheet(new Date().toISOString().slice(0, 10))).balanced).toBe(true);
    await k.as('sana@demo.ae'); expect(await k.invoicing.invoices()).toEqual([]); expect(await k.code(k.invoicing.save(null, { customer_name: 'x', lines: [{ description: 'a', qty: 1, unit_price_fils: 1 }] }))).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (subscriptions) against the real database', () => {
  it('runs, catches up, ends, pauses, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); await k.api.saveCompany({ trn: '100000000000003' }); const l = [{ description: 'Support', qty: 1, unit_price_fils: 100_000 }]; const before = (await k.invoicing.subscriptions()).length;
    const a = await k.invoicing.saveSubscription(null, { customer_name: 'Int Retainer', period: 'monthly', next_run: '2040-01-15', lines: l }); const b = await k.invoicing.saveSubscription(null, { customer_name: 'Int Auto', period: 'quarterly', next_run: '2040-01-01', end_date: '2040-05-01', auto_issue: true, lines: l });
    expect(await k.code(k.invoicing.saveSubscription(null, { customer_name: 'x', period: 'monthly', next_run: '2040-01-01', lines: [{ description: 'a', qty: 0, unit_price_fils: 1 }] }))).toBe('INVALID_INPUT');
    expect(await k.invoicing.runSubscriptions('2040-01-20')).toBeGreaterThanOrEqual(2); expect(await k.invoicing.runSubscriptions('2040-01-20')).toBe(0); await k.invoicing.runSubscriptions('2040-04-20');
    const s = await k.invoicing.subscriptions(); expect(s.length).toBe(before + 2); expect(s.find((x) => x.id === b)!.status).toBe('ended'); expect(s.find((x) => x.id === a)!.next_run).toBe('2040-05-15');
    await k.invoicing.setSubscriptionStatus(a, 'paused'); expect(await k.code(k.invoicing.setSubscriptionStatus(b, 'active'))).toBe('INVALID_STATE'); await k.invoicing.setSubscriptionStatus(a, 'ended');
    await k.as('sana@demo.ae'); expect(await k.invoicing.subscriptions()).toEqual([]); expect(await k.code(k.invoicing.runSubscriptions())).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (knowledge base) against the real database', () => {
  it('drafts, publish, public list, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const prev = await k.desk.portal(); await k.desk.savePortal(true, 'int-kb');
    const pub = await k.desk.saveArticle(null, { title_en: 'Int reset', body_en: 'Use the link.', audience: 'public', status: 'published' }); const draft = await k.desk.saveArticle(null, { title_en: 'Int WIP', body_en: 'x', audience: 'public' });
    expect(await k.code(k.desk.saveArticle(null, { title_en: '', body_en: 'x' }))).toBe('INVALID_INPUT'); const mine = (await k.desk.articles()).filter((a) => [pub, draft].includes(a.id)); expect(mine.length).toBe(2);
    k.anon(); const open = await k.portal.articles('int-kb'); expect(open.map((a) => a.id)).toContain(pub); expect(open.map((a) => a.id)).not.toContain(draft);
    await k.as('noura@demo.ae'); await k.desk.deleteArticle(pub); await k.desk.deleteArticle(draft); await k.desk.savePortal(prev.enabled, prev.slug ?? 'int-help');
    await k.as('sana@demo.ae'); expect(await k.desk.articles()).toEqual([]); expect(await k.code(k.desk.saveArticle(null, { title_en: 'x', body_en: 'x' }))).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (e-signature) against the real database', () => {
  it('request, public view, name check, sign once, decline, cancel, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); expect(await k.code(k.esign.create({ kind: 'document', title: '', body: 'x', signer_name: 'A', signer_email: 'a@b.co' }))).toBe('INVALID_INPUT');
    const id = await k.esign.create({ kind: 'document', title: 'Int NDA', body: 'Keep it secret.', signer_name: 'Sara Partner', signer_email: 'Sara@Example.test' }); const r = (await k.esign.requests()).find((x) => x.id === id)!; expect([r.signer_email, r.status, r.body_sha256.length]).toEqual(['sara@example.test', 'pending', 64]);
    k.anon(); expect((await k.esign.view(r.token)).status).toBe('pending'); expect(await k.code(k.esign.view('0'.repeat(32)))).toBe('NOT_FOUND'); expect(await k.code(k.esign.sign(r.token, 'Sara Partner', false))).toBe('CONSENT_REQUIRED'); expect(await k.code(k.esign.sign(r.token, 'Someone Else', true))).toBe('NAME_MISMATCH');
    await k.esign.sign(r.token, '  sara   PARTNER ', true); expect((await k.esign.view(r.token)).signed_name).toBe('sara PARTNER'); expect(await k.code(k.esign.sign(r.token, 'Sara Partner', true))).toBe('ALREADY_SIGNED');
    await k.as('noura@demo.ae'); const id2 = await k.esign.create({ kind: 'document', title: 'Int B', body: 'x', signer_name: 'Bo Lee', signer_email: 'bo@example.test' }); const r2 = (await k.esign.requests()).find((x) => x.id === id2)!; k.anon(); await k.esign.decline(r2.token, 'Price');
    await k.as('noura@demo.ae'); expect((await k.esign.requests()).find((x) => x.id === id2)!.decline_reason).toBe('Price'); const id3 = await k.esign.create({ kind: 'document', title: 'Int C', body: 'x', signer_name: 'Cy Lo', signer_email: 'cy@example.test' }); await k.esign.cancel(id3); expect(await k.code(k.esign.cancel(id3))).toBe('INVALID_STATE');
    await k.as('sana@demo.ae'); expect(await k.esign.requests()).toEqual([]); expect(await k.code(k.esign.create({ kind: 'document', title: 't', body: 'x', signer_name: 'A', signer_email: 'a@b.co' }))).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (credit notes and reminders) against the real database', () => {
  it('credit, limits, settled, void blocked, reminders weekly, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); await k.api.saveCompany({ trn: '100000000000003' });
    const id = await k.invoicing.save(null, { customer_name: 'Int Credit', lines: [{ description: 'Goods', qty: 10, unit_price_fils: 10_000 }] }); await k.invoicing.issue(id);
    expect(await k.code(k.invoicing.createCreditNote(id, 20_000, ''))).toBe('REASON_REQUIRED'); expect(await k.code(k.invoicing.createCreditNote(id, 100_001, 'x'))).toBe('INVALID_AMOUNT'); expect(await k.invoicing.createCreditNote(id, 20_000, 'Damaged')).toMatch(/^CN-\d{4}-\d{6}$/);
    expect((await k.invoicing.invoices()).find((x) => x.id === id)!.credited_fils).toBe(21_000); expect((await k.invoicing.creditNotes(id)).length).toBe(1); expect(await k.code(k.invoicing.void(id, 'x'))).toBe('INVALID_STATE'); await k.invoicing.pay(id, 84_000, 'bank'); expect((await k.invoicing.invoices()).find((x) => x.id === id)!.status).toBe('paid');
    const o = await k.invoicing.save(null, { customer_name: 'Int Late', lines: [{ description: 'x', qty: 1, unit_price_fils: 10_000 }] }); await k.invoicing.issue(o); await k.invoicing.setEmail(o, 'Late@Example.test');
    const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); expect(await k.invoicing.remind(d(40))).toBeGreaterThanOrEqual(1); expect(await k.invoicing.remind(d(41))).toBe(0);
    await k.as('sana@demo.ae'); expect(await k.code(k.invoicing.remind())).toBe('FORBIDDEN');
  });
});

describe.skipIf(!port)('SQL adapter (full-text search) against the real database', () => {
  it('finds by prefix, groups by kind, respects rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const id = await k.desk.saveArticle(null, { title_en: 'Quillfeather guide', body_en: 'How to', status: 'published', audience: 'staff' });
    const hits = await k.api.searchServer!('quillfe'); expect(hits.some((h) => h.kind === 'article' && h.id === id)).toBe(true); expect(await k.api.searchServer!('')).toEqual([]); expect(Array.isArray(await k.api.searchServer!('a & b | ! (') )).toBe(true);
    await k.desk.deleteArticle(id); await k.as('sana@demo.ae'); expect((await k.api.searchServer!('quillfe')).length).toBe(0);
  });
});

describe.skipIf(!port)('SQL adapter (teams) against the real database', () => {
  it('admin manages; members share; leaving ends it', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const users = await k.api.users(); const maya = users.find((u) => u.name === 'Maya')!; const omar = users.find((u) => u.name === 'Omar')!;
    const id = await k.api.saveTeam(null, 'Int Sales', true); expect(await k.code(k.api.saveTeam(null, ' int sales ', true))).toBe('DUPLICATE_NAME');
    await k.as('maya@demo.ae'); const lid = await k.api.create('lead', { last_name: 'IntTeamShared' }); expect(await k.code(k.api.teams())).toBe('FORBIDDEN');
    await k.as('omar@demo.ae'); expect((await k.api.list('lead')).some((l) => l.id === lid)).toBe(false);
    await k.as('noura@demo.ae'); await k.api.setTeamMembers(id, [maya.id, omar.id]); await k.as('omar@demo.ae'); expect((await k.api.list('lead')).some((l) => l.id === lid)).toBe(true);
    await k.as('noura@demo.ae'); await k.api.setTeamMembers(id, [maya.id]); await k.as('omar@demo.ae'); expect((await k.api.list('lead')).some((l) => l.id === lid)).toBe(false);
    await k.as('noura@demo.ae'); await k.api.deleteTeam(id); await k.api.remove('lead', lid);
  });
});

describe.skipIf(!port)('SQL adapter (page layouts) against the real database', () => {
  it('save, replace, per role, validation, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const roleId = (await k.api.roles())[0]!.id; expect(await k.code(k.api.saveLayout('lead', null, []))).toBe('INVALID_INPUT'); expect(await k.code(k.api.saveLayout('lead', null, [{ key: 'Bad Key' }]))).toBe('INVALID_INPUT');
    const id = await k.api.saveLayout('lead', null, [{ key: 'email', required: true }]); expect(await k.api.saveLayout('lead', null, [{ key: 'last_name' }])).toBe(id); await k.api.saveLayout('lead', roleId, [{ key: 'city', hidden: true }]);
    await k.as('maya@demo.ae'); expect((await k.api.layouts()).filter((l) => l.object === 'lead').length).toBe(2); expect(await k.code(k.api.saveLayout('lead', null, [{ key: 'a' }]))).toBe('FORBIDDEN');
    await k.as('noura@demo.ae'); await k.api.deleteLayout('lead', roleId); await k.api.deleteLayout('lead', null); expect((await k.api.layouts()).filter((l) => l.object === 'lead').length).toBe(0);
  });
});

describe.skipIf(!port)('SQL adapter (tags and segments) against the real database', () => {
  it('tags, rules, static members, isolation', async () => {
    const k = makeKit(port); await k.as('maya@demo.ae'); const lid = await k.api.create('lead', { last_name: 'IntSegA', city: 'Dubai' }); const l2 = await k.api.create('lead', { last_name: 'IntSegB', city: 'Sharjah' });
    const tg = await k.api.saveTag(null, 'IntVIP', '#aa3300'); expect(await k.code(k.api.saveTag(null, ' intvip ', '#aa3300'))).toBe('DUPLICATE_NAME'); expect(await k.api.applyTag(tg, 'lead', [lid], true)).toBe(1); expect((await k.api.recordTags('lead'))[lid]).toEqual([tg]);
    const dyn = await k.api.saveSegment(null, { name: 'Int Dubai VIP', object: 'lead', kind: 'dynamic', rules: [{ field: 'city', op: 'eq', value: 'Dubai' }, { field: 'tag', op: 'has', value: 'intvip' }] });
    expect((await k.api.segmentMembers(dyn)).map((r) => r.id)).toEqual([lid]); expect((await k.api.previewSegment('lead', [{ field: 'city', op: 'eq', value: 'Sharjah' }])).sample.some((r) => r.id === l2)).toBe(true);
    const st = await k.api.saveSegment(null, { name: 'Int Hand', object: 'lead', kind: 'static', rules: [] }); await k.api.setSegmentMembers(st, [l2]); expect((await k.api.segmentMembers(st)).map((r) => r.id)).toEqual([l2]); expect((await k.api.segments()).find((s) => s.id === st)!.static_count).toBe(1);
    await k.as('omar@demo.ae'); expect((await k.api.recordTags('lead'))[lid]).toBeUndefined(); expect(await k.code(k.api.applyTag(tg, 'lead', [lid], false))).toBe('FORBIDDEN');
    await k.as('noura@demo.ae'); await k.api.deleteTag(tg); await k.api.deleteSegment(dyn); await k.api.deleteSegment(st); await k.api.remove('lead', lid); await k.api.remove('lead', l2);
  });
});

describe.skipIf(!port)('SQL adapter (merge) against the real database', () => {
  it('pairs, merge, relink, undo, redirect, rights', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const m = await k.api.create('contact', { first_name: 'Dina', last_name: 'IntMerge', phone: '+971500009922' }); const l = await k.api.create('contact', { first_name: 'Dina', last_name: 'IntMerge', email: 'dina.int@example.ae', phone: '+971500009922' });
    const act = await k.api.create('activity', { kind: 'call', subject: 'Call Dina', related_type: 'contact', related_id: l });
    expect((await k.api.duplicatePairs('contact')).some((p) => [p.a.id, p.b.id].sort().join() === [m, l].sort().join())).toBe(true); expect(await k.code(k.api.mergeRecords('contact', m, m, ['email']))).toBe('INVALID_INPUT');
    const g = await k.api.mergeRecords('contact', m, l, ['email']); expect((await k.api.get('contact', m)).email).toBe('dina.int@example.ae'); expect(await k.code(k.api.get('contact', l))).toBe('NOT_FOUND'); expect((await k.api.get('activity', act)).related_id).toBe(m);
    expect(await k.api.mergeRedirect('contact', l)).toBe(m); expect((await k.api.merges()).some((x) => x.id === g && x.can_undo)).toBe(true);
    await k.api.undoMerge(g); expect((await k.api.get('contact', l)).last_name).toBe('IntMerge'); expect((await k.api.get('activity', act)).related_id).toBe(l); expect(await k.code(k.api.undoMerge(g))).toBe('INVALID_STATE');
    await k.api.dismissDuplicate('contact', l, m); expect((await k.api.duplicatePairs('contact')).some((p) => [p.a.id, p.b.id].includes(m) && [p.a.id, p.b.id].includes(l))).toBe(false);
    await k.as('omar@demo.ae'); expect(await k.code(k.api.mergeRecords('contact', m, l, ['email']))).toBe('FORBIDDEN'); await k.as('noura@demo.ae'); await k.api.remove('contact', m); await k.api.remove('contact', l);
  });
});

describe.skipIf(!port)('SQL adapter (approvals) against the real database', () => {
  it('rule gates sending; request locks; manager decides', async () => {
    const k = makeKit(port); await k.as('noura@demo.ae'); const rule = await k.api.saveApprovalRule(null, { name: 'Int discount 15', min_discount_bp: 1500, min_total_fils: null, approver_kind: 'manager', approver_user_id: null, active: true });
    expect(await k.code(k.api.saveApprovalRule(null, { name: 'x', min_discount_bp: null, min_total_fils: null, approver_kind: 'admin', approver_user_id: null, active: true }))).toBe('INVALID_INPUT');
    await k.as('maya@demo.ae'); const acc = await k.api.create('account', { name: 'IntApproval Co' }); const opp = await k.api.create('opportunity', { account_id: acc, name: 'Int big deal', close_date: '2027-06-30' });
    const qid = await k.api.saveQuote(null, { opportunity_id: opp, discount_bp: 0, shipping_fils: 0, lines: [{ product_id: null, description: 'Big', qty: 1, unit_price: 100000, discount_bp: 2000 }] }); const v1 = (await k.api.get('quote', qid)).version as number;
    expect((await k.api.quoteApproval(qid))!.needed).toBe(true); expect(await k.code(k.api.setQuoteStatus(qid, 'sent', v1))).toBe('APPROVAL_REQUIRED'); const req = await k.api.requestApproval(qid, 'Strategic'); expect(await k.code(k.api.decideApproval(req, true, ''))).toBe('FORBIDDEN');
    await k.as('omar@demo.ae'); expect((await k.api.approvals()).length).toBe(0); await k.as('karim@demo.ae'); expect((await k.api.approvals())[0]!.can_decide).toBe(true); await k.api.decideApproval(req, true, 'ok');
    await k.as('maya@demo.ae'); expect((await k.api.quoteApproval(qid))!.approved).toBe(true); expect(await k.api.setQuoteStatus(qid, 'sent', v1)).toBe(v1 + 1);
    await k.as('noura@demo.ae'); await k.api.deleteApprovalRule(rule);
  });
});

describe.skipIf(!port)('SQL adapter (booking) against the real database', () => {
  it('setup, public booking, double-booking, waitlist offer, change and cancel by link', async () => { const k = makeKit(port); await bookingScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (studio) against the real database', () => {
  it('kit, template with locked zones, versions, permissions', async () => { const k = makeKit(port); await studioScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (loyalty) against the real database', () => {
  it('module switches and delegated access managers', async () => { const k = makeKit(port); await accessScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : w === 'staff' ? 'maya@demo.ae' : 'omar@demo.ae'), k.code); });
  it('points, tiers, packages, wallet, permissions', async () => { const k = makeKit(port); await loyaltyScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (inbox) against the real database', () => {
  it('templates, chatbot, threads, replies, permissions', async () => { const k = makeKit(port); await inboxScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (outreach) against the real database', () => {
  it('cadences, forms, reviews, permissions', async () => { const k = makeKit(port); await outreachScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (collaboration) against the real database', () => {
  it('calls, meetings, chat, permissions', async () => { const k = makeKit(port); await collabScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (automation) against the real database', () => {
  it('keys, webhooks, alerts, territories', async () => { const k = makeKit(port); await automationScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});

describe.skipIf(!port)('SQL adapter (platform) against the real database', () => {
  it('integrations, sms, backups, sandbox, contact api', async () => { const k = makeKit(port); await platformScenario(k.api, (w) => k.as(w === 'admin' ? 'noura@demo.ae' : 'maya@demo.ae'), k.code); });
});
