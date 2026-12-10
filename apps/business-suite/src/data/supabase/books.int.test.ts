import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port)('Supabase adapter (purchasing and accounting) against the real database', () => {
  let k: Kit; const today = () => new Date().toISOString().slice(0, 10);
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

describe.skipIf(!port)('Supabase adapter (manufacturing) against the real database', () => {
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
