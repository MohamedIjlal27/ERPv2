import { beforeEach, describe, expect, it } from 'vitest';
import { fakeAccounting as acct, fakePurchasing as buy, resetBooks } from './books';
import { fakeApi, resetDb } from './index';
import { bookingScenario } from '../booking.scenario';
import { loyaltyScenario } from '../loyalty.scenario';
import { inboxScenario } from '../inbox.scenario';
import { outreachScenario } from '../outreach.scenario';
import { collabScenario } from '../collab.scenario';
import { automationScenario } from '../automation.scenario';
import { platformScenario } from '../platform.scenario';
import { accessScenario } from '../access.scenario';
import { studioScenario } from '../studio.scenario';
import { resetHr } from './hr';
import { fakeShop as shop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z'); const SLUG = 'gulf-trading';
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const mem = () => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
beforeEach(() => { mem(); resetDb(NOW); resetHr(NOW); resetShop(NOW); resetBooks(NOW); });
const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);   // the app books by the Dubai date

describe('purchasing (demo)', () => {
  it('separate rights, totals with VAT, receiving adds stock, paying only what was received', async () => {
    await as('u-karim'); const sid = (await buy.suppliers())[0]!.id; const v = (await buy.variants()).find((x) => x.sku === 'HB-250')!;
    expect(await code(buy.saveSupplier(null, { name: ' gulf beans trading ' }))).toBe('DUPLICATE_NAME'); expect(await code(buy.saveSupplier(null, { name: 'Bad', trn: '123' }))).toBe('INVALID_INPUT');
    const id = await buy.saveOrder(null, { supplier_id: sid, lines: [{ variant_id: v.id, qty: 10, unit_cost_fils: 5000 }] }); let o = (await buy.orders()).find((x) => x.id === id)!; expect([o.subtotal_fils, o.vat_fils, o.total_fils]).toEqual([50000, 2500, 52500]); expect(o.number).toMatch(/^PO-\d{4}-\d{6}$/);
    expect(await code(buy.saveOrder(null, { supplier_id: sid, lines: [{ variant_id: v.id, qty: 0, unit_cost_fils: 5 }] }))).toBe('INVALID_INPUT'); expect(await code(buy.setStatus(id, 'sent', 99))).toBe('STALE_VERSION');
    await buy.setStatus(id, 'sent', o.version); expect(await code(buy.saveOrder(id, { note: 'x' }))).toBe('LOCKED'); const line = (await buy.lines(id))[0]!;
    expect(await code(buy.receive(id, [{ line_id: line.id, qty: 4 }]))).toBe('FORBIDDEN'); await as('u-reem'); expect(await code(buy.saveSupplier(null, { name: 'Nope' }))).toBe('FORBIDDEN'); expect(await code(buy.pay(id, 100, 'bank', ''))).toBe('FORBIDDEN');
    const before = (await shop.inventory()).find((i) => i.sku === 'HB-250')!.on_hand; expect(await code(buy.receive(id, [{ line_id: line.id, qty: 11 }]))).toBe('INVALID_INPUT');
    await buy.receive(id, [{ line_id: line.id, qty: 4 }]); o = (await buy.orders()).find((x) => x.id === id)!; expect([o.status, o.received_value_fils]).toEqual(['partial', 21000]);
    await as('u-sami'); expect(await code(buy.pay(id, 21001, 'bank', ''))).toBe('INVALID_AMOUNT'); await buy.pay(id, 10000, 'bank', 'TRX-1'); await as('u-reem'); await buy.receive(id, [{ line_id: line.id, qty: 6 }]); await as('u-sami');
    o = (await buy.orders()).find((x) => x.id === id)!; expect([o.status, o.paid_fils]).toEqual(['received', 10000]); expect((await shop.inventory()).find((i) => i.sku === 'HB-250')!.on_hand).toBe(before + 10); expect((await buy.payments(id)).length).toBe(1);
    const id2 = await buy.saveOrder(null, { supplier_id: sid, lines: [{ variant_id: v.id, qty: 1, unit_cost_fils: 100 }] }); expect(await code(buy.pay(id2, 1, 'bank', ''))).toBe('NOTHING_RECEIVED');
    await as('u-sana'); expect(await code(buy.suppliers())).toBe('FORBIDDEN');
  });
});

describe('accounting (demo)', () => {
  it('purchases post themselves, balance, and a manual journal is checked, locked, reversed once', async () => {
    await as('u-sami'); const sid = (await buy.suppliers())[0]!.id; const v = (await buy.variants()).find((x) => x.sku === 'HB-250')!;
    const id = await buy.saveOrder(null, { supplier_id: sid, lines: [{ variant_id: v.id, qty: 10, unit_cost_fils: 5000 }] }); const o = (await buy.orders()).find((x) => x.id === id)!; await buy.setStatus(id, 'sent', o.version); const line = (await buy.lines(id))[0]!; await buy.receive(id, [{ line_id: line.id, qty: 10 }]); await buy.pay(id, 20000, 'bank', '');
    const t = await acct.trialBalance(today()); expect(t.reduce((s, r) => s + r.debit_fils, 0)).toBe(t.reduce((s, r) => s + r.credit_fils, 0)); const bs = await acct.balanceSheet(today()); expect(bs.balanced).toBe(true); expect(bs.liabilities.find((x) => x.code === '2000')!.amount_fils).toBe(52500 - 20000);
    const vat = await acct.vatSummary(today(), today()); expect([vat.input_vat_fils, vat.purchases_fils]).toEqual([2500, 50000]);
    const entries = await acct.entries(); expect(entries.filter((e) => e.source === 'receipt').length).toBe(1); expect(entries.filter((e) => e.source === 'supplier_payment').length).toBe(1); expect(entries[0]!.number).toMatch(/^JE-\d{4}-\d{6}$/);
    await as('u-hamad'); const bank = (await acct.accounts()).find((a) => a.system_key === 'bank')!; const eq = (await acct.accounts()).find((a) => a.system_key === 'equity')!;
    expect(await code(acct.postJournal(today(), 'bad', [{ account_id: bank.id, debit_fils: 100 }, { account_id: eq.id, credit_fils: 90 }]))).toBe('UNBALANCED'); expect(await code(acct.postJournal(today(), 'x', [{ account_id: bank.id, debit_fils: 100 }]))).toBe('INVALID_INPUT');
    expect(await code(acct.postJournal(today(), 'both', [{ account_id: bank.id, debit_fils: 100, credit_fils: 100 }, { account_id: eq.id, credit_fils: 0 }]))).toBe('INVALID_INPUT');
    const je = await acct.postJournal(today(), 'Opening capital', [{ account_id: bank.id, debit_fils: 10_000_000 }, { account_id: eq.id, credit_fils: 10_000_000 }]); const rev = await acct.reverse(je); expect(await code(acct.reverse(je))).toBe('ALREADY_REVERSED'); expect(await code(acct.reverse(rev))).toBe('INVALID_STATE');
    expect((await acct.ledger(bank.id, today(), today())).lines.length).toBeGreaterThan(2);
    await acct.lock(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)); expect(await code(acct.postJournal(new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), 'old', [{ account_id: bank.id, debit_fils: 1 }, { account_id: eq.id, credit_fils: 1 }]))).toBe('PERIOD_LOCKED'); await acct.lock(null);
    await as('u-sami'); expect(await code(acct.postJournal(today(), 'x', []))).toBe('FORBIDDEN'); expect((await acct.entries()).length).toBeGreaterThan(0); expect(await code(acct.lock(null))).toBe('FORBIDDEN');
    await as('u-sana'); expect(await code(acct.entries())).toBe('FORBIDDEN');
  });
  it('a paid shop order posts sales, VAT and cost; a refund posts the return', async () => {
    const q = await shop.checkout(SLUG, { lines: [{ variant_id: 'sv-hb1', qty: 1 }], idempotency_key: 'acct-key-0001', customer: { name: 'A B', email: 'ab@mail.example' }, ship_to: { emirate: 'dubai', line1: 'x' } }); await shop.simulateProvider(q.payment_ref, 'succeeded');
    await as('u-hamad'); const p = await acct.profitAndLoss(today(), today()); expect(p.income_fils).toBe(10000 + 1500); expect(p.expenses_fils).toBe(6000); const v = await acct.vatSummary(today(), today()); expect(v.output_vat_fils).toBe(575);
    await as('u-sami'); const o = (await shop.orders()).find((x) => x.id === q.order_id)!; await shop.refundPartial(o.id, 6000, [], 'goodwill'); await as('u-hamad'); const v2 = await acct.vatSummary(today(), today()); expect(v2.output_vat_fils).toBeLessThan(575); expect((await acct.balanceSheet(today())).balanced).toBe(true);
    expect((await acct.entries()).some((e) => e.source === 'refund')).toBe(true);
  });
  it('chart of accounts: codes unique, system accounts protected, used accounts keep their type', async () => {
    await as('u-hamad'); const id = await acct.saveAccount(null, { code: '6300', name_en: 'Rent', type: 'expense' }); expect(await code(acct.saveAccount(null, { code: '6300', name_en: 'Dup', type: 'expense' }))).toBe('DUPLICATE_CODE'); expect(await code(acct.saveAccount(null, { code: 'x', name_en: 'Bad', type: 'expense' }))).toBe('INVALID_INPUT');
    const bank = (await acct.accounts()).find((a) => a.system_key === 'bank')!; expect(await code(acct.saveAccount(bank.id, { active: false }))).toBe('SYSTEM_ACCOUNT'); await acct.saveAccount(bank.id, { name_en: 'Main bank' });
    await acct.postJournal(today(), 'Rent', [{ account_id: id, debit_fils: 100 }, { account_id: bank.id, credit_fils: 100 }]); expect(await code(acct.saveAccount(id, { type: 'asset' }))).toBe('ACCOUNT_IN_USE');
  });
});

import { fakeManufacturing as mfg } from './books';
describe('manufacturing (demo)', () => {
  it('recipe, production order, separate rights; finishing takes components out and finished goods in at the right cost', async () => {
    await as('u-sami'); const vs = await mfg.variants(); const bean = vs.find((v) => v.sku === 'HB-250')!; const mug = vs.find((v) => v.sku === 'MUG-WH')!; const box = vs.find((v) => v.sku === 'GC-200')!;
    expect(await code(mfg.saveBom(null, { variant_id: box.id, lines: [{ variant_id: box.id, qty: 1 }] }))).toBe('INVALID_INPUT'); expect(await code(mfg.saveBom(null, { variant_id: box.id, lines: [] }))).toBe('INVALID_INPUT');
    const bid = await mfg.saveBom(null, { variant_id: box.id, yield_qty: 2, lines: [{ variant_id: bean.id, qty: 3 }, { variant_id: mug.id, qty: 1 }] }); expect(await code(mfg.saveBom(null, { variant_id: box.id, lines: [{ variant_id: bean.id, qty: 1 }] }))).toBe('DUPLICATE_BOM');
    const oid = await mfg.saveOrder(null, { bom_id: bid, runs: 5 }); let o = (await mfg.orders()).find((x) => x.id === oid)!; expect(o.number).toMatch(/^MO-\d{4}-\d{6}$/); await mfg.setStatus(oid, 'released', o.version); expect(await code(mfg.saveBom(bid, { lines: [{ variant_id: bean.id, qty: 2 }] }))).toBe('IN_USE');
    await as('u-reem'); expect(await code(mfg.saveBom(null, {}))).toBe('FORBIDDEN'); const before = (await mfg.variants()).reduce<Record<string, number>>((m, v) => ({ ...m, [v.id]: v.free }), {});
    await mfg.complete(oid); o = (await mfg.orders()).find((x) => x.id === oid)!; expect([o.status, o.produced_qty]).toEqual(['done', 10]); const after = await mfg.variants();
    expect(after.find((v) => v.id === bean.id)!.free).toBe(before[bean.id]! - 15); expect(after.find((v) => v.id === mug.id)!.free).toBe(before[mug.id]! - 5); expect(after.find((v) => v.id === box.id)!.free).toBe(before[box.id]! + 10);
    expect(await code(mfg.complete(oid))).toBe('INVALID_STATE');
    await as('u-sami'); const big = await mfg.saveOrder(null, { bom_id: bid, runs: 5000 }); const ob = (await mfg.orders()).find((x) => x.id === big)!; await mfg.setStatus(big, 'released', ob.version); await as('u-reem'); expect(await code(mfg.complete(big))).toBe('SHORT_OF_STOCK');
    await as('u-sana'); expect(await code(mfg.boms())).toBe('FORBIDDEN');
  });
});

import { fakeProjects as prj } from './books';
describe('projects (demo)', () => {
  it('rights, tasks, own time only, closed projects, summary and the hidden rate', async () => {
    await as('u-karim'); expect(await code(prj.saveProject(null, { name: ' ' }))).toBe('INVALID_INPUT'); expect(await code(prj.saveProject(null, { name: 'Bad', start_on: '2027-03-01', due_on: '2027-01-01' }))).toBe('INVALID_INPUT');
    const pid = await prj.saveProject(null, { name: 'Store rollout', status: 'active', budget_minutes: 600, hourly_rate_fils: 15000 }); expect((await prj.projects())[0]!.code).toBe('PRJ-0001'); const t1 = await prj.saveTask(null, { project_id: pid, title: 'Install tills', assignee_id: 'u-maya' }); const t2 = await prj.saveTask(null, { project_id: pid, title: 'Train staff' });
    expect(await code(prj.saveTask(null, { project_id: pid, title: 'x', assignee_id: 'nobody' }))).toBe('INVALID_INPUT'); await as('u-maya'); expect(await code(prj.saveProject(null, { name: 'Nope' }))).toBe('FORBIDDEN'); expect(await code(prj.saveTask(null, { project_id: pid, title: 'Nope' }))).toBe('FORBIDDEN');
    expect((await prj.projects())[0]!.hourly_rate_fils).toBeNull(); await prj.setTaskStatus(t1, 'doing'); expect(await code(prj.setTaskStatus(t2, 'done'))).toBe('FORBIDDEN'); const today = new Date().toISOString().slice(0, 10);
    const e1 = await prj.logTime(pid, t1, today, 120, 'tills', true); const e2 = await prj.logTime(pid, null, today, 60, 'meeting', false); expect(await code(prj.logTime(pid, null, today, 0, '', true))).toBe('INVALID_INPUT'); expect(await code(prj.logTime(pid, null, '2999-01-01', 30, '', true))).toBe('INVALID_INPUT');
    await as('u-omar'); await prj.logTime(pid, null, today, 90, '', true); expect((await prj.time(pid)).length).toBe(1); expect(await code(prj.deleteTime(e1))).toBe('NOT_FOUND'); expect((await prj.summary(pid)).billable_fils).toBeNull();
    await as('u-karim'); expect((await prj.time(pid)).length).toBe(3); const s = await prj.summary(pid); expect([s.minutes, s.billable_minutes, s.billable_fils, s.tasks_done]).toEqual([270, 210, 52500, 0]); await prj.setTaskStatus(t1, 'done'); expect((await prj.summary(pid)).tasks_done).toBe(1);
    await prj.deleteTime(e2); expect((await prj.summary(pid)).minutes).toBe(210); await prj.saveProject(pid, { status: 'done' }); await as('u-maya'); expect(await code(prj.logTime(pid, null, today, 30, '', true))).toBe('PROJECT_CLOSED');
    await as('u-karim'); expect(await code(prj.saveProject(pid, { name: 'x' }, 99))).toBe('STALE_VERSION'); await prj.deleteTask(t2); expect((await prj.tasks(pid)).length).toBe(1); await as('u-sana'); expect(await code(prj.projects())).toBe('FORBIDDEN');
  });
});

import { fakeMarketing as mkt } from './books';
describe('marketing (demo)', () => {
  it('consent decides who is emailed; rights are separate; unsubscribe works and is safe to repeat', async () => {
    await as('u-maya'); const c = await mkt.saveCampaign(null, { name: 'Spring', subject: 'Spring offer', body: '20 percent off', audience: 'both' }); expect(await code(mkt.saveCampaign(null, { name: ' ' }))).toBe('INVALID_INPUT'); expect(await code(mkt.saveCampaign(null, { name: 'x', audience: 'all' as never }))).toBe('INVALID_INPUT');
    const a = await mkt.audience(c); expect(a.eligible).toBeGreaterThan(0); expect(a.not_eligible).toBeGreaterThanOrEqual(0); expect(await code(mkt.launch(c))).toBe('FORBIDDEN'); await as('u-omar'); expect(await code(mkt.saveCampaign(null, { name: 'Nope' }))).toBe('FORBIDDEN');
    await as('u-karim'); const empty = await mkt.saveCampaign(null, { name: 'Empty' }); expect(await code(mkt.launch(empty))).toBe('NOT_READY'); const n = await mkt.launch(c); expect(n).toBe(a.eligible); expect(await code(mkt.launch(c))).toBe('INVALID_STATE'); expect(await code(mkt.saveCampaign(c, { name: 'x' }))).toBe('LOCKED');
    expect((await mkt.campaigns()).find((x) => x.id === c)!.recipients).toBe(n);
    expect(await code(mkt.unsubscribe('nope'))).toBe('NOT_FOUND'); expect(await code(mkt.unsubscribe('0'.repeat(32)))).toBe('NOT_FOUND');
    const tokens = ((): string[] => JSON.parse(localStorage.getItem('bs:fake:books:v1')!).sends.map((s: { token: string }) => s.token))(); await mkt.unsubscribe(tokens[0]!); await mkt.unsubscribe(tokens[0]!); expect((await mkt.campaigns()).find((x) => x.id === c)!.unsubscribed).toBe(1);
    const c2 = await mkt.saveCampaign(null, { name: 'Second', subject: 's', body: 'b', audience: 'both' }); expect((await mkt.audience(c2)).eligible).toBe(n - 1); await mkt.cancel(c2); expect(await code(mkt.cancel(c2))).toBe('NOT_FOUND');
    await as('u-sana'); expect(await code(mkt.campaigns())).toBe('FORBIDDEN');
  });
});

import { fakeWarehouses as wh } from './warehouses';
describe('warehouses (demo)', () => {
  it('a main warehouse, transfers keep the company total, nothing moves that is not there, rights are separate', async () => {
    await as('u-reem'); const ws = await wh.warehouses(); const main = ws.find((w) => w.is_main)!; expect(main.code).toBe('MAIN');
    const v = (await wh.variants()).find((x) => x.on_hand >= 10)!; const dxb = await wh.saveWarehouse(null, { code: 'dxb', name_en: 'Dubai store' }); expect((await wh.warehouses()).find((w) => w.id === dxb)!.code).toBe('DXB');
    expect(await code(wh.saveWarehouse(null, { code: 'DXB', name_en: 'again' }))).toBe('DUPLICATE_CODE'); expect(await code(wh.saveWarehouse(null, { code: 'bad code', name_en: 'x' }))).toBe('INVALID_INPUT');
    const id = await wh.transfer({ from_id: main.id, to_id: dxb, lines: [{ variant_id: v.id, qty: 4 }] }); expect((await wh.transfers()).find((t) => t.id === id)!.number).toMatch(/^TR-\d{4}-\d{6}$/);
    const qty = async (w: string) => (await wh.stock(v.id)).find((s) => s.warehouse_id === w)?.qty; expect(await qty(dxb)).toBe(4); expect(await qty(main.id)).toBe(v.on_hand - 4); expect((await wh.variants()).find((x) => x.id === v.id)!.on_hand).toBe(v.on_hand);
    expect(await code(wh.transfer({ from_id: dxb, to_id: main.id, lines: [{ variant_id: v.id, qty: 5 }] }))).toBe('INSUFFICIENT_STOCK'); expect(await code(wh.transfer({ from_id: main.id, to_id: main.id, lines: [{ variant_id: v.id, qty: 1 }] }))).toBe('INVALID_INPUT');
    expect(await code(wh.saveWarehouse(dxb, { active: false }))).toBe('IN_USE'); expect(await code(wh.saveWarehouse(main.id, { active: false }))).toBe('IN_USE');
    await wh.transfer({ from_id: dxb, to_id: main.id, lines: [{ variant_id: v.id, qty: 4 }] }); expect(await qty(dxb)).toBeUndefined(); await wh.saveWarehouse(dxb, { active: false });
    await as('u-sana'); expect(await wh.transfers()).toEqual([]); expect(await code(wh.saveWarehouse(null, { code: 'X', name_en: 'x' }))).toBe('FORBIDDEN');
  });
});

import { fakeShop as sellShop } from './shop';
describe('selling from a chosen warehouse (demo)', () => {
  it('shoppers can buy only what the selling warehouse holds, a sale takes from it, and held stock cannot be moved out', async () => {
    await as('u-reem'); const main = (await wh.warehouses()).find((w) => w.is_main)!; const v = (await wh.variants()).find((x) => x.on_hand >= 10)!;
    const dxb = await wh.saveWarehouse(null, { code: 'sellw', name_en: 'Sell store' }); await wh.transfer({ from_id: main.id, to_id: dxb, lines: [{ variant_id: v.id, qty: 4 }] });
    const avail = async () => (await sellShop.catalog('gulf-trading')).products.flatMap((p) => p.variants).find((x) => x.id === v.id)!.available;
    const before = await avail(); await wh.setSellWarehouse(dxb); expect(await wh.sellWarehouse()).toBe(dxb); expect(await avail()).toBe(4);
    const c = await sellShop.checkout('gulf-trading', { lines: [{ variant_id: v.id, qty: 3 }], idempotency_key: 'sell-wh-key-1', customer: { name: 'A B', email: 'ab@mail.example' }, ship_to: { emirate: 'dubai', line1: 'x' } });
    expect(await avail()).toBe(1); await as('u-reem'); expect(await code(wh.transfer({ from_id: dxb, to_id: main.id, lines: [{ variant_id: v.id, qty: 2 }] }))).toBe('BELOW_RESERVED');
    await sellShop.simulateProvider(c.payment_ref, 'succeeded'); await as('u-reem'); expect((await wh.stock(v.id)).find((s) => s.warehouse_id === dxb)?.qty).toBe(1);
    await wh.setSellWarehouse(null); expect(await wh.sellWarehouse()).toBeNull(); expect(await avail()).toBe(before);
    await as('u-sana'); expect(await code(wh.setSellWarehouse(dxb))).toBe('FORBIDDEN');
  });
});

import { fakeHr as hr } from './hr';
describe('payroll in the ledger (demo)', () => {
  it('finalising a sheet books the month; the salary file books the payment once; the books balance', async () => {
    await as('u-hamad'); const id = await hr.savePaySheet('2026-10-01', [{ employee_id: 'e-fatma', basic_fils: 700_000, allowances_fils: 100_000, deductions_fils: 50_000, bank_routing: '' }]); expect((await acct.entries()).some((e) => e.source === 'payroll')).toBe(false);
    await hr.finalizePaySheet(id); const e = (await acct.entries()).find((x) => x.source === 'payroll')!; expect(e.entry_date).toBe('2026-10-31'); const ls = await acct.entryLines(e.id); expect(ls.reduce((n, l) => n + l.debit_fils, 0)).toBe(800_000); expect(ls.reduce((n, l) => n + l.credit_fils, 0)).toBe(800_000);
    expect((await acct.balanceSheet('2026-12-31')).balanced).toBe(true); expect((await acct.entries()).some((x) => x.source === 'payroll_payment')).toBe(false);
  });
});

import { fakeAssets as fa } from './assets';
import { depreciationAmount } from '@/core/ledger';
describe('fixed assets (demo)', () => {
  it('amounts add up; register, catch-up depreciation, disposal with a loss; the ledger follows and balances; rights', async () => {
    expect([0, 1, 2, 3].map((k) => depreciationAmount(1_000_000, 1, 4, k))).toEqual([249_999, 249_999, 249_999, 250_002]);
    await as('u-hamad'); expect(await code(fa.register({ name: '', cost_fils: 100, purchased_on: '2026-10-01', life_months: 5 }))).toBe('INVALID_INPUT'); expect(await code(fa.register({ name: 'x', cost_fils: 100, salvage_fils: 100, purchased_on: '2026-10-01', life_months: 5 }))).toBe('INVALID_INPUT');
    const id = await fa.register({ name: 'Van', cost_fils: 1_200_000, purchased_on: '2026-10-15', life_months: 12, paid_from: 'bank', vat_fils: 60_000 }); expect((await acct.entries()).some((e) => e.source === 'asset_purchase')).toBe(true);
    expect(await fa.depreciate('2026-11-30')).toBe(2); expect(await fa.depreciate('2026-11-30')).toBe(0); expect((await fa.assets())[0]!.accumulated_fils).toBe(200_000); expect(await code(fa.dispose(id, '2027-03-01', 0, 'bank'))).toBe('DEPRECIATION_DUE');
    await fa.dispose(id, '2026-12-10', 900_000, 'bank'); expect((await fa.assets())[0]!.status).toBe('disposed'); expect(await code(fa.dispose(id, '2026-12-11', 0, 'bank'))).toBe('INVALID_STATE');
    const e = (await acct.entries()).find((x) => x.source === 'asset_disposal')!; const ls = await acct.entryLines(e.id); expect(ls.reduce((n, l) => n + l.debit_fils, 0)).toBe(ls.reduce((n, l) => n + l.credit_fils, 0)); expect((await acct.balanceSheet('2026-12-31')).balanced).toBe(true);
    await as('u-sana'); expect(await code(fa.assets())).toBe('FORBIDDEN'); expect(await code(fa.register({ name: 'x', cost_fils: 100, purchased_on: '2026-10-01', life_months: 5 }))).toBe('FORBIDDEN');
  });
});

import { fakeBank as bk } from './bank';
describe('bank reconciliation (demo)', () => {
  it('import skips repeats; matches by amount; auto-match only when sure; booking a charge; summary; rights', async () => {
    await as('u-hamad'); const accts = await acct.accounts(); const bankA = accts.find((a) => a.system_key === 'bank')!; const eq = accts.find((a) => a.system_key === 'equity')!; const opex = accts.find((a) => a.system_key === 'opex')!;
    const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    await acct.postJournal(d(5), 'Customer transfer', [{ account_id: bankA.id, debit_fils: 500_000 }, { account_id: eq.id, credit_fils: 500_000 }]);
    const rows = [{ date: d(4), description: 'TRANSFER IN', reference: '', amount_fils: 500_000 }, { date: d(3), description: 'BANK CHARGE', reference: '', amount_fils: -2_500 }, { date: d(3), description: 'BANK CHARGE', reference: '', amount_fils: -2_500 }];
    expect(await bk.import(rows)).toEqual({ added: 3, skipped: 0 }); expect(await bk.import(rows)).toEqual({ added: 0, skipped: 3 }); expect(await code(bk.import([{ date: 'nope', description: '', reference: '', amount_fils: 5 }]))).toBe('INVALID_INPUT');
    expect(await bk.autoMatch()).toBe(1); const ls = await bk.lines(); expect(ls.filter((l) => l.status === 'matched')).toHaveLength(1); const fee = ls.find((l) => l.status === 'unmatched')!; expect(await code(bk.match(fee.id, ls.find((l) => l.status === 'matched')!.journal_line_id!))).toBe('AMOUNT_MISMATCH');
    await bk.book(fee.id, opex.id, 'Bank charge'); await bk.ignore((await bk.lines()).find((l) => l.status === 'unmatched')!.id); const s = await bk.summary(d(0)); expect(s.unmatched_statement_count).toBe(0);
    expect((await acct.balanceSheet(d(0))).balanced).toBe(true); const m = (await bk.lines()).find((l) => l.status === 'matched')!; await bk.unmatch(m.id); expect((await bk.lines()).find((l) => l.id === m.id)!.status).toBe('unmatched');
    await as('u-sana'); expect(await code(bk.lines())).toBe('FORBIDDEN'); expect(await code(bk.autoMatch())).toBe('FORBIDDEN');
  });
});

import { fakeInvoicing as inv } from './invoicing';
describe('invoicing (demo)', () => {
  it('draft totals, issue with number and ledger entry, receipts, void, from an accepted quote, rights', async () => {
    await as('u-hamad'); expect(await code(inv.save(null, { customer_name: 'x', lines: [] }))).toBe('INVALID_INPUT'); expect(await code(inv.save(null, { customer_name: 'x', customer_trn: '123', lines: [{ description: 'a', qty: 1, unit_price_fils: 1 }] }))).toBe('INVALID_INPUT');
    const id = await inv.save(null, { customer_name: 'Walk-in Co', lines: [{ description: 'Consulting', qty: 10, unit_price_fils: 50_000, discount_bp: 1000 }, { description: 'Travel', qty: 1, unit_price_fils: 25_000 }] });
    let i = (await inv.invoices()).find((x) => x.id === id)!; expect([i.subtotal_fils, i.vat_fils, i.total_fils, i.number]).toEqual([475_000, 23_750, 498_750, null]); expect((await acct.entries()).some((e) => e.source === 'invoice')).toBe(false);
    const num = await inv.issue(id); expect(num).toMatch(/^INV-\d{4}-\d{6}$/); expect(await code(inv.save(id, { notes: 'x' }))).toBe('LOCKED'); expect(await code(inv.issue(id))).toBe('INVALID_STATE'); expect((await acct.entries()).some((e) => e.source === 'invoice')).toBe(true);
    expect(await code(inv.pay(id, 498_751, 'bank'))).toBe('INVALID_AMOUNT'); await inv.pay(id, 200_000, 'bank', 'TT-1'); expect(await code(inv.void(id, 'oops'))).toBe('INVALID_STATE'); await inv.pay(id, 298_750, 'cash'); i = (await inv.invoices()).find((x) => x.id === id)!; expect(i.status).toBe('paid'); expect(await code(inv.pay(id, 1, 'bank'))).toBe('INVALID_STATE');
    const id2 = await inv.save(null, { customer_name: 'Void Co', lines: [{ description: 'Item', qty: 1, unit_price_fils: 10_000 }] }); await inv.issue(id2); expect(await code(inv.void(id2, ''))).toBe('REASON_REQUIRED'); await inv.void(id2, 'Issued in error'); expect((await inv.invoices()).find((x) => x.id === id2)!.status).toBe('void');
    expect((await acct.balanceSheet(today())).balanced).toBe(true); expect((await acct.entries()).filter((e) => e.source === 'reversal').length).toBeGreaterThanOrEqual(1);
    await as('u-sami'); expect((await inv.invoices()).length).toBeGreaterThan(0); expect(await code(inv.save(null, { customer_name: 'x', lines: [{ description: 'a', qty: 1, unit_price_fils: 1 }] }))).toBe('FORBIDDEN'); expect(await code(inv.pay(id, 1, 'bank'))).toBe('FORBIDDEN');
    await as('u-sana'); expect(await code(inv.invoices())).toBe('FORBIDDEN');
  });
});

describe('subscriptions (demo)', () => {
  it('recurring invoices: run, catch-up, auto issue, end date, pause, rights', async () => {
    await as('u-hamad'); const l = [{ description: 'Support', qty: 1, unit_price_fils: 100_000 }];
    const a = await inv.saveSubscription(null, { customer_name: 'Retainer Co', period: 'monthly', next_run: '2030-01-15', lines: l }); const b = await inv.saveSubscription(null, { customer_name: 'Auto Co', period: 'quarterly', next_run: '2030-01-01', end_date: '2030-05-01', auto_issue: true, lines: l });
    expect(await code(inv.saveSubscription(null, { customer_name: 'x', period: 'monthly', next_run: '2030-01-01', lines: [{ description: 'a', qty: 0, unit_price_fils: 1 }] }))).toBe('INVALID_INPUT');
    expect(await inv.runSubscriptions('2029-12-31')).toBe(0); expect(await inv.runSubscriptions('2030-01-20')).toBe(2); expect(await inv.runSubscriptions('2030-01-20')).toBe(0); expect(await inv.runSubscriptions('2030-04-20')).toBe(4);
    const s = await inv.subscriptions(); expect(s.find((x) => x.id === b)!.status).toBe('ended'); expect(s.find((x) => x.id === a)!.next_run).toBe('2030-05-15'); expect((await inv.invoices()).some((i) => i.subscription_id === b && i.status === 'issued')).toBe(true);
    await inv.setSubscriptionStatus(a, 'paused'); expect(await inv.runSubscriptions('2031-01-01')).toBe(0); expect(await code(inv.setSubscriptionStatus(b, 'active'))).toBe('INVALID_STATE');
    await as('u-sami'); expect((await inv.subscriptions()).length).toBe(2); expect(await code(inv.runSubscriptions())).toBe('FORBIDDEN');
  });
});

import { fakeDesk as kbDesk, fakePortal as kbPortal } from './desk';
describe('knowledge base (demo)', () => {
  it('drafts, publish rights, audience, public list, rights', async () => {
    await as('u-karim'); const pub = await kbDesk.saveArticle(null, { title_en: 'Reset password', body_en: 'Use the link.', audience: 'public', status: 'published' }); const draft = await kbDesk.saveArticle(null, { title_en: 'WIP', body_en: 'x', audience: 'public' }); const staff = await kbDesk.saveArticle(null, { title_en: 'Internal', body_en: 'x', status: 'published' });
    expect(await code(kbDesk.saveArticle(null, { title_en: '', body_en: 'x' }))).toBe('INVALID_INPUT'); expect((await kbDesk.articles()).length).toBe(3); expect(await code(kbDesk.saveArticle(pub, { body_en: 'y' }, 99))).toBe('STALE_VERSION');
    await kbDesk.savePortal(true, 'help-x').catch(() => undefined); await as('u-noura'); await kbDesk.savePortal(true, 'help-x'); const open = await kbPortal.articles('help-x'); expect(open.map((a) => a.title_en)).toEqual(['Reset password']);
    await as('u-karim'); await kbDesk.deleteArticle(draft); await kbDesk.deleteArticle(staff); await kbDesk.deleteArticle(pub); expect((await kbDesk.articles()).length).toBe(0);
    await as('u-sana'); expect(await code(kbDesk.articles())).toBe('FORBIDDEN'); expect(await code(kbDesk.saveArticle(null, { title_en: 'x', body_en: 'x' }))).toBe('FORBIDDEN');
  });
});

import { fakeEsign as es } from './esign';
describe('e-signature (demo)', () => {
  it('request, public view, name check, consent, once, decline, cancel, rights', async () => {
    await as('u-karim'); expect(await code(es.create({ kind: 'document', title: '', body: 'x', signer_name: 'A', signer_email: 'a@b.co' }))).toBe('INVALID_INPUT'); expect(await code(es.create({ kind: 'document', title: 't', body: 'x', signer_name: 'A', signer_email: 'nope' }))).toBe('INVALID_INPUT');
    const id = await es.create({ kind: 'document', title: 'NDA', body: 'Keep it secret.', signer_name: 'Sara Partner', signer_email: 'Sara@Example.test' }); const r = (await es.requests()).find((x) => x.id === id)!; expect([r.signer_email, r.status, r.body_sha256.length]).toEqual(['sara@example.test', 'pending', 64]);
    expect((await es.view(r.token)).status).toBe('pending'); expect(await code(es.view('0'.repeat(32)))).toBe('NOT_FOUND'); expect(await code(es.sign(r.token, 'Sara Partner', false))).toBe('CONSENT_REQUIRED'); expect(await code(es.sign(r.token, 'Someone Else', true))).toBe('NAME_MISMATCH');
    await es.sign(r.token, '  sara   PARTNER ', true); expect((await es.view(r.token)).signed_name).toBe('sara PARTNER'); expect(await code(es.sign(r.token, 'Sara Partner', true))).toBe('ALREADY_SIGNED'); expect(await code(es.decline(r.token, 'no'))).toBe('INVALID_STATE');
    const id2 = await es.create({ kind: 'document', title: 'B', body: 'x', signer_name: 'Bo Lee', signer_email: 'bo@example.test' }); const r2 = (await es.requests()).find((x) => x.id === id2)!; await es.decline(r2.token, 'Price'); expect((await es.requests()).find((x) => x.id === id2)!.decline_reason).toBe('Price');
    const id3 = await es.create({ kind: 'document', title: 'C', body: 'x', signer_name: 'Cy Lo', signer_email: 'cy@example.test' }); await es.cancel(id3); expect(await code(es.cancel(id3))).toBe('INVALID_STATE');
    const q = (await es.quotes())[0]; if (q) { const qid = await es.create({ kind: 'quote', quote_id: q.id, signer_name: 'Omar C', signer_email: 'o@example.test' }); expect((await es.requests()).find((x) => x.id === qid)!.body).toContain('Total AED'); }
    await as('u-sana'); expect(await code(es.requests())).toBe('FORBIDDEN'); expect(await code(es.create({ kind: 'document', title: 't', body: 'x', signer_name: 'A', signer_email: 'a@b.co' }))).toBe('FORBIDDEN');
  });
});

describe('credit notes and reminders (demo)', () => {
  it('partial credit, limits, settled by paid plus credited, void blocked, reminders weekly', async () => {
    await as('u-hamad'); const id = await inv.save(null, { customer_name: 'Credit Co', lines: [{ description: 'Goods', qty: 10, unit_price_fils: 10_000 }] }); await inv.issue(id);
    expect(await code(inv.createCreditNote(id, 20_000, ''))).toBe('REASON_REQUIRED'); expect(await code(inv.createCreditNote(id, 100_001, 'x'))).toBe('INVALID_AMOUNT'); const n = await inv.createCreditNote(id, 20_000, 'Damaged'); expect(n).toMatch(/^CN-\d{4}-\d{6}$/);
    expect((await inv.invoices()).find((x) => x.id === id)!.credited_fils).toBe(21_000); expect(await code(inv.void(id, 'x'))).toBe('INVALID_STATE'); expect(await code(inv.pay(id, 84_001, 'bank'))).toBe('INVALID_AMOUNT'); await inv.pay(id, 84_000, 'bank'); expect((await inv.invoices()).find((x) => x.id === id)!.status).toBe('paid');
    expect((await acct.entries()).some((e) => e.source === 'credit_note')).toBe(true); expect((await acct.balanceSheet(today())).balanced).toBe(true);
    const o = await inv.save(null, { customer_name: 'Late Co', lines: [{ description: 'x', qty: 1, unit_price_fils: 10_000 }] }); await inv.issue(o); await inv.setEmail(o, 'Late@Example.test'); expect(await code(inv.setEmail(o, 'bad'))).toBe('INVALID_INPUT');
    const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); expect(await inv.remind(d(0))).toBe(0); expect(await inv.remind(d(40))).toBe(1); expect(await inv.remind(d(41))).toBe(0); expect(await inv.remind(d(48))).toBe(1);
    await as('u-sami'); expect(await code(inv.remind())).toBe('FORBIDDEN');
  });
});

import { fakeApi as capi } from './index';
describe('teams (demo)', () => {
  it('only an administrator manages teams; members share CRM records; leaving ends it', async () => {
    await as('u-noura'); const id = await capi.saveTeam(null, 'Sales A', true); expect(await code(capi.saveTeam(null, ' sales a ', true))).toBe('DUPLICATE_NAME'); expect(await code(capi.saveTeam(null, '', true))).toBe('INVALID_INPUT'); expect(await code(capi.setTeamMembers(id, ['nope']))).toBe('INVALID_INPUT');
    await as('u-maya'); const lid = await capi.create('lead', { last_name: 'TeamShared' }); await as('u-omar'); expect((await capi.list('lead')).some((l) => l.id === lid)).toBe(false); expect(await code(capi.teams())).toBe('FORBIDDEN');
    await as('u-noura'); await capi.setTeamMembers(id, ['u-maya', 'u-omar']); await as('u-omar'); expect((await capi.list('lead')).some((l) => l.id === lid)).toBe(true);
    await as('u-noura'); await capi.saveTeam(id, 'Sales A', false); await as('u-omar'); expect((await capi.list('lead')).some((l) => l.id === lid)).toBe(false);
    await as('u-noura'); await capi.deleteTeam(id); expect((await capi.teams()).length).toBe(0); await capi.remove('lead', lid);
  });
});

describe('page layouts (demo)', () => {
  it('administrator saves a default and a role layout, validation, rights', async () => {
    await as('u-noura'); const roleId = (await capi.roles())[0]!.id; expect(await code(capi.saveLayout('lead', null, []))).toBe('INVALID_INPUT'); expect(await code(capi.saveLayout('lead', null, [{ key: 'Bad Key' }]))).toBe('INVALID_INPUT'); expect(await code(capi.saveLayout('invoice', null, [{ key: 'a' }]))).toBe('INVALID_INPUT');
    const id = await capi.saveLayout('lead', null, [{ key: 'email', required: true }]); expect(await capi.saveLayout('lead', null, [{ key: 'last_name' }])).toBe(id); await capi.saveLayout('lead', roleId, [{ key: 'city', hidden: true }]); expect((await capi.layouts()).filter((l) => l.object === 'lead').length).toBe(2);
    await as('u-maya'); expect((await capi.layouts()).length).toBe(2); expect(await code(capi.saveLayout('lead', null, [{ key: 'a' }]))).toBe('FORBIDDEN'); expect(await code(capi.deleteLayout('lead', null))).toBe('FORBIDDEN');
    await as('u-noura'); await capi.deleteLayout('lead', roleId); await capi.deleteLayout('lead', null); expect((await capi.layouts()).length).toBe(0); expect(await code(capi.deleteLayout('lead', null))).toBe('NOT_FOUND');
  });
});

describe('tags and segments (demo)', () => {
  it('tag, list, rules, preview, static members, rights', async () => {
    await as('u-maya'); const lid = await capi.create('lead', { last_name: 'SegA', city: 'Dubai' }); const l2 = await capi.create('lead', { last_name: 'SegB', city: 'Sharjah' });
    const tg = await capi.saveTag(null, 'VIP', '#aa3300'); expect(await code(capi.saveTag(null, ' vip ', '#aa3300'))).toBe('DUPLICATE_NAME'); expect(await code(capi.saveTag(null, 'x', 'red'))).toBe('INVALID_INPUT');
    expect(await capi.applyTag(tg, 'lead', [lid], true)).toBe(1); expect((await capi.recordTags('lead'))[lid]).toEqual([tg]); expect((await capi.tags()).find((t) => t.id === tg)!.uses).toBe(1);
    const dyn = await capi.saveSegment(null, { name: 'Dubai VIP', object: 'lead', kind: 'dynamic', rules: [{ field: 'city', op: 'eq', value: 'Dubai' }, { field: 'tag', op: 'has', value: 'vip' }] });
    expect((await capi.segmentMembers(dyn)).map((r) => r.id)).toEqual([lid]); expect((await capi.previewSegment('lead', [{ field: 'city', op: 'eq', value: 'Sharjah' }])).sample.some((r) => r.id === l2)).toBe(true);
    expect(await code(capi.saveSegment(null, { name: 'x', object: 'lead', kind: 'dynamic', rules: [] }))).toBe('INVALID_INPUT'); expect(await code(capi.saveSegment(null, { name: 'dubai vip', object: 'lead', kind: 'static', rules: [] }))).toBe('DUPLICATE_NAME');
    const st = await capi.saveSegment(null, { name: 'Hand', object: 'lead', kind: 'static', rules: [] }); expect(await code(capi.setSegmentMembers(dyn, [lid]))).toBe('INVALID_STATE'); await capi.setSegmentMembers(st, [l2]); expect((await capi.segmentMembers(st)).map((r) => r.id)).toEqual([l2]);
    await as('u-omar'); expect((await capi.recordTags('lead'))[lid]).toBeUndefined(); expect(await code(capi.applyTag(tg, 'lead', [lid], false))).not.toBeNull(); expect((await capi.segmentMembers(dyn).catch(() => [])).length).toBe(0);
    await as('u-noura'); await capi.deleteTag(tg); expect((await capi.recordTags('lead'))[lid]).toBeUndefined(); await capi.deleteSegment(dyn); await capi.deleteSegment(st); await capi.remove('lead', lid); await capi.remove('lead', l2);
  });
});

describe('duplicate review and merge (demo)', () => {
  it('pairs, merge with copied fields and relinks, undo, redirect, rights, dismiss', async () => {
    await as('u-noura'); const m = await capi.create('contact', { first_name: 'Dina', last_name: 'Merge', phone: '+971500009911' }); const l = await capi.create('contact', { first_name: 'Dina', last_name: 'Merge', email: 'dina.merge@example.ae', phone: '+971500009911' });
    const act = await capi.create('activity', { kind: 'call', subject: 'Call Dina', related_type: 'contact', related_id: l }); const tg = await capi.saveTag(null, 'MergeTag', '#112233'); await capi.applyTag(tg, 'contact', [l], true);
    expect((await capi.duplicatePairs('contact')).some((p) => [p.a.id, p.b.id].sort().join() === [m, l].sort().join())).toBe(true);
    expect(await code(capi.mergeRecords('contact', m, m, []))).toBe('INVALID_INPUT'); expect(await code(capi.mergeRecords('contact', m, l, ['id']))).toBe('INVALID_INPUT');
    const g = await capi.mergeRecords('contact', m, l, ['email', 'phone']); expect((await capi.get('contact', m)).email).toBe('dina.merge@example.ae'); expect(await code(capi.get('contact', l))).toBe('NOT_FOUND'); expect((await capi.get('activity', act)).related_id).toBe(m); expect((await capi.recordTags('contact'))[m]).toEqual([tg]);
    expect(await capi.mergeRedirect('contact', l)).toBe(m); expect((await capi.merges())[0]!.can_undo).toBe(true);
    await capi.undoMerge(g); expect((await capi.get('contact', l)).email).toBe('dina.merge@example.ae'); expect((await capi.get('contact', m)).email).toBe(''); expect((await capi.get('activity', act)).related_id).toBe(l); expect(await capi.mergeRedirect('contact', l)).toBeNull(); expect(await code(capi.undoMerge(g))).toBe('INVALID_STATE');
    await capi.dismissDuplicate('contact', l, m); expect((await capi.duplicatePairs('contact')).some((p) => [p.a.id, p.b.id].includes(m) && [p.a.id, p.b.id].includes(l))).toBe(false);
    await as('u-omar'); expect(await code(capi.mergeRecords('contact', m, l, []))).toBe('FORBIDDEN'); await as('u-noura'); await capi.deleteTag(tg); await capi.remove('contact', m); await capi.remove('contact', l);
  });
});

describe('approvals (demo)', () => {
  it('rule gates sending; request locks; manager decides; change needs a new approval', async () => {
    await as('u-noura'); const rule = await capi.saveApprovalRule(null, { name: 'Discount over 15%', min_discount_bp: 1500, min_total_fils: null, approver_kind: 'manager', approver_user_id: null, active: true });
    expect(await code(capi.saveApprovalRule(null, { name: 'x', min_discount_bp: null, min_total_fils: null, approver_kind: 'admin', approver_user_id: null, active: true }))).toBe('INVALID_INPUT'); expect(await code(capi.saveApprovalRule(null, { name: ' discount over 15% ', min_discount_bp: 1500, min_total_fils: null, approver_kind: 'admin', approver_user_id: null, active: true }))).toBe('DUPLICATE_NAME');
    await as('u-maya'); expect(await code(capi.saveApprovalRule(null, { name: 'y', min_discount_bp: 1, min_total_fils: null, approver_kind: 'admin', approver_user_id: null, active: true }))).toBe('FORBIDDEN');
    const opp = (await capi.list('opportunity'))[0]!; const qid = await capi.saveQuote(null, { opportunity_id: opp.id, discount_bp: 0, shipping_fils: 0, lines: [{ product_id: null, description: 'Big', qty: 1, unit_price: 100000, discount_bp: 2000 }] });
    expect((await capi.quoteApproval(qid))!.needed).toBe(true); const v1 = (await capi.get('quote', qid)).version as number; expect(await code(capi.setQuoteStatus(qid, 'sent', v1))).toBe('APPROVAL_REQUIRED');
    const req = await capi.requestApproval(qid, 'Strategic'); expect(await code(capi.requestApproval(qid, ''))).toBe('INVALID_STATE'); expect(await code(capi.saveQuote(qid, { opportunity_id: opp.id, discount_bp: 0, shipping_fils: 0, lines: [{ product_id: null, description: 'Big', qty: 1, unit_price: 100000, discount_bp: 0 }] }, v1))).toBe('APPROVAL_PENDING'); expect(await code(capi.decideApproval(req, true, ''))).toBe('FORBIDDEN');
    await as('u-omar'); expect((await capi.approvals()).length).toBe(0); expect(await code(capi.decideApproval(req, true, ''))).toBe('NOT_FOUND');
    await as('u-karim'); expect((await capi.approvals())[0]!.can_decide).toBe(true); expect(await code(capi.decideApproval(req, false, ''))).toBe('NOTE_REQUIRED'); await capi.decideApproval(req, true, 'ok'); expect(await code(capi.decideApproval(req, true, ''))).toBe('INVALID_STATE');
    await as('u-maya'); expect((await capi.quoteApproval(qid))!.approved).toBe(true); const v2 = await capi.setQuoteStatus(qid, 'sent', v1); await capi.setQuoteStatus(qid, 'draft', v2);
    await as('u-noura'); await capi.deleteApprovalRule(rule); expect((await capi.approvalRules()).length).toBe(0);
  });
});

describe('booking (demo)', () => {
  it('setup, public booking, double-booking, waitlist offer, change and cancel by link', async () => { await bookingScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('studio (demo)', () => {
  it('kit, template with locked zones, versions, permissions', async () => { await studioScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('loyalty (demo)', () => {
  it('module switches and delegated access managers', async () => { await accessScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : w === 'staff' ? 'u-maya' : 'u-omar'), code); });
  it('points, tiers, packages, wallet, permissions', async () => { await loyaltyScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('inbox (demo)', () => {
  it('templates, chatbot, threads, replies, permissions', async () => { await inboxScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('outreach (demo)', () => {
  it('cadences, forms, reviews, permissions', async () => { await outreachScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('collaboration (demo)', () => {
  it('calls, meetings, chat, permissions', async () => { await collabScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('automation (demo)', () => {
  it('keys, webhooks, alerts, territories', async () => { await automationScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});

describe('platform (demo)', () => {
  it('integrations, sms, backups, sandbox, contact api', async () => { await platformScenario(fakeApi, (w) => as(w === 'admin' ? 'u-noura' : 'u-maya'), code); });
});
