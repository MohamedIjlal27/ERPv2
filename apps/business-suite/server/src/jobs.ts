import type { Db } from './db.ts';
import { sendDueDigests } from './digest.ts';
import { dispatchEmails } from './emails.ts';
import type { Mailer } from './mailer.ts';
import { dispatchWebhooks } from './webhooks.ts';
import { dispatchIntegrations, dispatchProvider, makeProviders, type Providers } from './providers.ts';
import { runRpc, type Catalog } from './query.ts';

export interface Job { name: string; everyMs: number; run: () => Promise<string> }
/** Runs the schedule in the server process. A database lock per job means two servers never run the same job at once, and every run is recorded in server.job_run. */
export class Scheduler {
  private timers: NodeJS.Timeout[] = [];
  constructor(private db: Db, private jobs: Job[], private log: (level: 'info' | 'warn' | 'error', m: string) => void) {}
  async runOnce(j: Job): Promise<void> {
    const c = await this.db.pool.connect(); let id = 0;
    try {
      const got = (await c.query('select pg_try_advisory_lock(hashtext($1)) as ok', [`job:${j.name}`])).rows[0].ok as boolean; if (!got) return;
      try {
        id = (await c.query('insert into server.job_run (job) values ($1) returning id', [j.name])).rows[0].id;
        const detail = await j.run(); await c.query('update server.job_run set finished_at = now(), ok = true, detail = $2 where id = $1', [id, detail]);
      } catch (e) { this.log('error', `job ${j.name} failed: ${(e as Error).message}`); if (id) await c.query('update server.job_run set finished_at = now(), ok = false, detail = $2 where id = $1', [id, String((e as Error).message).slice(0, 300)]); }
      finally { await c.query('select pg_advisory_unlock(hashtext($1))', [`job:${j.name}`]); }
    } finally { c.release(); }
  }
  /** For hosts that call the schedule from outside (Vercel Cron): runs every job whose last run is older than its interval. Returns what ran. */
  async runDue(slackMs = 20_000): Promise<string[]> {
    const last = await this.db.owner(async (q) => new Map(((await q('select job, max(started_at) as at from server.job_run group by job')).rows as { job: string; at: Date }[]).map((r) => [r.job, r.at.getTime()])));
    const due = this.jobs.filter((j) => Date.now() - (last.get(j.name) ?? 0) >= j.everyMs - slackMs); for (const j of due) await this.runOnce(j);   // one after the other: each job holds a connection while it works, so a small pool must not run them all at once
    return due.map((j) => j.name);
  }
  start() { for (const j of this.jobs) { const t = setInterval(() => void this.runOnce(j), j.everyMs); t.unref(); this.timers.push(t); } }
  stop() { for (const t of this.timers) clearInterval(t); this.timers = []; }
}

/** Per-company jobs run as that company's first active admin, so the same rights and audit rules apply as for a person pressing the button. */
export function standardJobs(db: Db, cat: Catalog, mailer?: Pick<Mailer, 'send'>, site = '', providers: Providers = makeProviders()): Job[] {
  const perCompany = async (fn: string, args: Record<string, unknown>) => {
    const admins = await db.owner(async (q) => (await q('select distinct on (company_id) auth_user_id from user_profile where active and is_admin order by company_id, created_at')).rows as { auth_user_id: string }[]);
    let total = 0; let off = 0; for (const a of admins) { try { total += Number(await runRpc(db, cat, { role: 'authenticated', sub: a.auth_user_id }, fn, args)) || 0; } catch (e) { if (!/FORBIDDEN/.test((e as Error).message)) throw e; off++; } } return `${admins.length} companies, ${total} changes${off ? `, ${off} skipped (module off)` : ''}`;
  };
  return [
    ...(mailer ? [{ name: 'email-dispatch', everyMs: 30_000, run: () => dispatchEmails(db, mailer, site) }] : []),
    { name: 'report-digests', everyMs: 3600_000, run: async () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Dubai' }).format(new Date())); return h >= 6 && h < 10 ? sendDueDigests(db, cat, site) : 'outside the sending hours (06:00 to 10:00 Dubai)'; } },
    { name: 'sms-dispatch', everyMs: 60_000, run: () => dispatchProvider(db, cat, providers, 'sms') },
    { name: 'push-dispatch', everyMs: 30_000, run: () => dispatchProvider(db, cat, providers, 'push') },
    { name: 'integration-dispatch', everyMs: 60_000, run: () => dispatchIntegrations(db, cat) },
    { name: 'system-check', everyMs: 6 * 3600_000, run: async () => {
      // a failing check makes the job fail, so /metrics shows job_last_ok 0 and the log carries the names
      const admins = await db.owner(async (q) => (await q('select distinct on (company_id) company_id, auth_user_id from user_profile where active and is_admin order by company_id, created_at')).rows as { company_id: string; auth_user_id: string }[]);
      const bad: string[] = []; for (const a of admins) { const rows = (await runRpc(db, cat, { role: 'authenticated', sub: a.auth_user_id }, 'system_check', {})) as { name: string; ok: boolean; n: number }[]; for (const r of rows) if (!r.ok) bad.push(`${a.company_id.slice(0, 8)}:${r.name}(${r.n})`); }
      if (bad.length) throw new Error(`problems: ${bad.join(', ')}`); return `${admins.length} companies healthy`;
    } },
    { name: 'abandoned-carts', everyMs: 30 * 60_000, run: () => perCompany('shop_abandoned_cart_run', {}) },
    { name: 'stock-sweep', everyMs: 5 * 60_000, run: async () => `${await runRpc(db, cat, { role: 'service_role' }, 'release_stale_reservations', {})} orders released` },
    { name: 'ticket-breach', everyMs: 15 * 60_000, run: async () => `${await runRpc(db, cat, { role: 'service_role' }, 'desk_breach_sweep', {})} tickets past their reply-by time` },
    { name: 'expiry-reminders', everyMs: 6 * 3600_000, run: () => perCompany('expiry_sweep', {}) },
    { name: 'subscriptions', everyMs: 3600_000, run: () => perCompany('subscription_run', {}) },
    { name: 'invoice-reminders', everyMs: 6 * 3600_000, run: () => perCompany('invoice_remind', {}) },
    { name: 'low-stock', everyMs: 3 * 3600_000, run: () => perCompany('shop_low_stock_notify', {}) },
    { name: 'attendance-autoclose', everyMs: 3600_000, run: () => perCompany('attendance_autoclose', {}) },
    { name: 'follow-up-cadences', everyMs: 15 * 60_000, run: () => perCompany('cadence_run', {}) },
    { name: 'smart-alerts', everyMs: 3600_000, run: () => perCompany('signal_scan', {}) },
    { name: 'webhook-delivery', everyMs: 60_000, run: () => (process.env.WEBHOOKS_LIVE === '1' ? dispatchWebhooks(db) : perCompany('webhook_send_pending', {})) },   // WEBHOOKS_LIVE=1 sends for real; otherwise the database simulates delivery
    { name: 'daily-backup', everyMs: 24 * 3600_000, run: () => perCompany('backup_create', { p_label: `Automatic ${new Date().toISOString().slice(0, 10)}`, p_kind: 'auto' }) },
    { name: 'purge-expired-auth', everyMs: 3600_000, run: async () => db.owner(async (q) => { const a = await q("delete from server.login_code where expires_at < now() - interval '1 day'"); const b = await q("delete from server.session where expires_at < now() - interval '30 days'"); return `${a.rowCount} codes, ${b.rowCount} sessions`; }) },
  ];
}
