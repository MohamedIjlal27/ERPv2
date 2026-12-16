import { ApiError } from '../types';
import type { StockTransfer, Warehouse, WarehousesApi, WarehouseStockRow } from '../booksTypes';
import { hrHost, notifyChange } from './index';
import { onHandStock, reservedStock, shopVariants, stockHooks } from './shop';

// Same rules as the database: only stock in extra warehouses is stored, the main warehouse holds the rest of the company total.
const KEY = 'bs:fake:warehouses:v1';
interface Db { v: 1; seq: number; sell?: string | null; wh: Warehouse[]; loc: { warehouse_id: string; variant_id: string; qty: number }[]; transfers: StockTransfer[] }
const seed = (): Db => ({ v: 1, seq: 0, wh: [{ id: 'wh-main', code: 'MAIN', name_en: 'Main warehouse', name_ar: 'المستودع الرئيسي', is_main: true, active: true }], loc: [], transfers: [] });
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* fresh */ } return seed(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetWarehouses() { db = seed(); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
const canSee = () => { const h = hrHost(); return h.isAdmin || h.can('shop_inventory', 'read') || h.can('shop_inventory', 'edit') || h.can('shop_catalog', 'read'); };
const canEdit = () => { const h = hrHost(); return h.isAdmin || h.can('shop_inventory', 'edit'); };
const other = (variant: string) => db.loc.filter((l) => l.variant_id === variant).reduce((n, l) => n + l.qty, 0);
const held = (wid: string, variant: string) => { const w = db.wh.find((x) => x.id === wid); if (!w) return 0; return w.is_main ? onHandStock(variant) - other(variant) : db.loc.find((l) => l.warehouse_id === wid && l.variant_id === variant)?.qty ?? 0; };

stockHooks.sellable = (vid, onHand) => db.sell ? held(db.sell, vid) : onHand - other(vid);
stockHooks.taken = (vid, qty) => { if (!db.sell) return; const r = db.loc.find((l) => l.warehouse_id === db.sell && l.variant_id === vid); if (r) { r.qty -= Math.min(qty, r.qty); db.loc = db.loc.filter((l) => l.qty > 0); } };
const short = () => shopVariants().some((v) => (db.sell ? held(db.sell, v.id) : onHandStock(v.id) - other(v.id)) - reservedStock(v.id) < 0);
export const fakeWarehouses: WarehousesApi = {
  async sellWarehouse() { if (!canSee()) throw new ApiError('FORBIDDEN'); return db.sell && db.wh.some((w) => w.id === db.sell && w.active) ? db.sell : null; },
  async setSellWarehouse(id) {
    if (!canEdit()) throw new ApiError('FORBIDDEN'); const w = id ? db.wh.find((x) => x.id === id && x.active) : null; if (id && !w) throw new ApiError('INVALID_INPUT', 'warehouse');
    const before = db.sell; db.sell = w && !w.is_main ? w.id : null; if (short()) { db.sell = before; throw new ApiError('BELOW_RESERVED'); } hrHost().audit('update', 'warehouse', w?.id ?? 'main'); save();
  },
  async me() { return { canRead: canSee(), canEdit: canEdit() }; },
  async warehouses() { if (!canSee()) return []; return clone([...db.wh].sort((a, b) => a.code.localeCompare(b.code))); },
  async saveWarehouse(id, patch) {
    if (!canEdit()) throw new ApiError('FORBIDDEN'); const cur = id ? db.wh.find((w) => w.id === id) : undefined; if (id && !cur) throw new ApiError('NOT_FOUND');
    if (!cur) {
      const code = (patch.code ?? '').toUpperCase(); const name = (patch.name_en ?? '').trim(); if (!/^[A-Za-z0-9_-]{1,20}$/.test(code) || !name || name.length > 80) throw new ApiError('INVALID_INPUT', 'values');
      if (db.wh.some((w) => w.code === code)) throw new ApiError('DUPLICATE_CODE');
      const w: Warehouse = { id: `wh-${++db.seq}-${Date.now().toString(36)}`, code, name_en: name, name_ar: patch.name_ar ?? '', is_main: false, active: true }; db.wh.push(w); hrHost().audit('create', 'warehouse', w.id); save(); return w.id;
    }
    if (patch.active === false && (cur.is_main || db.loc.some((l) => l.warehouse_id === cur.id && l.qty > 0))) throw new ApiError('IN_USE');
    Object.assign(cur, { name_en: patch.name_en ?? cur.name_en, name_ar: patch.name_ar ?? cur.name_ar, active: patch.active ?? cur.active }); hrHost().audit('update', 'warehouse', cur.id); save(); return cur.id;
  },
  async stock(variantId) {
    if (!canSee()) throw new ApiError('FORBIDDEN'); const out: WarehouseStockRow[] = [];
    for (const v of shopVariants()) { if (variantId && v.id !== variantId) continue; for (const w of db.wh.filter((x) => x.active)) { const has = w.is_main || db.loc.some((l) => l.warehouse_id === w.id && l.variant_id === v.id); if (has) out.push({ warehouse_id: w.id, variant_id: v.id, qty: held(w.id, v.id) }); } }
    return out;
  },
  async transfers() { if (!canSee()) return []; return clone([...db.transfers].sort((a, b) => b.number.localeCompare(a.number))); },
  async transfer(input) {
    if (!canEdit()) throw new ApiError('FORBIDDEN'); const from = db.wh.find((w) => w.id === input.from_id && w.active); const to = db.wh.find((w) => w.id === input.to_id && w.active); if (!from || !to || from.id === to.id) throw new ApiError('INVALID_INPUT', 'warehouse');
    if (input.lines.length < 1 || input.lines.length > 100) throw new ApiError('INVALID_INPUT', 'lines'); const seen = new Set<string>(); const vs = shopVariants();
    for (const l of input.lines) { if (!Number.isInteger(l.qty) || l.qty < 1 || seen.has(l.variant_id)) throw new ApiError('INVALID_INPUT', 'lines'); seen.add(l.variant_id); if (!vs.some((v) => v.id === l.variant_id)) throw new ApiError('INVALID_INPUT', 'variant_id'); if (held(from.id, l.variant_id) < l.qty) throw new ApiError('INSUFFICIENT_STOCK'); }
    const before = clone(db.loc);
    for (const l of input.lines) {
      if (!from.is_main) { const r = db.loc.find((x) => x.warehouse_id === from.id && x.variant_id === l.variant_id)!; r.qty -= l.qty; }
      if (!to.is_main) { const r = db.loc.find((x) => x.warehouse_id === to.id && x.variant_id === l.variant_id); if (r) r.qty += l.qty; else db.loc.push({ warehouse_id: to.id, variant_id: l.variant_id, qty: l.qty }); }
    }
    db.loc = db.loc.filter((l) => l.qty > 0); if (short()) { db.loc = before; throw new ApiError('BELOW_RESERVED'); }
    const t: StockTransfer = { id: `tr-${++db.seq}-${Date.now().toString(36)}`, number: `TR-${new Date().getFullYear()}-${String(db.transfers.length + 1).padStart(6, '0')}`, from_id: from.id, to_id: to.id, note: input.note ?? '', at: new Date().toISOString(), lines: clone(input.lines) };
    db.transfers.push(t); hrHost().audit('create', 'stock_transfer', t.id); save(); return t.id;
  },
  async variants() { if (!canSee()) throw new ApiError('FORBIDDEN'); return shopVariants().map((v) => ({ id: v.id, sku: v.sku, product: v.product, on_hand: onHandStock(v.id) })); },
};
