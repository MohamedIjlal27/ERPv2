import { beforeAll, describe, expect, it } from 'vitest';
import { signEvent } from '@/core/psp';
import type { CheckoutInput } from '../shopTypes';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
const SLUG = 'gulf-trading';
const input = (lines: { variant_id: string; qty: number }[], key: string, o: Partial<CheckoutInput> = {}): CheckoutInput => ({ lines, idempotency_key: key, customer: { name: 'Rana Buyer', email: 'buyer@mail.example', phone: '+971500000300' }, ship_to: { emirate: 'dubai', area: 'Marina', line1: 'Villa 12' }, ...o });

describe.skipIf(!port)('SQL adapter (shop and payments) against the real database', () => {
  let k: Kit; const v: Record<string, string> = {};
  const stockOf = async (sku: string) => { await k.as('karim@demo.ae'); return (await k.shop.inventory()).find((r) => r.sku === sku)!; };
  beforeAll(async () => {
    k = makeKit(port); await k.as('karim@demo.ae');
    await k.shop.saveProduct(null, { name_en: 'House blend', name_ar: 'خلطة المنزل', status: 'active', variants: [{ sku: 'HB-1KG', price_fils: 10_000, cost_fils: 6000 }, { sku: 'HB-250', price_fils: 3000, cost_fils: 1800 }] });
    await k.shop.saveProduct(null, { name_en: 'Limited roast', status: 'active', variants: [{ sku: 'LR-1', price_fils: 5000, cost_fils: 2500 }] });
    await k.shop.saveProduct(null, { name_en: 'Draft thing', status: 'draft', variants: [{ sku: 'DR-1', price_fils: 1000 }] });
    for (const p of await k.shop.products()) for (const x of p.variants) v[x.sku] = x.id;
    await k.shop.adjustStock(v['HB-1KG']!, 10, 'receive'); await k.shop.adjustStock(v['HB-250']!, 20, 'receive'); await k.shop.adjustStock(v['LR-1']!, 1, 'receive'); await k.shop.adjustStock(v['DR-1']!, 5, 'receive');
    await k.shop.savePromotion(null, { code: 'SAVE10', kind: 'percent', value: 1000 });
  });

  it('serves the public storefront without signing in: active products only, no cost, closed shops refused', async () => {
    k.anon(); const c = await k.shop.catalog(SLUG); expect(c.store_name).toContain('Gulf'); expect(c.products.map((p) => p.name_en).sort()).toEqual(['House blend', 'Limited roast']); expect(JSON.stringify(c)).not.toContain('cost'); expect(c.zones.length).toBe(3);
    expect(c.products.find((p) => p.name_en === 'House blend')!.variants.find((x) => x.sku === 'HB-1KG')!.available).toBe(10); expect(await k.code(k.shop.catalog('nope'))).toBe('SHOP_CLOSED');
  });

  it('prices with 5% VAT, shipping zones and codes exactly as the app does', async () => {
    k.anon(); const q = await k.shop.quote(SLUG, [{ variant_id: v['HB-1KG']!, qty: 1 }], '', 'dubai'); expect(q.vat_fils).toBe(575); expect(q.total_fils).toBe(12_075);
    expect((await k.shop.quote(SLUG, [{ variant_id: v['HB-1KG']!, qty: 1 }], 'save10', 'dubai')).total_fils).toBe(11_025); expect((await k.shop.quote(SLUG, [{ variant_id: v['HB-1KG']!, qty: 2 }], '', 'dubai')).shipping_fils).toBe(0);
    expect(await k.code(k.shop.quote(SLUG, [{ variant_id: v['HB-1KG']!, qty: 1 }], '', 'narnia'))).toBe('NO_SHIPPING'); expect(await k.code(k.shop.quote(SLUG, [{ variant_id: v['DR-1']!, qty: 1 }], '', 'dubai'))).toBe('UNKNOWN_VARIANT'); expect(await k.code(k.shop.quote(SLUG, [{ variant_id: v['HB-1KG']!, qty: 50 }], '', 'dubai'))).toBe('OUT_OF_STOCK');
  });

  it('checkout is idempotent, reserves stock, sends the shopper to a payment page, and the last unit goes to one buyer', async () => {
    k.anon(); const o = await k.shop.checkout(SLUG, input([{ variant_id: v['HB-1KG']!, qty: 2 }], 'key-order-0001')); expect(o.number).toMatch(/^SO-\d{4}-\d{6}$/); expect(o.total_fils).toBe(21_000); expect(o.payment_url).toBe(`/pay/${o.payment_ref}`);
    expect((await k.shop.checkout(SLUG, input([{ variant_id: v['HB-1KG']!, qty: 2 }], 'key-order-0001'))).repeat).toBe(true);
    expect(await k.code(k.shop.checkout(SLUG, input([{ variant_id: v['HB-250']!, qty: 1 }], 'short')))).toBe('INVALID_INPUT'); expect(await k.code(k.shop.checkout(SLUG, input([{ variant_id: v['HB-250']!, qty: 1 }], 'key-order-0002', { customer: { name: 'A', email: 'nope' } })))).toBe('INVALID_INPUT');
    await k.shop.checkout(SLUG, input([{ variant_id: v['LR-1']!, qty: 1 }], 'key-order-0003', { customer: { name: 'Second', email: 'second@mail.example' } })); expect(await k.code(k.shop.checkout(SLUG, input([{ variant_id: v['LR-1']!, qty: 1 }], 'key-order-0004', { customer: { name: 'Third', email: 'third@mail.example' } })))).toBe('OUT_OF_STOCK');
    const s = await stockOf('HB-1KG'); expect(s.reserved).toBe(2); expect(s.on_hand).toBe(10); k.anon(); const info = await k.shop.hostedPay(o.payment_ref); expect(info.amount_fils).toBe(21_000); expect(info.status).toBe('created');
    expect((await k.shop.lookup(SLUG, o.number, 'BUYER@mail.example')).status).toBe('pending_payment'); expect(await k.code(k.shop.lookup(SLUG, o.number, 'x@y.example'))).toBe('NOT_FOUND');
  });

  it('payments: a bad or old signature changes nothing; failure keeps the reservation; success takes stock once; repeats do nothing', async () => {
    k.anon(); const o = await k.shop.checkout(SLUG, input([{ variant_id: v['HB-250']!, qty: 3 }], 'key-order-0005')); const ts = Math.floor(Date.now() / 1000); const body = JSON.stringify({ id: 'evt-a', ref: o.payment_ref, result: 'succeeded', amount_fils: o.total_fils, ts });
    expect(await k.code(k.shop.webhook(body, 'deadbeef', ts))).toBe('BAD_SIGNATURE'); const oldTs = ts - 3600; expect(await k.code(k.shop.webhook(body, await signEvent(body, oldTs, 'test-secret'), oldTs))).toBe('BAD_SIGNATURE');
    expect(await k.shop.simulateProvider(o.payment_ref, 'failed')).toBe('failed'); expect((await stockOf('HB-250')).reserved).toBe(3);
    const wrong = JSON.stringify({ id: 'evt-b', ref: o.payment_ref, result: 'succeeded', amount_fils: 1, ts }); expect(await k.shop.webhook(wrong, await signEvent(wrong, ts, 'test-secret'), ts)).toBe('amount_mismatch');
    k.anon(); expect(await k.shop.simulateProvider(o.payment_ref, 'succeeded')).toBe('paid'); const s = await stockOf('HB-250'); expect(s.on_hand).toBe(17); expect(s.reserved).toBe(0);
    k.anon(); const sig = await signEvent(body, ts, 'test-secret'); expect(await k.shop.webhook(body, sig, ts)).toBe('already_paid'); expect(await k.shop.webhook(body, sig, ts)).toBe('duplicate'); expect((await stockOf('HB-250')).on_hand).toBe(17);
  });

  it('staff move an order along with a tracking number, staff cannot refund, a manager can with a reason and restock', async () => {
    await k.as('karim@demo.ae'); const ord = (await k.shop.orders()).find((o) => o.status === 'paid')!; expect(ord.total_fils).toBeGreaterThan(0);
    await k.as('maya@demo.ae'); expect(await k.code(k.shop.setStatus(ord.id, 'delivered', ord.version))).toBe('INVALID_TRANSITION'); expect(await k.code(k.shop.setStatus(ord.id, 'packed', 99))).toBe('STALE_VERSION');
    await k.shop.setStatus(ord.id, 'packed', ord.version); const o2 = (await k.shop.orders()).find((o) => o.id === ord.id)!; expect(await k.code(k.shop.setStatus(ord.id, 'shipped', o2.version))).toBe('TRACKING_REQUIRED');
    await k.shop.setStatus(ord.id, 'shipped', o2.version, { carrier: 'Courier', tracking: 'LC-1' }); const o3 = (await k.shop.orders()).find((o) => o.id === ord.id)!; await k.shop.setStatus(ord.id, 'delivered', o3.version);
    expect((await k.shop.fulfilment(ord.id))?.tracking).toBe('LC-1'); expect((await k.shop.orderEvents(ord.id)).map((e) => e.kind)).toContain('shipped'); expect(await k.code(k.shop.refund(ord.id, true, 'x'))).toBe('FORBIDDEN');
    await k.as('karim@demo.ae'); expect(await k.code(k.shop.refund(ord.id, true, ''))).toBe('REASON_REQUIRED'); const before = (await k.shop.inventory()).find((r) => r.sku === 'HB-250')!.on_hand; await k.shop.refund(ord.id, true, 'returned'); expect((await k.shop.inventory()).find((r) => r.sku === 'HB-250')!.on_hand).toBe(before + 3);
    expect((await k.shop.orders()).find((o) => o.id === ord.id)?.payment_status).toBe('refunded'); expect(await k.code(k.shop.refund(ord.id, true, 'again'))).toBe('INVALID_STATE');
  });

  it('cost is hidden from staff; people without shop rights see nothing', async () => {
    await k.as('karim@demo.ae'); expect((await k.shop.products()).some((p) => p.variants.some((x) => x.cost_fils === 6000))).toBe(true); expect((await k.shop.me()).canCost).toBe(true);
    await k.as('maya@demo.ae'); expect((await k.shop.products()).every((p) => p.variants.every((x) => x.cost_fils === null))).toBe(true); expect((await k.shop.me()).canCost).toBe(false); expect(await k.code(k.shop.saveProduct(null, { name_en: 'x' }))).toBe('FORBIDDEN');
    await k.as('omar@demo.ae'); expect(await k.code(k.shop.orders())).toBe('FORBIDDEN'); expect((await k.shop.me()).canOrders).toBe(false);
  });

  it('stock rules, promotions, delivery zones and settings are validated by the database', async () => {
    await k.as('karim@demo.ae'); expect(await k.code(k.shop.adjustStock(v['HB-1KG']!, -1, 'adjust', ''))).toBe('REASON_REQUIRED'); expect(await k.code(k.shop.adjustStock(v['HB-1KG']!, -50, 'adjust', 'recount'))).toBe('BELOW_RESERVED');
    expect(await k.code(k.shop.savePromotion(null, { code: 'BAD', kind: 'percent', value: 20_000 }))).toBe('INVALID_INPUT'); expect(await k.code(k.shop.savePromotion(null, { code: 'save10', kind: 'fixed', value: 1 }))).toBe('DUPLICATE_CODE');
    expect(await k.code(k.shop.saveZone(null, { name_en: 'x', emirates: [], rate_fils: 1 }))).toBe('INVALID_INPUT'); const zid = await k.shop.saveZone(null, { name_en: 'Test zone', emirates: ['dubai'], rate_fils: 500, eta_min: 1, eta_max: 2 }); expect((await k.shop.zones()).find((z) => z.id === zid)?.eta_max).toBe(2);
    expect(await k.code(k.shop.saveCategory('00000000-0000-0000-0000-0000000000aa', { name_en: 'x' }))).toBe('NOT_FOUND'); expect((await k.shop.settings()).slug).toBe(SLUG); expect(await k.code(k.shop.saveSettings({ slug: 'A' }))).toBe('INVALID_INPUT');
  });

  it('the reservation sweep: allowed for a person who may change shop settings, refused to staff', async () => {
    await k.as('maya@demo.ae'); expect(await k.code(k.shop.sweep())).toBe('FORBIDDEN'); await k.as('karim@demo.ae'); expect(typeof (await k.shop.sweep())).toBe('number');
  });

  it('customers: export, erase refused while an order is open, and the optional CRM link stays off until switched on', async () => {
    await k.as('karim@demo.ae'); const c = (await k.shop.customers()).find((x) => x.email === 'buyer@mail.example')!; expect(((await k.shop.exportCustomer(c.id)) as { customer: { email: string } }).customer.email).toBe('buyer@mail.example');
    expect(await k.code(k.shop.anonymiseCustomer(c.id))).toBe('OPEN_ORDERS'); expect(await k.code(k.shop.linkContact(c.id, null))).toBe('LINK_DISABLED'); expect((await k.shop.me()).linkEnabled).toBe(false);
    await k.as('maya@demo.ae'); expect(await k.code(k.shop.anonymiseCustomer(c.id))).toBe('FORBIDDEN');
  });

  it('reports count paid orders, VAT and low stock, and stock value only for people who may see cost', async () => {
    k.anon(); const fresh = await k.shop.checkout(SLUG, input([{ variant_id: v['HB-250']!, qty: 1 }], 'key-order-0099', { customer: { name: 'Report Buyer', email: 'report@mail.example' } })); await k.shop.simulateProvider(fresh.payment_ref, 'succeeded');
    await k.as('karim@demo.ae'); const r = await k.shop.report(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10), new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10)); expect(r.orders).toBeGreaterThan(0); expect(r.by_product.length).toBeGreaterThan(0); expect(r.stock_value_cost_fils).toBeGreaterThan(0); expect(await k.code(k.shop.report('2026-12-31', '2026-12-01'))).toBe('INVALID_INPUT');
    await k.as('maya@demo.ae'); expect(await k.code(k.shop.report('2020-01-01', '2026-12-31'))).toBe('FORBIDDEN');
  });

  it('another company sees none of our shop', async () => {
    await k.as('bea@other.ae'); expect(await k.shop.orders().catch(() => [])).toEqual([]); expect((await k.shop.products().catch(() => [])).length).toBe(0); k.anon(); expect(await k.code(k.shop.catalog('shop-nothere'))).toBe('SHOP_CLOSED');
  });

  it('weight tiers, express, cash on delivery and stacking work through the adapter', async () => {
    await k.as('karim@demo.ae'); await k.shop.saveZone(null, { name_en: 'Tiered', emirates: ['fujairah'], rate_fils: 100, free_over_fils: null, eta_min: 1, eta_max: 2, active: true, weight_tiers: [{ up_to_g: 1000, rate_fils: 1000 }, { up_to_g: 5000, rate_fils: 2000 }], express_extra_fils: 2500, cod_fee_fils: 1000, cod_max_fils: 60000 });
    const pid = await k.shop.saveProduct(null, { name_en: 'Weighed beans', status: 'active', variants: [{ sku: 'WB-1', price_fils: 10_000, weight_g: 500 }] }); void pid;
    const wb = (await k.shop.products()).flatMap((p) => p.variants).find((x) => x.sku === 'WB-1')!; await k.shop.adjustStock(wb.id, 20, 'receive');
    const line = [{ variant_id: wb.id, qty: 1 }]; k.anon();
    expect((await k.shop.quote(SLUG, line, '', 'fujairah')).shipping_fils).toBe(1000); expect((await k.shop.quote(SLUG, [{ variant_id: wb.id, qty: 4 }], '', 'fujairah')).shipping_fils).toBe(2000);
    expect((await k.shop.quote(SLUG, line, '', 'fujairah', { method: 'express' })).shipping_fils).toBe(3500); expect((await k.shop.quote(SLUG, line, '', 'fujairah', { cod: true })).total_fils).toBe(12600);
    expect(await k.code(k.shop.quote(SLUG, line, '', 'fujairah', { method: 'teleport' as never }))).toBe('INVALID_INPUT');
    const r = await k.shop.checkout(SLUG, input(line, 'cod-int-0001', { payment_method: 'cod', method: 'express', ship_to: { emirate: 'fujairah', line1: 'Villa 4' } })); expect(r.cod).toBe(true);
    await k.as('karim@demo.ae'); let o = (await k.shop.orders()).find((x) => x.id === r.order_id)!; expect([o.status, o.payment_status, o.payment_method, o.delivery_method, o.cod_fee_fils]).toEqual(['paid', 'cod_pending', 'cod', 'express', 1000]);
    await k.shop.setStatus(o.id, 'packed', o.version); o = (await k.shop.orders()).find((x) => x.id === o.id)!; await k.shop.setStatus(o.id, 'shipped', o.version, { tracking: 'T-1', carrier: 'Aramex' }); o = (await k.shop.orders()).find((x) => x.id === o.id)!; await k.shop.setStatus(o.id, 'delivered', o.version);
    o = (await k.shop.orders()).find((x) => x.id === o.id)!; expect(o.payment_status).toBe('paid'); expect(o.paid_at).not.toBeNull();
    await k.shop.savePromotion(null, { code: 'ST-A', kind: 'percent', value: 1000, stackable: true }); await k.shop.savePromotion(null, { code: 'ST-B', kind: 'fixed', value: 500, stackable: true }); k.anon();
    expect((await k.shop.quote(SLUG, [{ variant_id: wb.id, qty: 2 }], 'st-a, st-b', 'fujairah')).discount_fils).toBe(2000 + 500); expect(await k.code(k.shop.quote(SLUG, line, 'st-a,save10', 'fujairah'))).toBe('PROMO_NOT_STACKABLE');
    await k.as('karim@demo.ae'); await k.shop.saveProduct(pid, { name_en: 'Weighed beans', status: 'draft' });   // leave the shared catalogue as it was
  });
});
