/**
 * TEST SUPPORT ONLY (never imported by the app). Behaves like the Node server client but sends each call to a local Postgres through `psql`,
 * as the `authenticated` (or `anon`) role with the user's id in the JWT claim, exactly like PostgREST does. It lets the adapter be tested
 * against the real migrations, row-level security and functions.
 */
import { spawnSync } from 'node:child_process';
import type { Sb, SbError, SbQuery, SbResult } from './types';

export interface StandIn extends Sb { as(userId: string | null, role?: 'authenticated' | 'anon' | 'service_role'): void; fnHandlers: Record<string, (body: unknown) => unknown>; emails: Map<string, string> }
const q = (v: unknown): string => (v === null || v === undefined ? 'null' : `$q$${typeof v === 'object' ? JSON.stringify(v) : String(v)}$q$`);
const ident = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`bad identifier ${s}`); return s; };
const lit = (v: unknown): string => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : Array.isArray(v) && v.length === 0 ? `'[]'` : Array.isArray(v) && v.every((x) => typeof x !== 'object') ? `'{${v.map((x) => `"${String(x).replace(/"/g, '\\"')}"`).join(',')}}'` : q(v));

export function makeStandIn(opts: { port: number; db?: string }): StandIn {
  let sub: string | null = null; let role: 'authenticated' | 'anon' | 'service_role' = 'anon'; const setProc = new Map<string, boolean>();
  const base = ['-q', '-At', '-h', '127.0.0.1', '-p', String(opts.port), '-U', 'postgres', '-d', opts.db ?? 't'];
  const run = (sql: string): SbResult => {
    const prefix = `set role ${role};${sub && role !== 'anon' ? ` set request.jwt.claim.sub = '${sub}';` : ''}\n`;
    const r = spawnSync('psql', [...base, '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: prefix + sql + ';\n', encoding: 'utf8' });
    if (r.status !== 0) { const m = /ERROR:\s+(.*)/.exec(r.stderr); const d = /DETAIL:\s+(.*)/.exec(r.stderr); const e: SbError = { message: m?.[1]?.trim() ?? r.stderr.trim(), details: d?.[1]?.trim() ?? null, code: 'P0001' }; return { data: null, error: e }; }
    const out = r.stdout.trim(); return { data: out === '' ? null : JSON.parse(out), error: null };
  };
  const isSet = (fn: string) => { if (!setProc.has(fn)) { const r = spawnSync('psql', [...base, '-c', `select coalesce(bool_or(proretset), false) from pg_proc where proname = '${ident(fn)}' and pronamespace = 'public'::regnamespace`], { encoding: 'utf8' }); setProc.set(fn, r.stdout.trim() === 't'); } return setProc.get(fn)!; };

  class Query implements SbQuery {
    private mode: 'select' | 'insert' | 'update' | 'remove' = 'select'; private cols = '*'; private where: string[] = []; private ord = ''; private lim = ''; private body: unknown; private one = false;
    constructor(private table: string) { ident(table); }
    select(c = '*') { if (this.mode === 'select') this.cols = c === '*' ? '*' : c.split(',').map((x) => ident(x.trim())).join(','); return this; }
    insert(rows: object | object[]) { this.mode = 'insert'; this.body = Array.isArray(rows) ? rows : [rows]; return this; }
    update(p: object) { this.mode = 'update'; this.body = p; return this; }
    delete() { this.mode = 'remove'; return this; }
    eq(c: string, v: unknown) { this.where.push(v === null ? `${ident(c)} is null` : `${ident(c)}::text = ${q(v)}`); return this; }
    neq(c: string, v: unknown) { this.where.push(`${ident(c)}::text is distinct from ${q(v)}`); return this; }
    in(c: string, vs: unknown[]) { this.where.push(vs.length ? `${ident(c)}::text in (${vs.map((v) => q(v)).join(',')})` : 'false'); return this; }
    order(c: string, o?: { ascending?: boolean }) { this.ord = ` order by ${ident(c)} ${o?.ascending === false ? 'desc' : 'asc'}`; return this; }
    limit(n: number) { this.lim = ` limit ${Number(n)}`; return this; }
    maybeSingle() { this.one = true; return this; }
    private sql(): string {
      const w = this.where.length ? ` where ${this.where.join(' and ')}` : ''; const t = this.table;
      if (this.mode === 'select') return `select coalesce(json_agg(x), '[]'::json) from (select ${this.cols} from ${t}${w}${this.ord}${this.lim}) x`;
      if (this.mode === 'insert') { const cols = [...new Set((this.body as object[]).flatMap((r) => Object.keys(r)))].map(ident).join(', '); return `with r as (insert into ${t} (${cols}) select ${cols} from json_populate_recordset(null::${t}, ${q(this.body)}::json) returning *) select coalesce(json_agg(r), '[]'::json) from r`; }
      if (this.mode === 'update') { const keys = Object.keys(this.body as object).map(ident); return `with r as (update ${t} set ${keys.map((k) => `${k} = (json_populate_record(null::${t}, ${q(this.body)}::json)).${k}`).join(', ')}${w} returning *) select coalesce(json_agg(r), '[]'::json) from r`; }
      return `with r as (delete from ${t}${w} returning *) select coalesce(json_agg(r), '[]'::json) from r`;
    }
    then<A = SbResult, B = never>(ok?: ((v: SbResult) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
      const res = run(this.sql()); if (res.data && this.one) { const rows = res.data as unknown[]; res.data = rows[0] ?? null; }
      return Promise.resolve(res).then(ok, bad);
    }
  }
  const si: StandIn = {
    fnHandlers: {}, emails: new Map(),
    as(u, r = 'authenticated') { sub = u; role = u === null && r === 'authenticated' ? 'anon' : r; },
    from: (t) => new Query(t),
    rpc(fn, args = {}) {
      const call = `${ident(fn)}(${Object.entries(args).map(([k, v]) => `${ident(k)} => ${lit(v)}`).join(', ')})`;
      const res = isSet(fn) ? run(`select coalesce(json_agg(t), '[]'::json) from ${call} t`) : run(`select to_json(${call})`);
      return Promise.resolve(res);
    },
    auth: {
      async signInWithOtp({ email }) { return si.emails.has(email.toLowerCase()) ? { error: null } : { error: { message: 'Signups not allowed for otp' } }; },
      async verifyOtp({ email, token }) { const id = si.emails.get(email.toLowerCase()); if (!id || token !== '123456') return { data: { user: null }, error: { message: 'Token has expired or is invalid' } }; sub = id; role = 'authenticated'; return { data: { user: { id } }, error: null }; },
      async getSession() { return { data: { session: sub ? { user: { id: sub } } : null } }; },
      async signOut() { sub = null; role = 'anon'; return { error: null }; },
    },
    functions: { async invoke(name, o) { const h = si.fnHandlers[name]; if (!h) return { data: null, error: { message: `function ${name} not found` } }; try { return { data: await h(o?.body), error: null }; } catch (e) { return { data: null, error: { message: (e as Error).message, details: (e as { detail?: string }).detail ?? null } }; } } },
  };
  return si;
}
