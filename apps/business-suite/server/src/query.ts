import { Db, DbError, type Actor } from './db.ts';

// ---------------------------------------------------------------- the one query format the app and the server speak
export type Filter = { op: 'eq' | 'neq' | 'in'; col: string; val: unknown };
export interface Spec { table: string; mode: 'select' | 'insert' | 'update' | 'delete'; cols?: string; filters?: Filter[]; order?: { col: string; asc: boolean }; limit?: number; single?: boolean; body?: unknown }
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const ident = (s: string): string => { if (typeof s !== 'string' || !IDENT.test(s)) throw new DbError('INVALID_INPUT', `identifier ${String(s).slice(0, 40)}`, null); return `"${s}"`; };

/** What exists in the public schema (tables, views, functions), read once and refreshed on demand. Privileges are NOT decided here: the database role decides. */
export class Catalog {
  tables = new Set<string>(); fns = new Map<string, { args: { name: string; type: string }[]; retset: boolean }[]>();
  constructor(private db: Db) {}
  async load() {
    await this.db.owner(async (q) => {
      this.tables = new Set((await q("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm', 'p')")).rows.map((r) => r.relname as string));
      const f = await q(`select p.proname, p.proretset, coalesce(p.proargnames, '{}') as names, p.proargtypes::oid[] as types, p.pronargs,
        (select coalesce(array_agg(format_type(t, null) order by o), '{}') from unnest(p.proargtypes::oid[]) with ordinality as x(t, o)) as typenames
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'`);
      this.fns = new Map();
      for (const r of f.rows as { proname: string; proretset: boolean; names: string[]; typenames: string[]; pronargs: number }[]) {
        const args = r.typenames.map((t, i) => ({ name: r.names[i] ?? `$${i + 1}`, type: t }));
        const list = this.fns.get(r.proname) ?? []; list.push({ args, retset: r.proretset }); this.fns.set(r.proname, list);
      }
    });
  }
}

export function toSql(spec: Spec, params: unknown[]): string {
  const t = ident(spec.table); const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const where = (spec.filters ?? []).map((f) => {
    const c = ident(f.col);
    if (f.op === 'in') { const vs = Array.isArray(f.val) ? f.val : []; return vs.length ? `${c}::text = any(${p(vs.map((v) => String(v)))}::text[])` : 'false'; }
    if (f.val === null || f.val === undefined) return f.op === 'eq' ? `${c} is null` : `${c} is not null`;
    return f.op === 'eq' ? `${c}::text = ${p(String(f.val))}` : `${c}::text is distinct from ${p(String(f.val))}`;
  });
  const w = where.length ? ` where ${where.join(' and ')}` : '';
  if (spec.mode === 'select') {
    const cols = !spec.cols || spec.cols === '*' ? '*' : spec.cols.split(',').map((x) => ident(x.trim())).join(', ');
    const lim = spec.limit !== undefined ? ` limit ${Math.max(0, Math.min(10_000, Math.floor(Number(spec.limit))))}` : ' limit 10000';
    const ord = spec.order ? ` order by ${ident(spec.order.col)} ${spec.order.asc ? 'asc' : 'desc'}` : '';
    return `select coalesce(json_agg(x), '[]'::json) as j from (select ${cols} from ${t}${w}${ord}${lim}) x`;
  }
  const rows = Array.isArray(spec.body) ? spec.body : [spec.body];
  if (spec.mode === 'insert') {
    const cols = [...new Set(rows.flatMap((r) => Object.keys((r ?? {}) as object)))].map(ident).join(', ');
    if (!cols) throw new DbError('INVALID_INPUT', 'empty insert', null);
    return `with r as (insert into ${t} (${cols}) select ${cols} from json_populate_recordset(null::${t}, ${p(JSON.stringify(rows))}::json) returning *) select coalesce(json_agg(r), '[]'::json) as j from r`;
  }
  if (spec.mode === 'update') {
    const keys = Object.keys((spec.body ?? {}) as object); if (!keys.length) throw new DbError('INVALID_INPUT', 'empty update', null);
    const src = p(JSON.stringify(spec.body));
    return `with r as (update ${t} set ${keys.map((k) => `${ident(k)} = (json_populate_record(null::${t}, ${src}::json)).${ident(k)}`).join(', ')}${w} returning *) select coalesce(json_agg(r), '[]'::json) as j from r`;
  }
  return `with r as (delete from ${t}${w} returning *) select coalesce(json_agg(r), '[]'::json) as j from r`;
}

export async function runSpec(db: Db, cat: Catalog, actor: Actor, spec: Spec): Promise<unknown> {
  if (!cat.tables.has(spec.table)) throw new DbError('INVALID_INPUT', `unknown table`, '42P01');
  if (spec.mode === 'delete' && !(spec.filters?.length)) throw new DbError('INVALID_INPUT', 'delete needs a filter', null);
  if (spec.mode === 'update' && !(spec.filters?.length)) throw new DbError('INVALID_INPUT', 'update needs a filter', null);
  const params: unknown[] = []; const sql = toSql(spec, params);
  const rows = await db.as(actor, async (q) => (await q(sql, params)).rows[0]?.j as unknown[]);
  return spec.single ? rows[0] ?? null : rows;
}

const JSONISH = new Set(['jsonb', 'json']);
export async function runRpc(db: Db, cat: Catalog, actor: Actor, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const cands = cat.fns.get(fn); if (!cands) throw new DbError('INVALID_INPUT', 'unknown function', '42883');
  const names = Object.keys(args);
  const sig = cands.find((c) => names.every((n) => c.args.some((a) => a.name === n))) ?? null; if (!sig) throw new DbError('INVALID_INPUT', 'arguments do not match', '42883');
  const params: unknown[] = []; const parts: string[] = [];
  for (const n of names) {
    const a = sig.args.find((x) => x.name === n)!; if (!IDENT.test(n)) throw new DbError('INVALID_INPUT', 'argument name', null);
    const v = args[n]; params.push(v === undefined ? null : JSONISH.has(a.type) ? (v === null ? null : JSON.stringify(v)) : v);
    parts.push(`"${n}" => $${params.length}::${a.type}`);
  }
  const call = `public."${fn}"(${parts.join(', ')})`;
  const sql = sig.retset ? `select coalesce(json_agg(t), '[]'::json) as j from ${call} t` : `select to_json(${call}) as j`;
  return db.as(actor, async (q) => (await q(sql, params)).rows[0]?.j ?? null);
}
