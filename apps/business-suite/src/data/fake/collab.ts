import { overlaps } from '@/core/collab';
import { ApiError } from '../types';
import type { CallRow, ChatChannel, ChatMessage, CollabApi, Meeting } from '../growthTypes';
import { growthHost } from './index';

// Same rules as the database functions (call_log_*, meeting_*, chat_*). Demo only.
export interface CollabDb { calls: CallRow[]; meetings: Meeting[]; channels: (Omit<ChatChannel, 'unread'> & { reads: Record<string, string> })[]; chat: ChatMessage[] }
const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
export const emptyCollab = (): CollabDb => ({ calls: [], meetings: [], channels: [{ id: 'cc-1', name: 'general', kind: 'channel', last_at: ago(90), member_ids: [], reads: {} }], chat: [{ id: 'cm-1', channel_id: 'cc-1', sender_id: 'u-noura', body: 'Welcome to the team chat.', created_at: ago(90) }] });
const need = (a: 'read' | 'create') => { const h = growthHost(); if (!h.can('collab', a)) throw new ApiError('FORBIDDEN'); return h; };
type H = ReturnType<typeof growthHost>;
const myMeeting = (h: H, m: Meeting) => h.isAdmin() || m.created_by === h.userId() || m.attendees.includes(h.userId());
const meeting = (h: H, id: string) => { const m = h.gr.collab.meetings.find((x) => x.id === id); if (!m || !myMeeting(h, m)) throw new ApiError('NOT_FOUND'); return m; };
const chanOk = (h: H, c: CollabDb['channels'][number]) => c.kind === 'channel' || c.member_ids.includes(h.userId());
const chan = (h: H, id: string) => { const c = h.gr.collab.channels.find((x) => x.id === id); if (!c || !chanOk(h, c)) throw new ApiError('NOT_FOUND'); return c; };
const touch = (c: CollabDb['channels'][number], uid: string, at: string) => { if (!c.member_ids.includes(uid)) c.member_ids.push(uid); c.reads[uid] = at; };

export const fakeCollab: CollabApi = {
  async me() { const h = growthHost(); return { read: h.can('collab', 'read'), create: h.can('collab', 'create') }; },
  async calls() { const h = need('read'); return structuredClone(h.gr.collab.calls.filter((c) => (c.contact_id && h.canSee('contact', c.contact_id)) || (c.lead_id && h.canSee('lead', c.lead_id)))).sort((a, b) => b.called_at.localeCompare(a.called_at)); },
  async logCall(c) {
    const h = need('create'); const type = c.contact_id ? 'contact' : c.lead_id ? 'lead' : null; if (!type || (c.contact_id && c.lead_id)) throw new ApiError('INVALID_INPUT', 'person');
    const rid = (c.contact_id ?? c.lead_id)!; const rec = (type === 'contact' ? h.contacts() : h.leads()).find((x) => x.id === rid); if (!rec || !h.canSee(type, rid)) throw new ApiError('NOT_FOUND');
    if (!['in', 'out'].includes(c.direction) || !['answered', 'no_answer', 'voicemail', 'busy', 'wrong_number'].includes(c.outcome) || !Number.isInteger(c.duration_s) || c.duration_s < 0 || c.duration_s > 86400 || c.note.length > 1000) throw new ApiError('INVALID_INPUT', 'values');
    const id = h.id('cl'); h.gr.collab.calls.push({ id, contact_id: c.contact_id, lead_id: c.lead_id, direction: c.direction, duration_s: c.duration_s, outcome: c.outcome, note: c.note, called_at: h.now(), created_by: h.userId() });
    const who = `${rec.first_name} ${rec.last_name}`.trim() || 'unnamed'; const aid = h.addActivity({ kind: 'call', subject: `Call with ${who} (${c.outcome.replace('_', ' ')})`.slice(0, 200), done_at: h.now(), related_type: type, related_id: rid, description: c.note }, h.userId()); void aid;
    h.done(); return id;
  },
  async setCallNote(id, note) { const h = need('create'); const c = h.gr.collab.calls.find((x) => x.id === id && (x.created_by === h.userId() || h.isAdmin())); if (!c) throw new ApiError('NOT_FOUND'); if (note.length > 1000) throw new ApiError('INVALID_INPUT', 'note'); c.note = note; h.done(); },
  async meetings() { const h = need('read'); return structuredClone(h.gr.collab.meetings.filter((m) => myMeeting(h, m))).sort((a, b) => a.starts_at.localeCompare(b.starts_at)); },
  async saveMeeting(id, m) {
    const h = need('create'); const s = Date.parse(m.starts_at); const e = Date.parse(m.ends_at); const title = m.title.trim();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || e > s + 12 * 3600000 || !title || title.length > 120 || m.location.length > 200 || m.agenda.length > 2000 || (m.contact_id && m.lead_id)) throw new ApiError('INVALID_INPUT', 'values');
    const att = [...new Set([...m.attendees, h.userId()])]; if (att.some((u) => !h.userExists(u))) throw new ApiError('NOT_FOUND');
    if (m.contact_id && !h.canSee('contact', m.contact_id)) throw new ApiError('NOT_FOUND'); if (m.lead_id && !h.canSee('lead', m.lead_id)) throw new ApiError('NOT_FOUND');
    const cur = id ? h.gr.collab.meetings.find((x) => x.id === id && (x.created_by === h.userId() || h.isAdmin()) && x.status === 'scheduled') : null; if (id && !cur) throw new ApiError('NOT_FOUND');
    const next = { starts_at: new Date(s).toISOString(), ends_at: new Date(e).toISOString() };
    if (h.gr.collab.meetings.some((x) => x.id !== id && x.status === 'scheduled' && x.attendees.some((u) => att.includes(u)) && overlaps(x, next))) throw new ApiError('CONFLICT');
    const row = { title, ...next, location: m.location, contact_id: m.contact_id, lead_id: m.lead_id, agenda: m.agenda, attendees: att };
    if (cur) { Object.assign(cur, row); h.done(); return cur.id; }
    const nid = h.id('mt'); h.gr.collab.meetings.push({ id: nid, ...row, notes: '', status: 'scheduled', created_by: h.userId(), actions: [] }); h.done(); return nid;
  },
  async setMeetingStatus(id, status) { const h = need('create'); const m = meeting(h, id); if (!['scheduled', 'done', 'cancelled'].includes(status)) throw new ApiError('INVALID_INPUT', 'values'); m.status = status; h.done(); },
  async saveNotes(id, notes) { const h = need('create'); const m = meeting(h, id); if (notes.length > 4000) throw new ApiError('INVALID_INPUT', 'notes'); m.notes = notes; h.done(); },
  async addAction(mid, text, assignee) {
    const h = need('create'); const m = meeting(h, mid); const t = text.trim(); if (!t || t.length > 300) throw new ApiError('INVALID_INPUT', 'text'); if (assignee && !m.attendees.includes(assignee)) throw new ApiError('INVALID_INPUT', 'assignee');
    const a = { id: h.id('ma'), text: t, assignee_id: assignee, done: false }; m.actions.push(a);
    if (assignee && (m.contact_id || m.lead_id)) h.addActivity({ kind: 'task', subject: t.slice(0, 200), due_date: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10), related_type: m.contact_id ? 'contact' : 'lead', related_id: (m.contact_id ?? m.lead_id)!, description: `From meeting: ${m.title}` }, assignee);
    h.done(); return a.id;
  },
  async setActionDone(aid, done) { const h = need('create'); const m = h.gr.collab.meetings.find((x) => x.actions.some((a) => a.id === aid)); if (!m) throw new ApiError('NOT_FOUND'); meeting(h, m.id); m.actions.find((a) => a.id === aid)!.done = done; h.done(); },
  async channels() { const h = need('read'); const me = h.userId(); return h.gr.collab.channels.filter((c) => chanOk(h, c)).map((c) => ({ id: c.id, name: c.name, kind: c.kind, last_at: c.last_at, member_ids: [...c.member_ids], unread: h.gr.collab.chat.filter((x) => x.channel_id === c.id && x.sender_id !== me && x.created_at > (c.reads[me] ?? '')).length })); },
  async createChannel(name) {
    const h = need('create'); const n = name.trim(); if (!n || n.length > 40) throw new ApiError('INVALID_INPUT', 'name'); if (h.gr.collab.channels.some((c) => c.kind === 'channel' && c.name.toLowerCase() === n.toLowerCase())) throw new ApiError('DUPLICATE_NAME');
    const c = { id: h.id('cc'), name: n, kind: 'channel' as const, last_at: h.now(), member_ids: [h.userId()], reads: { [h.userId()]: h.now() } }; h.gr.collab.channels.push(c); h.done(); return c.id;
  },
  async openDm(uid) {
    const h = need('create'); const me = h.userId(); if (uid === me || !h.userExists(uid)) throw new ApiError('NOT_FOUND');
    const f = h.gr.collab.channels.find((c) => c.kind === 'dm' && c.member_ids.includes(me) && c.member_ids.includes(uid)); if (f) return f.id;
    const c = { id: h.id('cc'), name: '', kind: 'dm' as const, last_at: h.now(), member_ids: [me, uid], reads: { [me]: h.now(), [uid]: h.now() } }; h.gr.collab.channels.push(c); h.done(); return c.id;
  },
  async chatMessages(cid) { const h = need('read'); chan(h, cid); return structuredClone(h.gr.collab.chat.filter((x) => x.channel_id === cid)); },
  async send(cid, body) {
    const h = need('create'); const c = chan(h, cid); const b = body.trim(); if (!b || b.length > 2000) throw new ApiError('INVALID_INPUT', 'body');
    const m = { id: h.id('cm'), channel_id: cid, sender_id: h.userId(), body: b, created_at: h.now() }; h.gr.collab.chat.push(m); c.last_at = m.created_at; touch(c, h.userId(), m.created_at); h.done(); return m.id;
  },
  async markChatRead(cid) { const h = need('read'); touch(chan(h, cid), h.userId(), h.now()); h.done(); },
};
