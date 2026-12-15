import pg from 'pg';

export type Role = 'authenticated' | 'anon' | 'service_role';
export interface Actor { role: Role; sub?: string; /** the caller's address, for API-key allow lists */ ip?: string }
export class DbError extends Error { constructor(message: string, readonly detail: string | null, readonly code: string | null) { super(message); } }

/** One pool. Every request runs in its own transaction as a database role with the person's id in the claim, exactly like PostgREST does, so row-level security decides. */
export class Db {
  readonly pool: pg.Pool;
  constructor(url: string, max = 10) {
    pg.types.setTypeParser(20, (v) => Number(v));       // bigint (money in fils) as numbers: all amounts are far below 2^53
    pg.types.setTypeParser(1700, (v) => Number(v));     // numeric (leave days, quantities)
    this.pool = new pg.Pool({ connectionString: url, max, idleTimeoutMillis: 10_000, statement_timeout: 20_000, idle_in_transaction_session_timeout: 30_000 });
  }
  async as<T>(actor: Actor, fn: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${actor.role === 'authenticated' ? 'authenticated' : actor.role === 'service_role' ? 'service_role' : 'anon'}`);
      await c.query("select set_config('request.client_ip', $1, true)", [actor.ip ?? '']);
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [actor.role === 'authenticated' ? actor.sub ?? '' : '']);
      const out = await fn((sql, params) => c.query(sql, params as unknown[]));
      await c.query('commit'); return out;
    } catch (e) {
      try { await c.query('rollback'); } catch { /* connection already gone */ }
      const x = e as { message?: string; detail?: string; code?: string };
      throw new DbError(x.message ?? 'DB_ERROR', x.detail ?? null, x.code ?? null);
    } finally { c.release(); }
  }
  /** as the database owner: migrations, sign-in lookups and jobs only, never for a request that carries user input into a query */
  async owner<T>(fn: (q: (sql: string, params?: unknown[]) => Promise<pg.QueryResult>) => Promise<T>): Promise<T> {
    const c = await this.pool.connect(); try { return await fn((sql, params) => c.query(sql, params as unknown[])); } finally { c.release(); }
  }
  close() { return this.pool.end(); }
}
