import type { Catalog } from './query.ts';
import type { Db } from './db.ts';
import { runRpc } from './query.ts';
export { parseCard, type Card } from './shared/card.ts';

/** Outbound adapters for text messages, phone push alerts and card-scan OCR. Each has a stand-in ("fake": records the attempt, sends nothing) and a generic JSON relay you point at your own provider. */
export interface Sms { send(to: string, body: string): Promise<void> }
export interface Push { send(m: { token: string; title: string; body: string; data: Record<string, unknown> }): Promise<void> }
export interface Ocr { text(imageBase64: string, mime: string): Promise<string> }
export interface Providers { sms: Sms; push: Push; ocr: Ocr }
type Env = Record<string, string | undefined>;
const post = async (url: string, body: unknown, token?: string) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`provider answered ${r.status}`); return r;
};
export function makeProviders(env: Env = process.env, log: (m: string) => void = () => undefined): Providers {
  const sms: Sms = env.SMS_PROVIDER === 'webhook' && env.SMS_WEBHOOK_URL
    ? { send: async (to, body) => { await post(env.SMS_WEBHOOK_URL!, { to, body, sender: env.SMS_SENDER_ID ?? '' }, env.SMS_API_KEY); } }
    : { send: async (to) => { if (/0000$/.test(to)) throw new Error('carrier refused the number'); log(`[sms stand-in] to ${to}`); } };
  const push: Push = env.PUSH_PROVIDER === 'expo'
    ? { send: async (m) => { const r = await post('https://exp.host/--/api/v2/push/send', { to: m.token, title: m.title, body: m.body, data: m.data, sound: 'default' }, env.EXPO_ACCESS_TOKEN); const j = (await r.json()) as { data?: { status?: string; message?: string } }; if (j.data?.status === 'error') throw new Error(j.data.message ?? 'push refused'); } }
    : { send: async (m) => { log(`[push stand-in] ${m.title}`); } };
  const ocr: Ocr = env.OCR_PROVIDER === 'webhook' && env.OCR_WEBHOOK_URL
    ? { text: async (image, mime) => ((await (await post(env.OCR_WEBHOOK_URL!, { image, mime }, env.OCR_API_KEY)).json()) as { text?: string }).text ?? '' }
    : { text: async () => '' };   // the stand-in reads nothing: the app then asks the person to type or paste the card text
  return { sms, push, ocr };
}

/** Sends what the database has queued (SMS in live mode, push alerts). A failed item is retried by the database's own attempt count; an SMS fails at once. */
export async function dispatchProvider(db: Db, cat: Catalog, p: Providers, channel: 'sms' | 'push'): Promise<string> {
  const rows = (await runRpc(db, cat, { role: 'service_role' }, 'provider_claim', { p_channel: channel, p_limit: 25 })) as unknown as { id: string; target: string; title: string; body: string; data: Record<string, unknown> }[];
  let ok = 0, bad = 0;
  for (const m of Array.isArray(rows) ? rows : []) {
    try { if (channel === 'sms') await p.sms.send(m.target, m.body); else await p.push.send({ token: m.target, title: m.title, body: m.body, data: m.data }); await runRpc(db, cat, { role: 'service_role' }, 'provider_done', { p_channel: channel, p_id: m.id, p_ok: true }); ok++; }
    catch (e) { await runRpc(db, cat, { role: 'service_role' }, 'provider_done', { p_channel: channel, p_id: m.id, p_ok: false, p_error: String((e as Error).message).slice(0, 200) }); bad++; }
  }
  return `${ok} sent, ${bad} failed`;
}
