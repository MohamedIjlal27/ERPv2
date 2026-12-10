import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port)('Supabase adapter (service desk) against the real database', () => {
  let k: Kit; const ids: Record<string, string> = {};
  beforeAll(async () => { k = makeKit(port); });

  it('an agent opens tickets, a lead sees all, a person without the right sees none, another company sees nothing', async () => {
    await k.as('maya@demo.ae'); expect((await k.desk.me()).canCreate).toBe(true);
    ids.q = await k.desk.saveTicket(null, { subject: 'Cannot print', priority: 'high' });
    ids.mine = await k.desk.saveTicket(null, { subject: 'Reset password', owner_id: k.ctx.session!.user.id });
    expect((await k.desk.tickets()).length).toBeGreaterThanOrEqual(2);
    await k.as('karim@demo.ae'); expect((await k.desk.tickets()).map((t) => t.id)).toEqual(expect.arrayContaining([ids.q, ids.mine]));
    await k.as('sana@demo.ae'); expect(await k.desk.tickets()).toEqual([]); expect(await k.code(k.desk.saveTicket(null, { subject: 'x' }))).toBe('FORBIDDEN');
    await k.as('bea@other.ae'); expect(await k.desk.tickets()).toEqual([]);
  });

  it('replies, first response, closing, stale versions', async () => {
    await k.as('maya@demo.ae'); await k.desk.addComment(ids.mine!, 'checking', true);
    expect((await k.desk.tickets()).find((t) => t.id === ids.mine)!.first_response_at).toBeNull();
    await k.desk.addComment(ids.mine!, 'try again now', false);
    const t = (await k.desk.tickets()).find((x) => x.id === ids.mine)!; expect(t.first_response_at).not.toBeNull(); expect((await k.desk.comments(ids.mine!)).map((c) => c.internal)).toEqual([true, false]);
    expect(await k.code(k.desk.saveTicket(ids.mine!, { status: 'pending' }, t.version + 5))).toBe('STALE_VERSION');
    await k.desk.saveTicket(ids.mine!, { status: 'closed' }, t.version); expect(await k.code(k.desk.addComment(ids.mine!, 'late', false))).toBe('TICKET_CLOSED');
  });

  it('reply times are for administrators only', async () => {
    await k.as('karim@demo.ae'); expect(await k.code(k.desk.saveSla({ urgent: 2, high: 8, normal: 24, low: 72 }))).toBe('FORBIDDEN');
    await k.as('noura@demo.ae'); await k.desk.saveSla({ urgent: 3, high: 8, normal: 24, low: 72 }); expect((await k.desk.sla()).urgent).toBe(3); await k.desk.saveSla({ urgent: 4, high: 8, normal: 24, low: 72 });
  });
});
