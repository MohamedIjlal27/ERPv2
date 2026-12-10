import { normalizeText } from './commerce';

export interface Hit { kind: string; id: string; title: string; detail: string; href: string }
export interface Source { kind: string; rows: Record<string, unknown>[]; /** the fields to look in */ fields: string[]; title: (r: Record<string, unknown>) => string; detail: (r: Record<string, unknown>) => string; href: (r: Record<string, unknown>) => string }
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
/** every word typed must appear in some field of the record (English and Arabic spellings are made comparable; digits ignore spaces and dashes) */
export function searchSources(q: string, sources: Source[], perKind = 8): { kind: string; hits: Hit[]; more: number }[] {
  const terms = normalizeText(q).split(' ').filter(Boolean); if (!terms.length) return [];
  const digits = q.replace(/[^0-9]/g, '');
  return sources.map((s) => {
    const all = s.rows.filter((r) => { const hay = normalizeText(s.fields.map((f) => text(r[f])).join(' ')); const dig = s.fields.map((f) => text(r[f])).join(' ').replace(/[^0-9]/g, ''); return terms.every((t) => hay.includes(t)) || (digits.length >= 4 && dig.includes(digits) && terms.length === 1); });
    return { kind: s.kind, hits: all.slice(0, perKind).map((r) => ({ kind: s.kind, id: String(r.id), title: s.title(r), detail: s.detail(r), href: s.href(r) })), more: Math.max(0, all.length - perKind) };
  }).filter((g) => g.hits.length > 0);
}
