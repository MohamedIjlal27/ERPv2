import type { Category, Emirate, Promo, Zone } from '@/core/commerce';
import { ApiError } from '../types';
import type { CustomerAddress, CustomerOrder, CustomerOrderLine, CustomerProfile, Fulfilment, InventoryRow, OrderEvent, ShopApi, ShopCustomer, ShopOrder, ShopOrderLine, ShopProduct, ShopSettings, StockMove } from '../shopTypes';
import { sbError, type SbCtx } from './ctx';

type R = Record<string, unknown>;
const num = (x: unknown) => Number(x ?? 0);

/** The shop over the Node server: the public storefront calls the open functions; the payment steps go through server functions (see server/src/functions.ts). */
export function makeSqlShop(ctx: SbCtx): ShopApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  const zoneOf = (z: R): Zone => ({ id: z.id as string, name_en: z.name_en as string, name_ar: (z.name_ar as string) ?? '', emirates: z.emirates as Emirate[], rate_fils: num(z.rate_fils), free_over_fils: z.free_over_fils === null || z.free_over_fils === undefined ? null : num(z.free_over_fils), eta_min: num(z.eta_days_min ?? z.eta_min), eta_max: num(z.eta_days_max ?? z.eta_max), active: z.active === undefined ? true : (z.active as boolean),
    weight_tiers: ((z.weight_tiers as { up_to_g: number; rate_fils: number }[] | null) ?? []).map((t) => ({ up_to_g: num(t.up_to_g), rate_fils: num(t.rate_fils) })), express_extra_fils: z.express_extra_fils === null || z.express_extra_fils === undefined ? null : num(z.express_extra_fils),
    cod_fee_fils: z.cod_fee_fils === null || z.cod_fee_fils === undefined ? null : num(z.cod_fee_fils), cod_max_fils: z.cod_max_fils === null || z.cod_max_fils === undefined ? null : num(z.cod_max_fils) });
  const orderOf = (o: R, codes: Map<string, string>): ShopOrder => ({ id: o.id as string, number: o.number as string, customer_id: o.customer_id as string, status: o.status as ShopOrder['status'], payment_status: o.payment_status as ShopOrder['payment_status'], subtotal_fils: num(o.subtotal_fils), discount_fils: num(o.discount_fils), shipping_fils: num(o.shipping_fils), net_fils: num(o.net_fils), vat_fils: num(o.vat_fils), total_fils: num(o.total_fils),
    promo_code: o.promo_id ? codes.get(o.promo_id as string) ?? null : null, zone_id: (o.zone_id as string | null) ?? null, ship_to: (o.ship_to as ShopOrder['ship_to']) ?? {}, stock_state: o.stock_state as ShopOrder['stock_state'], refunded_fils: num(o.refunded_fils), note: (o.note as string) ?? '', placed_at: o.placed_at as string, paid_at: (o.paid_at as string | null) ?? null, version: num(o.version),
    delivery_method: (o.delivery_method as ShopOrder['delivery_method']) ?? 'standard', payment_method: (o.payment_method as ShopOrder['payment_method']) ?? 'online', cod_fee_fils: num(o.cod_fee_fils) });
  const api: ShopApi = {
    // ------------------------------------------------------------ public storefront
    async catalog(slug) {
      const c = await ctx.rpc<{ store_name: string; categories: R[]; products: R[]; zones: R[] }>('shop_catalog', { p_shop: slug });
      return { store_name: c.store_name, categories: c.categories.map((x) => ({ ...x, active: true }) as unknown as Category), zones: c.zones.map(zoneOf),
        products: c.products.map((p) => ({ tax_class: 'standard', status: 'active', version: 1, ...p, variants: ((p.variants as R[]) ?? []).map((v) => ({ product_id: p.id, active: true, options: {}, ...v, price_fils: num(v.price_fils), compare_at_fils: v.compare_at_fils === null || v.compare_at_fils === undefined ? null : num(v.compare_at_fils), available: num(v.available) })) }) as unknown as ShopProduct) };
    },
    async quote(slug, lines, code, emirate, opts = {}) { return ctx.rpc('shop_quote', { p_shop: slug, p_lines: lines, p_code: code, p_emirate: emirate, p_method: opts.method ?? 'standard', p_cod: opts.cod === true }); },
    async checkout(slug, input) {
      const { idempotency_key, lines, code, customer, ship_to, method, payment_method } = input;
      const r = await ctx.rpc<{ order_id: string; number: string; total_fils: number; payment_ref: string; repeat: boolean; cod?: boolean }>('checkout_create', { p_shop: slug, p: { lines, code: code ?? '', idempotency_key, customer, ship_to, method: method ?? 'standard', payment_method: payment_method ?? 'online' } });
      if (r.cod || payment_method === 'cod') return { ...r, total_fils: num(r.total_fils), cod: true };
      const s = await ctx.invoke<{ url: string }>('payment-session', { ref: r.payment_ref, order_number: r.number, amount_fils: Number(r.total_fils) }).catch((e: unknown) => { throw new ApiError('PAYMENT_UNAVAILABLE', e instanceof ApiError ? e.detail : undefined); });
      return { ...r, total_fils: num(r.total_fils), payment_url: s.url };
    },
    async lookup(slug, number, email) { return ctx.rpc('order_lookup', { p_shop: slug, p_number: number, p_email: email }); },
    async hostedPay(ref) { return ctx.invoke('payment-fake', { op: 'info', ref }); },
    async webhook(body, signature, ts) { return ctx.invoke<string>('payment-webhook', { body, signature, ts }); },
    async simulateProvider(ref, result) { return ctx.invoke<string>('payment-fake', { op: 'complete', ref, result }); },

    // ------------------------------------------------------------ back office
    async me() {
      const s = ctx.me(); const a = ctx.isAdmin;
      return { canCatalog: ctx.can('shop_catalog', 'read'), canEditCatalog: ctx.can('shop_catalog', 'edit'), canCost: a || ctx.canSeeField('shop_variant', 'cost_fils'), canInventory: ctx.can('shop_inventory', 'edit') || ctx.can('shop_catalog', 'edit'), canOrders: ctx.can('shop_order', 'read'), canEditOrders: ctx.can('shop_order', 'edit'),
        canRefund: ctx.can('shop_order', 'refund'), canCustomers: ctx.can('shop_customer', 'read'), canPromo: ctx.can('shop_promo', 'edit'), canReports: ctx.can('shop_report', 'read'), canSettings: ctx.can('shop_settings', 'edit'), linkEnabled: s.company.settings.commerce_crm_link === true };
    },
    async categories() { ctx.need('shop_catalog', 'read'); return rows<Category>('shop_category_v', (q) => q.order('position')); },
    async saveCategory(id, patch) { return ctx.write(() => ctx.rpc<string>('shop_category_save', { p_id: id, p: patch })); },
    async products() {
      ctx.need('shop_catalog', 'read'); const [prods, vars, inv] = await Promise.all([rows('shop_product_v', (q) => q.order('name_en')), rows('shop_variant_v'), rows('inventory_v').catch(() => [] as R[])]);
      return prods.map((p) => ({ ...p, version: num(p.version), variants: vars.filter((v) => v.product_id === p.id).map((v) => { const i = inv.find((x) => x.variant_id === v.id); return { ...v, price_fils: num(v.price_fils), compare_at_fils: v.compare_at_fils === null ? null : num(v.compare_at_fils), cost_fils: v.cost_fils === null || v.cost_fils === undefined ? null : num(v.cost_fils), available: i ? num(i.on_hand) - num(i.reserved) : 0 }; }) }) as unknown as ShopProduct);
    },
    async saveProduct(id, patch, version) { return ctx.write(() => ctx.rpc<string>('shop_product_save', { p_id: id, p: patch, p_version: version ?? null })); },
    async inventory() {
      if (!ctx.can('shop_catalog', 'read') && !ctx.can('shop_inventory', 'edit')) throw new ApiError('FORBIDDEN');
      const [inv, vars, prods] = await Promise.all([rows('inventory_v'), rows('shop_variant_v'), rows('shop_product_v').catch(() => [] as R[])]);
      return inv.map((i) => { const v = vars.find((x) => x.id === i.variant_id); return { variant_id: i.variant_id as string, sku: String(v?.sku ?? ''), product: String(prods.find((p) => p.id === v?.product_id)?.name_en ?? ''), on_hand: num(i.on_hand), reserved: num(i.reserved), low_stock_at: num(i.low_stock_at) } satisfies InventoryRow; });
    },
    async stockMoves(variantId) { return (await rows('inventory_move_v', (q) => q.eq('variant_id', variantId).order('at', { ascending: false }))).map((m) => ({ id: m.id, variant_id: m.variant_id, delta: num(m.delta), kind: m.kind, ref: m.ref, note: m.note, at: m.at }) as StockMove); },
    async adjustStock(variantId, delta, kind, note = '') { return ctx.write(() => ctx.rpc<number>('stock_adjust', { p_variant: variantId, p_delta: delta, p_kind: kind, p_note: note })); },
    async promotions() { ctx.need('shop_promo', 'edit'); return (await rows('promotion_v', (q) => q.order('created_at'))).map((p) => ({ ...p, value: num(p.value), min_subtotal_fils: num(p.min_subtotal_fils), usage_limit: p.usage_limit === null ? null : num(p.usage_limit), per_customer_limit: p.per_customer_limit === null || p.per_customer_limit === undefined ? null : num(p.per_customer_limit), used_count: num(p.used_count) }) as unknown as Promo); },
    async savePromotion(id, patch) { return ctx.write(() => ctx.rpc<string>('promotion_save', { p_id: id, p: patch })); },
    async zones() { ctx.me(); return (await rows('shipping_zone_v')).map(zoneOf); },
    async saveZone(id, patch) { const { eta_min, eta_max, ...rest } = patch; return ctx.write(() => ctx.rpc<string>('shipping_zone_save', { p_id: id, p: { ...rest, ...(eta_min !== undefined ? { eta_days_min: eta_min } : {}), ...(eta_max !== undefined ? { eta_days_max: eta_max } : {}) } })); },
    async settings() { ctx.me(); const r = await ctx.q<R | null>(sb.from('shop_setting_v').select('*').maybeSingle()); if (!r) throw new ApiError('FORBIDDEN'); return { slug: r.slug as string, store_name: r.store_name as string, enabled: r.enabled as boolean, reservation_minutes: num(r.reservation_minutes) } satisfies ShopSettings; },
    async saveSettings(patch) { await ctx.write(() => ctx.rpc('shop_settings_save', { p: patch })); },
    async orders() {
      ctx.need('shop_order', 'read'); const [orders, promos] = await Promise.all([rows('shop_order_v', (q) => q.order('placed_at', { ascending: false })), rows('promotion_v').catch(() => [] as R[])]);
      const codes = new Map(promos.map((p) => [p.id as string, p.code as string])); return orders.map((o) => orderOf(o, codes));
    },
    async orderLines(orderId) { return (await rows('shop_order_line_v', (q) => q.eq('order_id', orderId))).map((l) => ({ ...l, qty: num(l.qty), unit_price_fils: num(l.unit_price_fils), line_net_fils: num(l.line_net_fils), restocked: num(l.restocked) }) as unknown as ShopOrderLine); },
    async orderEvents(orderId) { return (await rows('order_event_v', (q) => q.eq('order_id', orderId).order('at'))).map((e) => ({ id: String(e.id), order_id: e.order_id, at: e.at, actor: e.actor_id ?? null, kind: e.kind, note: e.note }) as OrderEvent); },
    async fulfilment(orderId) { return (await ctx.q<Fulfilment | null>(sb.from('fulfilment_v').select('*').eq('order_id', orderId).maybeSingle())) ?? null; },
    async setStatus(id, to, version, extra = {}) { await ctx.write(() => ctx.rpc('order_set_status', { p_id: id, p_to: to, p_version: version, p: extra })); },
    async refund(id, restock, note) { await ctx.write(() => ctx.rpc('order_refund', { p_id: id, p_restock: restock, p_note: note })); },
    async refundPartial(id, amountFils, restock, note) { await ctx.write(() => ctx.rpc('order_refund_partial', { p_id: id, p_amount_fils: amountFils, p_restock: restock, p_note: note })); },
    async sweep() { return ctx.write(() => ctx.invoke<number>('shop-sweep', {})); },
    async customers() { ctx.need('shop_customer', 'read'); return rows<ShopCustomer>('shop_customer_v', (q) => q.order('created_at', { ascending: false })); },
    async exportCustomer(id) { return ctx.rpc('shop_customer_export', { p_id: id }); },
    async anonymiseCustomer(id) { await ctx.write(() => ctx.rpc('shop_customer_anonymise', { p_id: id })); },
    async linkContact(customerId, contactId) { await ctx.write(() => ctx.rpc('shop_link_contact', { p_customer: customerId, p_contact: contactId })); },
    async contactOrders(contactId) { return ctx.rpc('crm_contact_orders', { p_contact: contactId }); },
    async report(from, to) { return ctx.rpc('shop_report', { p_from: from, p_to: to }); },
    async priceBooks() { ctx.need('shop_catalog', 'read'); return (await rows('shop_price_book_v', (q) => q.order('name'))).map((b) => ({ id: b.id as string, name: b.name as string, active: b.active as boolean, starts_on: (b.starts_on as string | null) ?? null, ends_on: (b.ends_on as string | null) ?? null, note: (b.note as string) ?? '', version: num(b.version), entries: num(b.entries), customers: num(b.customers) })); },
    async priceBookEntries(bookId) { ctx.need('shop_catalog', 'read'); return (await rows('shop_price_book_entry_v', (q) => q.eq('book_id', bookId))).map((e) => ({ variant_id: e.variant_id as string, price_fils: num(e.price_fils) })); },
    async savePriceBook(id, patch, entries) { return ctx.write(() => ctx.rpc<string>('price_book_save', { p_id: id, p: patch, p_entries: entries ?? null })); },
    async deletePriceBook(id) { await ctx.write(() => ctx.rpc('price_book_delete', { p_id: id })); },
    async setCustomerBook(customerId, bookId) { await ctx.write(() => ctx.rpc('customer_set_book', { p_customer: customerId, p_book: bookId })); },
  };
  const cust = sb.auth.customer;
  if (cust) {
    const profile = async (): Promise<CustomerProfile | null> => (await ctx.rpc<CustomerProfile | null>('customer_profile', {})) ?? null;
    api.account = {
      async requestCode(slug, email) { const { error } = await cust.requestCode(slug, email.trim()); if (error) throw sbError(error); },
      async verifyCode(slug, email, code) { const { data, error } = await cust.verifyCode(slug, email.trim(), code.trim()); if (error || !data.user) throw new ApiError('BAD_CODE', error?.message); const p = await profile(); if (!p) throw new ApiError('NO_PROFILE'); return p; },
      async restore() { const { data } = await sb.auth.getSession(); return data.session ? profile().catch(() => null) : null; },
      async signOut() { await sb.auth.signOut(); },
      profile,
      async saveProfile(patch) { await ctx.rpc('customer_profile_save', { p: patch }); },
      async orders() { return (await ctx.rpc<R[]>('customer_orders', {})).map((o) => ({ ...o, total_fils: num(o.total_fils), refunded_fils: num(o.refunded_fils) }) as unknown as CustomerOrder); },
      async orderLines(orderId) { return (await ctx.rpc<R[]>('customer_order_lines', { p_order: orderId })).map((l) => ({ ...l, qty: num(l.qty), unit_price_fils: num(l.unit_price_fils), line_net_fils: num(l.line_net_fils) }) as unknown as CustomerOrderLine); },
      async addresses() { return ctx.rpc<CustomerAddress[]>('customer_addresses', {}); },
      async saveAddress(id, a) { return ctx.rpc<string>('customer_address_save', { p_id: id, p: a }); },
      async deleteAddress(id) { await ctx.rpc('customer_address_delete', { p_id: id }); },
      async cart() { return ctx.rpc<{ lines: { variant_id: string; qty: number }[]; code: string }>('customer_cart_get', {}); },
      async saveCart(lines, code) { await ctx.rpc('customer_cart_save', { p_lines: lines, p_code: code }); },
      async erase() { await ctx.rpc('customer_erase', {}); await sb.auth.signOut(); },
    };
  }
  return api;
}
