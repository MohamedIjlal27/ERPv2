export type RuleOp = 'eq' | 'neq' | 'contains' | 'gt' | 'lt' | 'empty' | 'notempty' | 'has' | 'nothas';
export interface SegmentRule { field: string; op: RuleOp; value?: string }
export const RULE_OPS: RuleOp[] = ['eq', 'neq', 'contains', 'gt', 'lt', 'empty', 'notempty', 'has', 'nothas'];

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
const get = (row: Record<string, unknown>, field: string): unknown => (field.startsWith('custom.') ? (row.custom as Record<string, unknown> | undefined)?.[field.slice(7)] : row[field]);
const num = (v: unknown) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').trim()); return String(v ?? '').trim() === '' || !Number.isFinite(n) ? null : n; };

/** Does one record satisfy every rule? "tag" is the special field for the tag names on the record. A field the person cannot read is absent, so rules on it never match (no way to probe hidden data). */
export function matchesRules(row: Record<string, unknown>, tagNames: string[], rules: SegmentRule[]): boolean {
  return rules.every((r) => {
    const want = norm(r.value);
    if (r.field === 'tag') { const has = tagNames.some((t) => norm(t) === want); return r.op === 'has' ? has : r.op === 'nothas' ? !has : false; }
    const raw = get(row, r.field); if (raw === undefined) return false;
    const have = norm(raw);
    switch (r.op) {
      case 'eq': return have === want;
      case 'neq': return have !== want;
      case 'contains': return want !== '' && have.includes(want);
      case 'empty': return have === '';
      case 'notempty': return have !== '';
      case 'gt': case 'lt': { const a = num(raw), b = num(r.value); const c = a !== null && b !== null ? a - b : have === '' || want === '' ? NaN : have < want ? -1 : have > want ? 1 : 0; return r.op === 'gt' ? c > 0 : c < 0; }
      default: return false;
    }
  });
}

/** The members of a segment from the records the person can read: a static list keeps its picked ids; a dynamic one evaluates its rules. */
export function segmentMembers(seg: { kind: 'static' | 'dynamic'; rules: SegmentRule[] }, rows: Record<string, unknown>[], tagsByRecord: Record<string, string[]>, staticIds: string[]): Record<string, unknown>[] {
  if (seg.kind === 'static') { const s = new Set(staticIds); return rows.filter((r) => s.has(String(r.id))); }
  return rows.filter((r) => matchesRules(r, tagsByRecord[String(r.id)] ?? [], seg.rules));
}
