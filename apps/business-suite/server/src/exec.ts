// The Client the shared handlers (hr-private, payments, ...) expect, backed by the database directly.
import type { Client, Res } from '../../supabase/functions/_shared/handlers.ts';
import { DbError, type Actor, type Db } from './db.ts';
import { runRpc, runSpec, type Catalog, type Filter, type Spec } from './query.ts';

const fail = (e: unknown): Res => { const x = e instanceof DbError ? e : new DbError(String((e as Error)?.message ?? e), null, null); return { data: null, error: { message: x.message, details: x.detail } }; };

class Builder implements PromiseLike<Res> {
  private spec: Spec;
  constructor(private run: (s: Spec) => Promise<unknown>, table: string) { this.spec = { table, mode: 'select', filters: [] }; }
  select(cols = '*') { if (this.spec.mode === 'select') this.spec.cols = cols; return this; }
  insert(rows: unknown) { this.spec.mode = 'insert'; this.spec.body = rows; return this; }
  update(p: unknown) { this.spec.mode = 'update'; this.spec.body = p; return this; }
  delete() { this.spec.mode = 'delete'; return this; }
  eq(col: string, val: unknown) { (this.spec.filters as Filter[]).push({ op: 'eq', col, val }); return this; }
  neq(col: string, val: unknown) { (this.spec.filters as Filter[]).push({ op: 'neq', col, val }); return this; }
  in(col: string, val: unknown[]) { (this.spec.filters as Filter[]).push({ op: 'in', col, val }); return this; }
  order(col: string, o?: { ascending?: boolean }) { this.spec.order = { col, asc: o?.ascending !== false }; return this; }
  limit(n: number) { this.spec.limit = n; return this; }
  maybeSingle() { this.spec.single = true; return this; }
  then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run(this.spec).then((data) => ({ data, error: null }) as Res, fail).then(ok, bad);
  }
}
export function makeClient(db: Db, cat: Catalog, actor: Actor): Client {
  return {
    rpc: (fn, args = {}) => runRpc(db, cat, actor, fn, args).then((data) => ({ data, error: null }) as Res, fail),
    from: (table: string) => new Builder((s) => runSpec(db, cat, actor, s), table),
  };
}
