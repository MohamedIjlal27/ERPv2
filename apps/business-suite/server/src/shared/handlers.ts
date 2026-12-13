// The logic of the server functions, written against a small interface so it can be tested without Deno. The entry files (index.ts) only wire it to the real client.
import { b64u, decryptField, encryptField, randomKey, unwrapKey, wrapKey } from './crypto.ts';
import { buildSif, validateSif, type SifLine } from './wps.ts';

export interface Res<T = any> { data: T | null; error: { message: string; details?: string | null } | null } // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Client { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Res>; from(table: string): any } // eslint-disable-line @typescript-eslint/no-explicit-any
/** user: acts as the signed-in person (their rights apply); svc: the server role (only for the few things a person must never do). */
export interface Deps { user: Client; svc: Client; env: Record<string, string | undefined>; now: () => Date }
export class HttpError extends Error { constructor(readonly status: number, message: string, readonly detail?: string) { super(message); } }

const must = <T>(r: Res<T>): T => { if (r.error) throw new HttpError(/permission denied|FORBIDDEN/.test(r.error.message) ? 403 : 400, r.error.message, r.error.details ?? undefined); return r.data as T; };
const PRIVATE = ['emirates_id', 'passport', 'visa', 'iban', 'salary', 'labour_card', 'allowances'] as const;
const DATES = ['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry'] as const;
const aad = (emp: string, field: string) => `employee:${emp}:${field}`;

/** The company's data key: random, kept wrapped by the master key (from the vault), never stored in clear. Created on first use. */
async function dataKey(d: Deps, companyId: string): Promise<Uint8Array> {
  const master = d.env.FIELD_MASTER_KEY; if (!master) throw new HttpError(500, 'MASTER_KEY_MISSING');
  const masterBytes = b64u.decode(master); if (masterBytes.length !== 32) throw new HttpError(500, 'MASTER_KEY_INVALID');
  const wrapped = must(await d.svc.rpc('company_key_get', { p_company: companyId })) as string | null;
  if (wrapped) return unwrapKey(wrapped, masterBytes, companyId);
  const fresh = randomKey(); must(await d.svc.rpc('company_key_store', { p_company: companyId, p_wrapped: await wrapKey(fresh, masterBytes, companyId) }));
  const again = must(await d.svc.rpc('company_key_get', { p_company: companyId })) as string; return unwrapKey(again, masterBytes, companyId);   // a concurrent first call may have won: use the stored one
}
const companyOf = async (d: Deps) => { const s = must(await d.user.rpc('session_info', {})) as { company: { id: string } } | null; if (!s) throw new HttpError(401, 'NOT_SIGNED_IN'); return s.company.id; };

/** Reads and writes the encrypted staff fields. The database authorises and logs each read; this function only decrypts what it was allowed to fetch. */
export async function hrPrivate(body: { op: 'read' | 'save'; employee_id: string; fields?: string[]; values?: Record<string, string>; dates?: Record<string, string | null> }, d: Deps) {
  if (!body.employee_id) throw new HttpError(400, 'INVALID_INPUT', 'employee_id');
  const company = await companyOf(d);
  if (body.op === 'read') {
    const fields = body.fields ?? []; if (fields.some((f) => !(PRIVATE as readonly string[]).includes(f) && !(DATES as readonly string[]).includes(f))) throw new HttpError(400, 'INVALID_INPUT', 'fields');
    const asked = fields.flatMap((f) => ((PRIVATE as readonly string[]).includes(f) ? [`${f}_enc`] : [f]));
    const raw = (must(await d.user.rpc('employee_private_read', { p_emp: body.employee_id, p_fields: asked })) ?? {}) as Record<string, string | null>;
    const key = await dataKey(d, company); const out: Record<string, string | null> = {};
    for (const f of fields) {
      if ((PRIVATE as readonly string[]).includes(f)) { const tok = raw[`${f}_enc`]; if (tok) { try { out[f] = await decryptField(tok.replace(/^enc:/, ''), key, aad(body.employee_id, f)); } catch { throw new HttpError(500, 'DECRYPT_FAILED', f); } } } else out[f] = raw[f] ?? null;
    }
    return out;
  }
  if (body.op === 'save') {
    const key = await dataKey(d, company); const p: Record<string, string | null> = {};
    for (const [f, v] of Object.entries(body.values ?? {})) { if (!(PRIVATE as readonly string[]).includes(f)) throw new HttpError(400, 'INVALID_INPUT', f); p[`${f}_enc`] = v === '' || v === undefined ? '' : `enc:${await encryptField(v, key, aad(body.employee_id, f))}`; }
    for (const [f, v] of Object.entries(body.dates ?? {})) { if (!(DATES as readonly string[]).includes(f)) throw new HttpError(400, 'INVALID_INPUT', f); p[f] = v; }
    must(await d.user.rpc('employee_private_save', { p_emp: body.employee_id, p })); return { ok: true };
  }
  throw new HttpError(400, 'INVALID_INPUT', 'op');
}

/** Builds the bank salary file from a finalised sheet. The database authorises and logs the read; the account and card numbers are decrypted here, never in the database. */
export async function wpsExport(body: { sheet_id: string }, d: Deps) {
  if (!body.sheet_id) throw new HttpError(400, 'INVALID_INPUT', 'sheet_id');
  const company = await companyOf(d); const sheet = must(await d.user.rpc('pay_sheet_read', { p_id: body.sheet_id })) as { month: string; status: string; establishment_id: string; bank_routing: string; lines: Record<string, unknown>[] };
  if (sheet.status !== 'final') throw new HttpError(400, 'INVALID_STATE', 'sheet must be final');
  const key = await dataKey(d, company); const lines: SifLine[] = [];
  for (const l of sheet.lines) {
    const dec = async (f: 'iban' | 'labour_card') => { const t = l[`${f}_enc`] as string | null; if (!t) return ''; try { return await decryptField(t.replace(/^enc:/, ''), key, aad(String(l.employee_id), f)); } catch { throw new HttpError(500, 'DECRYPT_FAILED', f); } };
    lines.push({ labour_card: await dec('labour_card'), iban: await dec('iban'), bank_routing: String(l.bank_routing ?? ''), basic_fils: Number(l.basic_fils), allowances_fils: Number(l.allowances_fils), deductions_fils: Number(l.deductions_fils), unpaid_days: Number(l.unpaid_days) });
  }
  const input = { establishment_id: sheet.establishment_id, employer_routing: sheet.bank_routing, month: sheet.month, lines, now: d.now() };
  const problems = validateSif(input); if (problems.length) return { problems };
  const out = buildSif(input); const hash = await sha256(out.file);
  must(await d.user.rpc('wps_export_log', { p_id: body.sheet_id, p_lines: out.count, p_total: out.total_fils, p_hash: hash })); return out;
}
async function sha256(text: string) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); }

// ---------------------------------------------------------------- payments
export interface PaymentSession { url: string }
/** Opens the payment page. Only the demo provider is built; a real provider is added here (and must return the provider's own hosted page). */
export function paymentSession(body: { ref: string; order_number: string; amount_fils: number }, d: Deps): PaymentSession | Promise<PaymentSession> {
  if (!/^pay_[a-z0-9]+$/.test(body.ref ?? '')) throw new HttpError(400, 'INVALID_INPUT', 'ref');
  const provider = d.env.PSP_PROVIDER ?? 'fake';
  if (provider === 'fake') return { url: `${d.env.SITE_URL ?? ''}/pay/${body.ref}` };
  if (provider === 'relay') return relaySession(body, d);
  throw new HttpError(501, 'PSP_NOT_CONFIGURED', provider);
}
/** PSP_PROVIDER=relay: your payment provider's hosted page, reached through a small gateway you control (PSP_API_URL). We send {ref, order_number, amount_fils, currency, return_url}; it answers {url} (the provider's own page).
 *  The provider's result comes back to /functions/payment-webhook signed with PSP_WEBHOOK_SECRET exactly like the demo provider's. No card data ever passes through here. */
async function relaySession(body: { ref: string; order_number: string; amount_fils: number }, d: Deps): Promise<PaymentSession> {
  const api = d.env.PSP_API_URL; if (!api || !/^https:\/\//.test(api)) throw new HttpError(500, 'PSP_API_URL_MISSING');
  if (!Number.isInteger(body.amount_fils) || body.amount_fils <= 0) throw new HttpError(400, 'INVALID_INPUT', 'amount');
  const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json', ...(d.env.PSP_API_KEY ? { authorization: `Bearer ${d.env.PSP_API_KEY}` } : {}) }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ ref: body.ref, order_number: body.order_number, amount_fils: body.amount_fils, currency: 'AED', return_url: `${d.env.SITE_URL ?? ''}/pay/done?ref=${body.ref}` }) }).catch(() => null);
  if (!r || !r.ok) throw new HttpError(502, 'PSP_UNAVAILABLE');
  const j = (await r.json().catch(() => ({}))) as { url?: unknown }; if (typeof j.url !== 'string' || !/^https:\/\/[^\s]+$/.test(j.url)) throw new HttpError(502, 'PSP_BAD_ANSWER');
  return { url: j.url };
}

async function hmacHex(secret: string, text: string) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** The provider's callback. Nothing changes unless the signature is right and the event is recent; duplicates and wrong amounts are handled by the database. */
export async function paymentWebhook(body: { body: string; signature: string; ts: number }, d: Deps): Promise<string> {
  const secret = d.env.PSP_WEBHOOK_SECRET; if (!secret) throw new HttpError(500, 'WEBHOOK_SECRET_MISSING');
  const now = d.now().getTime(); if (!Number.isFinite(body.ts) || Math.abs(now / 1000 - body.ts) > 300) throw new HttpError(401, 'BAD_SIGNATURE');
  const want = await hmacHex(secret, `${body.ts}.${body.body}`); const got = String(body.signature ?? ''); let diff = want.length ^ got.length; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  if (diff !== 0) throw new HttpError(401, 'BAD_SIGNATURE');
  let e: { id: string; ref: string; result: 'succeeded' | 'failed'; amount_fils: number }; try { e = JSON.parse(body.body); } catch { throw new HttpError(400, 'INVALID_INPUT', 'body'); }
  return must(await d.svc.rpc('payment_confirm', { p_provider: d.env.PSP_PROVIDER ?? 'fake', p_event_id: e.id, p_provider_ref: e.ref, p_result: e.result, p_amount_fils: Number(e.amount_fils) })) as string;
}

/** The demo provider's hosted page: shows what is being paid and, when "paid" is pressed, sends the signed event the way a real provider would. Never available with a real provider. */
export async function paymentFake(body: { op: 'info' | 'complete'; ref: string; result?: 'succeeded' | 'failed' }, d: Deps) {
  if ((d.env.PSP_PROVIDER ?? 'fake') !== 'fake') throw new HttpError(404, 'NOT_FOUND');
  const a = (await d.svc.from('payment_attempt').select('*').eq('provider_ref', body.ref).maybeSingle()) as Res; if (a.error || !a.data) throw new HttpError(404, 'NOT_FOUND');
  const attempt = a.data as { order_id: string; company_id: string; amount_fils: number; status: string };
  if (body.op === 'info') {
    const o = ((await d.svc.from('shop_order').select('number').eq('id', attempt.order_id).maybeSingle()) as Res).data as { number: string };
    const s = ((await d.svc.from('shop_setting').select('store_name').eq('company_id', attempt.company_id).maybeSingle()) as Res).data as { store_name: string } | null;
    return { number: o.number, amount_fils: Number(attempt.amount_fils), store_name: s?.store_name ?? '', status: attempt.status };
  }
  if (body.result !== 'succeeded' && body.result !== 'failed') throw new HttpError(400, 'INVALID_INPUT', 'result');
  const secret = d.env.PSP_WEBHOOK_SECRET; if (!secret) throw new HttpError(500, 'WEBHOOK_SECRET_MISSING');
  const ts = Math.floor(d.now().getTime() / 1000); const payload = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, ref: body.ref, result: body.result, amount_fils: Number(attempt.amount_fils), ts });
  return paymentWebhook({ body: payload, signature: await hmacHex(secret, `${ts}.${payload}`), ts }, d);
}

/** Cancels unpaid orders whose reservation ran out and returns their stock. Called by a schedule (with the cron secret) or by a person who may change shop settings. */
export async function shopSweep(headers: { cronSecret?: string }, d: Deps): Promise<number> {
  const secret = d.env.CRON_SECRET;
  if (!(secret && headers.cronSecret && headers.cronSecret === secret)) {
    const s = must(await d.user.rpc('session_info', {})) as { user: { is_admin: boolean }; set_grants: Record<string, Record<string, boolean>>[] } | null;
    if (!s || !(s.user.is_admin || s.set_grants.some((g) => g.shop_settings?.edit === true))) throw new HttpError(403, 'FORBIDDEN');
  }
  return must(await d.svc.rpc('release_stale_reservations', {})) as number;
}
