import { parseCsv, toCsv } from './csv';

export interface StockRow { variant_id: string; sku: string; product: string; on_hand: number; reserved: number; low_stock_at: number }
export const inventoryCsv = (rows: StockRow[]): string => toCsv([['sku', 'product', 'on_hand', 'reserved', 'low_stock_at'], ...rows.map((r) => [r.sku, r.product, r.on_hand, r.reserved, r.low_stock_at])]);
export interface StockChange { variant_id: string; sku: string; from: number; to: number; delta: number }
/** A count sheet: `sku` and `on_hand` columns. Returns the changes to make and what is wrong (unknown SKU, not a whole number, duplicates). Nothing is applied here. */
export function planStockImport(csv: string, rows: StockRow[]): { changes: StockChange[]; problems: { line: number; problem: 'unknown_sku' | 'bad_number' | 'duplicate' }[]; unchanged: number } {
  const table = parseCsv(csv.replace(/^﻿/, '')).filter((r) => r.some((c) => c.trim() !== '')); const head = (table[0] ?? []).map((h) => h.trim().toLowerCase());
  const si = head.indexOf('sku'), oi = head.indexOf('on_hand'); const out = { changes: [] as StockChange[], problems: [] as { line: number; problem: 'unknown_sku' | 'bad_number' | 'duplicate' }[], unchanged: 0 };
  if (si < 0 || oi < 0) { out.problems.push({ line: 1, problem: 'unknown_sku' }); return out; }
  const bySku = new Map(rows.map((r) => [r.sku.trim().toLowerCase(), r])); const seen = new Set<string>();
  table.slice(1).forEach((cells, i) => {
    const line = i + 2; const sku = (cells[si] ?? '').trim().toLowerCase(); const row = bySku.get(sku); const raw = (cells[oi] ?? '').trim();
    if (!row) return void out.problems.push({ line, problem: 'unknown_sku' });
    if (seen.has(sku)) return void out.problems.push({ line, problem: 'duplicate' }); seen.add(sku);
    if (!/^\d{1,7}$/.test(raw)) return void out.problems.push({ line, problem: 'bad_number' });
    const to = Number(raw); if (to === row.on_hand) out.unchanged++; else out.changes.push({ variant_id: row.variant_id, sku: row.sku, from: row.on_hand, to, delta: to - row.on_hand });
  });
  return out;
}
