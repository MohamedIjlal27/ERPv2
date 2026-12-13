import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.ts';

const here = dirname(fileURLToPath(import.meta.url));
/** Applies the platform file, then every migration of the app, once each, in name order. Safe to run on every start. */
export async function migrate(db: Db, log: (m: string) => void = () => undefined): Promise<string[]> {
  const files = [...readdirSync(join(here, '../sql')).filter((f) => f.endsWith('.sql')).sort().map((f) => join(here, '../sql', f)), ...readdirSync(join(here, '../../db/migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => join(here, '../../db/migrations', f))];
  const done: string[] = [];
  await db.owner(async (q) => {
    await q('select pg_advisory_lock(7_330_001)');
    try {
      await q('create schema if not exists server'); await q('create table if not exists server.migration (name text primary key, applied_at timestamptz not null default now())');
      for (const f of files) {
        const name = f.split('/').pop()!; if ((await q('select 1 from server.migration where name = $1', [name])).rowCount) continue;
        await q('begin'); try { await q(readFileSync(f, 'utf8')); await q('insert into server.migration (name) values ($1) on conflict do nothing', [name]); await q('commit'); } catch (e) { await q('rollback'); throw new Error(`${name}: ${(e as Error).message}`); }
        done.push(name); log(`applied ${name}`);
      }
    } finally { await q('select pg_advisory_unlock(7_330_001)'); }
  });
  return done;
}
