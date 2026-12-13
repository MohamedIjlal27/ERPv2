import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Db } from './db.ts';

/** True for addresses a webhook must never call: loopback, private, link-local (cloud metadata), carrier-grade NAT, multicast, unspecified. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, '');
  if (isIP(v) === 4) { const [a, b] = v.split('.').map(Number) as [number, number]; return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224; }
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}
export const hmacHex = (secret: string, body: string) => createHmac('sha256', secret).update(body).digest('hex');
interface Due { id: string; url: string; secret: string; event: string; payload: unknown; signature: string; attempts: number }

/** Sends the webhook deliveries that are due (new, or failed and past their wait: 1, 4, 9, 16 minutes). The body is JSON {id, event, data}; headers carry the original signature and an HMAC-SHA256 of the exact body. */
export async function dispatchWebhooks(db: Db, opts: { allowPrivate?: boolean; fetchFn?: typeof fetch } = {}): Promise<string> {
  const doFetch = opts.fetchFn ?? fetch;
  const due = (await db.owner(async (q) => (await q(`select d.id, w.url, w.secret, d.event, d.payload, d.signature, d.attempts from webhook_delivery d join webhook w on w.id = d.webhook_id and w.active
    where d.status in ('pending', 'failed') and d.attempts < 5 and (d.last_attempt_at is null or d.last_attempt_at < now() - make_interval(mins => d.attempts * d.attempts)) order by d.created_at limit 25`)).rows)) as Due[];
  let ok = 0, bad = 0;
  for (const d of due) {
    let code = 0;
    try {
      const host = new URL(d.url).hostname.replace(/^\[|\]$/g, '');
      if (!opts.allowPrivate) { const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }); if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('address not allowed'); }
      const body = JSON.stringify({ id: d.id, event: d.event, data: d.payload });
      const r = await doFetch(d.url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-suite-event': d.event, 'x-suite-delivery': d.id, 'x-suite-signature': d.signature, 'x-suite-signature-hmac': `sha256=${hmacHex(d.secret, body)}` }, body, signal: AbortSignal.timeout(10_000) });
      code = r.status;
    } catch { code = 0; }
    const good = code >= 200 && code < 300; good ? ok++ : bad++;
    await db.owner((q) => q("update webhook_delivery set attempts = attempts + 1, last_attempt_at = now(), status = $2, response_code = $3 where id = $1", [d.id, good ? 'sent' : 'failed', code || null]));
  }
  return `${ok} sent, ${bad} failed`;
}
