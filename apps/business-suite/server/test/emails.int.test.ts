import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';
import { dispatchEmails, renderOrderEmail, type OrderMailData } from '../src/emails.ts';

const port = Number(process.env.SUITE_PGPORT ?? 0);
const data: OrderMailData = { store: 'Gulf Coffee', customer: 'Rana', number: 'SO-2026-000001', total_fils: 12_075, refunded_fils: 1000, lines: [{ qty: 2, name: 'House blend' }], carrier: 'Aramex', tracking: 'AX123', note: '', site: '' };
describe('order emails (text)', () => {
  it('say what happened, in English and Arabic, with the right numbers, and nothing about cards', () => {
    for (const kind of ['order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund']) { const m = renderOrderEmail(kind, data)!; expect(m.subject).toContain('SO-2026-000001'); expect(m.body).toMatch(/[؀-ۿ]/); expect(m.body).toContain('Rana'); expect(m.body.toLowerCase()).not.toMatch(/card number|cvv/); }
    expect(renderOrderEmail('order_paid', data)!.body).toContain('AED 120.75'); expect(renderOrderEmail('order_shipped', data)!.body).toContain('AX123'); expect(renderOrderEmail('order_partial_refund', data)!.body).toContain('AED 10.00'); expect(renderOrderEmail('nope', data)).toBeNull();
  });
});
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('email dispatch against the database', () => {
  let k: HttpKit;
  beforeAll(async () => { k = makeHttpKit(port); await k.db.owner((q) => q("delete from email_event")); });
  afterAll(async () => { await k.close(); });
  it('sends automation emails, retries a failure with a wait and gives up after five tries, and the administrator sees the log', async () => {
    await k.as('noura@demo.ae'); await k.api.saveAutomationRule(null, { name: 'Notify', trigger: 'lead_created', conditions: [], action: 'send_email', params: { to: 'address', address: 'boss@example.com', subject: 'New {{last_name}}', body: 'Hello {{company_name}}' } });
    await k.as('maya@demo.ae'); await k.api.create('lead', { last_name: 'Mailer', company_name: 'Mail LLC' });
    const sent: { to: string; subject: string; body: string }[] = []; const ok = { send: async (m: { to: string; subject: string; body: string }) => { sent.push(m); } };
    expect(await dispatchEmails(k.db, ok)).toBe('1 sent, 0 failed'); expect(sent[0]).toMatchObject({ to: 'boss@example.com', subject: 'New Mailer' }); expect(sent[0]!.body).toBe('Hello Mail LLC'); expect(await dispatchEmails(k.db, ok)).toBe('0 sent, 0 failed');
    await k.as('maya@demo.ae'); await k.api.create('lead', { last_name: 'Retry', company_name: 'R LLC' }); const bad = { send: async () => { throw new Error('relay down'); } };
    expect(await dispatchEmails(k.db, bad)).toBe('0 sent, 1 failed'); expect(await dispatchEmails(k.db, ok)).toBe('0 sent, 0 failed');   // not due yet: it waits
    for (let i = 0; i < 4; i++) { await k.db.owner((q) => q("update email_event set next_try_at = now() where status = 'queued'")); await dispatchEmails(k.db, bad); }
    const row = (await k.db.owner((q) => q("select status, attempts, last_error from email_event where payload ->> 'subject' = 'New Retry'"))).rows[0] as { status: string; attempts: number; last_error: string }; expect(row).toMatchObject({ status: 'failed', attempts: 5, last_error: 'relay down' });
    await k.as('noura@demo.ae'); const log = await k.api.outbox(); expect(log.map((r) => r.status).sort()).toEqual(['failed', 'sent']); expect(JSON.stringify(log)).not.toContain('Hello Mail LLC');
    await k.as('maya@demo.ae'); expect(await k.code(k.api.outbox())).toMatch(/OK|FORBIDDEN/); expect((await k.api.outbox())).toEqual([]);
  });
  it('sends the customer an email when their order is paid and when it ships, with tracking', async () => {
    await k.as('karim@demo.ae'); await k.shop.saveProduct(null, { name_en: 'Mail tea', name_ar: 'شاي', status: 'active', variants: [{ sku: 'MT-1', price_fils: 5000, cost_fils: 2000 }] });
    const vid = (await k.shop.products()).flatMap((p) => p.variants).find((x) => x.sku === 'MT-1')!.id; await k.shop.adjustStock(vid, 10, 'receive'); await k.db.owner((q) => q("delete from email_event"));
    k.anon(); const o = await k.shop.checkout('gulf-trading', { lines: [{ variant_id: vid, qty: 1 }], idempotency_key: 'key-mail-0001', customer: { name: 'Rana Buyer', email: 'rana@buyer.example', phone: '+971500000302' }, ship_to: { emirate: 'dubai', area: 'Marina', line1: 'Villa 1' } });
    await k.shop.simulateProvider(o.payment_ref, 'succeeded'); await k.as('karim@demo.ae'); const ord = (await k.shop.orders()).find((x) => x.number === o.number)!; await k.shop.setStatus(ord.id, 'packed', ord.version); const o2 = (await k.shop.orders()).find((x) => x.id === ord.id)!; await k.shop.setStatus(ord.id, 'shipped', o2.version, { carrier: 'Aramex', tracking: 'AX999' });
    const mails: { to: string; subject: string; body: string }[] = []; await dispatchEmails(k.db, { send: async (m) => { mails.push(m); } });
    expect(mails.map((m) => m.to)).toEqual(['rana@buyer.example', 'rana@buyer.example']); expect(mails[0]!.subject).toContain('received your order'); expect(mails[1]!.body).toContain('AX999'); expect(mails[1]!.body).toContain('Aramex');
    await k.shop.saveProduct((await k.shop.products()).find((p) => p.name_en === 'Mail tea')!.id, { status: 'draft' }).catch(() => undefined); await k.svc.from('shop_product').update({ status: 'draft' }).eq('name_en', 'Mail tea');
  });
});

import { renderPayslipNotice } from '../src/emails.ts';
describe('payslip notice', () => {
  it('names the month and where to look, in both languages, and has no amounts', () => {
    const m = renderPayslipNotice('2027-02', 'https://app.example.com'); expect(m.subject).toContain('2027-02'); expect(m.body).toContain('https://app.example.com/hr/payslips'); expect(m.body).toMatch(/[؀-ۿ]/); expect(m.body).not.toMatch(/AED|\d{4,}\.\d{2}/);
    expect(renderPayslipNotice('2027-02', '').body).not.toContain('http');
  });
});
