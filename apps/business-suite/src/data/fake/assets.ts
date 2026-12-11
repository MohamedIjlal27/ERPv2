import { depreciationAmount } from '@/core/ledger';
import { ApiError } from '../types';
import type { AssetInput, AssetsApi, FixedAsset } from '../booksTypes';
import { hrHost, notifyChange } from './index';

// Same rules as the database. The demo ledger (fake/books.ts) derives its asset entries from this record through assetFeed().
const KEY = 'bs:fake:assets:v1';
interface Asset extends Omit<FixedAsset, 'accumulated_fils'> { paid_from: 'bank' | 'cash' | 'payable' | 'none'; vat_fils: number; at: string }
interface Db { v: 1; seq: number; assets: Asset[]; depr: { asset_id: string; month: string; amount_fils: number }[]; disposed_at: Record<string, string> }
const seed = (): Db => ({ v: 1, seq: 0, assets: [], depr: [], disposed_at: {} });
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* fresh */ } return seed(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetAssets() { db = seed(); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const read = () => { if (!hrHost().can('accounting', 'read')) throw new ApiError('FORBIDDEN'); };
const post = () => { if (!hrHost().can('accounting', 'post')) throw new ApiError('FORBIDDEN'); };
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
const addMonth = (m: string, n = 1) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) - 1 + n; return `${y + Math.floor(mo / 12)}-${String((mo % 12 + 12) % 12 + 1).padStart(2, '0')}-01`; };
const monthEnd = (m: string) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
const done = (id: string) => db.depr.filter((d) => d.asset_id === id);
const acc = (id: string) => done(id).reduce((n, d) => n + d.amount_fils, 0);
const withAcc = (a: Asset): FixedAsset => { const { paid_from: _p, vat_fils: _v, at: _a, ...rest } = a; return { ...rest, accumulated_fils: acc(a.id) }; };

/** what the demo ledger turns into entries: purchases, one depreciation entry per month, disposals */
export function assetFeed() {
  const months = new Map<string, number>(); for (const d of db.depr) months.set(d.month, (months.get(d.month) ?? 0) + d.amount_fils);
  return { purchases: db.assets.filter((a) => a.paid_from !== 'none').map((a) => ({ id: a.id, number: a.number, date: a.purchased_on, cost_fils: a.cost_fils, vat_fils: a.vat_fils, from: a.paid_from, at: a.at })),
    depreciation: [...months.entries()].map(([month, total]) => ({ month, total_fils: total, date: monthEnd(month) })).filter((m) => m.total_fils > 0),
    disposals: db.assets.filter((a) => a.status === 'disposed').map((a) => ({ id: a.id, number: a.number, date: a.disposed_on!, cost_fils: a.cost_fils, accumulated_fils: acc(a.id), proceeds_fils: a.proceeds_fils ?? 0, to: (db.disposed_at[a.id] ?? 'bank') as 'bank' | 'cash', at: a.at })) };
}

export const fakeAssets: AssetsApi = {
  async me() { const h = hrHost(); return { canRead: h.can('accounting', 'read'), canPost: h.can('accounting', 'post') }; },
  async assets() { read(); return clone([...db.assets].sort((a, b) => a.number.localeCompare(b.number)).map(withAcc)); },
  async register(input: AssetInput) {
    post(); const iso = /^\d{4}-\d{2}-\d{2}$/;
    if (!input.name?.trim() || input.name.length > 120 || !Number.isInteger(input.cost_fils) || input.cost_fils <= 0 || !Number.isInteger(input.life_months) || input.life_months < 1 || input.life_months > 600 || !iso.test(input.purchased_on) || Number.isNaN(Date.parse(input.purchased_on))) throw new ApiError('INVALID_INPUT', 'values');
    const salvage = input.salvage_fils ?? 0; if (!Number.isInteger(salvage) || salvage < 0 || salvage >= input.cost_fils) throw new ApiError('INVALID_INPUT', 'values'); const vat = input.vat_fils ?? 0; if (!Number.isInteger(vat) || vat < 0) throw new ApiError('INVALID_INPUT', 'vat_fils');
    const a: Asset = { id: `fa-${++db.seq}-${Date.now().toString(36)}`, number: `FA-${String(db.assets.length + 1).padStart(6, '0')}`, name: input.name.trim(), cost_fils: input.cost_fils, salvage_fils: salvage, purchased_on: input.purchased_on, life_months: input.life_months, status: 'active', disposed_on: null, proceeds_fils: null, note: input.note ?? '', paid_from: input.paid_from ?? 'bank', vat_fils: vat, at: new Date().toISOString() };
    db.assets.push(a); hrHost().audit('create', 'fixed_asset', a.id); save(); return a.id;
  },
  async update(id, patch) { post(); const a = db.assets.find((x) => x.id === id); if (!a) throw new ApiError('NOT_FOUND'); if (patch.name !== undefined) { if (!patch.name.trim() || patch.name.length > 120) throw new ApiError('INVALID_INPUT', 'values'); a.name = patch.name.trim(); } if (patch.note !== undefined) a.note = patch.note; hrHost().audit('update', 'fixed_asset', id); save(); },
  async depreciate(month) {
    post(); const end = monthOf(month); const open = db.assets.filter((a) => a.status === 'active' && done(a.id).length < a.life_months); if (!open.length) return 0;
    let m = open.map((a) => addMonth(monthOf(a.purchased_on), done(a.id).length)).sort()[0]!; let entries = 0;
    while (m <= end) {
      let total = 0;
      for (const a of db.assets.filter((x) => x.status === 'active' && monthOf(x.purchased_on) <= m)) { if (db.depr.some((d) => d.asset_id === a.id && d.month === m)) continue; const k = done(a.id).length; if (k >= a.life_months) continue; const amt = depreciationAmount(a.cost_fils, a.salvage_fils, a.life_months, k); db.depr.push({ asset_id: a.id, month: m, amount_fils: amt }); total += amt; }
      if (total > 0) entries++; m = addMonth(m);
    }
    save(); return entries;
  },
  async dispose(id, on, proceeds, to) {
    post(); const a = db.assets.find((x) => x.id === id); if (!a) throw new ApiError('NOT_FOUND'); if (!Number.isInteger(proceeds) || proceeds < 0 || (to !== 'bank' && to !== 'cash') || !/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new ApiError('INVALID_INPUT', 'values');
    if (a.status !== 'active') throw new ApiError('INVALID_STATE'); if (on < a.purchased_on) throw new ApiError('INVALID_INPUT', 'date');
    const pm = monthOf(a.purchased_on), dm = monthOf(on); const due = Math.min(a.life_months, Math.max(0, (Number(dm.slice(0, 4)) - Number(pm.slice(0, 4))) * 12 + Number(dm.slice(5, 7)) - Number(pm.slice(5, 7)))); if (done(a.id).length < due) throw new ApiError('DEPRECIATION_DUE');
    Object.assign(a, { status: 'disposed', disposed_on: on, proceeds_fils: proceeds }); db.disposed_at[id] = to; hrHost().audit('update', 'fixed_asset', id, 'disposed'); save();
  },
};
