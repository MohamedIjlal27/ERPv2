import { beforeEach, describe, expect, it } from 'vitest';
import { fakeDesk as desk, resetDesk } from './desk';
import { fakeApi, resetDb } from './index';

const NOW = new Date('2026-12-05T08:00:00Z');
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
beforeEach(() => { resetDb(NOW); resetDesk(NOW); });

describe('service desk (demo)', () => {
  it('visibility: queue plus own for agents, everything for a lead, nothing without the right', async () => {
    await as('u-maya'); expect((await desk.tickets()).map((t) => t.number).sort()).toEqual([1, 2, 4]);
    await as('u-omar'); expect((await desk.tickets()).map((t) => t.number).sort()).toEqual([1, 3]);
    await as('u-karim'); expect((await desk.tickets()).length).toBe(4);
    await as('u-sana'); expect(await desk.tickets()).toEqual([]); expect(await code(desk.saveTicket(null, { subject: 'x' }))).toBe('FORBIDDEN');
    await as('u-maya'); expect(await code(desk.saveTicket('tk-3', { status: 'closed' }))).toBe('NOT_FOUND'); expect(await code(desk.comments('tk-3'))).toBe('NOT_FOUND');
  });
  it('create, number, reply-by time, validation', async () => {
    await as('u-maya'); const id = await desk.saveTicket(null, { subject: ' Printer ', priority: 'urgent', account_id: 'ac-1' });
    const t = (await desk.tickets()).find((x) => x.id === id)!; expect([t.number, t.subject, t.status]).toEqual([5, 'Printer', 'open']); expect(new Date(t.due_at).getTime() - new Date(t.created_at).getTime()).toBe(4 * 3_600_000);
    expect(await code(desk.saveTicket(null, { subject: ' ' }))).toBe('INVALID_INPUT'); expect(await code(desk.saveTicket(null, { subject: 'x', priority: 'asap' as never }))).toBe('INVALID_INPUT');
    expect(await code(desk.saveTicket(null, { subject: 'x', account_id: 'nope' }))).toBe('INVALID_INPUT'); expect(await code(desk.saveTicket(null, { subject: 'x', status: 'closed' }))).toBe('INVALID_INPUT');
  });
  it('replies: internal notes are not a first response, the first public reply is; closed takes none', async () => {
    await as('u-maya'); await desk.addComment('tk-1', 'checking', true); expect((await desk.tickets()).find((t) => t.id === 'tk-1')!.first_response_at).toBeNull();
    await desk.addComment('tk-1', 'we are on it', false); expect((await desk.tickets()).find((t) => t.id === 'tk-1')!.first_response_at).not.toBeNull(); expect((await desk.comments('tk-1')).length).toBe(2);
    expect(await code(desk.addComment('tk-1', '  ', false))).toBe('INVALID_INPUT');
    await desk.saveTicket('tk-1', { status: 'closed' }); expect(await code(desk.addComment('tk-1', 'late', false))).toBe('TICKET_CLOSED');
  });
  it('changes: priority moves the due time, resolving stamps, stale version refused', async () => {
    await as('u-maya'); const before = (await desk.tickets()).find((t) => t.id === 'tk-2')!;
    await desk.saveTicket('tk-2', { priority: 'low' }, before.version); const low = (await desk.tickets()).find((t) => t.id === 'tk-2')!; expect(new Date(low.due_at).getTime() - new Date(low.created_at).getTime()).toBe(72 * 3_600_000);
    expect(await code(desk.saveTicket('tk-2', { status: 'pending' }, before.version))).toBe('STALE_VERSION');
    await desk.saveTicket('tk-2', { status: 'resolved' }); expect((await desk.tickets()).find((t) => t.id === 'tk-2')!.resolved_at).not.toBeNull();
    await desk.saveTicket('tk-2', { status: 'open' }); expect((await desk.tickets()).find((t) => t.id === 'tk-2')!.resolved_at).toBeNull();
  });
  it('reply times: admin only, 1 to 720 hours', async () => {
    await as('u-karim'); expect(await code(desk.saveSla({ urgent: 2, high: 8, normal: 24, low: 72 }))).toBe('FORBIDDEN');
    await as('u-noura'); await desk.saveSla({ urgent: 2, high: 8, normal: 24, low: 72 }); expect((await desk.sla()).urgent).toBe(2); expect(await code(desk.saveSla({ urgent: 0, high: 8, normal: 24, low: 72 }))).toBe('INVALID_INPUT');
  });
});
