import { expect } from 'vitest';
import type { DataApi } from './types';

/** Calls (a call is also a task-list entry), meetings (no double booking, action items become tasks), team chat (channels, direct chats, unread); run against every data layer. */
export async function collabScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const c = api.collab; const tag = `${Date.now() % 100000}`; await as('admin'); const boss = api.session()!.user.id; await as('staff'); const rep = api.session()!.user.id;
  const person = await api.create('contact', { first_name: 'Call', last_name: `Person${tag}` });
  expect(await code(c.logCall({ contact_id: null, lead_id: null, direction: 'out', duration_s: 5, outcome: 'answered', note: '' }))).toBe('INVALID_INPUT'); expect(await code(c.logCall({ contact_id: person, lead_id: null, direction: 'sideways' as never, duration_s: 5, outcome: 'answered', note: '' }))).toBe('INVALID_INPUT'); expect(await code(c.logCall({ contact_id: person, lead_id: null, direction: 'in', duration_s: -1, outcome: 'busy', note: '' }))).toBe('INVALID_INPUT');
  const call = await c.logCall({ contact_id: person, lead_id: null, direction: 'out', duration_s: 125, outcome: 'answered', note: 'Asked for a quote' }); expect((await c.calls()).find((x) => x.id === call)!.duration_s).toBe(125);
  expect((await api.list('activity')).some((a) => a.kind === 'call' && String(a.subject).includes(`Person${tag}`))).toBe(true); await c.setCallNote(call, 'Quote sent'); expect((await c.calls()).find((x) => x.id === call)!.note).toBe('Quote sent');
  // meetings
  const day = 1 + Number(tag) % 300; const at = (h: number, m = 0) => new Date(Date.UTC(2031, 0, day, h, m)).toISOString(); const base = { location: 'Office', contact_id: person, lead_id: null, agenda: 'Scope', attendees: [boss] };
  const m = await c.saveMeeting(null, { ...base, title: `Kick-off ${tag}`, starts_at: at(9), ends_at: at(10) }); const mine = (await c.meetings()).find((x) => x.id === m)!; expect(mine.attendees.sort()).toEqual([boss, rep].sort());
  expect(await code(c.saveMeeting(null, { ...base, title: 'Clash', starts_at: at(9, 30), ends_at: at(10, 30) }))).toBe('CONFLICT'); await c.saveMeeting(null, { ...base, title: `Right after ${tag}`, starts_at: at(10), ends_at: at(10, 30) });
  expect(await code(c.saveMeeting(null, { ...base, title: 'Backwards', starts_at: at(12), ends_at: at(11) }))).toBe('INVALID_INPUT'); expect(await code(c.saveMeeting(null, { ...base, title: 'Too long', starts_at: at(0), ends_at: at(13) }))).toBe('INVALID_INPUT');
  const act = await c.addAction(m, `Send the proposal ${tag}`, boss); expect(await code(c.addAction(m, 'x', '00000000-0000-0000-0000-00000000dead'))).toBe('INVALID_INPUT');
  await c.setActionDone(act, true); await c.saveNotes(m, 'Agreed on scope'); await c.setMeetingStatus(m, 'done'); const done = (await c.meetings()).find((x) => x.id === m)!; expect(done.actions[0]!.done).toBe(true); expect(done.notes).toBe('Agreed on scope'); expect(done.status).toBe('done');
  expect(await code(c.saveMeeting(m, { ...base, title: 'Edit after done', starts_at: at(14), ends_at: at(15) }))).toBe('NOT_FOUND');
  await as('admin'); expect((await c.meetings()).some((x) => x.id === m)).toBe(true); // an attendee sees it; expect((await api.list('activity')).some((a) => String(a.subject).includes(`proposal ${tag}`))).toBe(true); // the task is the assignee's
  // chat
  await as('staff'); const ch = await c.createChannel(`Sales ${tag}`); expect(await code(c.createChannel(` sales ${tag} `))).toBe('DUPLICATE_NAME'); await c.send(ch, 'Morning all'); expect(await code(c.send(ch, '   '))).toBe('INVALID_INPUT');
  await as('admin'); expect((await c.channels()).find((x) => x.id === ch)!.unread).toBe(1); expect((await c.chatMessages(ch)).map((x) => x.body)).toEqual(['Morning all']); await c.markChatRead(ch); expect((await c.channels()).find((x) => x.id === ch)!.unread).toBe(0);
  const dm = await c.openDm(rep); expect(await c.openDm(rep)).toBe(dm); expect(await code(c.openDm(boss))).toBe('NOT_FOUND'); await c.send(dm, 'Just us');
  await as('staff'); expect((await c.channels()).find((x) => x.id === dm)!.unread).toBe(1); expect((await c.chatMessages(dm)).length).toBe(1);
  expect((await c.channels()).some((x) => x.name === 'general')).toBe(true);
}
