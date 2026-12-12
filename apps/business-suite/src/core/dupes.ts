import { findAccountDuplicates, findPersonDuplicates, type DuplicateMatch } from './leads';

export interface DupPair<R = Record<string, unknown>> { a: R; b: R; score: number; reasons: DuplicateMatch['reasons'] }
const s = (v: unknown) => String(v ?? '');

/** Every likely duplicate pair among contacts or accounts, best first; each pair appears once and pairs the person dismissed are left out. */
export function duplicatePairs(object: 'contact' | 'account', rows: Record<string, unknown>[], dismissed: Set<string>, threshold = 70): DupPair[] {
  const key = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`); const byId = new Map(rows.map((r) => [s(r.id), r])); const seen = new Set<string>(); const out: DupPair[] = [];
  const person = rows.map((r) => ({ id: s(r.id), first_name: s(r.first_name), last_name: s(r.last_name), email: s(r.email), phone: s(r.phone), mobile: s(r.mobile) }));
  for (const r of rows) {
    const id = s(r.id);
    const hits = object === 'account' ? findAccountDuplicates({ id, name: s(r.name), website: s(r.website) }, rows.map((x) => ({ id: s(x.id), name: s(x.name), website: s(x.website) })), threshold) : findPersonDuplicates({ id, first_name: s(r.first_name), last_name: s(r.last_name), email: s(r.email), phone: s(r.phone), mobile: s(r.mobile) }, person, threshold);
    for (const h of hits) { const k = key(id, h.id); if (seen.has(k) || dismissed.has(k) || !byId.has(h.id)) continue; seen.add(k); out.push({ a: r, b: byId.get(h.id)!, score: h.score, reasons: h.reasons }); }
  }
  return out.sort((x, y) => y.score - x.score);
}
export const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);
