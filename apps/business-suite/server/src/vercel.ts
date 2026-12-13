import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { Auth } from './auth.ts';
import { loadConfig } from './config.ts';
import { Db } from './db.ts';
import { DbFileStore, DiskFileStore } from './files.ts';
import { createHandler } from './http.ts';
import { Scheduler, standardJobs } from './jobs.ts';
import { Mailer } from './mailer.ts';
import { Catalog } from './query.ts';

/** The same server as main.ts, as one serverless function (Vercel): no listening port, no migrations at start (run `npm run server:migrate` as a deploy step), files in the database,
 *  and the schedule is called from outside (Vercel Cron calls GET /api/cron with the CRON_SECRET). The instance is reused between requests while it is warm. */
const order = ['debug', 'info', 'warn', 'error'] as const;
let ready: Promise<RequestListener> | null = null;
async function boot(): Promise<RequestListener> {
  const cfg = loadConfig({ ...process.env, SERVERLESS: '1' }); const log = (level: (typeof order)[number], m: string) => { if (order.indexOf(level) >= order.indexOf(cfg.logLevel)) console.log(`${level.toUpperCase()} ${m}`); };
  const db = new Db(cfg.databaseUrl, cfg.dbPoolMax); const cat = new Catalog(db); await cat.load();
  const mailer = new Mailer(db, cfg, log); const auth = new Auth(db, cfg, mailer);
  const files = cfg.fileStore === 'db' ? new DbFileStore(db) : new DiskFileStore(cfg.filesDir);
  const sched = new Scheduler(db, standardJobs(db, cat, mailer, cfg.siteUrl), log);
  return createHandler(cfg, db, cat, auth, log, files, () => sched.runDue());
}
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try { const h = await (ready ??= boot()); h(req, res); }
  catch (e) { ready = null; console.error('boot failed', (e as Error).message); res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: 'UNKNOWN' })); }
}
