import { beforeEach, describe, expect, it } from 'vitest';
import type { CheckoutInput } from '../shopTypes';
import { fakeApi, resetDb } from './index';
import { resetHr } from './hr';
import { fakeShop as shop, resetShop } from './shop';

const NOW = new Date('2026-12-05T08:00:00Z'); const SLUG = 'gulf-trading';
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const input = (lines: { variant_id: string; qty: number }[], key: string, o: Partial<CheckoutInput> = {}): CheckoutInput => ({ lines, idempotency_key: key, customer: { name: 'Cod Buyer', email: 'cod@buyer.example', phone: '+971500000400' }, ship_to: { emirate: 'dubai', line1: 'Villa 4' }, ...o });
beforeEach(() => { resetDb(NOW); resetHr(NOW); resetShop(NOW); });

describe('delivery, cash on delivery and promotions (demo)', () => {
  it('weight tiers, express and cash on delivery are set per zone and used by the quote', async () => {
    await as('u-sami'); const z = (await shop.zones())[0]!;
    await shop.saveZone(z.id, { weight_tiers: [{ up_to_g: 1000, rate_fils: 1000 }, { up_to_g: 5000, rate_fils: 2000 }], express_extra_fils: 2500, cod_fee_fils: 1000, cod_max_fils: 60000 });
    await shop.saveProduct('sp-mug', { variants: [{ id: 'sv-mug-w', sku: 'MUG-WH', price_fils: 4500, weight_g: 600 }, { id: 'sv-mug-b', sku: 'MUG-BL', price_fils: 4500 }] });
    expect((await shop.quote(SLUG, [{ variant_id: 'sv-mug-w', qty: 1 }], '', 'dubai')).shipping_fils).toBe(1000);
    expect((await shop.quote(SLUG, [{ variant_id: 'sv-mug-w', qty: 4 }], '', 'dubai')).shipping_fils).toBe(2000);
    expect((await shop.quote(SLUG, [{ variant_id: 'sv-mug-w', qty: 1 }], '', 'dubai', { method: 'express' })).shipping_fils).toBe(3500);
    const c = await shop.quote(SLUG, [{ variant_id: 'sv-mug-w', qty: 1 }], '', 'dubai', { cod: true }); expect(c.cod_fee_fils).toBe(1000);
    expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-mug-w', qty: 1 }], '', 'fujairah', { cod: true }))).toBe('COD_UNAVAILABLE');
    expect(await code(shop.saveZone(z.id, { weight_tiers: [{ up_to_g: 0, rate_fils: 1 }] }))).toBe('INVALID_INPUT');
    await as('u-reem'); expect(await code(shop.saveZone(z.id, { cod_fee_fils: 1 }))).toBe('FORBIDDEN');
  });
  it('a cash-on-delivery order is confirmed at once, takes the stock, and is paid when delivered; cancelling owes nothing back', async () => {
    await as('u-sami'); await shop.saveZone((await shop.zones())[0]!.id, { cod_fee_fils: 1000 });
    const before = (await shop.inventory()).find((i) => i.sku === 'HB-250')!.on_hand;
    const r = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 2 }], 'cod-key-0001', { payment_method: 'cod' })); expect(r.cod).toBe(true); expect(r.payment_ref).toBe('');
    let o = (await shop.orders()).find((x) => x.id === r.order_id)!; expect([o.status, o.payment_status, o.stock_state, o.cod_fee_fils]).toEqual(['paid', 'cod_pending', 'sold', 1000]);
    expect((await shop.inventory()).find((i) => i.sku === 'HB-250')!.on_hand).toBe(before - 2);
    await shop.setStatus(o.id, 'packed', o.version); o = (await shop.orders()).find((x) => x.id === o.id)!; await shop.setStatus(o.id, 'shipped', o.version, { tracking: 'T1', carrier: 'X' }); o = (await shop.orders()).find((x) => x.id === o.id)!; await shop.setStatus(o.id, 'delivered', o.version);
    o = (await shop.orders()).find((x) => x.id === o.id)!; expect(o.payment_status).toBe('paid'); expect(o.paid_at).not.toBeNull();
    const r2 = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'cod-key-0002', { payment_method: 'cod' })); let o2 = (await shop.orders()).find((x) => x.id === r2.order_id)!;
    await shop.setStatus(o2.id, 'cancelled', o2.version); o2 = (await shop.orders()).find((x) => x.id === o2.id)!; expect(o2.payment_status).toBe('unpaid'); expect((await shop.inventory()).find((i) => i.sku === 'HB-250')!.on_hand).toBe(before - 2);
    expect(await code(shop.checkout(SLUG, input([{ variant_id: 'sv-hb2', qty: 1 }], 'cod-key-0003', { ship_to: { emirate: 'fujairah', line1: 'x' }, payment_method: 'cod' })))).toBe('COD_UNAVAILABLE');
  });
  it('stacked codes are all counted and given back when the order is cancelled; buy-X-get-Y', async () => {
    await as('u-sami'); await shop.savePromotion('sr-1', { stackable: true }); await shop.savePromotion('sr-3', { stackable: true, min_subtotal_fils: 0 });
    const q = await shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], 'save20, welcome10', 'dubai'); expect(q.discount_fils).toBe(2000 + 800); expect(q.promo_ids).toEqual(['sr-3', 'sr-1']);
    expect(await code(shop.quote(SLUG, [{ variant_id: 'sv-hb1', qty: 1 }], 'freeship,welcome10', 'dubai'))).toBe('PROMO_NOT_STACKABLE');
    const used = (await shop.promotions()).map((p) => p.used_count); const r = await shop.checkout(SLUG, input([{ variant_id: 'sv-hb1', qty: 1 }], 'stack-key-01', { code: 'save20,welcome10' }));
    expect((await shop.promotions()).map((p) => p.used_count)).toEqual(used.map((n, i) => (i === 0 || i === 2 ? n + 1 : n)));
    const o = (await shop.orders()).find((x) => x.id === r.order_id)!; await shop.setStatus(o.id, 'cancelled', o.version); expect((await shop.promotions()).map((p) => p.used_count)).toEqual(used);
    await shop.savePromotion(null, { code: 'B2G1', kind: 'bogo', value: 0, buy_qty: 2, get_qty: 1, variant_id: 'sv-hb2' } as never); expect((await shop.quote(SLUG, [{ variant_id: 'sv-hb2', qty: 3 }], 'b2g1', 'dubai')).discount_fils).toBe(3000);
    expect(await code(shop.savePromotion(null, { code: 'BAD1', kind: 'bogo', value: 0 } as never))).toBe('INVALID_INPUT');
  });
});

describe('saved carts (demo)', () => {
  beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; resetDb(NOW); resetHr(NOW); resetShop(NOW); });
  it('a signed-in shopper keeps a cart; bad lines are refused; signed out has none; erasing deletes it', async () => {
    const a = shop.account!; expect(await code(a.cart())).toBe('FORBIDDEN');
    await a.verifyCode(SLUG, 'cart@shopper.example', '123456'); await a.saveCart([{ variant_id: 'sv-hb1', qty: 2 }], 'TEN'); expect(await a.cart()).toEqual({ lines: [{ variant_id: 'sv-hb1', qty: 2 }], code: 'TEN' });
    expect(await code(a.saveCart([{ variant_id: 'sv-hb1', qty: 500 }], ''))).toBe('INVALID_INPUT'); await a.erase(); await a.verifyCode(SLUG, 'cart@shopper.example', '123456'); expect((await a.cart()).lines).toEqual([]);
  });
});
