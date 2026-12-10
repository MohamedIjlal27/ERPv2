// The server-side functions the app calls (encrypted staff fields, bank file, payments). The logic is the same shared file the Supabase edge functions use.
import { HttpError, hrPrivate, paymentFake, paymentSession, paymentWebhook, shopSweep, wpsExport, type Deps } from '../../supabase/functions/_shared/handlers.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { makeClient } from './exec.ts';
import type { Catalog } from './query.ts';

export interface Caller { sub?: string; headers: Record<string, string | undefined>; rawBody: string }
export type Fn = (body: any, d: Deps, c: Caller) => Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** needsUser: a signed-in person is required. Others check their own proof (payment signature, cron secret) or are public by design (a shopper getting a payment page). */
export const FUNCTIONS: Record<string, { needsUser: boolean; run: Fn }> = {
  'hr-private': { needsUser: true, run: (b, d) => hrPrivate(b, d) },
  'wps-export': { needsUser: true, run: (b, d) => wpsExport(b, d) },
  'payment-session': { needsUser: false, run: (b, d) => Promise.resolve(paymentSession(b, d)) },
  'payment-fake': { needsUser: false, run: (b, d) => paymentFake(b, d) },
  'payment-webhook': { needsUser: false, run: async (b, d, c) => {
    const signature = c.headers['x-signature'];
    if (signature) return { result: await paymentWebhook({ body: c.rawBody, signature, ts: Number(c.headers['x-timestamp']) }, d) };           // a payment provider: signature in the headers, exact raw body
    if (b && typeof b.body === 'string' && typeof b.signature === 'string') return paymentWebhook({ body: b.body, signature: b.signature, ts: Number(b.ts) }, d);   // the same proof inside a JSON envelope (used by tests and the demo page)
    throw new HttpError(401, 'BAD_SIGNATURE');
  } },
  'shop-sweep': { needsUser: false, run: (_b, d, c) => shopSweep({ cronSecret: c.headers['x-cron-secret'] }, d) },
};
export function depsFor(db: Db, cat: Catalog, cfg: Config, sub: string | undefined): Deps {
  return {
    user: makeClient(db, cat, sub ? { role: 'authenticated', sub } : { role: 'anon' }), svc: makeClient(db, cat, { role: 'service_role' }),
    env: { FIELD_MASTER_KEY: cfg.fieldMasterKey, PSP_PROVIDER: cfg.pspProvider, PSP_WEBHOOK_SECRET: cfg.pspWebhookSecret, SITE_URL: cfg.siteUrl, CRON_SECRET: cfg.cronSecret }, now: () => new Date(),
  };
}
