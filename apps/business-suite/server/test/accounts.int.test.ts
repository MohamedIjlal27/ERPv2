import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0); const SLUG = 'gulf-trading';
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('price books and customer accounts through the Node server', () => {
  let k: HttpKit; let base = ''; let vid = ''; let book = '';
  const call = async (path: string, body: unknown = {}, token = '') => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); let j: Record<string, any> = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
  const input = (key: string, qty = 2) => ({ lines: [{ variant_id: vid, qty }], idempotency_key: key, customer: { name: 'Typed Name', email: 'typed@other.example', phone: '+971500000555' }, ship_to: { emirate: 'dubai' as const, area: 'Marina', line1: 'Villa 3' } });
  beforeAll(async () => {
    k = makeHttpKit(port); base = await k.base(); await k.as('karim@demo.ae');
    await k.shop.saveProduct(null, { name_en: 'Account tea', name_ar: 'شاي', status: 'active', variants: [{ sku: 'AT-1', price_fils: 10_000, cost_fils: 4000 }] }); vid = (await k.shop.products()).flatMap((p) => p.variants).find((x) => x.sku === 'AT-1')!.id; await k.shop.adjustStock(vid, 50, 'receive');
    book = await k.shop.savePriceBook(null, { name: 'Trade' }, [{ variant_id: vid, price_fils: 6000 }]);
  });
  afterAll(async () => { await k.svc.from('shop_product').update({ status: 'draft' }).eq('name_en', 'Account tea'); await k.close(); });

  it('sign-in: a code per shop and address, unknown shops refused, one code a minute, five tries, and staff and customers never mix', async () => {
    expect((await call('/auth/customer/otp', { slug: 'no-such-shop', email: 'a@b.example' })).status).toBe(404); expect((await call('/auth/customer/otp', { slug: SLUG, email: 'not an email' })).status).toBe(400);
    await k.db.owner((q) => q("delete from server.login_code where email like 'c:%'")); expect((await call('/auth/customer/otp', { slug: SLUG, email: 'Rana@Shopper.example' })).status).toBe(200); expect((await call('/auth/customer/otp', { slug: SLUG, email: 'rana@shopper.example' })).status).toBe(429);
    for (let i = 0; i < 5; i++) expect((await call('/auth/customer/verify', { slug: SLUG, email: 'rana@shopper.example', token: '000000' })).status).toBe(400); expect((await call('/auth/customer/verify', { slug: SLUG, email: 'rana@shopper.example', token: k.sent.get('rana@shopper.example') })).status).toBe(400);
    expect((await call('/auth/verify', { email: 'rana@shopper.example', token: k.sent.get('rana@shopper.example') })).status).toBe(400);   // a customer code is no staff code
    await k.asCustomer(SLUG, 'rana@shopper.example'); expect((await k.shop.account!.profile())!.email).toBe('rana@shopper.example'); expect((await k.shop.account!.restore())!.email).toBe('rana@shopper.example');
  });

  it('a customer token is not staff: no staff data, no staff functions, no files, no other customers', async () => {
    await k.asCustomer(SLUG, 'plain@shopper.example'); const t = await k.token();
    expect((await call('/rest', { table: 'lead_v', mode: 'select' }, t)).j.data).toEqual([]); expect((await call('/rest', { table: 'shop_customer_v', mode: 'select' }, t)).j.data).toEqual([]); expect((await call('/rest', { table: 'shop_customer', mode: 'select' }, t)).status).toBe(403);
    expect((await call('/rpc/session_info', {}, t)).j.data).toBeNull(); expect((await call('/rpc/price_book_save', { args: { p_id: null, p: { name: 'Hack' } } }, t)).status).toBe(403); expect((await call('/rpc/customer_account_login', { args: { p_slug: SLUG, p_email: 'x@y.example' } }, t)).status).toBe(403);
    expect((await call('/functions/hr-private', { op: 'read', employee_id: 'x' }, t)).status).toBeGreaterThanOrEqual(400); expect(((await call('/rpc/customer_orders', {}, t)).j.data as unknown[]).length).toBe(0);
  });

  it('a customer in a book pays the book price, orders on their own account, and sees only their own orders', async () => {
    await k.asCustomer(SLUG, 'vip@shopper.example'); const me = (await k.shop.account!.profile())!; await k.as('karim@demo.ae'); await k.shop.setCustomerBook(me.id, book); expect((await k.shop.customers()).find((c) => c.id === me.id)!.price_book_id).toBe(book);
    await k.asCustomer(SLUG, 'vip@shopper.example'); expect((await k.shop.quote(SLUG, [{ variant_id: vid, qty: 1 }], '', 'dubai')).lines[0]!.unit_price_fils).toBe(6000);
    expect((await k.shop.catalog(SLUG)).products.flatMap((p) => p.variants).find((x) => x.id === vid)!.price_fils).toBe(6000); const quoted = await k.shop.quote(SLUG, [{ variant_id: vid, qty: 2 }], '', 'dubai'); expect(quoted.subtotal_fils).toBe(12_000); const o = await k.shop.checkout(SLUG, input('key-acct-s-0001'));
    await k.shop.simulateProvider(o.payment_ref, 'succeeded'); await k.asCustomer(SLUG, 'vip@shopper.example'); const orders = await k.shop.account!.orders(); expect(orders.map((x) => x.number)).toEqual([o.number]); expect(orders[0]!.total_fils).toBe(quoted.total_fils); expect((await k.shop.account!.orderLines(orders[0]!.id))[0]!.unit_price_fils).toBe(6000);
    await k.as('karim@demo.ae'); expect((await k.shop.customers()).some((c) => c.email === 'typed@other.example')).toBe(false);
    await k.asCustomer(SLUG, 'plain@shopper.example'); expect(await k.shop.account!.orders()).toEqual([]); expect(await k.shop.account!.orderLines(orders[0]!.id)).toEqual([]);
    k.anon(); expect((await k.shop.quote(SLUG, [{ variant_id: vid, qty: 1 }], '', 'dubai')).lines[0]!.unit_price_fils).toBe(10_000);   // a visitor pays the normal price
  });

  it('a guest order is claimed by signing in with the same email; the order email goes to the account', async () => {
    k.anon(); const guest = await k.shop.checkout(SLUG, { ...input('key-acct-g-0001', 1), customer: { name: 'Guest Gail', email: 'gail@shopper.example' } }); await k.asCustomer(SLUG, 'gail@shopper.example');
    expect((await k.shop.account!.orders()).map((x) => x.number)).toEqual([guest.number]);
  });

  it('addresses, profile and erasing the account (refused while an order is open), and an erased token stops working', async () => {
    await k.asCustomer(SLUG, 'addr@shopper.example'); const a = k.shop.account!; await a.saveAddress(null, { label: 'Home', emirate: 'dubai', line1: 'V1' }); const w = await a.saveAddress(null, { label: 'Work', emirate: 'sharjah', line1: 'O2', is_default: true });
    expect((await a.addresses()).map((x) => x.label)).toEqual(['Work', 'Home']); expect(await k.code(a.saveAddress(null, { emirate: 'mars', line1: 'x' }))).toBe('INVALID_INPUT'); await a.deleteAddress(w); expect((await a.addresses()).length).toBe(1);
    await a.saveProfile({ name: 'Adda', phone: '+971501112233', marketing_consent: true }); expect((await a.profile())).toMatchObject({ name: 'Adda', phone: '+971501112233' }); expect(await k.code(a.saveProfile({ name: '  ' }))).toBe('INVALID_INPUT');
    await k.shop.checkout(SLUG, { ...input('key-acct-e-0001', 1) }); expect(await k.code(a.erase())).toBe('OPEN_ORDERS');
    await k.asCustomer(SLUG, 'bye@shopper.example'); const t = await k.token(); await k.shop.account!.erase(); expect((await call('/rpc/customer_profile', {}, t)).status).toBe(401);
    const gone = (await k.db.owner((q) => q("select name, email, auth_user_id from shop_customer where email like 'deleted-%' order by anonymised_at desc limit 1"))).rows[0] as { name: string; auth_user_id: string | null }; expect(gone).toMatchObject({ name: 'Deleted customer', auth_user_id: null });
  });
});
