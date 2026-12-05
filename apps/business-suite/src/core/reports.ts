import { addDays, dubaiDate, monthOf, quarterOf } from '@kit/dates';

export type FieldType = 'text' | 'number' | 'money' | 'date' | 'picklist' | 'bool';
export const REPORT_FIELDS: Record<string, Record<string, FieldType>> = {
  lead: { first_name: 'text', last_name: 'text', company_name: 'text', email: 'text', source: 'picklist', status: 'picklist', rating: 'picklist', industry: 'picklist', city: 'text', employees: 'number', annual_revenue: 'money', score: 'number', owner_id: 'picklist', created_at: 'date' },
  account: { name: 'text', type: 'picklist', industry: 'picklist', employees: 'number', annual_revenue: 'money', billing_city: 'text', owner_id: 'picklist', created_at: 'date' },
  contact: { first_name: 'text', last_name: 'text', email: 'text', title: 'text', account_id: 'picklist', owner_id: 'picklist', created_at: 'date' },
  opportunity: { name: 'text', account_id: 'picklist', stage_id: 'picklist', amount: 'money', expected_revenue: 'money', probability: 'number', close_date: 'date', forecast_category: 'picklist', type: 'picklist', lead_source: 'picklist', is_closed: 'bool', is_won: 'bool', owner_id: 'picklist', created_at: 'date' },
  quote: { number: 'text', status: 'picklist', account_id: 'picklist', net: 'money', vat: 'money', grand_total: 'money', expires_on: 'date', owner_id: 'picklist', created_at: 'date' },
  activity: { kind: 'picklist', subject: 'text', due_date: 'date', done_at: 'date', owner_id: 'picklist', related_type: 'picklist' },
};
export type Op = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'in' | 'empty' | 'notempty';
export interface Filter { field: string; op: Op; value?: unknown }
export type Agg = { fn: 'count' } | { fn: 'sum' | 'avg' | 'min' | 'max'; field: string };
export interface ReportDef {
  object: string; columns: string[]; filters: Filter[];
  /** a field, or "<date field>:month" / ":quarter" to group by period */
  group_by?: string; aggregate?: Agg; sort_by?: string; sort_dir?: 'asc' | 'desc'; limit?: number; chart?: 'table' | 'bar' | 'line' | 'funnel' | 'number';
}
export type ReportError = 'UNKNOWN_OBJECT' | 'UNKNOWN_FIELD' | 'FIELD_NOT_ALLOWED' | 'BAD_OP' | 'BAD_AGGREGATE' | 'NO_COLUMNS' | 'BAD_LIMIT';
export const MAX_ROWS = 5000;
const OPS: Record<FieldType, Op[]> = {
  text: ['eq', 'neq', 'contains', 'empty', 'notempty', 'in'], picklist: ['eq', 'neq', 'in', 'empty', 'notempty'], bool: ['eq', 'neq'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'notempty'], money: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'notempty'], date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'notempty'],
};

const baseField = (f: string) => f.split(':')[0]!;
/** Check a definition against the field whitelist AND the caller's field security. `readable(field)` says whether the user may read it. Nothing outside the whitelist can reach the query. */
export function validateReport(def: ReportDef, readable: (object: string, field: string) => boolean): { field?: string; error: ReportError }[] {
  const out: { field?: string; error: ReportError }[] = [];
  const reg = REPORT_FIELDS[def.object];
  if (!reg) return [{ error: 'UNKNOWN_OBJECT' }];
  const check = (f: string) => { const b = baseField(f); if (!(b in reg)) out.push({ field: f, error: 'UNKNOWN_FIELD' }); else if (!readable(def.object, b)) out.push({ field: f, error: 'FIELD_NOT_ALLOWED' }); };
  if (!def.columns.length && !def.aggregate) out.push({ error: 'NO_COLUMNS' });
  def.columns.forEach(check);
  for (const f of def.filters) { check(f.field); const t = reg[baseField(f.field)]; if (t && !OPS[t].includes(f.op)) out.push({ field: f.field, error: 'BAD_OP' }); }
  if (def.group_by) { check(def.group_by); const [b, p] = def.group_by.split(':'); if (p && !(reg[b!] === 'date' && (p === 'month' || p === 'quarter'))) out.push({ field: def.group_by, error: 'UNKNOWN_FIELD' }); }
  if (def.aggregate && def.aggregate.fn !== 'count') { check(def.aggregate.field); const t = reg[def.aggregate.field]; if (t && t !== 'number' && t !== 'money') out.push({ field: def.aggregate.field, error: 'BAD_AGGREGATE' }); }
  if (def.sort_by) check(def.sort_by);
  if (def.limit !== undefined && (!Number.isInteger(def.limit) || def.limit < 1 || def.limit > MAX_ROWS)) out.push({ error: 'BAD_LIMIT' });
  return out;
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '';
function matches(row: Record<string, unknown>, f: Filter): boolean {
  const v = row[baseField(f.field)];
  switch (f.op) {
    case 'empty': return isEmpty(v);
    case 'notempty': return !isEmpty(v);
    case 'eq': return String(v) === String(f.value);
    case 'neq': return String(v) !== String(f.value);
    case 'contains': return typeof v === 'string' && v.toLowerCase().includes(String(f.value ?? '').toLowerCase());
    case 'in': return Array.isArray(f.value) && f.value.map(String).includes(String(v));
    default: {
      if (isEmpty(v)) return false;
      const a = typeof v === 'number' ? v : String(v).slice(0, 10); const b = typeof f.value === 'number' ? f.value : String(f.value);
      return f.op === 'gt' ? a > b : f.op === 'gte' ? a >= b : f.op === 'lt' ? a < b : a <= b;
    }
  }
}
function groupKey(row: Record<string, unknown>, g: string): string {
  const [f, p] = g.split(':'); const v = row[f!];
  if (isEmpty(v)) return '';
  if (p === 'month') return monthOf(String(v).slice(0, 10));
  if (p === 'quarter') return quarterOf(String(v).slice(0, 10));
  return String(v);
}
export interface ReportResult { columns: string[]; rows: Record<string, unknown>[]; groups: { key: string; count: number; value: number }[]; total: number; truncated: boolean }

/**
 * Run a report over rows the caller may already see (visibility filtered and field-masked). A column that was masked out of the rows
 * is refused at validation, never silently blank.
 */
export function runReport(def: ReportDef, rows: Record<string, unknown>[]): ReportResult {
  const limit = Math.min(def.limit ?? MAX_ROWS, MAX_ROWS);
  let r = rows.filter((row) => def.filters.every((f) => matches(row, f)));
  if (def.sort_by) {
    const f = baseField(def.sort_by); const dir = def.sort_dir === 'desc' ? -1 : 1;
    r = [...r].sort((a, b) => { const x = a[f]; const y = b[f]; if (isEmpty(x) && isEmpty(y)) return 0; if (isEmpty(x)) return 1; if (isEmpty(y)) return -1; return (x! < y! ? -1 : x! > y! ? 1 : 0) * dir; });
  }
  const total = r.length;
  const groups: ReportResult['groups'] = [];
  if (def.group_by) {
    const m = new Map<string, Record<string, unknown>[]>();
    for (const row of r) { const k = groupKey(row, def.group_by); (m.get(k) ?? m.set(k, []).get(k)!).push(row); }
    for (const [key, list] of m) {
      const agg = def.aggregate ?? { fn: 'count' as const };
      const nums = agg.fn === 'count' ? [] : list.map((x) => x[agg.field]).filter((v): v is number => typeof v === 'number');
      const value = agg.fn === 'count' ? list.length : !nums.length ? 0 : agg.fn === 'sum' ? nums.reduce((a, b) => a + b, 0) : agg.fn === 'avg' ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : agg.fn === 'min' ? Math.min(...nums) : Math.max(...nums);
      groups.push({ key, count: list.length, value });
    }
    const dateGroup = def.group_by.includes(':');
    groups.sort((a, b) => (dateGroup ? a.key.localeCompare(b.key) : b.value - a.value));
  }
  return { columns: def.columns, rows: r.slice(0, limit).map((row) => Object.fromEntries(def.columns.map((c) => [c, row[c]]))), groups, total, truncated: total > limit };
}
export const lastNDays = (n: number, now = new Date()): string => addDays(dubaiDate(now), -n);
