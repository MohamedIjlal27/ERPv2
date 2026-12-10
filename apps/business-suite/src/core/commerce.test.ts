import { describe, expect, it } from 'vitest';
import { canTransition, mergeLines, normalizeText, NO_FILTERS, orderNumber, priceCart, isProblem, refundable, searchProducts, stockState, type Catalog, type Category, type Product, type Variant } from './commerce';
import { fakePsp, signEvent, verifyEvent } from './psp';

const P = (id: string, name: string, over: Partial<Product> = {}): Product => ({ id, category_id: null, name_en: name, name_ar: '', description_en: '', description_ar: '', image_url: '', tags: [], tax_class: 'standard', status: 'active', version: 1, ...over });
const V = (id: string, pid: string, sku: string, price: number, available = 10, over: Partial<Variant> = {}): Variant => ({ id, product_id: pid, sku, options: {}, price_fils: price, compare_at_fils: null, active: true, available, ...over });
const cat: Catalog = {
  products: [P('pa', 'House blend'), P('pc', 'Gift card', { tax_class: 'zero' }), P('pd', 'Sachet'), P('pdraft', 'Draft', { status: 'draft' })],
  variants: [V('a', 'pa', 'HB-1KG', 10000, 9), V('a2', 'pa', 'HB-250', 3000, 20), V('c', 'pc', 'GC-200', 20000, 50), V('d', 'pd', 'SS-1', 310, 100), V('x', 'pdraft', 'ND-1', 1000, 5), V('off', 'pa', 'HB-OLD', 100, 5, { active: false })],
  zones: [{ id: 'z1', name_en: 'Dubai and Sharjah', name_ar: '', emirates: ['dubai', 'sharjah'], rate_fils: 1500, free_over_fils: 20000, eta_min: 1, eta_max: 2, active: true }, { id: 'z3', name_en: 'North', name_ar: '', emirates: ['fujairah'], rate_fils: 3000, free_over_fils: 30000, eta_min: 2, eta_max: 4, active: true }],
  promos: [{ id: 'p1', code: 'SAVE10', kind: 'percent', value: 1000, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true }, { id: 'p2', code: 'MINUS20', kind: 'fixed', value: 2000, min_subtotal_fils: 5000, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true },
    { id: 'p3', code: 'SHIPFREE', kind: 'free_shipping', value: 0, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true }, { id: 'p4', code: 'ONCE', kind: 'fixed', value: 100, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: 1, used_count: 1, active: true },
    { id: 'p5', code: 'FUTURE', kind: 'percent', value: 500, min_subtotal_fils: 0, starts_at: '2099-01-01T00:00:00Z', ends_at: null, usage_limit: null, used_count: 0, active: true }, { id: 'p6', code: 'BIG', kind: 'fixed', value: 500, min_subtotal_fils: 100000, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true }],
};
const price = (lines: [string, number][], code = '', em = 'dubai') => priceCart(cat, lines.map(([variant_id, qty]) => ({ variant_id, qty })), code, em);
const total = (r: ReturnType<typeof price>) => (isProblem(r) ? r.code : r.total_fils);

describe('pricing and VAT (same numbers as the database tests)', () => {
  it('1 x AED 100 + AED 15 shipping + 5% VAT = AED 120.75', () => { const r = price([['a', 1]]); expect(isProblem(r) ? 0 : r.vat_fils).toBe(575); expect(total(r)).toBe(12075); });
  it('10% off comes before VAT', () => expect(total(price([['a', 1]], 'save10'))).toBe(11025));
  it('fixed amount, free shipping, and free shipping over the threshold', () => {
    const f = price([['a', 1]], 'MINUS20'); expect(isProblem(f) ? 0 : f.discount_fils).toBe(2000);
    const s = price([['a', 1]], 'SHIPFREE'); expect(isProblem(s) ? 1 : s.shipping_fils).toBe(0);
    const o = price([['a', 2]]); expect(isProblem(o) ? 1 : o.shipping_fils).toBe(0); expect(total(o)).toBe(21000);
  });
  it('northern emirates cost more', () => { const r = price([['a', 1]], '', 'fujairah'); expect(isProblem(r) ? 0 : r.shipping_fils).toBe(3000); });
  it('a zero-rated line has no VAT and a discount is shared before VAT', () => {
    const r = price([['c', 1], ['a', 1]]); expect(isProblem(r) ? 0 : r.vat_fils).toBe(500);
    expect(total(price([['c', 1], ['a', 1]], 'SAVE10'))).toBe(27450);
  });
  it('rounds half to even: 5% of 1810 is 90.5, so 90', () => { const r = price([['d', 1]]); expect(isProblem(r) ? 0 : r.vat_fils).toBe(90); });
  it('merges repeated lines', () => { const r = price([['a', 1], ['a', 1]]); expect(isProblem(r) ? 0 : r.subtotal_fils).toBe(20000); expect(mergeLines([{ variant_id: 'a', qty: 1 }, { variant_id: 'a', qty: 2 }])).toEqual([{ variant_id: 'a', qty: 3 }]); });
  it('refuses what cannot be sold or shipped', () => {
    expect(total(price([['a', 1]], 'NOSUCH'))).toBe('PROMO_INVALID'); expect(total(price([['a', 1]], 'FUTURE'))).toBe('PROMO_INVALID'); expect(total(price([['a', 1]], 'ONCE'))).toBe('PROMO_INVALID');
    expect(total(price([['a', 1]], 'BIG'))).toBe('PROMO_MIN'); expect(total(price([['a', 1]], '', 'narnia'))).toBe('NO_SHIPPING');
    expect(total(price([['a', 0]]))).toBe('QTY_INVALID'); expect(total(price([['a', 100]]))).toBe('QTY_INVALID'); expect(total(price([['a', 10]]))).toBe('OUT_OF_STOCK');
    expect(total(price([['x', 1]]))).toBe('UNKNOWN_VARIANT'); expect(total(price([['off', 1]]))).toBe('UNKNOWN_VARIANT'); expect(total(price([['zzz', 1]]))).toBe('UNKNOWN_VARIANT'); expect(total(price([]))).toBe('INVALID_INPUT');
  });
  it('never produces a total that is not whole fils', () => { for (const q of [1, 2, 3, 7, 11]) { const r = price([['d', q]]); if (!isProblem(r)) { expect(Number.isInteger(r.total_fils)).toBe(true); expect(r.total_fils).toBe(r.net_fils + r.vat_fils); } } });
});

describe('order flow', () => {
  it('allows only the real moves; paid is never set by a person', () => {
    expect(canTransition('paid', 'packed')).toBe(true); expect(canTransition('packed', 'shipped')).toBe(true); expect(canTransition('shipped', 'delivered')).toBe(true);
    expect(canTransition('paid', 'delivered')).toBe(false); expect(canTransition('pending_payment', 'paid')).toBe(false); expect(canTransition('delivered', 'cancelled')).toBe(false); expect(canTransition('shipped', 'cancelled')).toBe(false);
  });
  it('numbers orders and knows what can be refunded', () => { expect(orderNumber(2026, 42)).toBe('SO-2026-000042'); expect(refundable('paid')).toBe(true); expect(refundable('refund_due')).toBe(true); expect(refundable('unpaid')).toBe(false); expect(refundable('refunded')).toBe(false); });
});

describe('search and filters', () => {
  const cats: Category[] = [{ id: 'c1', parent_id: null, name_en: 'Coffee', name_ar: 'قهوة', position: 0, active: true }, { id: 'c2', parent_id: 'c1', name_en: 'Beans', name_ar: '', position: 0, active: true }];
  const items = [{ ...P('1', 'House blend', { name_ar: 'خلطة المنزل', category_id: 'c2', tags: ['beans'] }), variants: [V('a', '1', 'HB-1KG', 10000, 0), V('a2', '1', 'HB-250', 3000, 5)] }, { ...P('2', 'Espresso machine', { category_id: 'c1', name_ar: 'ماكينة إسبريسو' }), variants: [V('m', '2', 'EM-1', 120000, 2)] }, { ...P('3', 'Mug', { description_en: 'ceramic cup' }), variants: [V('g', '3', 'MG-1', 2500, 0)] }];
  it('normalises Arabic spellings', () => { expect(normalizeText('إسبريسو')).toBe(normalizeText('اسبريسو')); expect(normalizeText('خُلْطَةٌ')).toBe(normalizeText('خلطه')); expect(normalizeText('ماكينة')).toBe(normalizeText('ماكينه')); });
  it('finds by English, Arabic (any spelling), tag or SKU', () => {
    const f = (q: string) => searchProducts(items, cats, { ...NO_FILTERS, q }).map((p) => p.id);
    expect(f('blend')).toEqual(['1']); expect(f('خلطه')).toEqual(['1']); expect(f('اسبريسو')).toEqual(['2']); expect(f('beans')).toEqual(['1']); expect(f('mg-1')).toEqual(['3']); expect(f('zzz')).toEqual([]); expect(f('house beans')).toEqual(['1']);
  });
  it('filters by category tree, price range and stock, and sorts', () => {
    const f = (o: Partial<typeof NO_FILTERS>) => searchProducts(items, cats, { ...NO_FILTERS, ...o }).map((p) => p.id);
    expect(f({ category: 'c1' }).sort()).toEqual(['1', '2']); expect(f({ category: 'c2' })).toEqual(['1']); expect(f({ min: 3000, max: 50000 })).toEqual(['1']); expect(f({ inStock: true }).sort()).toEqual(['1', '2']);
    expect(f({ sort: 'price_desc' })).toEqual(['2', '1', '3']); expect(f({ sort: 'price_asc' })).toEqual(['3', '1', '2']);
  });
  it('hides drafts and shows stock state', () => { expect(searchProducts([{ ...items[0]!, status: 'draft' }], cats, NO_FILTERS)).toEqual([]); expect([0, 2, 3, 4].map((n) => stockState(n))).toEqual(['out', 'low', 'low', 'ok']); });
});

describe('payment adapter and signed webhooks', () => {
  const body = JSON.stringify({ id: 'evt1', ref: 'pay_1', result: 'succeeded', amount_fils: 100 });
  it('the fake provider sends the shopper to a hosted page and has no card fields', () => { const s = fakePsp.createHostedSession({ orderNumber: 'SO-1', amountFils: 100, returnUrl: '/shop/x', ref: 'pay_1' }); expect(s.url).toBe('/pay/pay_1?return=%2Fshop%2Fx'); expect(JSON.stringify(s)).not.toMatch(/card/i); });
  it('accepts a correct recent signature', async () => { const ts = 1_800_000_000; const sig = await signEvent(body, ts, 'secret'); expect(await verifyEvent(body, sig, ts, 'secret', ts * 1000 + 1000)).toBe(true); });
  it('refuses a wrong secret, a changed body, a wrong length and an old (replayed) event', async () => {
    const ts = 1_800_000_000; const sig = await signEvent(body, ts, 'secret');
    expect(await verifyEvent(body, sig, ts, 'other', ts * 1000)).toBe(false); expect(await verifyEvent(body.replace('100', '999'), sig, ts, 'secret', ts * 1000)).toBe(false);
    expect(await verifyEvent(body, sig.slice(2), ts, 'secret', ts * 1000)).toBe(false); expect(await verifyEvent(body, sig, ts, 'secret', (ts + 3600) * 1000)).toBe(false); expect(await verifyEvent(body, sig, Number.NaN, 'secret')).toBe(false);
  });
});

import { bookApplies, bookPrice, type PriceBook } from './commerce';
describe('price books', () => {
  const book: PriceBook = { id: 'b', name: 'Wholesale', active: true, starts_on: '2026-12-01', ends_on: '2026-12-31', note: '', version: 1, entries: 1, customers: 0 };
  const entries = [{ variant_id: 'v1', price_fils: 7000 }];
  it('applies only while on and inside its dates (both ends included)', () => {
    expect(bookApplies(book, '2026-12-01')).toBe(true); expect(bookApplies(book, '2026-12-31')).toBe(true); expect(bookApplies(book, '2026-11-30')).toBe(false); expect(bookApplies(book, '2027-01-01')).toBe(false);
    expect(bookApplies({ ...book, active: false }, '2026-12-05')).toBe(false); expect(bookApplies({ ...book, starts_on: null, ends_on: null }, '2030-01-01')).toBe(true);
  });
  it('gives the book price for listed variants and the normal price for the rest', () => {
    expect(bookPrice(book, entries, 'v1', 10000, '2026-12-05')).toBe(7000); expect(bookPrice(book, entries, 'v2', 5000, '2026-12-05')).toBe(5000);
    expect(bookPrice(null, entries, 'v1', 10000, '2026-12-05')).toBe(10000); expect(bookPrice(book, entries, 'v1', 10000, '2027-02-01')).toBe(10000);
  });
});

describe('weight tiers, express, cash on delivery, stacking and buy-X-get-Y (same numbers as the database tests)', () => {
  const c2: Catalog = {
    products: [P('pw', 'Beans'), P('ph', 'Machine')],
    variants: [V('w1', 'pw', 'BN-1', 10000, 50, { weight_g: 500 }), V('w2', 'ph', 'MC-1', 50000, 50, { weight_g: 8000 })],
    zones: [{ id: 'zt', name_en: 'Tiered', name_ar: '', emirates: ['dubai'], rate_fils: 1500, free_over_fils: 100000, eta_min: 1, eta_max: 3, active: true, weight_tiers: [{ up_to_g: 1000, rate_fils: 1000 }, { up_to_g: 5000, rate_fils: 2000 }], express_extra_fils: 2500, cod_fee_fils: 1000, cod_max_fils: 60000 },
      { id: 'zn', name_en: 'Plain', name_ar: '', emirates: ['fujairah'], rate_fils: 3000, free_over_fils: null, eta_min: 2, eta_max: 4, active: true }],
    promos: [{ id: 's1', code: 'TEN', kind: 'percent', value: 1000, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true, stackable: true },
      { id: 's2', code: 'FIVE', kind: 'fixed', value: 500, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true, stackable: true },
      { id: 's3', code: 'SOLO', kind: 'percent', value: 2000, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true },
      { id: 'b1', code: 'B2G1', kind: 'bogo', value: 0, buy_qty: 2, get_qty: 1, variant_id: 'w1', min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true }],
  };
  const p = (lines: [string, number][], code = '', em = 'dubai', opts: Parameters<typeof priceCart>[5] = {}) => priceCart(c2, lines.map(([variant_id, qty]) => ({ variant_id, qty })), code, em, new Date(), opts);
  const ok = (r: ReturnType<typeof p>) => { if (isProblem(r)) throw new Error(r.code); return r; };
  it('weight tiers: light, heavier, and heavier than the last tier', () => {
    expect(ok(p([['w1', 1]])).shipping_fils).toBe(1000); expect(ok(p([['w1', 4]])).shipping_fils).toBe(2000);   // 500 g, then 2000 g
    expect(ok(p([['w2', 1]])).shipping_fils).toBe(2000);                                                       // 8 kg: the last tier
    expect(ok(p([['w1', 1]], '', 'fujairah')).shipping_fils).toBe(3000);                                       // no tiers: the flat rate
  });
  it('free-over applies to the base rate; express adds its extra on top', () => {
    expect(ok(p([['w2', 2]])).shipping_fils).toBe(0); expect(ok(p([['w2', 2]], '', 'dubai', { method: 'express' })).shipping_fils).toBe(2500);
    expect(ok(p([['w1', 1]], '', 'dubai', { method: 'express' })).shipping_fils).toBe(3500); expect(ok(p([['w1', 1]], '', 'dubai', { method: 'express' })).eta_max).toBe(1);
    expect(isProblem(p([['w1', 1]], '', 'fujairah', { method: 'express' }))).toBe(true);
  });
  it('cash on delivery adds its fee before VAT, has a limit and is not offered everywhere', () => {
    const r = ok(p([['w1', 1]], '', 'dubai', { cod: true })); expect(r.cod_fee_fils).toBe(1000); expect(r.net_fils).toBe(10000 + 1000 + 1000); expect(r.vat_fils).toBe(600); expect(r.total_fils).toBe(12600);
    const big = p([['w2', 2]], '', 'dubai', { cod: true }); expect(isProblem(big) ? big.code : '').toBe('COD_LIMIT'); const none = p([['w1', 1]], '', 'fujairah', { cod: true }); expect(isProblem(none) ? none.code : '').toBe('COD_UNAVAILABLE');
  });
  it('stacking: codes combine one after the other (alphabetical: 5.00 off, then 10% of the rest); a code that does not allow it is refused with another', () => {
    const r = ok(p([['w2', 1]], 'ten, five')); expect(r.discount_fils).toBe(500 + 4950); expect(r.promo_ids).toEqual(['s2', 's1']);
    const bad = p([['w2', 1]], 'ten,solo'); expect(isProblem(bad) ? bad.code : '').toBe('PROMO_NOT_STACKABLE'); expect(ok(p([['w2', 1]], 'solo')).discount_fils).toBe(10000);
  });
  it('buy 2 get 1 free on one item', () => {
    expect(ok(p([['w1', 3]], 'b2g1')).discount_fils).toBe(10000); expect(ok(p([['w1', 2]], 'b2g1')).discount_fils).toBe(0); expect(ok(p([['w1', 6]], 'b2g1')).discount_fils).toBe(20000); expect(ok(p([['w2', 3]], 'b2g1')).discount_fils).toBe(0);
  });
});

describe('typo-tolerant search', () => {
  const prods = [{ ...P('p1', 'Burr grinder'), variants: [V('g', 'p1', 'GR-30', 34900)] }, { ...P('p2', 'Ceramic mug'), variants: [V('m', 'p2', 'MUG-WH', 4500)] }, { ...P('p3', 'Espresso machine'), variants: [V('e', 'p3', 'ESP-1', 90000)] }];
  const find = (q: string) => searchProducts(prods, [], { ...NO_FILTERS, q }).map((p) => p.name_en);
  it('one wrong letter, a missing letter, swapped letters', () => { expect(find('grindar')).toEqual(['Burr grinder']); expect(find('espreso')).toEqual(['Espresso machine']); expect(find('grnider')).toEqual(['Burr grinder']); });
  it('short words must be exact, and nonsense finds nothing', () => { expect(find('mog')).toEqual([]); expect(find('zzzzzz')).toEqual([]); expect(find('mug')).toEqual(['Ceramic mug']); });
  it('an exact match still ranks above a near one', () => { const two = [{ ...P('a', 'Grinders pack'), variants: [V('a1', 'a', 'A', 1)] }, { ...P('b', 'Grinder'), variants: [V('b1', 'b', 'B', 1)] }]; expect(searchProducts(two, [], { ...NO_FILTERS, q: 'grinder' })[0]!.name_en).toBe('Grinder'); });
});
