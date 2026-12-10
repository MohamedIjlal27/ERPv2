/** Commerce rules in pure TypeScript (the same rules run in SQL, migration 004). Money is in fils and prices EXCLUDE the 5% VAT. */
import { roundHalfEven } from './money';

export const EMIRATES = ['abu_dhabi', 'dubai', 'sharjah', 'ajman', 'umm_al_quwain', 'ras_al_khaimah', 'fujairah'] as const;
export type Emirate = (typeof EMIRATES)[number];
export const EMIRATE_LABEL: Record<Emirate, { en: string; ar: string }> = { abu_dhabi: { en: 'Abu Dhabi', ar: 'أبوظبي' }, dubai: { en: 'Dubai', ar: 'دبي' }, sharjah: { en: 'Sharjah', ar: 'الشارقة' }, ajman: { en: 'Ajman', ar: 'عجمان' },
  umm_al_quwain: { en: 'Umm Al Quwain', ar: 'أم القيوين' }, ras_al_khaimah: { en: 'Ras Al Khaimah', ar: 'رأس الخيمة' }, fujairah: { en: 'Fujairah', ar: 'الفجيرة' } };
export const VAT_BP = 500;

export interface Variant { id: string; product_id: string; sku: string; options: Record<string, string>; price_fils: number; compare_at_fils: number | null; cost_fils?: number | null; active: boolean; available: number }
export interface Product { id: string; category_id: string | null; name_en: string; name_ar: string; description_en: string; description_ar: string; image_url: string; tags: string[]; tax_class: 'standard' | 'zero'; status: 'draft' | 'active' | 'archived'; version: number }
export interface Category { id: string; parent_id: string | null; name_en: string; name_ar: string; position: number; active: boolean }
export interface Zone { id: string; name_en: string; name_ar: string; emirates: Emirate[]; rate_fils: number; free_over_fils: number | null; eta_min: number; eta_max: number; active: boolean }
export interface Promo { id: string; code: string | null; kind: 'percent' | 'fixed' | 'free_shipping'; value: number; min_subtotal_fils: number; starts_at: string | null; ends_at: string | null; usage_limit: number | null; /** how many times one customer may use it (empty: no limit) */ per_customer_limit?: number | null; used_count: number; active: boolean }
export interface CartLine { variant_id: string; qty: number }
export interface PricedLine { variant_id: string; sku: string; name_en: string; name_ar: string; qty: number; unit_price_fils: number; line_net_fils: number; taxable: boolean }
export interface Pricing { lines: PricedLine[]; subtotal_fils: number; discount_fils: number; shipping_fils: number; net_fils: number; vat_fils: number; total_fils: number; zone_id: string; promo_id: string | null; free_shipping: boolean; eta_min: number; eta_max: number }
export type PriceProblem = { code: 'INVALID_INPUT' | 'QTY_INVALID' | 'UNKNOWN_VARIANT' | 'OUT_OF_STOCK' | 'PROMO_INVALID' | 'PROMO_MIN' | 'NO_SHIPPING'; detail?: string };

export function mergeLines(lines: CartLine[]): CartLine[] {
  const m = new Map<string, number>(); for (const l of lines) m.set(l.variant_id, (m.get(l.variant_id) ?? 0) + l.qty);
  return [...m].map(([variant_id, qty]) => ({ variant_id, qty })).sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1));
}
export interface Catalog { products: Product[]; variants: Variant[]; zones: Zone[]; promos: Promo[] }

/** One function prices the basket: the quote on screen and the order that is saved use it. */
export function priceCart(cat: Catalog, lines: CartLine[], code: string, emirate: string, now = new Date()): Pricing | PriceProblem {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 50) return { code: 'INVALID_INPUT', detail: 'lines' };
  const out: PricedLine[] = []; let sub = 0; let taxSub = 0;
  for (const l of mergeLines(lines)) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 99) return { code: 'QTY_INVALID' };
    const v = cat.variants.find((x) => x.id === l.variant_id && x.active); const p = v && cat.products.find((x) => x.id === v.product_id && x.status === 'active');
    if (!v || !p) return { code: 'UNKNOWN_VARIANT' };
    if (l.qty > v.available) return { code: 'OUT_OF_STOCK', detail: v.sku };
    const net = l.qty * v.price_fils; sub += net; if (p.tax_class === 'standard') taxSub += net;
    out.push({ variant_id: v.id, sku: v.sku, name_en: p.name_en, name_ar: p.name_ar, qty: l.qty, unit_price_fils: v.price_fils, line_net_fils: net, taxable: p.tax_class === 'standard' });
  }
  let disc = 0; let free = false; let promo: Promo | undefined;
  if (code.trim()) {
    promo = cat.promos.find((x) => x.code?.toLowerCase() === code.trim().toLowerCase() && x.active && (!x.starts_at || new Date(x.starts_at) <= now) && (!x.ends_at || new Date(x.ends_at) > now) && (x.usage_limit === null || x.used_count < x.usage_limit));
    if (!promo) return { code: 'PROMO_INVALID' };
    if (sub < promo.min_subtotal_fils) return { code: 'PROMO_MIN', detail: String(promo.min_subtotal_fils) };
    if (promo.kind === 'percent') disc = roundHalfEven((sub * promo.value) / 10000); else if (promo.kind === 'fixed') disc = Math.min(promo.value, sub); else free = true;
  }
  const zone = cat.zones.filter((z) => z.active && z.emirates.includes(emirate as Emirate)).sort((a, b) => a.rate_fils - b.rate_fils)[0];
  if (!zone) return { code: 'NO_SHIPPING', detail: emirate };
  const ship = free || (zone.free_over_fils !== null && sub - disc >= zone.free_over_fils) ? 0 : zone.rate_fils;
  const discTax = sub === 0 ? 0 : roundHalfEven((disc * taxSub) / sub);
  const vat = roundHalfEven(((taxSub - discTax + ship) * VAT_BP) / 10000); const net = sub - disc + ship;
  return { lines: out, subtotal_fils: sub, discount_fils: disc, shipping_fils: ship, net_fils: net, vat_fils: vat, total_fils: net + vat, zone_id: zone.id, promo_id: promo?.id ?? null, free_shipping: free || ship === 0, eta_min: zone.eta_min, eta_max: zone.eta_max };
}
export const isProblem = (r: Pricing | PriceProblem): r is PriceProblem => 'code' in r;

// ---------------------------------------------------------------- orders
export type OrderStatus = 'pending_payment' | 'paid' | 'packed' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
export type PaymentStatus = 'unpaid' | 'paid' | 'failed' | 'refund_due' | 'refunded';
const NEXT: Record<OrderStatus, OrderStatus[]> = { pending_payment: ['cancelled'], paid: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [], refunded: [] };
/** Staff moves. `paid` is reached only by a verified payment, never by a person. */
export const canTransition = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);
export const nextSteps = (from: OrderStatus) => NEXT[from];
export const orderNumber = (year: number, n: number) => `SO-${year}-${String(n).padStart(6, '0')}`;
export const refundable = (pay: PaymentStatus) => pay === 'paid' || pay === 'refund_due';

// ---------------------------------------------------------------- search and filters (English and Arabic)
/** Makes Arabic spellings comparable: removes diacritics and tatweel, merges alef, yeh and heh variants. */
export function normalizeText(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[ً-ٰٟـ]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
export interface Filters { q: string; category: string; min: number | null; max: number | null; inStock: boolean; sort: 'relevance' | 'price_asc' | 'price_desc' | 'name' }
export const NO_FILTERS: Filters = { q: '', category: '', min: null, max: null, inStock: false, sort: 'relevance' };
export function categoryTree(cats: Category[], root: string): Set<string> { const out = new Set<string>([root]); let grew = true; while (grew) { grew = false; for (const c of cats) if (c.parent_id && out.has(c.parent_id) && !out.has(c.id)) { out.add(c.id); grew = true; } } return out; }
export function searchProducts(products: (Product & { variants: Variant[] })[], cats: Category[], f: Filters): (Product & { variants: Variant[] })[] {
  const terms = normalizeText(f.q).split(' ').filter(Boolean); const tree = f.category ? categoryTree(cats, f.category) : null;
  const score = (p: Product & { variants: Variant[] }) => { const hay = normalizeText([p.name_en, p.name_ar, p.description_en, p.description_ar, p.tags.join(' '), ...p.variants.map((v) => v.sku)].join(' ')); const name = normalizeText(`${p.name_en} ${p.name_ar}`);
    return terms.reduce((s, t) => (hay.includes(t) ? s + (name.includes(t) ? 3 : 1) : -1000), 0); };
  const price = (p: { variants: Variant[] }) => Math.min(...p.variants.map((v) => v.price_fils));
  const rows = products.filter((p) => p.status === 'active' && p.variants.length && (!tree || (p.category_id && tree.has(p.category_id))) && (f.min === null || price(p) >= f.min) && (f.max === null || price(p) <= f.max) && (!f.inStock || p.variants.some((v) => v.available > 0)) && (!terms.length || score(p) > 0));
  const by = { relevance: (a: typeof rows[number], b: typeof rows[number]) => score(b) - score(a) || a.name_en.localeCompare(b.name_en), price_asc: (a: typeof rows[number], b: typeof rows[number]) => price(a) - price(b), price_desc: (a: typeof rows[number], b: typeof rows[number]) => price(b) - price(a), name: (a: typeof rows[number], b: typeof rows[number]) => a.name_en.localeCompare(b.name_en) }[f.sort];
  return rows.sort(by);
}
export const stockState = (available: number, lowAt = 3): 'out' | 'low' | 'ok' => (available <= 0 ? 'out' : available <= lowAt ? 'low' : 'ok');

// ---------------------------------------------------------------- price books
export interface PriceBook { id: string; name: string; active: boolean; starts_on: string | null; ends_on: string | null; note: string; version: number; entries: number; customers: number }
/** a book applies today when it is on and today is inside its dates (both ends included) */
export const bookApplies = (b: Pick<PriceBook, 'active' | 'starts_on' | 'ends_on'>, today: string): boolean => b.active && (!b.starts_on || b.starts_on <= today) && (!b.ends_on || b.ends_on >= today);
/** the price a customer pays: the book's price for that variant when the book applies and has one, else the normal price */
export const bookPrice = (book: PriceBook | null | undefined, entries: { variant_id: string; price_fils: number }[], variantId: string, base: number, today: string): number =>
  book && bookApplies(book, today) ? entries.find((e) => e.variant_id === variantId)?.price_fils ?? base : base;
