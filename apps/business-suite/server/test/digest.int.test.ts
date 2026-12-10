import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';
import { sendDueDigests } from '../src/digest.ts';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('emailed report digests against the database', () => {
  let k: HttpKit;
  beforeAll(async () => { k = makeHttpKit(port); await k.db.owner((q) => q('delete from email_event')); });
  afterAll(async () => { await k.close(); });
  it('runs as the subscriber (their own records only), emails only them, once per period, and respects the frequency', async () => {
    await k.as('maya@demo.ae'); await k.api.create('lead', { last_name: 'Digest Mine', company_name: 'Mine LLC', source: 'web' }); await k.as('omar@demo.ae'); await k.api.create('lead', { last_name: 'Digest Theirs', company_name: 'Theirs LLC', source: 'web' });
    await k.as('maya@demo.ae'); const rid = await k.api.saveReport({ name: 'Web leads', definition: { object: 'lead', columns: ['last_name', 'company_name'], filters: [{ field: 'source', op: 'eq', value: 'web' }] }, shared: false, on_dashboard: false });
    const sid = await k.api.subscribeReport(rid, 'weekly'); expect((await k.api.reportSubscriptions()).map((s) => s.frequency)).toEqual(['weekly']); await k.as('omar@demo.ae'); expect(await k.api.reportSubscriptions()).toEqual([]); expect(await k.code(k.api.subscribeReport(rid, 'weekly'))).toBe('NOT_FOUND');
    expect(await sendDueDigests(k.db, k.cat, 'https://app.example.com')).toBe('1 queued, 0 failed');
    const mails = (await k.db.owner((q) => q("select to_email, payload from email_event where kind = 'report_digest'"))).rows as { to_email: string; payload: { subject: string; body: string } }[];
    expect(mails.length).toBe(1); expect(mails[0]!.to_email).toBe('maya@demo.ae'); expect(mails[0]!.payload.subject).toBe('Your report: Web leads'); expect(mails[0]!.payload.body).toContain('Digest Mine'); expect(mails[0]!.payload.body).not.toContain('Digest Theirs');
    expect(await sendDueDigests(k.db, k.cat)).toBe('0 queued, 0 failed');   // not due again
    await k.db.owner((q) => q("update report_subscription set last_sent_on = (now() at time zone 'Asia/Dubai')::date - 8")); expect(await sendDueDigests(k.db, k.cat)).toBe('1 queued, 0 failed');
    await k.as('maya@demo.ae'); await k.api.subscribeReport(rid, 'monthly'); await k.db.owner((q) => q("update report_subscription set last_sent_on = (now() at time zone 'Asia/Dubai')::date - 10")); expect(await sendDueDigests(k.db, k.cat)).toBe('0 queued, 0 failed');   // monthly: not yet
    await k.api.unsubscribeReport(sid); expect(await k.api.reportSubscriptions()).toEqual([]);
    await k.api.subscribeReport(rid, 'weekly'); await k.db.owner((q) => q("update user_profile set active = false where email = 'maya@demo.ae'")); expect(await sendDueDigests(k.db, k.cat)).toBe('0 queued, 0 failed');   // a deactivated person gets nothing
    await k.db.owner((q) => q("update user_profile set active = true where email = 'maya@demo.ae'"));
  });
});
