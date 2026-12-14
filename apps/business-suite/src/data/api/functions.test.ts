import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSif as coreBuild, validateSif as coreValidate } from '@/core/hr';
import { signEvent } from '@/core/psp';
import { HttpError, hrPrivate, paymentFake, paymentSession, paymentWebhook, shopSweep, type Client, type Deps } from '../../../server/src/shared/handlers.ts';
import { buildSif, validateSif } from '../../../server/src/shared/wps.ts';

const file = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const calls: { fn: string; args: unknown }[] = [];
const stub = (answers: Record<string, unknown> = {}): Client => ({ rpc: (fn, args) => { calls.push({ fn, args }); return Promise.resolve({ data: answers[fn] ?? null, error: null }) as never; }, from: () => { throw new Error('no table access in this test'); } });
const deps = (env: Record<string, string> = {}, answers: Record<string, unknown> = {}, now = new Date('2026-12-05T10:00:00Z')): Deps => ({ user: stub(answers), svc: stub(answers), env, now: () => now });
const status = async (p: Promise<unknown>) => { try { await p; return 200; } catch (e) { return e instanceof HttpError ? e.status : 0; } };

describe('server function shared code', () => {
  it('the field-encryption copy is identical to the shared package (run `npm run sync:functions` after changing it)', () => {
    expect(file('../../../server/src/shared/crypto.ts')).toBe(file('../../../../../packages/crypto/src/index.ts'));
    expect(file('../../../server/src/shared/card.ts')).toBe(file('../../core/card.ts'));
    expect(file('../../../server/src/shared/pdf.ts')).toBe(file('../../core/pdf.ts'));
  });
  it('the salary-file builder gives the same file and the same problems as the app one', () => {
    const line = { labour_card: '12345678901234', bank_routing: '123456789', iban: 'AE07 0331 2345 6789 0123 456', basic_fils: 1_000_000, allowances_fils: 200_000, deductions_fils: 50_000, unpaid_days: 1 };
    const ok = { establishment_id: '1234567', employer_routing: '987654321', month: '2026-12-01', lines: [line, { ...line, labour_card: '22345678901234', basic_fils: 800_000, allowances_fils: 0, deductions_fils: 0, unpaid_days: 0 }], now: new Date('2026-12-28T09:05:00Z') };
    expect(buildSif(ok)).toEqual(coreBuild(ok));
    const bad = { ...ok, establishment_id: '', lines: [{ ...line, iban: 'AE12' }, { ...line, labour_card: '' }, { ...line, bank_routing: '' }, { ...line, deductions_fils: 9_999_999 }] };
    expect(validateSif(bad)).toEqual(coreValidate(bad)); expect(() => buildSif(bad)).toThrow('INVALID_SIF');
  });
});

describe('payment functions', () => {
  const secret = 'whsec-test'; const env = { PSP_WEBHOOK_SECRET: secret, PSP_PROVIDER: 'fake' };
  const event = (o: Record<string, unknown> = {}) => JSON.stringify({ id: 'evt-1', ref: 'pay_abc', result: 'succeeded', amount_fils: 12_075, ts: 1_800_000_000, ...o });
  const at = new Date(1_800_000_000 * 1000 + 1000);
  it('accepts a correctly signed recent event and passes it to the database once', async () => {
    calls.length = 0; const body = event(); const sig = await signEvent(body, 1_800_000_000, secret);
    expect(await paymentWebhook({ body, signature: sig, ts: 1_800_000_000 }, deps(env, { payment_confirm: 'paid' }, at))).toBe('paid');
    expect(calls).toEqual([{ fn: 'payment_confirm', args: { p_provider: 'fake', p_event_id: 'evt-1', p_provider_ref: 'pay_abc', p_result: 'succeeded', p_amount_fils: 12_075 } }]);
  });
  it('refuses a wrong secret, a changed body, a missing or short signature and an old event, and never touches the database', async () => {
    calls.length = 0; const body = event(); const good = await signEvent(body, 1_800_000_000, secret);
    expect(await status(paymentWebhook({ body, signature: await signEvent(body, 1_800_000_000, 'other'), ts: 1_800_000_000 }, deps(env, {}, at)))).toBe(401);
    expect(await status(paymentWebhook({ body: event({ amount_fils: 1 }), signature: good, ts: 1_800_000_000 }, deps(env, {}, at)))).toBe(401);
    expect(await status(paymentWebhook({ body, signature: '', ts: 1_800_000_000 }, deps(env, {}, at)))).toBe(401); expect(await status(paymentWebhook({ body, signature: good.slice(2), ts: 1_800_000_000 }, deps(env, {}, at)))).toBe(401);
    expect(await status(paymentWebhook({ body, signature: good, ts: 1_800_000_000 }, deps(env, {}, new Date((1_800_000_000 + 3600) * 1000))))).toBe(401); expect(calls).toEqual([]);
  });
  it('fails closed when the secret is missing, and refuses a body that is not an event', async () => {
    expect(await status(paymentWebhook({ body: event(), signature: 'x', ts: 1_800_000_000 }, deps({}, {}, at)))).toBe(500);
    const body = 'not json'; expect(await status(paymentWebhook({ body, signature: await signEvent(body, 1_800_000_000, secret), ts: 1_800_000_000 }, deps(env, {}, at)))).toBe(400);
  });
  it('opens the demo payment page only with the demo provider, and a real provider is "not configured" until someone adds it', async () => {
    const relay = async (answer: Response | null) => { const f = globalThis.fetch; globalThis.fetch = (async () => { if (!answer) throw new Error('down'); return answer; }) as typeof fetch; try { return await (paymentSession({ ref: 'pay_abc', order_number: 'SO-1', amount_fils: 100 }, deps({ PSP_PROVIDER: 'relay', PSP_API_URL: 'https://gw.example/s' })) as Promise<{ url: string }>); } finally { globalThis.fetch = f; } };
    expect((await relay(new Response(JSON.stringify({ url: 'https://pay.example/x' })))).url).toBe('https://pay.example/x'); await expect(relay(new Response(JSON.stringify({ url: 'javascript:1' })))).rejects.toMatchObject({ message: 'PSP_BAD_ANSWER' }); await expect(relay(null)).rejects.toMatchObject({ message: 'PSP_UNAVAILABLE' });
    expect((paymentSession({ ref: 'pay_abc', order_number: 'SO-1', amount_fils: 100 }, deps({ SITE_URL: 'https://shop.example' })) as { url: string }).url).toBe('https://shop.example/pay/pay_abc');
    expect(() => paymentSession({ ref: 'bad ref', order_number: 'SO-1', amount_fils: 100 }, deps())).toThrow(HttpError); expect(() => paymentSession({ ref: 'pay_abc', order_number: 'SO-1', amount_fils: 100 }, deps({ PSP_PROVIDER: 'acme' }))).toThrow('PSP_NOT_CONFIGURED');
  });
  it('the demo provider page does not exist when a real provider is configured', async () => { expect(await status(paymentFake({ op: 'info', ref: 'pay_abc' }, deps({ PSP_PROVIDER: 'acme', PSP_WEBHOOK_SECRET: secret })))).toBe(404); });
});

describe('private-field and sweep functions', () => {
  it('refuse to work without a valid master key, and refuse unknown fields, before anything is decrypted', async () => {
    const s = { session_info: { company: { id: 'c1' } } };
    expect(await status(hrPrivate({ op: 'read', employee_id: 'e1', fields: ['salary'] }, deps({}, { ...s, employee_private_read: { salary_enc: 'enc:v1.x.y' } })))).toBe(500);
    expect(await status(hrPrivate({ op: 'read', employee_id: 'e1', fields: ['password'] }, deps({ FIELD_MASTER_KEY: 'AAAA' }, s)))).toBe(400);
    expect(await status(hrPrivate({ op: 'read', employee_id: '', fields: [] }, deps({}, s)))).toBe(400); expect(await status(hrPrivate({ op: 'read', employee_id: 'e1', fields: ['salary'] }, deps({ FIELD_MASTER_KEY: 'AAAA' }, { ...s, employee_private_read: {} })))).toBe(500);
  });
  it('the sweep needs the cron secret or someone who may change shop settings', async () => {
    expect(await status(shopSweep({}, deps({ CRON_SECRET: 's' }, { session_info: { user: { is_admin: false }, set_grants: [{ shop_order: { read: true } }] } })))).toBe(403);
    expect(await shopSweep({ cronSecret: 's' }, deps({ CRON_SECRET: 's' }, { release_stale_reservations: 2 }))).toBe(2); expect(await shopSweep({}, deps({}, { session_info: { user: { is_admin: true }, set_grants: [] }, release_stale_reservations: 1 }))).toBe(1);
    expect(await status(shopSweep({ cronSecret: 'wrong' }, deps({ CRON_SECRET: 's' })))).toBe(403);
  });
});
