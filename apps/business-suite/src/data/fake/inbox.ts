import { matchFlow, sameHandle } from '@/core/inbox';
import { ApiError } from '../types';
import type { BotFlow, InboxApi, MsgMessage, MsgTemplate, MsgThread } from '../growthTypes';
import { growthHost } from './index';
import { stopOnReply } from './outreach';

// Same rules as the database functions (inbox_*). Demo only; the channel is a stand-in, no message leaves the browser.
export interface InboxDb { templates: MsgTemplate[]; flows: BotFlow[]; threads: MsgThread[]; messages: MsgMessage[] }
const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString();
export const emptyInbox = (): InboxDb => ({
  templates: [{ id: 'mt-1', name: 'Thanks for getting in touch', channel: 'whatsapp', body: 'Hi {{first_name}}, thanks for your message. We will get back to you shortly.', active: true }, { id: 'mt-2', name: 'Quote follow-up', channel: 'email', body: 'Hi {{first_name}}, did you get a chance to look at our quote for {{company}}?', active: true }],
  flows: [{ id: 'bf-1', name: 'Opening hours', keywords: ['hours', 'open', 'opening'], reply: 'We are open Sunday to Thursday, 9am to 6pm. Leave your name and number and we will call you.', capture_lead: true, active: true }],
  threads: [{ id: 'th-1', channel: 'whatsapp', handle: '+971 50 000 0101', display_name: 'Sara Al Mansoori', contact_id: null, lead_id: 'ld-1', status: 'open', assignee_id: null, unread: 1, last_at: ago(12), last_text: 'Can you send the brochure?' }, { id: 'th-2', channel: 'email', handle: 'info@bluewave.example', display_name: 'Blue Wave Marine', contact_id: null, lead_id: null, status: 'open', assignee_id: null, unread: 0, last_at: ago(180), last_text: 'Thanks, we will confirm tomorrow.' }],
  messages: [{ id: 'mm-1', thread_id: 'th-1', direction: 'in', body: 'Hello, I saw your offer.', created_at: ago(40) }, { id: 'mm-2', thread_id: 'th-1', direction: 'out', body: 'Hi Sara, happy to help. What are you looking for?', created_at: ago(30) }, { id: 'mm-3', thread_id: 'th-1', direction: 'in', body: 'Can you send the brochure?', created_at: ago(12) },
    { id: 'mm-4', thread_id: 'th-2', direction: 'in', body: 'Please confirm the delivery date.', created_at: ago(200) }, { id: 'mm-5', thread_id: 'th-2', direction: 'out', body: 'Thanks, we will confirm tomorrow.', created_at: ago(180) }],
});
const need = (a: 'read' | 'create' | 'edit') => { const h = growthHost(); if (!h.can('inbox', a)) throw new ApiError('FORBIDDEN'); return h; };
const nm = (s: string) => s.trim();
const thread = (h: ReturnType<typeof growthHost>, id: string) => { const t = h.gr.inbox.threads.find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); return t; };
const addMsg = (h: ReturnType<typeof growthHost>, t: MsgThread, direction: MsgMessage['direction'], body: string) => { h.gr.inbox.messages.push({ id: h.id('mm'), thread_id: t.id, direction, body, created_at: h.now() }); t.last_at = h.now(); t.last_text = body.slice(0, 200); };

export const fakeInbox: InboxApi = {
  async me() { const h = growthHost(); return { read: h.can('inbox', 'read'), create: h.can('inbox', 'create'), edit: h.can('inbox', 'edit') }; },
  async templates() { return structuredClone(need('read').gr.inbox.templates); },
  async saveTemplate(id, t) {
    const h = need('edit'); const name = nm(t.name); const body = nm(t.body);
    if (!name || name.length > 80 || !body || body.length > 2000 || !['whatsapp', 'sms', 'email'].includes(t.channel)) throw new ApiError('INVALID_INPUT', 'values');
    if (h.gr.inbox.templates.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('DUPLICATE_NAME');
    const row = { ...t, name, body }; if (id) { const x = h.gr.inbox.templates.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, row); h.done(); return id; }
    const nid = h.id('mt'); h.gr.inbox.templates.push({ id: nid, ...row }); h.done(); return nid;
  },
  async deleteTemplate(id) { const h = need('edit'); if (!h.gr.inbox.templates.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); h.gr.inbox.templates = h.gr.inbox.templates.filter((x) => x.id !== id); h.done(); },
  async flows() { return structuredClone(need('read').gr.inbox.flows); },
  async saveFlow(id, f) {
    const h = need('edit'); const name = nm(f.name); const reply = nm(f.reply); const keywords = f.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
    if (!name || name.length > 80 || !reply || reply.length > 1000 || keywords.length > 20) throw new ApiError('INVALID_INPUT', 'values');
    if (h.gr.inbox.flows.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('DUPLICATE_NAME');
    const row = { ...f, name, reply, keywords }; if (id) { const x = h.gr.inbox.flows.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, row); h.done(); return id; }
    const nid = h.id('bf'); h.gr.inbox.flows.push({ id: nid, ...row }); h.done(); return nid;
  },
  async deleteFlow(id) { const h = need('edit'); if (!h.gr.inbox.flows.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); h.gr.inbox.flows = h.gr.inbox.flows.filter((x) => x.id !== id); h.done(); },
  async threads() { return structuredClone(need('read').gr.inbox.threads).sort((a, b) => b.last_at.localeCompare(a.last_at)); },
  async messages(tid) { const h = need('read'); thread(h, tid); return structuredClone(h.gr.inbox.messages.filter((m) => m.thread_id === tid)); },
  async markRead(tid) { const h = need('read'); thread(h, tid).unread = 0; h.done(); },
  async receive(channel, handle, name, body) {
    const h = need('create'); const hd = handle.trim(); const b = body.trim();
    if (!['whatsapp', 'sms', 'email'].includes(channel) || !hd || hd.length > 120 || !b || b.length > 2000) throw new ApiError('INVALID_INPUT', 'values');
    let t = h.gr.inbox.threads.find((x) => x.channel === channel && sameHandle(channel, x.handle, hd));
    if (!t) {
      const person = h.findPerson(channel, hd); t = { id: h.id('th'), channel, handle: hd, display_name: name.trim().slice(0, 120), contact_id: person.contact, lead_id: person.contact ? null : person.lead, status: 'open', assignee_id: null, unread: 0, last_at: h.now(), last_text: '' }; h.gr.inbox.threads.push(t);
    }
    addMsg(h, t, 'in', b); stopOnReply(h.gr, t); t.unread += 1; t.status = 'open'; if (!t.display_name) t.display_name = name.trim().slice(0, 120);
    const f = matchFlow(h.gr.inbox.flows, b);
    if (f) { addMsg(h, t, 'bot', f.reply); if (f.capture_lead && !t.contact_id && !t.lead_id) t.lead_id = h.addLead({ last_name: (name.trim() || hd).slice(0, 120), phone: channel === 'email' ? '' : hd, email: channel === 'email' ? hd : '', source: 'chat', description: b.slice(0, 500) }); }
    h.done(); return t.id;
  },
  async reply(tid, body) {
    const h = need('create'); const t = thread(h, tid); const b = body.trim(); if (!b || b.length > 2000) throw new ApiError('INVALID_INPUT', 'values');
    addMsg(h, t, 'out', b); t.unread = 0; t.status = 'open'; t.assignee_id ??= h.userId(); h.done(); return h.gr.inbox.messages[h.gr.inbox.messages.length - 1]!.id;
  },
  async assign(tid, uid) { const h = need('create'); const t = thread(h, tid); if (uid && !h.userExists(uid)) throw new ApiError('NOT_FOUND'); t.assignee_id = uid; h.done(); },
  async setStatus(tid, status) { const h = need('create'); const t = thread(h, tid); if (status !== 'open' && status !== 'closed') throw new ApiError('INVALID_INPUT', 'values'); t.status = status; h.done(); },
  async link(tid, cid) { const h = need('create'); const t = thread(h, tid); if (cid && !h.canSee('contact', cid)) throw new ApiError('NOT_FOUND'); t.contact_id = cid; h.done(); },
};
