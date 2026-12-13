import { ApiError } from '../types';
import type { ExtrasApi, ForecastAdjustmentRow, ProductRef, ProductReviewRow, SavedViewRow } from '../extrasTypes';
import { parseCard } from '../../core/card';

/** In-browser stand-in for the back-end extras: same rules as the database functions, kept in memory. */
let views: SavedViewRow[] = []; let adj: ForecastAdjustmentRow[] = []; let reviews: ProductReviewRow[] = []; let wish: ProductRef[] = []; let seen: ProductRef[] = []; let reorder: { warehouse_id: string; variant_id: string; qty: number; reorder_at: number; sku: string }[] = []; let n = 0;
const id = () => `x-${++n}`;
export const resetExtras = () => { views = []; adj = []; reviews = []; wish = []; seen = []; reorder = []; n = 0; };
const prod = (pid: string): ProductRef => ({ product_id: pid, name_en: `Product ${pid}`, name_ar: `منتج ${pid}` });
export const fakeExtras: ExtrasApi = {
  async savedViews(object) { return views.filter((v) => v.object === object); },
  async saveView(v) { if (!/^[a-z_]{2,40}$/.test(v.object) || !v.name.trim() || v.name.length > 40) throw new ApiError('INVALID_INPUT', 'values'); const i = views.findIndex((x) => x.object === v.object && x.name === v.name.trim()); const row: SavedViewRow = { id: i >= 0 ? views[i]!.id : id(), object: v.object, name: v.name.trim(), config: v.config, shared: !!v.shared, owner_id: 'me' }; if (i >= 0) views[i] = row; else views.push(row); return row.id; },
  async deleteView(vid) { const l = views.length; views = views.filter((v) => v.id !== vid); if (views.length === l) throw new ApiError('NOT_FOUND'); },
  async forecastAdjustments(period) { return adj.filter((a) => a.period === period); },
  async forecastAdjust(userId, period, delta, reason) { if (!delta || !/^\d{4}-(Q[1-4]|(0[1-9]|1[0-2]))$/.test(period) || reason.trim().length < 3) throw new ApiError('INVALID_INPUT', 'values'); const row = { id: id(), user_id: userId, period, delta_fils: delta, reason: reason.trim(), by_user: 'me', at: new Date().toISOString() }; adj.push(row); return row.id; },
  async forecastAdjusted(period) { const m = new Map<string, { user_id: string; delta_fils: number; changes: number }>(); for (const a of adj.filter((x) => x.period === period)) { const r = m.get(a.user_id) ?? { user_id: a.user_id, delta_fils: 0, changes: 0 }; r.delta_fils += a.delta_fils; r.changes++; m.set(a.user_id, r); } return [...m.values()]; },
  async sendEmail(_t, _i, to, subject, body) { if (!/^[^\s@]+@[^\s@]+$/.test(to) || !subject.trim() || !body.trim()) throw new ApiError('INVALID_INPUT', 'values'); return id(); },
  async wishlist() { return wish; },
  async toggleWishlist(pid) { const i = wish.findIndex((w) => w.product_id === pid); if (i >= 0) { wish.splice(i, 1); return false; } wish.push(prod(pid)); return true; },
  async recent() { return seen.slice(0, 12); },
  async addRecent(pid) { seen = [prod(pid), ...seen.filter((s) => s.product_id !== pid)].slice(0, 20); },
  async addReview(pid, rating, title, body) { if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ApiError('INVALID_INPUT', 'values'); if (reviews.some((r) => r.product_id === pid && r.author === 'You')) throw new ApiError('ALREADY_REVIEWED'); const r: ProductReviewRow = { id: id(), product_id: pid, author: 'You', rating, title, body, verified: false, status: 'pending', note: '', created_at: new Date().toISOString() }; reviews.push(r); return r.id; },
  async reviews() { return reviews; },
  async moderateReview(rid, status, note = '') { const r = reviews.find((x) => x.id === rid); if (!r) throw new ApiError('NOT_FOUND'); r.status = status; r.note = note; },
  async publicReviews(_s, pid) { const a = reviews.filter((r) => r.product_id === pid && r.status === 'approved'); return { count: a.length, average: a.length ? Math.round((a.reduce((s, r) => s + r.rating, 0) / a.length) * 10) / 10 : null, items: a.map((r) => ({ author: r.author, rating: r.rating, title: r.title, body: r.body, verified: r.verified, at: r.created_at })) }; },
  async runAbandonedCarts() { return 0; },
  async setReorder(w, v, nn) { if (!Number.isInteger(nn) || nn < 0) throw new ApiError('INVALID_INPUT', 'reorder'); const r = reorder.find((x) => x.warehouse_id === w && x.variant_id === v); if (r) r.reorder_at = nn; else reorder.push({ warehouse_id: w, variant_id: v, qty: 0, reorder_at: nn, sku: v }); },
  async reorderList() { return reorder.filter((r) => r.reorder_at > 0 && r.qty <= r.reorder_at); },
  async pickList() { return []; },
  async registerPush(token) { if (token.length < 10) throw new ApiError('INVALID_INPUT', 'token'); },
  async unregisterPush() { /* nothing stored in the demo */ },
  async setIntegrationLive() { /* the demo has no live providers */ },
  async scanCard(input) { const text = input.text ?? ''; if (!text.trim()) throw new ApiError('NO_TEXT'); return parseCard(text); },
  async quotePdf() { throw new ApiError('UNAVAILABLE', 'the PDF is made by the server'); },
};
