import { dubaiDate } from '@kit/dates';
import { bookApplies, bookPrice, canTransition, EMIRATES, isProblem, orderNumber, priceCart, refundable, type Catalog, type Category, type Emirate, type OrderStatus, type Product, type Promo, type PriceBook, type Variant, type Zone } from '@/core/commerce';
import { addDaysIso } from '@/core/hr';
import { roundHalfEven } from '@/core/money';
import { fakePsp, signEvent, verifyEvent } from '@/core/psp';
import { ApiError } from '../types';
import type { CustomerAddress, CustomerOrder, CustomerProfile, Fulfilment, InventoryRow, OrderEvent, ProductInput, ShopApi, ShopCustomer, ShopOrder, ShopOrderLine, ShopProduct, ShopReport, ShopSettings, StockMove } from '../shopTypes';
import { crmHost, fileGuards, hrHost, notifyChange, productPhoto } from './index';

const KEY = 'bs:fake:shop:v2';
/** DEMO SECRET: the real one belongs to the payment provider and sits in the server's secrets, never in the browser. */
const DEMO_WEBHOOK_SECRET = 'demo-webhook-secret-not-real';
type Inv = { variant_id: string; on_hand: number; reserved: number; low_stock_at: number };
type Attempt = { id: string; order_id: string; provider: string; ref: string; status: 'created' | 'succeeded' | 'failed' | 'mismatch'; amount_fils: number };
interface Db {
  v: 2; seq: number; redemptions: { promo_id: string; order_id: string; customer_id: string }[]; settings: ShopSettings; categories: Category[]; products: Product[]; variants: (Variant & { cost_fils: number | null })[]; inv: Inv[]; moves: StockMove[]; promos: Promo[]; zones: Zone[]; customers: ShopCustomer[];
  orders: ShopOrder[]; lines: ShopOrderLine[]; events: OrderEvent[]; fulfil: Fulfilment[]; attempts: Attempt[]; seen: string[]; keys: Record<string, string>; counter: Record<string, number>;
}

function seedDb(now = new Date()): Db {
  const today = dubaiDate(now); const iso = (n: number) => `${addDaysIso(today, n)}T09:00:00.000Z`;
  const categories: Category[] = [{ id: 'sc-coffee', parent_id: null, name_en: 'Coffee', name_ar: 'قهوة', position: 1, active: true }, { id: 'sc-beans', parent_id: 'sc-coffee', name_en: 'Beans', name_ar: 'حبوب', position: 1, active: true },
    { id: 'sc-equip', parent_id: null, name_en: 'Equipment', name_ar: 'معدات', position: 2, active: true }, { id: 'sc-acc', parent_id: null, name_en: 'Accessories', name_ar: 'إكسسوارات', position: 3, active: true }];
  const P = (id: string, cat: string, en: string, ar: string, d: string, tags: string[], over: Partial<Product> = {}): Product => ({ id, category_id: cat, name_en: en, name_ar: ar, description_en: d, description_ar: '', image_url: '', tags, tax_class: 'standard', status: 'active', version: 1, ...over });
  const products: Product[] = [
    P('sp-hb', 'sc-beans', 'House blend', 'خلطة المنزل', 'Medium roast, chocolate and nut notes.', ['beans', 'medium']), P('sp-eth', 'sc-beans', 'Ethiopia single origin', 'إثيوبيا أحادية المصدر', 'Light roast with floral aroma.', ['beans', 'light']),
    P('sp-esp', 'sc-equip', 'Home espresso machine', 'ماكينة إسبريسو منزلية', '15 bar pump, steam wand.', ['machine']), P('sp-grind', 'sc-equip', 'Burr grinder', 'مطحنة', 'Steel burrs, 30 settings.', ['grinder']),
    P('sp-mug', 'sc-acc', 'Ceramic mug', 'كوب سيراميك', 'Hand glazed, 300 ml.', ['mug']), P('sp-gift', 'sc-acc', 'Gift card', 'بطاقة هدية', 'A gift card has no VAT in this demo (zero rated sample, ask your accountant).', ['gift'], { tax_class: 'zero' }),
    P('sp-draft', 'sc-acc', 'Seasonal box (not ready)', 'صندوق موسمي', 'Draft', [], { status: 'draft' }),
  ];
  const V = (id: string, pid: string, sku: string, price: number, cost: number | null, options: Record<string, string> = {}, cmp: number | null = null): Db['variants'][number] => ({ id, product_id: pid, sku, options, price_fils: price, compare_at_fils: cmp, cost_fils: cost, active: true, available: 0 });
  const variants = [V('sv-hb1', 'sp-hb', 'HB-1KG', 10000, 6000, { size: '1 kg' }), V('sv-hb2', 'sp-hb', 'HB-250', 3000, 1800, { size: '250 g' }), V('sv-eth', 'sp-eth', 'ETH-250', 4200, 2600, { size: '250 g' }, 4800), V('sv-esp', 'sp-esp', 'ESP-15', 119900, 82000),
    V('sv-gr', 'sp-grind', 'GR-30', 34900, 21000), V('sv-mug-w', 'sp-mug', 'MUG-WH', 4500, 1800, { colour: 'White' }), V('sv-mug-b', 'sp-mug', 'MUG-BL', 4500, 1800, { colour: 'Blue' }), V('sv-gift', 'sp-gift', 'GC-200', 20000, null), V('sv-draft', 'sp-draft', 'BOX-1', 15000, 9000)];
  const stock: Record<string, [number, number]> = { 'sv-hb1': [24, 3], 'sv-hb2': [60, 5], 'sv-eth': [2, 3], 'sv-esp': [6, 2], 'sv-gr': [9, 2], 'sv-mug-w': [30, 5], 'sv-mug-b': [0, 5], 'sv-gift': [100, 0], 'sv-draft': [5, 0] };
  const inv: Inv[] = variants.map((v) => ({ variant_id: v.id, on_hand: stock[v.id]![0], reserved: 0, low_stock_at: stock[v.id]![1] }));
  const promos: Promo[] = [{ id: 'sr-1', code: 'WELCOME10', kind: 'percent', value: 1000, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true }, { id: 'sr-2', code: 'FREESHIP', kind: 'free_shipping', value: 0, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true },
    { id: 'sr-3', code: 'SAVE20', kind: 'fixed', value: 2000, min_subtotal_fils: 10000, starts_at: null, ends_at: null, usage_limit: 50, used_count: 0, active: true }];
  const zones: Zone[] = [{ id: 'sz-1', name_en: 'Dubai and Sharjah', name_ar: 'دبي والشارقة', emirates: ['dubai', 'sharjah'], rate_fils: 1500, free_over_fils: 20000, eta_min: 1, eta_max: 2, active: true },
    { id: 'sz-2', name_en: 'Abu Dhabi and Ajman', name_ar: 'أبوظبي وعجمان', emirates: ['abu_dhabi', 'ajman'], rate_fils: 2000, free_over_fils: 25000, eta_min: 1, eta_max: 3, active: true },
    { id: 'sz-3', name_en: 'Northern emirates', name_ar: 'الإمارات الشمالية', emirates: ['umm_al_quwain', 'ras_al_khaimah', 'fujairah'], rate_fils: 3000, free_over_fils: 30000, eta_min: 2, eta_max: 4, active: true }];
  const customers: ShopCustomer[] = [['sc-1', 'Rana Buyer', 'rana@mail.example'], ['sc-2', 'Tariq Saleh', 'tariq@mail.example'], ['sc-3', 'Huda Nasser', 'huda@mail.example']].map(([id, name, email], i) => ({ id: id!, name: name!, email: email!, phone: `+97150000040${i}`, marketing_consent: i === 0, crm_contact_id: null, anonymised_at: null, created_at: iso(-20) }));
  const db: Db = { v: 2, seq: 1000, redemptions: [], settings: { slug: 'gulf-trading', store_name: 'Gulf Coffee (demo)', enabled: true, reservation_minutes: 30 }, categories, products, variants, inv, moves: [], promos, zones, customers, orders: [], lines: [], events: [], fulfil: [], attempts: [], seen: [], keys: {}, counter: {} };
  inv.forEach((i) => db.moves.push({ id: `m-${i.variant_id}`, variant_id: i.variant_id, delta: i.on_hand, kind: 'receive', ref: '', note: 'opening stock', at: iso(-30) }));
  // history for reports: paid orders on earlier days, one cancelled-and-refunded
  const hist: [string, number, string, [string, number][], OrderStatus][] = [['sc-1', -6, 'dubai', [['sv-hb1', 2]], 'delivered'], ['sc-2', -5, 'abu_dhabi', [['sv-esp', 1]], 'delivered'], ['sc-3', -3, 'sharjah', [['sv-hb2', 3], ['sv-mug-w', 2]], 'shipped'], ['sc-1', -2, 'fujairah', [['sv-eth', 1]], 'packed'], ['sc-2', -1, 'dubai', [['sv-gr', 1]], 'paid']];
  for (const [cid, d, em, lines, status] of hist) {
    const r = priceCart(catalogOf(db), lines.map(([variant_id, qty]) => ({ variant_id, qty })), '', em); if (isProblem(r)) throw new Error(`seed: ${r.code}`);
    for (const [vid, qty] of lines) { inv.find((x) => x.variant_id === vid)!.on_hand -= qty; db.moves.push({ id: `m-s-${db.seq++}`, variant_id: vid, delta: -qty, kind: 'sale', ref: '', note: '', at: iso(d) }); }
    const num = orderNumber(Number(today.slice(0, 4)), (db.counter[today.slice(0, 4)] = (db.counter[today.slice(0, 4)] ?? 0) + 1)); const oid = `so-${db.seq++}`;
    db.orders.push({ id: oid, number: num, customer_id: cid, status, payment_status: 'paid', subtotal_fils: r.subtotal_fils, discount_fils: 0, shipping_fils: r.shipping_fils, net_fils: r.net_fils, vat_fils: r.vat_fils, total_fils: r.total_fils, promo_code: null, zone_id: r.zone_id, ship_to: { emirate: em as Emirate, area: 'Demo area', line1: 'Demo address 1', phone: '' }, stock_state: 'sold', refunded_fils: 0, note: '', placed_at: iso(d), paid_at: iso(d), version: 3 });
    for (const l of r.lines) db.lines.push({ id: `sl-${db.seq++}`, order_id: oid, variant_id: l.variant_id, sku: l.sku, name_en: l.name_en, name_ar: l.name_ar, qty: l.qty, unit_price_fils: l.unit_price_fils, line_net_fils: l.line_net_fils, taxable: l.taxable, restocked: 0 });
    db.events.push({ id: `ev-${db.seq++}`, order_id: oid, at: iso(d), actor: null, kind: 'placed', note: '' }, { id: `ev-${db.seq++}`, order_id: oid, at: iso(d), actor: null, kind: 'paid', note: '' });
    if (['shipped', 'delivered'].includes(status)) db.fulfil.push({ order_id: oid, carrier: 'Local courier', tracking: `LC${100000 + db.seq}`, shipped_at: iso(d + 1), delivered_at: status === 'delivered' ? iso(d + 2) : null });
  }
  return db;
}
const catalogOf = (d: Db): Catalog => ({ products: d.products, zones: d.zones, promos: d.promos, variants: d.variants.map((v) => ({ ...v, available: avail(d, v.id) })) });
/** the warehouse module plugs in here: what online sales may draw on, and where a sale takes its stock from */
export const stockHooks: { sellable?: (vid: string, onHand: number) => number; taken?: (vid: string, qty: number) => void } = {};
export const reservedStock = (vid: string) => db.inv.find((x) => x.variant_id === vid)?.reserved ?? 0;
const avail = (d: Db, vid: string) => { const i = d.inv.find((x) => x.variant_id === vid); return i ? (stockHooks.sellable ? stockHooks.sellable(vid, i.on_hand) : i.on_hand) - i.reserved : 0; };

let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 2) return p; } } catch { /* fresh */ } return seedDb(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetShop(now = new Date()) { db = seedDb(now); acc = { books: [], entries: {}, custBook: {}, addresses: [], session: null }; saveAcc(); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const nid = (p: string) => `${p}-${Date.now().toString(36)}${++db.seq}`;
const event = (order: string, kind: string, note = '', actor: string | null = null) => db.events.push({ id: nid('ev'), order_id: order, at: new Date().toISOString(), actor, kind, note });

function who() { const h = hrHost(); return h; }
const need = (ok: boolean) => { if (!ok) throw new ApiError('FORBIDDEN'); };
function open(slug: string) { if (slug.toLowerCase() !== db.settings.slug || !db.settings.enabled) throw new ApiError('SHOP_CLOSED'); }
const withVariants = (): ShopProduct[] => db.products.map((p) => ({ ...p, variants: db.variants.filter((v) => v.product_id === p.id).map((v) => ({ ...v, available: avail(db, v.id) })) }));
const visibleCost = (h: ReturnType<typeof who>) => h.isAdmin || h.can('shop_cost', 'read');

function release(o: ShopOrder) {
  if (o.stock_state !== 'reserved') return;
  for (const l of db.lines.filter((x) => x.order_id === o.id && x.variant_id)) { const i = db.inv.find((x) => x.variant_id === l.variant_id); if (i) i.reserved = Math.max(0, i.reserved - l.qty); }
  for (const r of db.redemptions.filter((x) => x.order_id === o.id)) { const pr = db.promos.find((p) => p.id === r.promo_id); if (pr) pr.used_count = Math.max(0, pr.used_count - 1); }
  db.redemptions = db.redemptions.filter((x) => x.order_id !== o.id);
  o.stock_state = 'released';
}
function applyConfirm(ref: string, result: 'succeeded' | 'failed', amount: number, eventId: string): string {
  if (db.seen.includes(eventId)) return 'duplicate'; db.seen.push(eventId);
  const a = db.attempts.find((x) => x.ref === ref); if (!a) return 'unknown_payment';
  const o = db.orders.find((x) => x.id === a.order_id)!;
  if (result === 'failed') { a.status = 'failed'; if (o.payment_status === 'unpaid') o.payment_status = 'failed'; event(o.id, 'payment_failed', 'the payment page reported a failure'); return 'failed'; }
  if (amount !== a.amount_fils) { a.status = 'mismatch'; event(o.id, 'payment_mismatch', `provider reported ${amount}, expected ${a.amount_fils}`); return 'amount_mismatch'; }
  a.status = 'succeeded';
  if (o.status === 'pending_payment') {
    Object.assign(o, { status: 'paid', payment_status: 'paid', paid_at: new Date().toISOString(), stock_state: 'sold', version: o.version + 1 });
    for (const l of db.lines.filter((x) => x.order_id === o.id && x.variant_id)) { const i = db.inv.find((x) => x.variant_id === l.variant_id)!; i.on_hand -= l.qty; i.reserved -= l.qty; stockHooks.taken?.(l.variant_id!, l.qty); db.moves.push({ id: nid('m'), variant_id: l.variant_id!, delta: -l.qty, kind: 'sale', ref: o.number, note: '', at: new Date().toISOString() }); }
    event(o.id, 'paid', 'payment confirmed'); return 'paid';
  }
  if (o.status === 'cancelled' && o.payment_status !== 'refunded') { o.payment_status = 'refund_due'; o.version++; event(o.id, 'late_payment', 'paid after the order was cancelled: refund due'); return 'refund_due'; }
  return 'already_paid';
}

// ---------------------------------------------------------------- price books and shoppers' accounts (demo store; the database has the same rules)
interface Acc { carts?: Record<string, { lines: { variant_id: string; qty: number }[]; code: string }>; books: PriceBook[]; entries: Record<string, { variant_id: string; price_fils: number }[]>; custBook: Record<string, string>; addresses: (CustomerAddress & { customer_id: string })[]; session: string | null }
const ACC_KEY = 'bs:fake:shop:acc:v1';
const loadAcc = (): Acc => { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ACC_KEY) : null; if (raw) return JSON.parse(raw) as Acc; } catch { /* fresh */ } return { books: [], entries: {}, custBook: {}, addresses: [], session: null }; };
let acc: Acc = loadAcc();
const saveAcc = () => { try { if (typeof localStorage !== 'undefined') localStorage.setItem(ACC_KEY, JSON.stringify(acc)); } catch { /* blocked */ } };
const todayD = () => dubaiDate(new Date());
const myBook = (): PriceBook | undefined => (acc.session ? acc.books.find((b) => b.id === acc.custBook[acc.session!]) : undefined);
const priced = (vid: string, base: number): number => { const b = myBook(); return b ? bookPrice(b, acc.entries[b.id] ?? [], vid, base, todayD()) : base; };
const catalogFor = (d: Db): Catalog => { const c = catalogOf(d); return acc.session && myBook() ? { ...c, variants: c.variants.map((v) => ({ ...v, price_fils: priced(v.id, v.price_fils) })) } : c; };
const me = (): Db['customers'][number] => { const c = db.customers.find((x) => x.id === acc.session && !x.anonymised_at); if (!c) throw new ApiError('FORBIDDEN'); return c; };
const OPEN_STATES = ['pending_payment', 'paid', 'packed', 'shipped'];
const profileOf = (c: Db['customers'][number]): CustomerProfile => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, marketing_consent: c.marketing_consent, shop: db.settings.store_name, slug: db.settings.slug });
const account: NonNullable<ShopApi['account']> = {
  async requestCode(slug, email) { open(slug); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) throw new ApiError('INVALID_INPUT', 'email'); },
  async verifyCode(slug, email, code) {
    open(slug); if (code.trim() !== '123456') throw new ApiError('BAD_CODE'); const e = email.trim().toLowerCase(); let c = db.customers.find((x) => x.email.toLowerCase() === e && !x.anonymised_at);
    if (!c) { c = { id: nid('sc'), name: e.split('@')[0]!, email: e, phone: '', marketing_consent: false, crm_contact_id: null, anonymised_at: null, created_at: new Date().toISOString() }; db.customers.push(c); save(); }
    acc.session = c.id; saveAcc(); return profileOf(c);
  },
  async restore() { const c = db.customers.find((x) => x.id === acc.session && !x.anonymised_at); return c ? profileOf(c) : null; },
  async signOut() { acc.session = null; saveAcc(); },
  async cart() { const c = me(); return clone(acc.carts?.[c.id] ?? { lines: [], code: '' }); },
  async saveCart(lines, code) {
    const c = me(); if (!Array.isArray(lines) || lines.length > 50 || lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 99 || !l.variant_id)) throw new ApiError('INVALID_INPUT', 'lines');
    (acc.carts ??= {})[c.id] = { lines: clone(lines), code: code.slice(0, 100) }; saveAcc();
  },
  async profile() { const c = db.customers.find((x) => x.id === acc.session && !x.anonymised_at); return c ? profileOf(c) : null; },
  async saveProfile(p) { const c = me(); if (p.name !== undefined && !p.name.trim()) throw new ApiError('INVALID_INPUT', 'name'); if (p.phone && !/^\+?[0-9 ()-]{7,20}$/.test(p.phone)) throw new ApiError('INVALID_INPUT', 'phone'); if (p.name !== undefined) c.name = p.name.trim().slice(0, 100); if (p.phone !== undefined) c.phone = p.phone; if (p.marketing_consent !== undefined) c.marketing_consent = p.marketing_consent; save(); },
  async orders(): Promise<CustomerOrder[]> { const c = me(); return db.orders.filter((o) => o.customer_id === c.id).sort((a, b) => b.placed_at.localeCompare(a.placed_at)).map((o) => { const f = db.fulfil.find((x) => x.order_id === o.id); return { id: o.id, number: o.number, status: o.status, payment_status: o.payment_status, total_fils: o.total_fils, refunded_fils: o.refunded_fils, placed_at: o.placed_at, carrier: f?.carrier ?? null, tracking: f?.tracking ?? null }; }); },
  async orderLines(oid) { const c = me(); if (!db.orders.some((o) => o.id === oid && o.customer_id === c.id)) return []; return db.lines.filter((l) => l.order_id === oid).map((l) => ({ sku: l.sku, name_en: l.name_en, name_ar: l.name_ar, qty: l.qty, unit_price_fils: l.unit_price_fils, line_net_fils: l.line_net_fils })); },
  async addresses() { const c = me(); return acc.addresses.filter((a) => a.customer_id === c.id).sort((a, b) => Number(b.is_default) - Number(a.is_default)).map(({ customer_id: _c, ...a }) => a); },
  async saveAddress(id, a) {
    const c = me(); const mine = acc.addresses.filter((x) => x.customer_id === c.id); if (!id && mine.length >= 10) throw new ApiError('TOO_MANY_ADDRESSES');
    const cur = id ? mine.find((x) => x.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND'); const next = { label: '', emirate: '', area: '', line1: '', phone: '', is_default: false, ...cur, ...a };
    if (!EMIRATES.includes(next.emirate as Emirate) || !next.line1.trim() || (next.phone && !/^\+?[0-9 ()-]{7,20}$/.test(next.phone))) throw new ApiError('INVALID_INPUT', 'values');
    if (next.is_default) for (const x of mine) x.is_default = false; if (cur) Object.assign(cur, next); else acc.addresses.push({ ...next, id: nid('ad'), customer_id: c.id, is_default: next.is_default || mine.length === 0 });
    saveAcc(); return cur?.id ?? acc.addresses.at(-1)!.id;
  },
  async deleteAddress(id) { const c = me(); if (!acc.addresses.some((x) => x.id === id && x.customer_id === c.id)) throw new ApiError('NOT_FOUND'); acc.addresses = acc.addresses.filter((x) => x.id !== id); saveAcc(); },
  async erase() {
    const c = me(); if (db.orders.some((o) => o.customer_id === c.id && OPEN_STATES.includes(o.status))) throw new ApiError('OPEN_ORDERS');
    Object.assign(c, { name: 'Deleted customer', email: `deleted-${c.id.slice(-8)}@invalid.example`, phone: '', marketing_consent: false, crm_contact_id: null, anonymised_at: new Date().toISOString() });
    for (const o of db.orders.filter((x) => x.customer_id === c.id)) { o.ship_to = {} as ShopOrder['ship_to']; o.note = ''; } acc.addresses = acc.addresses.filter((a) => a.customer_id !== c.id); delete acc.custBook[c.id]; delete acc.carts?.[c.id]; acc.session = null; saveAcc(); save();
  },
};

export const fakeShop: ShopApi = {
  account,
  // ------------------------------------------------------------ public
  async catalog(slug) { open(slug); const prods = withVariants().filter((p) => p.status === 'active' && p.variants.some((v) => v.active)).map((p) => ({ ...p, image_url: productPhoto(p.id) ?? p.image_url, variants: p.variants.filter((v) => v.active).map(({ cost_fils: _c, ...v }) => { const pr = priced(v.id, v.price_fils); return pr < v.price_fils ? { ...v, price_fils: pr, compare_at_fils: v.price_fils } : v; }) }));
    return clone({ store_name: db.settings.store_name, categories: db.categories.filter((c) => c.active), products: prods as ShopProduct[], zones: db.zones.filter((z) => z.active) }); },
  async quote(slug, lines, code, emirate, opts = {}) { open(slug); const r = priceCart(catalogFor(db), lines, code, emirate, new Date(), opts); if (isProblem(r)) throw new ApiError(r.code, r.detail); return clone(r); },
  async checkout(slug, input) {
    open(slug); const key = input.idempotency_key.trim(); if (key.length < 8) throw new ApiError('INVALID_INPUT', 'idempotency_key');
    const prior = db.keys[key]; if (prior) { const o = db.orders.find((x) => x.id === prior)!; return { order_id: o.id, number: o.number, total_fils: o.total_fils, payment_ref: db.attempts.filter((a) => a.order_id === o.id).at(-1)?.ref ?? '', repeat: true }; }
    const email = input.customer.email.trim().toLowerCase();
    if (!input.customer.name.trim()) throw new ApiError('INVALID_INPUT', 'customer.name'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError('INVALID_INPUT', 'customer.email');
    if (input.customer.phone && !/^\+?[0-9 ()-]{7,20}$/.test(input.customer.phone)) throw new ApiError('INVALID_INPUT', 'customer.phone'); if (!input.ship_to.line1.trim()) throw new ApiError('INVALID_INPUT', 'ship_to.line1');
    if (!EMIRATES.includes(input.ship_to.emirate)) throw new ApiError('NO_SHIPPING', input.ship_to.emirate);
    if (!['online', 'cod', undefined].includes(input.payment_method)) throw new ApiError('INVALID_INPUT', 'payment_method'); const cod = input.payment_method === 'cod';
    const price = priceCart(catalogFor(db), input.lines, input.code ?? '', input.ship_to.emirate, new Date(), { method: input.method ?? 'standard', cod }); if (isProblem(price)) throw new ApiError(price.code, price.detail);
    let cust = acc.session ? db.customers.find((c) => c.id === acc.session && !c.anonymised_at) : db.customers.find((c) => c.email.toLowerCase() === email && !c.anonymised_at);
    if (!cust) { cust = { id: nid('sc'), name: input.customer.name.trim(), email, phone: input.customer.phone ?? '', marketing_consent: !!input.customer.marketing_consent, crm_contact_id: null, anonymised_at: null, created_at: new Date().toISOString() }; db.customers.push(cust); }
    else { cust.name = input.customer.name.trim(); if (input.customer.phone) cust.phone = input.customer.phone; cust.marketing_consent = cust.marketing_consent || !!input.customer.marketing_consent; }
    for (const pid of price.promo_ids ?? []) { const row = db.promos.find((x) => x.id === pid); if (row?.per_customer_limit && db.redemptions.filter((r) => r.promo_id === row.id && r.customer_id === cust!.id).length >= row.per_customer_limit) throw new ApiError('PROMO_USED'); }
    const year = new Date().getFullYear(); db.counter[year] = (db.counter[year] ?? 0) + 1; const promo = db.promos.find((p) => p.id === price.promo_id);
    const o: ShopOrder = { id: nid('so'), number: orderNumber(year, db.counter[year]!), customer_id: cust.id, status: cod ? 'paid' : 'pending_payment', payment_status: cod ? 'cod_pending' : 'unpaid', delivery_method: price.method ?? 'standard', payment_method: cod ? 'cod' : 'online', cod_fee_fils: price.cod_fee_fils ?? 0, subtotal_fils: price.subtotal_fils, discount_fils: price.discount_fils, shipping_fils: price.shipping_fils, net_fils: price.net_fils, vat_fils: price.vat_fils,
      total_fils: price.total_fils, promo_code: promo?.code ?? null, zone_id: price.zone_id, ship_to: { emirate: input.ship_to.emirate, area: input.ship_to.area ?? '', line1: input.ship_to.line1.trim(), phone: input.ship_to.phone ?? input.customer.phone ?? '' }, stock_state: cod ? 'sold' : 'reserved', refunded_fils: 0, note: '', placed_at: new Date().toISOString(), paid_at: null, version: 1 };
    db.orders.push(o); db.keys[key] = o.id;
    for (const l of price.lines) { db.lines.push({ id: nid('sl'), order_id: o.id, variant_id: l.variant_id, sku: l.sku, name_en: l.name_en, name_ar: l.name_ar, qty: l.qty, unit_price_fils: l.unit_price_fils, line_net_fils: l.line_net_fils, taxable: l.taxable, restocked: 0 });
      const inv = db.inv.find((i) => i.variant_id === l.variant_id)!; if (cod) { inv.on_hand -= l.qty; stockHooks.taken?.(l.variant_id, l.qty); db.moves.push({ id: nid('m'), variant_id: l.variant_id, delta: -l.qty, kind: 'sale', ref: o.number, note: '', at: new Date().toISOString() }); } else inv.reserved += l.qty; }
    for (const pid of price.promo_ids ?? []) { const pr = db.promos.find((p) => p.id === pid)!; pr.used_count++; db.redemptions.push({ promo_id: pr.id, order_id: o.id, customer_id: cust.id }); }
    if (cod) { event(o.id, 'placed', 'order placed, cash on delivery'); event(o.id, 'cod_confirmed', 'confirmed: the customer pays on delivery'); save(); return { order_id: o.id, number: o.number, total_fils: o.total_fils, payment_ref: '', repeat: false, cod: true }; }
    const ref = `pay_${nid('x').replace(/[^a-z0-9]/gi, '')}`; db.attempts.push({ id: nid('pa'), order_id: o.id, provider: fakePsp.name, ref, status: 'created', amount_fils: o.total_fils });
    event(o.id, 'placed', 'order placed, waiting for payment'); save(); return { order_id: o.id, number: o.number, total_fils: o.total_fils, payment_ref: ref, repeat: false };
  },
  async lookup(slug, number, email) {
    open(slug); const o = db.orders.find((x) => x.number === number && db.customers.find((c) => c.id === x.customer_id)?.email.toLowerCase() === email.trim().toLowerCase()); if (!o) throw new ApiError('NOT_FOUND'); const f = db.fulfil.find((x) => x.order_id === o.id);
    return clone({ number: o.number, status: o.status, payment_status: o.payment_status, subtotal_fils: o.subtotal_fils, discount_fils: o.discount_fils, shipping_fils: o.shipping_fils, vat_fils: o.vat_fils, total_fils: o.total_fils,
      lines: db.lines.filter((l) => l.order_id === o.id).map((l) => ({ name_en: l.name_en, name_ar: l.name_ar, qty: l.qty, line_net_fils: l.line_net_fils })), tracking: f ? { carrier: f.carrier, tracking: f.tracking } : null });
  },
  async hostedPay(ref) { const a = db.attempts.find((x) => x.ref === ref); if (!a) throw new ApiError('NOT_FOUND'); const o = db.orders.find((x) => x.id === a.order_id)!; return { number: o.number, amount_fils: a.amount_fils, store_name: db.settings.store_name, status: a.status }; },
  async webhook(body, signature, ts) {
    if (!(await verifyEvent(body, signature, ts, DEMO_WEBHOOK_SECRET))) throw new ApiError('BAD_SIGNATURE');
    const e = JSON.parse(body) as { id: string; ref: string; result: 'succeeded' | 'failed'; amount_fils: number }; const r = applyConfirm(e.ref, e.result, e.amount_fils, e.id); save(); return r;
  },
  async simulateProvider(ref, result) {
    const a = db.attempts.find((x) => x.ref === ref); if (!a) throw new ApiError('NOT_FOUND'); const ts = Math.floor(Date.now() / 1000); const body = JSON.stringify({ id: `evt_${nid('e')}`, ref, result, amount_fils: a.amount_fils, ts });
    return fakeShop.webhook(body, await signEvent(body, ts, DEMO_WEBHOOK_SECRET), ts);
  },

  // ------------------------------------------------------------ back office
  async me() { const h = who(); const a = h.isAdmin; return { canCatalog: a || h.can('shop_catalog', 'read'), canEditCatalog: a || h.can('shop_catalog', 'edit'), canCost: visibleCost(h), canInventory: a || h.can('shop_inventory', 'edit') || h.can('shop_catalog', 'edit'), canOrders: a || h.can('shop_order', 'read'), canEditOrders: a || h.can('shop_order', 'edit'),
    canRefund: a || h.can('shop_order', 'refund'), canCustomers: a || h.can('shop_customer', 'read'), canPromo: a || h.can('shop_promo', 'edit'), canReports: a || h.can('shop_report', 'read'), canSettings: a || h.can('shop_settings', 'edit'), linkEnabled: crmHost().linkEnabled() }; },
  async categories() { need(who().isAdmin || who().can('shop_catalog', 'read')); return clone(db.categories); },
  async saveCategory(id, patch) {
    const h = who(); need(h.isAdmin || h.can('shop_catalog', id ? 'edit' : 'create')); if (!patch.name_en?.trim() && !id) throw new ApiError('INVALID_INPUT', 'name_en');
    if (id && patch.parent_id) { let up: string | null = patch.parent_id; let n = 0; while (up && n++ < 50) { if (up === id) throw new ApiError('CATEGORY_CYCLE'); up = db.categories.find((c) => c.id === up)?.parent_id ?? null; } }
    if (!id) { const c: Category = { id: nid('sc'), parent_id: patch.parent_id ?? null, name_en: patch.name_en!.trim(), name_ar: patch.name_ar ?? '', position: patch.position ?? 0, active: patch.active ?? true }; db.categories.push(c); save(); return c.id; }
    const c = db.categories.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); Object.assign(c, patch); save(); return c.id;
  },
  async products() { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'read')); const cost = visibleCost(h); return clone(withVariants().map((p) => ({ ...p, variants: p.variants.map((v) => (cost ? v : { ...v, cost_fils: null })) }))); },
  async saveProduct(id, patch, version) {
    const h = who(); need(h.isAdmin || h.can('shop_catalog', id ? 'edit' : 'create')); const cost = visibleCost(h);
    if (!id && !patch.name_en?.trim()) throw new ApiError('INVALID_INPUT', 'name_en');
    if (patch.status && !['draft', 'active', 'archived'].includes(patch.status)) throw new ApiError('INVALID_INPUT', 'status');
    for (const v of patch.variants ?? []) { if (!(v.price_fils > 0) || !Number.isInteger(v.price_fils)) throw new ApiError('INVALID_INPUT', 'price'); if (!v.sku.trim()) throw new ApiError('INVALID_INPUT', 'sku'); if (v.compare_at_fils != null && v.compare_at_fils <= v.price_fils) throw new ApiError('INVALID_INPUT', 'price'); if ('cost_fils' in v && v.cost_fils !== undefined && !cost) throw new ApiError('FORBIDDEN_FIELD', 'cost_fils'); }
    for (const v of patch.variants ?? []) if (v.weight_g !== undefined && (!Number.isInteger(v.weight_g) || v.weight_g < 0 || v.weight_g > 1_000_000)) throw new ApiError('INVALID_INPUT', 'weight_g');
    const skus = (patch.variants ?? []).map((v) => v.sku.trim().toLowerCase()); if (new Set(skus).size !== skus.length) throw new ApiError('DUPLICATE_SKU');
    for (const v of patch.variants ?? []) if (db.variants.some((x) => x.sku.toLowerCase() === v.sku.trim().toLowerCase() && x.id !== v.id)) throw new ApiError('DUPLICATE_SKU', v.sku);
    let p = id ? db.products.find((x) => x.id === id) : undefined;
    if (id) { if (!p) throw new ApiError('NOT_FOUND'); if (version !== undefined && p.version !== version) throw new ApiError('STALE_VERSION'); }
    const { variants, ...fields } = patch;
    if (!p) { p = { id: nid('sp'), category_id: null, name_en: '', name_ar: '', description_en: '', description_ar: '', image_url: '', tags: [], tax_class: 'standard', status: 'draft', version: 0 }; db.products.push(p); }
    Object.assign(p, fields, { version: p.version + 1 });
    if (variants) {
      const keep: string[] = [];
      for (const v of variants) {
        let row = v.id ? db.variants.find((x) => x.id === v.id && x.product_id === p!.id) : undefined; if (v.id && !row) throw new ApiError('NOT_FOUND', 'variant');
        if (!row) { row = { id: nid('sv'), product_id: p.id, sku: v.sku.trim(), options: {}, price_fils: v.price_fils, compare_at_fils: null, cost_fils: null, active: true, available: 0 }; db.variants.push(row); db.inv.push({ variant_id: row.id, on_hand: 0, reserved: 0, low_stock_at: 3 }); }
        Object.assign(row, { sku: v.sku.trim(), price_fils: v.price_fils, options: v.options ?? row.options, compare_at_fils: v.compare_at_fils === undefined ? row.compare_at_fils : v.compare_at_fils, active: v.active ?? row.active, weight_g: v.weight_g ?? row.weight_g ?? 0 }); if (v.weight_g !== undefined && (!Number.isInteger(v.weight_g) || v.weight_g < 0 || v.weight_g > 1_000_000)) throw new ApiError('INVALID_INPUT', 'weight_g'); if ('cost_fils' in v && v.cost_fils !== undefined) row.cost_fils = v.cost_fils; keep.push(row.id);
      }
      for (const old of db.variants.filter((x) => x.product_id === p!.id && !keep.includes(x.id))) { if (db.lines.some((l) => l.variant_id === old.id)) old.active = false; else { db.variants = db.variants.filter((x) => x.id !== old.id); db.inv = db.inv.filter((i) => i.variant_id !== old.id); } }
    }
    if (p.status === 'active' && !db.variants.some((v) => v.product_id === p!.id && v.active)) throw new ApiError('NO_VARIANTS');
    h.audit(id ? 'update' : 'create', 'shop_product', p.id, id ? 'product changed' : 'product created'); save(); return p.id;
  },
  async inventory() { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'read') || h.can('shop_inventory', 'edit')); return clone(db.inv.map((i) => { const v = db.variants.find((x) => x.id === i.variant_id)!; return { variant_id: i.variant_id, sku: v.sku, product: db.products.find((p) => p.id === v.product_id)?.name_en ?? '', on_hand: i.on_hand, reserved: i.reserved, low_stock_at: i.low_stock_at }; }) as InventoryRow[]); },
  async stockMoves(variantId) { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'read') || h.can('shop_inventory', 'edit')); return clone(db.moves.filter((m) => m.variant_id === variantId).sort((a, b) => b.at.localeCompare(a.at))); },
  async adjustStock(variantId, delta, kind, note = '') {
    const h = who(); need(h.isAdmin || h.can('shop_inventory', 'edit') || h.can('shop_catalog', 'edit')); const i = db.inv.find((x) => x.variant_id === variantId); if (!i) throw new ApiError('NOT_FOUND');
    if (!['receive', 'adjust'].includes(kind) || !Number.isInteger(delta) || delta === 0) throw new ApiError('INVALID_INPUT', 'adjustment'); if (kind === 'adjust' && !note.trim()) throw new ApiError('REASON_REQUIRED'); if (kind === 'receive' && delta < 0) throw new ApiError('INVALID_INPUT', 'delta');
    if (i.on_hand + delta < i.reserved) throw new ApiError('BELOW_RESERVED', String(i.reserved)); i.on_hand += delta; db.moves.push({ id: nid('m'), variant_id: variantId, delta, kind, ref: '', note, at: new Date().toISOString() }); save(); return i.on_hand;
  },
  async promotions() { const h = who(); need(h.isAdmin || h.can('shop_promo', 'edit')); return clone(db.promos); },
  async savePromotion(id, patch) {
    const h = who(); need(h.isAdmin || h.can('shop_promo', 'edit')); const next = { ...(id ? db.promos.find((p) => p.id === id) : { kind: 'percent', value: 0, min_subtotal_fils: 0, starts_at: null, ends_at: null, usage_limit: null, used_count: 0, active: true, code: null }), ...patch } as Promo;
    if (patch.code && !/^[A-Za-z0-9_-]{3,30}$/.test(patch.code)) throw new ApiError('INVALID_INPUT', 'code'); if (!['percent', 'fixed', 'free_shipping', 'bogo'].includes(next.kind)) throw new ApiError('INVALID_INPUT', 'kind');
    if (next.kind === 'bogo' && (!(next.buy_qty && next.buy_qty >= 1 && next.buy_qty <= 99) || !(next.get_qty && next.get_qty >= 1 && next.get_qty <= 99) || !next.variant_id || !db.variants.some((v) => v.id === next.variant_id))) throw new ApiError('INVALID_INPUT', 'values');
    if ((next.kind === 'percent' && !(next.value >= 1 && next.value <= 10000)) || (next.kind === 'fixed' && !(next.value > 0)) || next.min_subtotal_fils < 0 || (next.usage_limit !== null && next.usage_limit < 1) || (next.per_customer_limit != null && next.per_customer_limit < 1) || (next.starts_at && next.ends_at && next.ends_at <= next.starts_at)) throw new ApiError('INVALID_INPUT', 'values');
    if (next.code && db.promos.some((p) => p.code?.toLowerCase() === next.code!.toLowerCase() && p.id !== id)) throw new ApiError('DUPLICATE_CODE');
    if (!id) { next.id = nid('sr'); db.promos.push(next); } else Object.assign(db.promos.find((p) => p.id === id)!, next); h.audit(id ? 'update' : 'create', 'promotion', next.id); save(); return next.id;
  },
  async zones() { const h = who(); need(h.isAdmin || h.can('shop_settings', 'edit') || h.can('shop_order', 'read')); return clone(db.zones); },
  async saveZone(id, patch) {
    const h = who(); need(h.isAdmin || h.can('shop_settings', 'edit')); const next = { ...(id ? db.zones.find((z) => z.id === id) : { name_en: '', name_ar: '', emirates: [], rate_fils: 0, free_over_fils: null, eta_min: 1, eta_max: 3, active: true }), ...patch } as Zone;
    if (!next.emirates.length || next.emirates.some((e) => !EMIRATES.includes(e)) || !(next.rate_fils >= 0) || (next.free_over_fils !== null && !(next.free_over_fils > 0)) || next.eta_max < next.eta_min || !next.name_en.trim()) throw new ApiError('INVALID_INPUT', 'values');
    const tiers = next.weight_tiers ?? []; if (tiers.length > 10 || tiers.some((x) => !Number.isInteger(x.up_to_g) || x.up_to_g < 1 || x.up_to_g > 1_000_000 || !Number.isInteger(x.rate_fils) || x.rate_fils < 0 || x.rate_fils > 1_000_000)) throw new ApiError('INVALID_INPUT', 'weight_tiers');
    for (const k of ['express_extra_fils', 'cod_fee_fils'] as const) { const x = next[k]; if (x != null && (!Number.isInteger(x) || x < 0 || x > 1_000_000)) throw new ApiError('INVALID_INPUT', k); } if (next.cod_max_fils != null && !(next.cod_max_fils > 0)) throw new ApiError('INVALID_INPUT', 'cod_max_fils');
    if (!id) { next.id = nid('sz'); db.zones.push(next); } else Object.assign(db.zones.find((z) => z.id === id)!, next); h.audit(id ? 'update' : 'create', 'shipping_zone', next.id); save(); return next.id;
  },
  async settings() { const h = who(); need(h.isAdmin || h.can('shop_settings', 'edit') || h.can('shop_order', 'read') || h.can('shop_catalog', 'read')); return clone(db.settings); },
  async saveSettings(patch) {
    const h = who(); need(h.isAdmin || h.can('shop_settings', 'edit')); const n = { ...db.settings, ...patch };
    if (!/^[a-z0-9-]{3,40}$/.test(n.slug) || !n.store_name.trim() || n.reservation_minutes < 5 || n.reservation_minutes > 1440) throw new ApiError('INVALID_INPUT', 'values'); db.settings = n; h.audit('update', 'shop_setting', 'shop', 'shop settings changed'); save();
  },
  async orders() { const h = who(); need(h.isAdmin || h.can('shop_order', 'read')); return clone([...db.orders].sort((a, b) => b.placed_at.localeCompare(a.placed_at))); },
  async orderLines(orderId) { const h = who(); need(h.isAdmin || h.can('shop_order', 'read')); return clone(db.lines.filter((l) => l.order_id === orderId)); },
  async orderEvents(orderId) { const h = who(); need(h.isAdmin || h.can('shop_order', 'read')); return clone(db.events.filter((e) => e.order_id === orderId)); },
  async fulfilment(orderId) { const h = who(); need(h.isAdmin || h.can('shop_order', 'read')); return clone(db.fulfil.find((f) => f.order_id === orderId) ?? null); },
  async setStatus(id, to, version, extra = {}) {
    const h = who(); need(h.isAdmin || h.can('shop_order', 'edit')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.version !== version) throw new ApiError('STALE_VERSION');
    if (!canTransition(o.status, to)) throw new ApiError('INVALID_TRANSITION', `${o.status}->${to}`); if (to === 'shipped' && !extra.tracking?.trim()) throw new ApiError('TRACKING_REQUIRED');
    if (to === 'cancelled') {
      if (o.status === 'pending_payment') release(o);
      else { for (const l of db.lines.filter((x) => x.order_id === id && x.variant_id)) { db.inv.find((i) => i.variant_id === l.variant_id)!.on_hand += l.qty; db.moves.push({ id: nid('m'), variant_id: l.variant_id!, delta: l.qty, kind: 'return', ref: o.number, note: 'order cancelled before shipping', at: new Date().toISOString() }); } o.payment_status = o.payment_status === 'cod_pending' ? 'unpaid' : 'refund_due'; }
    }
    if (to === 'shipped') { const f = db.fulfil.find((x) => x.order_id === id); if (f) Object.assign(f, { carrier: extra.carrier ?? '', tracking: extra.tracking!.trim(), shipped_at: new Date().toISOString() }); else db.fulfil.push({ order_id: id, carrier: extra.carrier ?? '', tracking: extra.tracking!.trim(), shipped_at: new Date().toISOString(), delivered_at: null }); }
    if (to === 'delivered') { const f = db.fulfil.find((x) => x.order_id === id); if (f) f.delivered_at = new Date().toISOString(); if (o.payment_status === 'cod_pending') { o.payment_status = 'paid'; o.paid_at = new Date().toISOString(); event(id, 'cod_collected', 'cash collected on delivery', h.userId); } }
    o.status = to; if (extra.note !== undefined) o.note = extra.note; o.version++; event(id, to, extra.note ?? '', h.userId); save();
  },
  async refund(id, restock, note) {
    const h = who(); need(h.isAdmin || h.can('shop_order', 'refund')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (!refundable(o.payment_status)) throw new ApiError('INVALID_STATE', o.payment_status); if (!note.trim()) throw new ApiError('REASON_REQUIRED');
    if (restock && ['paid', 'packed', 'shipped', 'delivered'].includes(o.status) && o.stock_state === 'sold') for (const l of db.lines.filter((x) => x.order_id === id && x.variant_id)) { db.inv.find((i) => i.variant_id === l.variant_id)!.on_hand += l.qty; db.moves.push({ id: nid('m'), variant_id: l.variant_id!, delta: l.qty, kind: 'return', ref: o.number, note: 'refund with restock', at: new Date().toISOString() }); }
    await fakePsp.refund({ ref: db.attempts.find((a) => a.order_id === id)?.ref ?? '', amountFils: o.total_fils });
    o.payment_status = 'refunded'; o.refunded_fils = o.total_fils; if (o.status !== 'cancelled') o.status = 'refunded'; o.version++; event(id, 'refunded', note, h.userId); save();
  },
  async refundPartial(id, amount, restock, note) {
    const h = who(); need(h.isAdmin || h.can('shop_order', 'refund')); const o = db.orders.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); if (o.payment_status !== 'paid') throw new ApiError('INVALID_STATE', o.payment_status); if (!note.trim()) throw new ApiError('REASON_REQUIRED');
    if (!Number.isInteger(amount) || amount < 1 || amount > o.total_fils - o.refunded_fils) throw new ApiError('INVALID_AMOUNT', String(o.total_fils - o.refunded_fils));
    const lines = db.lines.filter((l) => l.order_id === id); for (const r of restock) { const l = lines.find((x) => x.id === r.line_id); if (!l || !Number.isInteger(r.qty) || r.qty < 1 || r.qty > l.qty - l.restocked) throw new ApiError('INVALID_INPUT', 'restock'); if (o.stock_state !== 'sold' || !['paid', 'packed', 'shipped', 'delivered'].includes(o.status)) throw new ApiError('INVALID_STATE', 'stock'); }
    for (const r of restock) { const l = lines.find((x) => x.id === r.line_id)!; if (l.variant_id) { db.inv.find((i) => i.variant_id === l.variant_id)!.on_hand += r.qty; db.moves.push({ id: nid('m'), variant_id: l.variant_id, delta: r.qty, kind: 'return', ref: o.number, note: 'partial refund with restock', at: new Date().toISOString() }); } l.restocked += r.qty; }
    o.refunded_fils += amount; if (o.refunded_fils === o.total_fils) { o.payment_status = 'refunded'; if (o.status !== 'cancelled') o.status = 'refunded'; } o.version++; event(id, 'partial_refund', `${amount} fils: ${note}`, h.userId); save();
  },
  async sweep() { const h = who(); need(h.isAdmin || h.can('shop_settings', 'edit')); let n = 0; for (const o of db.orders) if (o.status === 'pending_payment' && Date.parse(o.placed_at) < Date.now() - db.settings.reservation_minutes * 60_000) { release(o); o.status = 'cancelled'; o.version++; event(o.id, 'expired', 'payment not completed in time: stock released'); n++; } save(); return n; },
  async priceBooks() { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'read')); return clone(acc.books.map((b) => ({ ...b, entries: (acc.entries[b.id] ?? []).length, customers: Object.entries(acc.custBook).filter(([cid, bid]) => bid === b.id && db.customers.some((c) => c.id === cid && !c.anonymised_at)).length }))); },
  async priceBookEntries(bid) { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'read')); return clone(acc.entries[bid] ?? []); },
  async savePriceBook(id, patch, entries) {
    const h = who(); need(h.isAdmin || h.can('shop_catalog', 'edit')); const cur = id ? acc.books.find((b) => b.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND');
    const next: PriceBook = { id: cur?.id ?? nid('pb'), name: '', active: true, starts_on: null, ends_on: null, note: '', version: 1, entries: 0, customers: 0, ...cur, ...patch }; next.name = next.name.trim();
    if (!next.name || next.name.length > 80 || next.note.length > 500) throw new ApiError('INVALID_INPUT', 'name'); if (acc.books.some((b) => b.id !== next.id && b.name.toLowerCase() === next.name.toLowerCase())) throw new ApiError('DUPLICATE_NAME');
    if (next.starts_on && next.ends_on && next.ends_on < next.starts_on) throw new ApiError('INVALID_INPUT', 'values');
    if (entries) { if (entries.length > 5000) throw new ApiError('INVALID_INPUT', 'entries'); const seen = new Set<string>(); for (const e of entries) { if (!db.variants.some((v) => v.id === e.variant_id)) throw new ApiError('INVALID_INPUT', 'variant_id'); if (!Number.isInteger(e.price_fils) || e.price_fils < 0 || e.price_fils > 100_000_000 || seen.has(e.variant_id)) throw new ApiError('INVALID_INPUT', 'price'); seen.add(e.variant_id); } acc.entries[next.id] = clone(entries); }
    if (cur) Object.assign(cur, next, { version: cur.version + 1 }); else acc.books.push(next); saveAcc(); notifyChange(); return next.id;
  },
  async deletePriceBook(id) { const h = who(); need(h.isAdmin || h.can('shop_catalog', 'edit')); if (!acc.books.some((b) => b.id === id)) throw new ApiError('NOT_FOUND'); acc.books = acc.books.filter((b) => b.id !== id); delete acc.entries[id]; for (const k of Object.keys(acc.custBook)) if (acc.custBook[k] === id) delete acc.custBook[k]; saveAcc(); notifyChange(); },
  async setCustomerBook(cid, bid) { const h = who(); need(h.isAdmin || h.can('shop_customer', 'edit')); if (!db.customers.some((c) => c.id === cid && !c.anonymised_at)) throw new ApiError('NOT_FOUND'); if (bid && !acc.books.some((b) => b.id === bid)) throw new ApiError('NOT_FOUND'); if (bid) acc.custBook[cid] = bid; else delete acc.custBook[cid]; saveAcc(); notifyChange(); },
  async customers() { const h = who(); need(h.isAdmin || h.can('shop_customer', 'read')); return clone(db.customers.map((c) => ({ ...c, price_book_id: acc.custBook[c.id] ?? null }))); },
  async exportCustomer(id) { const h = who(); need(h.isAdmin || h.can('shop_customer', 'read')); const c = db.customers.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); h.audit('export', 'shop_customer', id, 'subject access export'); return clone({ customer: c, orders: db.orders.filter((o) => o.customer_id === id).map((o) => ({ number: o.number, status: o.status, total_fils: o.total_fils, placed_at: o.placed_at, ship_to: o.ship_to })) }); },
  async anonymiseCustomer(id) {
    const h = who(); need(h.isAdmin || h.can('shop_customer', 'delete')); const c = db.customers.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); if (db.orders.some((o) => o.customer_id === id && ['pending_payment', 'paid', 'packed', 'shipped'].includes(o.status))) throw new ApiError('OPEN_ORDERS');
    Object.assign(c, { name: 'Deleted customer', email: `deleted-${c.id.slice(-8)}@invalid.example`, phone: '', marketing_consent: false, crm_contact_id: null, anonymised_at: new Date().toISOString() }); for (const o of db.orders.filter((x) => x.customer_id === id)) { o.ship_to = {}; o.note = ''; } h.audit('privacy', 'shop_customer', id, 'erasure completed'); save();
  },
  async linkContact(customerId, contactId) {
    const h = who(); const crm = crmHost(); need((h.isAdmin || h.can('shop_customer', 'edit')) && (h.isAdmin || h.can('contact', 'read'))); if (!crm.linkEnabled()) throw new ApiError('LINK_DISABLED');
    const c = db.customers.find((x) => x.id === customerId && !x.anonymised_at); if (!c) throw new ApiError('NOT_FOUND'); if (contactId && !(await crm.contacts()).some((x) => x.id === contactId)) throw new ApiError('NOT_FOUND', 'contact');
    c.crm_contact_id = contactId; h.audit('update', 'shop_customer', customerId, contactId ? 'linked to a CRM contact' : 'CRM link removed'); save();
  },
  async contactOrders(contactId) {
    const h = who(); need((h.isAdmin || h.can('shop_order', 'read')) && (h.isAdmin || h.can('contact', 'read'))); if (!crmHost().linkEnabled()) return [];
    if (!(await crmHost().contacts()).some((x) => x.id === contactId)) throw new ApiError('NOT_FOUND');
    const ids = db.customers.filter((c) => c.crm_contact_id === contactId).map((c) => c.id); return clone(db.orders.filter((o) => ids.includes(o.customer_id)).sort((a, b) => b.placed_at.localeCompare(a.placed_at)).map((o) => ({ id: o.id, number: o.number, status: o.status, total_fils: o.total_fils, placed_at: o.placed_at })));
  },
  async report(from, to) {
    const h = who(); need(h.isAdmin || h.can('shop_report', 'read')); if (to < from || (Date.parse(to) - Date.parse(from)) / 86_400_000 > 400) throw new ApiError('INVALID_INPUT', 'dates');
    const inRange = db.orders.filter((o) => o.paid_at && o.paid_at.slice(0, 10) >= from && o.paid_at.slice(0, 10) <= to); const paid = inRange.filter((o) => o.payment_status === 'paid');
    const group = <T,>(rows: T[], key: (r: T) => string) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]); return m; };
    const lines = db.lines.filter((l) => paid.some((o) => o.id === l.order_id));
    const lowStock = db.inv.filter((i) => { const v = db.variants.find((x) => x.id === i.variant_id)!; return v.active && i.on_hand - i.reserved <= i.low_stock_at; }).map((i) => ({ sku: db.variants.find((x) => x.id === i.variant_id)!.sku, available: i.on_hand - i.reserved })).sort((a, b) => a.available - b.available);
    return clone({ orders: inRange.length, revenue_net_fils: paid.reduce((s, o) => s + o.net_fils - roundHalfEven((o.refunded_fils * o.net_fils) / o.total_fils), 0), vat_fils: paid.reduce((s, o) => s + o.vat_fils - roundHalfEven((o.refunded_fils * o.vat_fils) / o.total_fils), 0), refunded_fils: inRange.reduce((s, o) => s + o.refunded_fils, 0),
      by_day: [...group(paid, (o) => o.paid_at!.slice(0, 10))].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, r]) => ({ day, orders: r.length, net_fils: r.reduce((s, o) => s + o.net_fils, 0) })),
      by_product: [...group(lines, (l) => l.sku)].map(([sku, r]) => ({ sku, name_en: r[0]!.name_en, qty: r.reduce((s, l) => s + l.qty, 0), net_fils: r.reduce((s, l) => s + l.line_net_fils, 0) })).sort((a, b) => b.net_fils - a.net_fils),
      by_category: [...group(lines, (l) => { const v = db.variants.find((x) => x.id === l.variant_id); const c = v ? db.categories.find((x) => x.id === db.products.find((p) => p.id === v.product_id)?.category_id) : undefined; return c?.name_en ?? 'Uncategorised'; })].map(([category, r]) => ({ category, qty: r.reduce((s, l) => s + l.qty, 0), net_fils: r.reduce((s, l) => s + l.line_net_fils, 0) })).sort((a, b) => b.net_fils - a.net_fils),
      by_emirate: [...group(paid, (o) => o.ship_to.emirate ?? '')].map(([emirate, r]) => ({ emirate, orders: r.length, net_fils: r.reduce((s, o) => s + o.net_fils, 0) })).sort((a, b) => b.net_fils - a.net_fils), low_stock: lowStock,
      stock_value_cost_fils: visibleCost(h) ? db.inv.reduce((s, i) => s + i.on_hand * (db.variants.find((v) => v.id === i.variant_id)?.cost_fils ?? 0), 0) : null } as ShopReport);
  },
};

fileGuards.shop_product = (id, write) => { const h = who(); return db.products.some((p) => p.id === id) && (h.isAdmin || h.can('shop_catalog', write ? 'edit' : 'read')); };

// ---------------------------------------------------------------- what purchasing and accounting need from the shop (the demo's equivalent of reading the shop tables)
/** every variant with its product name and last cost */
export const shopVariants = () => db.variants.map((v) => ({ id: v.id, sku: v.sku, product: db.products.find((p) => p.id === v.product_id)?.name_en ?? '', cost_fils: v.cost_fils ?? null }));
/** goods received: stock goes up and the variant's cost follows the last price paid */
export function receiveStock(variantId: string, qty: number, ref: string, costFils: number) {
  const v = db.variants.find((x) => x.id === variantId); const i = db.inv.find((x) => x.variant_id === variantId); if (!v || !i) return;
  i.on_hand += qty; v.cost_fils = costFils; db.moves.push({ id: nid('m'), variant_id: variantId, delta: qty, kind: 'receive', ref, note: 'purchase order', at: new Date().toISOString() }); save();
}
/** what the ledger is built from: paid orders with the cost of their lines, and the refund events */
export function ledgerFeed() {
  const cost = (variantId: string | null) => db.variants.find((v) => v.id === variantId)?.cost_fils ?? 0;
  return clone({ orders: db.orders.map((o) => ({ ...o, cost_fils: db.lines.filter((l) => l.order_id === o.id).reduce((s, l) => s + l.qty * cost(l.variant_id), 0), cod: o.payment_method === 'cod' })), events: db.events.filter((e) => e.kind === 'refunded' || e.kind === 'partial_refund') });
}
/** free stock (on hand less what shoppers have reserved) */
export const onHandStock = (variantId: string) => db.inv.find((x) => x.variant_id === variantId)?.on_hand ?? 0;
export const freeStock = (variantId: string) => { const i = db.inv.find((x) => x.variant_id === variantId); return i ? i.on_hand - i.reserved : 0; };
/** a stock move made by production: negative takes components out, positive brings finished goods in */
export function moveStock(variantId: string, delta: number, kind: 'receive' | 'adjust', ref: string, note: string) { const i = db.inv.find((x) => x.variant_id === variantId); if (!i) return; i.on_hand += delta; db.moves.push({ id: nid('m'), variant_id: variantId, delta, kind, ref, note, at: new Date().toISOString() }); save(); }
export function setVariantCost(variantId: string, cost: number) { const v = db.variants.find((x) => x.id === variantId); if (v) { v.cost_fils = cost; save(); } }
