// Usage: node --experimental-transform-types server/src/cli.ts <migrate | demo | create-company "Name" "Admin Name" admin@email>
import { loadConfig } from './config.ts';
import { Db } from './db.ts';
import { migrate } from './migrate.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [cmd, ...args] = process.argv.slice(2); const cfg = loadConfig(); const db = new Db(cfg.databaseUrl, 2);
try {
  const done = await migrate(db, (m) => console.log(`applied ${m}`)); if (!done.length) console.log('database is up to date');
  if (cmd === 'demo') {
    const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../supabase/tests/seed_integration.sql'), 'utf8');
    const already = await db.owner(async (q) => (await q("select 1 from user_profile where email = 'noura@demo.ae'")).rowCount);
    if (already) console.log('demo data already there'); else { await db.owner((q) => q(sql)); console.log('demo company loaded: sign in as noura@demo.ae (admin), karim@demo.ae, dana@demo.ae, maya@demo.ae ...'); }
  } else if (cmd === 'create-company') {
    const [name, admin, email] = args; if (!name || !admin || !email) throw new Error('usage: create-company "Company" "Admin name" admin@example.com');
    const id = randomUUID();
    await db.owner(async (q) => {
      await q('begin'); try {
        await q('insert into auth.users (id) values ($1)', [id]); const co = (await q('select bootstrap_company($1) as id', [name])).rows[0].id as string;
        await q('select bootstrap_user($1, $2, $3, $4, $5, true, $6)', [co, id, admin, email, null, []]); await q('select bootstrap_hr($1)', [co]); await q('select bootstrap_shop($1)', [co]); await q('commit');
      } catch (e) { await q('rollback'); throw e; }
    }); console.log(`created ${name}; ${email} can now sign in with an emailed code`);
  } else if (cmd !== 'migrate') throw new Error('unknown command; use migrate, demo or create-company');
} finally { await db.close(); }
