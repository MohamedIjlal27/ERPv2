import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signEvent } from '@/core/psp';
import type { CheckoutInput } from '../shopTypes';
import { fakeApi, resetDb } from './index';
import { resetHr } from './hr';
import { fakeShop as shop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z'); const SLUG = 'gulf-trading';
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const input = (lines: { variant_id: string; qty: number }[], key: string, o: Partial<CheckoutInput> = {}): CheckoutInput => ({ lines, idempotency_key: key, customer: { name: 'Rana Buyer', email: 'buyer@mail.example', phone: '+971500000300' }, ship_to: { emirate: 'dubai', area: 'Marina', line1: 'Villa 12' }, ...o });
const stock = async (sku: string) => { await as('u-sami'); const r = (await shop.inventory()).find((x) => x.sku === sku)!; return r; };
beforeEach(() => { resetDb(NOW); resetHr(NOW); resetShop(NOW); });

describe('public storefront', () => {
  it('serves active products only, with no cost, and a closed shop is not served', async () => {
    const c = await shop.catalog(SLUG); expect(c.products.some((p) => p.name_en.includes('Seasonal'))).toBe(false); expect(JSON.stringify(c)).not.toContain('cost');
    expect(await code(shop.catalog('nope'))).toBe('SHOP_CLOSED'); await as('u-sami'); await shop.saveSettings({ enabled: false }); expect(await code(shop.catalog(SLUG))).toBe('SHOP_CLOSED');
  });
  it('quotes with VAT: 1 bag AED 100 + AED 15 shipping + 5% = AED 120.75; a code is case-insensitive', async () => {
    const q = await shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], '', 'dubai'); expect(q.vat_fils).toBe(575); expect(q.total_fils).toBe(12075);
    expect((await shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], 'welcome10', 'dubai')).total_fils).toBe(11025);
  });
  it('refuses unsupported destinations, bad quantities, draft products and unknown codes', async () => {
    expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], '', 'narnia'))).toBe('NO_SHIPPING'); expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 0 }], '', 'dubai'))).toBe('QTY_INVALID');
    expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-draft', qty: 1 }], '', 'dubai'))).toBe('UNKNOWN_VARIANT'); expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], 'zzz', 'dubai'))).toBe('PROMO_INVALID');
    expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-mug-b', qty: 1 }], '', 'dubai'))).toBe('OUT_OF_STOCK');
  });
});

describe('checkout, reservation and payment', () => {
  it('reserves stock, is idempotent, and does not take stock until paid', async () => {
    const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 2 }], 'key-0001-abcd'));
    expect(o.number).toMatch(/^SO-2026-\d{6}$/); expect(o.total_fils).toBe(21000);
    const again = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 2 }], 'key-0001-abcd')); expect(again.repeat).toBe(true); expect(again.number).toBe(o.number);
    const s = await stock('HB-1KG'); expect(s.reserved).toBe(2); expect(s.on_hand).toBe(24 - 2);
  });
  it('the last unit goes to one buyer', async () => {
    await shop.checkout(SLUG, input([{ variant_id: 'sv-eth', qty: 1 }], 'key-0002-abcd')); expect(await code(shop.checkout(SLUG, input([{ variant_id: 'sv-eth', qty: 1 }], 'key-0003-abcd', { customer: { name: 'Other', email: 'other@mail.example' } })))).toBe('OUT_OF_STOCK');
  });
  it('validates the customer and the delivery address', async () => {
    const l = [{ variant_id: 'sv-hb2', qty: 1 }]; expect(await code(shop.checkout(SLUG, input(l, 'short')))).toBe('INVALID_INPUT'); expect(await code(shop.checkout(SLUG, input(l, 'key-0004-abcd', { customer: { name: 'A', email: 'nope' } })))).toBe('INVALID_INPUT');
    expect(await code(shop.checkout(SLUG, input(l, 'key-0005-abcd', { ship_to: { emirate: 'dubai', line1: ' ' } })))).toBe('INVALID_INPUT');
  });
  it('a single-use code works once', async () => {
    await as('u-sami'); await shop.savePromotion(null, { code: 'ONCE', kind: 'fixed', value: 100, usage_limit: 1 });
    await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'key-0006-abcd', { code: 'ONCE' })); expect(await code(shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'key-0007-abcd', { code: 'ONCE' })))).toBe('PROMO_INVALID');
  });
  it('payment: wrong signature refused; failed keeps the reservation; wrong amount ignored; success takes stock once; repeats do nothing', async () => {
    const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 2 }], 'key-0008-abcd'));
    const ts = Math.floor(Date.now() / 1000); const body = JSON.stringify({ id: 'e1', ref: o.payment_ref, result: 'succeeded', amount_fils: o.total_fils, ts });
    expect(await code(shop.webhook(body, 'deadbeef', ts))).toBe('BAD_SIGNATURE');
    expect(await shop.simulateProvider(o.payment_ref, 'failed')).toBe('failed'); expect((await stock('HB-1KG')).reserved).toBe(2);
    const bad = JSON.stringify({ id: 'e2', ref: o.payment_ref, result: 'succeeded', amount_fils: 1, ts }); expect(await shop.webhook(bad, await signEvent(bad, ts, 'demo-webhook-secret-not-real'), ts)).toBe('amount_mismatch');
    expect(await shop.simulateProvider(o.payment_ref, 'succeeded')).toBe('paid'); const s = await stock('HB-1KG'); expect(s.on_hand).toBe(20); expect(s.reserved).toBe(0);
    const sig = await signEvent(body, ts, 'demo-webhook-secret-not-real'); expect(await shop.webhook(body, sig, ts)).toBe('already_paid'); expect(await shop.webhook(body, sig, ts)).toBe('duplicate'); expect((await stock('HB-1KG')).on_hand).toBe(20);
  });
  it('a webhook older than five minutes is refused (replay)', async () => {
    const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'key-0009-abcd')); const ts = Math.floor(Date.now() / 1000) - 3600; const body = JSON.stringify({ id: 'old', ref: o.payment_ref, result: 'succeeded', amount_fils: o.total_fils, ts });
    expect(await code(shop.webhook(body, await signEvent(body, ts, 'demo-webhook-secret-not-real'), ts))).toBe('BAD_SIGNATURE');
  });
  it('the hosted page and lookup never expose more than needed', async () => {
    const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'key-0010-abcd')); const h = await shop.hostedPay(o.payment_ref); expect(h.amount_fils).toBe(o.total_fils); expect(Object.keys(h)).toEqual(['number', 'amount_fils', 'store_name', 'status']);
    expect((await shop.lookup(SLUG, o.number, 'BUYER@mail.example')).status).toBe('pending_payment'); expect(await code(shop.lookup(SLUG, o.number, 'x@y.example'))).toBe('NOT_FOUND');
  });
  it('a stale unpaid order is cancelled by the sweep and a late payment becomes a refund due', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    try {
      const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 3 }], 'key-0011-abcd')); await as('u-sami'); expect((await stock('HB-250')).reserved).toBe(3); expect(await shop.sweep()).toBe(0);
      vi.setSystemTime(new Date('2026-12-05T10:45:00Z')); expect(await shop.sweep()).toBe(1); expect((await stock('HB-250')).reserved).toBe(0);
      expect((await shop.orders()).find((x) => x.number === o.number)?.status).toBe('cancelled');
      expect(await shop.simulateProvider(o.payment_ref, 'succeeded')).toBe('refund_due'); expect((await shop.orders()).find((x) => x.number === o.number)?.payment_status).toBe('refund_due'); expect((await stock('HB-250')).on_hand).toBe(57);
    } finally { vi.useRealTimers(); }
  });
});

describe('back office', () => {
  const paid = async (key: string, lines = [{ variant_id: 'sv-hb1', qty: 2 }]) => { const o = await shop.checkout(SLUG, input(lines, key)); await shop.simulateProvider(o.payment_ref, 'succeeded'); await as('u-sami'); return (await shop.orders()).find((x) => x.number === o.number)!; };
  it('staff see orders and may fulfil, but not refund or see cost; people without rights see nothing', async () => {
    await paid('key-0020-abcd'); await as('u-reem'); expect((await shop.orders()).length).toBeGreaterThan(0); expect((await shop.products()).every((p) => p.variants.every((v) => v.cost_fils == null))).toBe(true);
    expect(await code(shop.saveProduct(null, { name_en: 'x' }))).toBe('FORBIDDEN'); await as('u-omar'); expect(await code(shop.orders())).toBe('FORBIDDEN'); await as('u-sami'); expect((await shop.products()).some((p) => p.variants.some((v) => v.cost_fils))).toBe(true);
  });
  it('moves an order along: transitions, tracking required, stale refused, timeline kept', async () => {
    const o = await paid('key-0021-abcd'); expect(await code(shop.setStatus(o.id, 'delivered', o.version))).toBe('INVALID_TRANSITION'); expect(await code(shop.setStatus(o.id, 'packed', 99))).toBe('STALE_VERSION');
    await shop.setStatus(o.id, 'packed', o.version); expect(await code(shop.setStatus(o.id, 'shipped', o.version + 1))).toBe('TRACKING_REQUIRED');
    await shop.setStatus(o.id, 'shipped', o.version + 1, { carrier: 'Courier', tracking: 'T-1' }); await shop.setStatus(o.id, 'delivered', o.version + 2);
    expect((await shop.fulfilment(o.id))?.tracking).toBe('T-1'); expect((await shop.orderEvents(o.id)).map((e) => e.kind)).toEqual(['placed', 'paid', 'packed', 'shipped', 'delivered']);
  });
  it('refunds need the right and a reason, restock puts items back, and happen once', async () => {
    const o = await paid('key-0022-abcd'); await as('u-reem'); expect(await code(shop.refund(o.id, true, 'x'))).toBe('FORBIDDEN'); await as('u-sami'); expect(await code(shop.refund(o.id, true, ''))).toBe('REASON_REQUIRED');
    const before = (await stock('HB-1KG')).on_hand; await shop.refund(o.id, true, 'returned'); expect((await stock('HB-1KG')).on_hand).toBe(before + 2); expect(await code(shop.refund(o.id, true, 'again'))).toBe('INVALID_STATE');
  });
  it('cancelling a paid order returns stock and marks the refund due; cancelling an unpaid one releases the reservation and code use', async () => {
    const o = await paid('key-0023-abcd'); const before = (await stock('HB-1KG')).on_hand; await shop.setStatus(o.id, 'cancelled', o.version); const after = (await shop.orders()).find((x) => x.id === o.id)!;
    expect(after.payment_status).toBe('refund_due'); expect((await stock('HB-1KG')).on_hand).toBe(before + 2); await shop.refund(o.id, false, 'to card'); expect((await shop.orders()).find((x) => x.id === o.id)?.status).toBe('cancelled'); expect((await stock('HB-1KG')).on_hand).toBe(before + 2);
    const u = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 1 }], 'key-0024-abcd', { code: 'SAVE20' })); await as('u-sami'); expect((await stock('HB-1KG')).reserved).toBe(1); expect((await shop.promotions()).find((p) => p.code === 'SAVE20')?.used_count).toBe(1);
    const un = (await shop.orders()).find((x) => x.number === u.number)!; await shop.setStatus(un.id, 'cancelled', un.version); expect((await stock('HB-1KG')).reserved).toBe(0); expect((await shop.promotions()).find((p) => p.code === 'SAVE20')?.used_count).toBe(0);
  });
  it('catalogue rules: unique SKU, prices above zero, active needs a variant, categories cannot loop, stock cannot go below reserved', async () => {
    await as('u-sami'); expect(await code(shop.saveProduct(null, { name_en: 'Dup', variants: [{ sku: 'HB-1KG', price_fils: 100 }] }))).toBe('DUPLICATE_SKU'); expect(await code(shop.saveProduct(null, { name_en: 'Free', variants: [{ sku: 'F-1', price_fils: 0 }] }))).toBe('INVALID_INPUT');
    expect(await code(shop.saveProduct(null, { name_en: 'Empty', status: 'active', variants: [] }))).toBe('NO_VARIANTS'); expect(await code(shop.saveCategory('sc-coffee', { parent_id: 'sc-beans' }))).toBe('CATEGORY_CYCLE');
    await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 5 }], 'key-0025-abcd')); await as('u-sami'); expect(await code(shop.adjustStock('sv-hb1', -22, 'adjust', 'recount'))).toBe('BELOW_RESERVED'); expect(await code(shop.adjustStock('sv-hb1', -1, 'adjust', ''))).toBe('REASON_REQUIRED');
    await as('u-reem'); expect(await code(shop.saveProduct('sp-hb', { variants: [{ id: 'sv-hb1', sku: 'HB-1KG', price_fils: 1, cost_fils: 1 }] }))).toBe('FORBIDDEN');
  });
  it('promotions and zones are validated', async () => {
    await as('u-sami'); expect(await code(shop.savePromotion(null, { code: 'BAD', kind: 'percent', value: 20000 }))).toBe('INVALID_INPUT'); expect(await code(shop.savePromotion(null, { code: 'welcome10', kind: 'fixed', value: 1 }))).toBe('DUPLICATE_CODE');
    expect(await code(shop.saveZone(null, { name_en: 'x', emirates: [], rate_fils: 1 }))).toBe('INVALID_INPUT'); await as('u-reem'); expect(await code(shop.savePromotion(null, { code: 'NOPE', kind: 'fixed', value: 1 }))).toBe('FORBIDDEN');
  });
});

describe('customers, CRM link, privacy, reports', () => {
  it('the CRM link is off until switched on, then explicit and removable; contacts without rights are refused', async () => {
    await as('u-sami'); const cust = (await shop.customers())[0]!; const contact = (await fakeApi.list('contact'))[0];
    await as('u-noura'); const contacts = await fakeApi.list('contact'); const cid = contacts[0]!.id; await fakeApi.signIn('u-noura');
    expect(await code(shop.linkContact(cust.id, cid))).toBe('LINK_DISABLED'); expect(await shop.contactOrders(cid)).toEqual([]);
    await fakeApi.saveSettings({ ai_enabled: false, email_logging: true, commerce_crm_link: true } as never); await shop.linkContact(cust.id, cid); expect((await shop.contactOrders(cid)).length).toBeGreaterThan(0);
    await as('u-reem'); expect(await code(shop.linkContact(cust.id, null))).toBe('FORBIDDEN'); await as('u-noura'); await shop.linkContact(cust.id, null); expect(await shop.contactOrders(cid)).toEqual([]); void contact;
  });
  it('exports a customer, refuses to erase one with open orders, then anonymises and keeps order totals', async () => {
    const o = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'key-0030-abcd')); await as('u-sami'); const cust = (await shop.customers()).find((c) => c.email === 'buyer@mail.example')!;
    expect((await shop.exportCustomer(cust.id) as { customer: { email: string } }).customer.email).toBe('buyer@mail.example'); expect(await code(shop.anonymiseCustomer(cust.id))).toBe('OPEN_ORDERS');
    const ord = (await shop.orders()).find((x) => x.number === o.number)!; await shop.setStatus(ord.id, 'cancelled', ord.version); await as('u-reem'); expect(await code(shop.anonymiseCustomer(cust.id))).toBe('FORBIDDEN');
    await as('u-sami'); await shop.anonymiseCustomer(cust.id); const after = (await shop.customers()).find((c) => c.id === cust.id)!; expect(after.name).toBe('Deleted customer'); expect(after.email).not.toContain('buyer');
    const kept = (await shop.orders()).find((x) => x.number === o.number)!; expect(kept.ship_to).toEqual({}); expect(kept.total_fils).toBe(o.total_fils);
  });
  it('reports count paid orders, revenue net of refunds, VAT, products and low stock; cost-based stock value only for cost readers', async () => {
    await as('u-sami'); const r = await shop.report('2026-12-01', '2026-12-31'); expect(r.orders).toBeGreaterThan(0); expect(r.revenue_net_fils).toBeGreaterThan(0); expect(r.vat_fils).toBeGreaterThan(0); expect(r.by_product.length).toBeGreaterThan(0);
    expect(r.low_stock.some((x) => x.sku === 'ETH-250')).toBe(true); expect(r.stock_value_cost_fils).toBeGreaterThan(0); expect(await code(shop.report('2026-12-31', '2026-12-01'))).toBe('INVALID_INPUT');
    await as('u-reem'); expect(await code(shop.report('2026-12-01', '2026-12-31'))).toBe('FORBIDDEN');
  });
});
