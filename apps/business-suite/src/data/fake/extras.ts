import { ApiError } from '../types';
import type { ExtrasApi, ForecastAdjustmentRow, PickLine, ProductRef, ProductReviewRow, ReorderRow, SavedViewRow } from '../extrasTypes';
import { parseCard } from '../../core/card';
import { makePdf, type PdfLine } from '../../core/pdf';
import { emailHost, fakeApi } from './index';
import { fakeShop } from './shop';
import { fakeWarehouses } from './warehouses';

/** In-browser stand-in for the back-end extras: same rules as the database functions, kept in memory, with a little demo data. */
let views: SavedViewRow[] = []; let adj: ForecastAdjustmentRow[] = []; let reviews: ProductReviewRow[] = []; let wish: string[] = []; let seen: string[] = []; let reorder: { warehouse_id: string; variant_id: string; reorder_at: number }[] = []; let n = 0; let seeded = false;
const id = () => `x-${++n}`;
export const resetExtras = () => { views = []; adj = []; reviews = []; wish = []; seen = []; reorder = []; n = 0; seeded = false; };
const names = async () => new Map((await fakeShop.catalog('gulf-trading')).products.map((p) => [p.id, p])); 
const ref = async (ids: string[]): Promise<ProductRef[]> => { const m = await names(); return ids.filter((i) => m.has(i)).map((i) => ({ product_id: i, name_en: m.get(i)!.name_en, name_ar: m.get(i)!.name_ar || m.get(i)!.name_en })); };
const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
/** demo data: two company views, one forecast override, two approved reviews and one waiting */
async function seed() {
  if (seeded) return; seeded = true;
  views.push({ id: id(), object: 'lead', name: 'Hot leads (team)', config: { filter: 'working', q: '' }, shared: true, owner_id: 'team' }, { id: id(), object: 'opportunity', name: 'Mine, open', config: { mine: true }, shared: true, owner_id: 'team' });
  const users = fakeApi.demoUsers(); const rep = users.find((u) => !u.isAdmin) ?? users[0]; if (rep) adj.push({ id: id(), user_id: rep.id, period: `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`, delta_fils: 500000, reason: 'Large renewal expected to slip into this period', by_user: 'team', at: ago(2) });
  const ps = await fakeShop.catalog('gulf-trading').then((c) => c.products).catch(() => []); const p = ps[0]; if (p) reviews.push({ id: id(), product_id: p.id, author: 'Huda', rating: 5, title: 'Fresh and fast', body: 'Arrived the next day and tasted great.', verified: true, status: 'approved', note: '', created_at: ago(6) }, { id: id(), product_id: p.id, author: 'Yusuf', rating: 4, title: 'Good value', body: 'Would order again.', verified: true, status: 'approved', note: '', created_at: ago(3) }, { id: id(), product_id: p.id, author: 'Mona', rating: 3, title: 'Okay', body: 'Packaging could be better.', verified: false, status: 'pending', note: '', created_at: ago(1) });
}
const period = (p: string) => /^\d{4}-(Q[1-4]|(0[1-9]|1[0-2]))$/.test(p);
export const fakeExtras: ExtrasApi = {
  async savedViews(object) { await seed(); return views.filter((v) => v.object === object); },
  async saveView(v) { await seed(); if (!/^[a-z_]{2,40}$/.test(v.object) || !v.name.trim() || v.name.length > 40) throw new ApiError('INVALID_INPUT', 'values'); const me = fakeApi.session(); if (v.shared && !me?.isAdmin) throw new ApiError('FORBIDDEN');
    const i = views.findIndex((x) => x.object === v.object && x.name === v.name.trim() && x.owner_id === (me?.user.id ?? 'me')); const row: SavedViewRow = { id: i >= 0 ? views[i]!.id : id(), object: v.object, name: v.name.trim(), config: v.config, shared: !!v.shared, owner_id: me?.user.id ?? 'me' }; if (i >= 0) views[i] = row; else views.push(row); return row.id; },
  async deleteView(vid) { const me = fakeApi.session(); const l = views.length; views = views.filter((v) => !(v.id === vid && (v.owner_id === me?.user.id || me?.isAdmin))); if (views.length === l) throw new ApiError('NOT_FOUND'); },
  async forecastAdjustments(p) { await seed(); return adj.filter((a) => a.period === p); },
  async forecastAdjust(userId, p, delta, reason) { await seed(); const me = fakeApi.session(); if (!delta || !period(p) || reason.trim().length < 3) throw new ApiError('INVALID_INPUT', 'values'); if (!me?.isAdmin || userId === me.user.id && !me.isAdmin) throw new ApiError('FORBIDDEN');
    const row = { id: id(), user_id: userId, period: p, delta_fils: delta, reason: reason.trim(), by_user: me.user.id, at: new Date().toISOString() }; adj.push(row); return row.id; },
  async forecastAdjusted(p) { await seed(); const m = new Map<string, { user_id: string; delta_fils: number; changes: number }>(); for (const a of adj.filter((x) => x.period === p)) { const r = m.get(a.user_id) ?? { user_id: a.user_id, delta_fils: 0, changes: 0 }; r.delta_fils += a.delta_fils; r.changes++; m.set(a.user_id, r); } return [...m.values()]; },
  async sendEmail(type, rid, to, subject, body) { if (!/^[^\s@]+@[^\s@]+$/.test(to) || !subject.trim() || !body.trim() || subject.length > 250) throw new ApiError('INVALID_INPUT', 'values'); return emailHost().sent(type, rid, to, subject.trim(), body); },
  async systemCheck() { if (!fakeApi.session()?.isAdmin) throw new ApiError('FORBIDDEN'); return [['ledger_balanced', 'Ledger entries whose debits and credits differ'], ['emails_flowing', 'Emails stuck in the queue or failed in the last day'], ['webhooks_delivering', 'Webhook deliveries that failed in the last day'], ['integrations_flowing', 'Integration events that failed or are waiting more than an hour'], ['stock_split_valid', 'Items whose extra warehouses hold more than the company owns'], ['paid_orders_have_stock', 'Paid orders whose stock was released']].map(([name, detail]) => ({ name: name!, ok: true, n: 0, detail: detail! })); },
  async simulateInbound(from, subject, body) { if (!from.trim() || !subject.trim()) throw new ApiError('INVALID_INPUT', 'values'); return emailHost().inbound(from, subject.trim(), body); },
  async wishlist() { return ref(wish); },
  async toggleWishlist(pid) { const i = wish.indexOf(pid); if (i >= 0) { wish.splice(i, 1); return false; } if (!(await names()).has(pid)) throw new ApiError('NOT_FOUND'); wish.unshift(pid); return true; },
  async recent() { return ref(seen.slice(0, 12)); },
  async addRecent(pid) { if (!(await names()).has(pid)) return; seen = [pid, ...seen.filter((s) => s !== pid)].slice(0, 20); },
  async addReview(pid, rating, title, body) { await seed(); if (!Number.isInteger(rating) || rating < 1 || rating > 5 || title.length > 80 || body.length > 1000) throw new ApiError('INVALID_INPUT', 'values'); if (!(await names()).has(pid)) throw new ApiError('NOT_FOUND'); if (reviews.some((r) => r.product_id === pid && r.author === 'You')) throw new ApiError('ALREADY_REVIEWED');
    const r: ProductReviewRow = { id: id(), product_id: pid, author: 'You', rating, title: title.trim(), body: body.trim(), verified: false, status: 'pending', note: '', created_at: new Date().toISOString() }; reviews.push(r); return r.id; },
  async reviews() { await seed(); return [...reviews].sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async moderateReview(rid, status, note = '') { const r = reviews.find((x) => x.id === rid); if (!r) throw new ApiError('NOT_FOUND'); r.status = status; r.note = note; },
  async publicReviews(_s, pid) { await seed(); const a = reviews.filter((r) => r.product_id === pid && r.status === 'approved'); return { count: a.length, average: a.length ? Math.round((a.reduce((s, r) => s + r.rating, 0) / a.length) * 10) / 10 : null, items: a.map((r) => ({ author: r.author, rating: r.rating, title: r.title, body: r.body, verified: r.verified, at: r.created_at })) }; },
  async runAbandonedCarts() { return 0; },
  async setReorder(w, v, nn) { if (!Number.isInteger(nn) || nn < 0 || nn > 1_000_000) throw new ApiError('INVALID_INPUT', 'reorder'); const r = reorder.find((x) => x.warehouse_id === w && x.variant_id === v); if (r) r.reorder_at = nn; else reorder.push({ warehouse_id: w, variant_id: v, reorder_at: nn }); },
  async reorderList() { const st = await fakeWarehouses.stock(); const out: ReorderRow[] = []; for (const r of reorder) { if (r.reorder_at <= 0) continue; const s = st.find((x) => x.warehouse_id === r.warehouse_id && x.variant_id === r.variant_id); const qty = s?.qty ?? 0; if (qty <= r.reorder_at) out.push({ warehouse_id: r.warehouse_id, variant_id: r.variant_id, qty, reorder_at: r.reorder_at, sku: '' }); } return out; },
  async pickList(orderId): Promise<PickLine[]> { const lines = await fakeShop.orderLines(orderId); const wh = await fakeWarehouses.warehouses(); const st = await fakeWarehouses.stock(); const main = wh.find((w) => w.is_main)?.name_en ?? 'Main'; const out: PickLine[] = [];
    for (const l of lines) { let need = l.qty; for (const s of st.filter((x) => x.variant_id === l.variant_id && !wh.find((w) => w.id === x.warehouse_id)?.is_main && x.qty > 0).sort((a, b) => b.qty - a.qty)) { if (!need) break; const t = Math.min(need, s.qty); out.push({ sku: l.sku, name: l.name_en, warehouse: wh.find((w) => w.id === s.warehouse_id)?.name_en ?? '', qty: t }); need -= t; } if (need) out.push({ sku: l.sku, name: l.name_en, warehouse: main, qty: need }); } return out; },
  async registerPush(token) { if (token.length < 10) throw new ApiError('INVALID_INPUT', 'token'); },
  async unregisterPush() { /* nothing stored in the demo */ },
  async setIntegrationLive() { /* the demo has no live providers */ },
  async scanCard(input) { const text = input.text ?? ''; if (!text.trim()) throw new ApiError('NO_TEXT'); return parseCard(text); },
  async quotePdf(qid) {
    const q = (await fakeApi.get('quote', qid)) as Record<string, number | string | null>; const ls = await fakeApi.quoteLines(qid); const co = fakeApi.session()?.company; const aed = (f: number) => `AED ${(f / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const lines: PdfLine[] = [{ text: co?.name ?? '', bold: true, size: 16 }, { text: '' }, { text: `Quote ${q.number}`, bold: true, size: 14, right: String(q.status) }, { text: q.expires_on ? `Valid until ${q.expires_on}` : '' }, { text: '' }, { text: 'Description', bold: true, right: 'Amount' },
      ...ls.map((l) => ({ text: `${l.qty} x ${l.description}`.slice(0, 80), right: l.line_net == null ? '' : aed(Number(l.line_net)) })), { text: '' }, { text: 'Subtotal', right: aed(Number(q.subtotal ?? 0)) }, { text: 'VAT 5%', right: aed(Number(q.vat ?? 0)) }, { text: 'Total', bold: true, right: aed(Number(q.grand_total ?? 0)) }];
    let bin = ''; for (const b of makePdf(`Quote ${q.number}`, lines)) bin += String.fromCharCode(b);
    return { filename: `${q.number}.pdf`, mime: 'application/pdf', base64: btoa(bin) };
  },
};
