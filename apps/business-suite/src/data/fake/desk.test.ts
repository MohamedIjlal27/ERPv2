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

import { fakePortal as portal } from './desk';
describe('help portal files (demo)', () => {
  it('a customer adds files with their private link: allowed types only, 10 a day, none once closed; they see their own file names', async () => {
    const m = new Map<string, string>(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    await as('u-noura'); await desk.savePortal(true, 'help-files'); await fakeApi.signOut();
    const r = await portal.create('help-files', { name: 'File Customer', email: 'file.customer@example.test', subject: 'Receipt', message: 'See attached.' }); const pdf = new TextEncoder().encode('%PDF-1.4').buffer as ArrayBuffer;
    expect(await code(portal.attach('help-files', r.number, '0'.repeat(32), { name: 'a.pdf', type: 'application/pdf', data: pdf }))).toBe('NOT_FOUND'); expect(await code(portal.attach('help-files', r.number, r.token, { name: 'a.exe', type: 'application/x-msdownload', data: pdf }))).toBe('FILE_TYPE_NOT_ALLOWED');
    await portal.attach('help-files', r.number, r.token, { name: 'receipt.pdf', type: 'application/pdf', data: pdf }); expect((await portal.status('help-files', r.number, r.token)).files?.map((f) => f.name)).toEqual(['receipt.pdf']);
    for (let i = 0; i < 9; i++) await portal.attach('help-files', r.number, r.token, { name: `n${i}.pdf`, type: 'application/pdf', data: pdf }); expect(await code(portal.attach('help-files', r.number, r.token, { name: 'one-too-many.pdf', type: 'application/pdf', data: pdf }))).toBe('RATE_LIMITED');
    await as('u-karim'); const t = (await desk.tickets()).find((x) => x.number === r.number)!; await desk.saveTicket(t.id, { status: 'closed' }); await fakeApi.signOut(); expect(await code(portal.attach('help-files', r.number, r.token, { name: 'late.pdf', type: 'application/pdf', data: pdf }))).toBe('TICKET_CLOSED');
  });
});

describe('help portal (demo)', () => {
  it('open and close by an admin; a customer opens, follows and replies with the private link; limits and staff view', async () => {
    await as('u-karim'); expect(await code(desk.savePortal(true, 'help-gulf'))).toBe('FORBIDDEN'); await as('u-noura'); expect(await code(desk.savePortal(true, ''))).toBe('INVALID_INPUT'); expect(await code(desk.savePortal(true, 'A B'))).toBe('INVALID_INPUT'); await desk.savePortal(true, 'help-gulf');
    await fakeApi.signOut(); const v = { name: 'Portal Customer', email: 'Portal.Customer@Example.Test', subject: 'Cannot print', message: 'The printer jams.' };
    expect(await code(portal.create('nope', v))).toBe('PORTAL_CLOSED'); expect(await code(portal.create('help-gulf', { ...v, name: '' }))).toBe('INVALID_INPUT'); expect(await code(portal.create('help-gulf', { ...v, email: 'x' }))).toBe('INVALID_INPUT');
    const r = await portal.create('help-gulf', v); expect(r.token).toMatch(/^[0-9a-f]{32}$/); expect((await portal.status('help-gulf', r.number, r.token)).status).toBe('open'); expect(await code(portal.status('help-gulf', r.number, '0'.repeat(32)))).toBe('NOT_FOUND'); expect(await code(portal.status('help-gulf', r.number, 'short'))).toBe('NOT_FOUND');
    await portal.reply('help-gulf', r.number, r.token, 'It is the left tray.'); expect((await portal.status('help-gulf', r.number, r.token)).replies.length).toBe(1); expect(await code(portal.reply('help-gulf', r.number, '1'.repeat(32), 'x'))).toBe('NOT_FOUND'); expect(await code(portal.reply('help-gulf', r.number, r.token, ' '))).toBe('INVALID_INPUT');
    for (let i = 0; i < 4; i++) await portal.create('help-gulf', { ...v, subject: `again ${i}` }); expect(await code(portal.create('help-gulf', v))).toBe('RATE_LIMITED');
    await as('u-karim'); const t = (await desk.tickets()).find((x) => x.number === r.number)!; expect([t.requester_name, t.requester_email]).toEqual(['Portal Customer', 'portal.customer@example.test']); expect((await desk.comments(t.id)).some((c) => c.from_customer)).toBe(true);
    await desk.saveTicket(t.id, { status: 'closed' }); await fakeApi.signOut(); expect(await code(portal.reply('help-gulf', r.number, r.token, 'thanks'))).toBe('TICKET_CLOSED'); await as('u-noura'); await desk.savePortal(false, 'help-gulf'); await fakeApi.signOut(); expect(await code(portal.create('help-gulf', v))).toBe('PORTAL_CLOSED');
  });
});
