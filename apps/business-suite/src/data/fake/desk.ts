import { DEFAULT_SLA, dueAt } from '@/core/desk';
import { ApiError } from '../types';
import { TICKET_PRIORITIES, TICKET_STATUSES, type KbArticle, type KbInput, type DeskApi, type PortalApi, type SlaHours, type Ticket, type TicketComment, type TicketPatch } from '../deskTypes';
import { fakeApi, fileGuards, hrHost, notifyChange, publicFiles } from './index';

const KEY = 'bs:fake:desk:v1';
interface Db { v: 1; kb?: KbArticle[]; portal?: { enabled: boolean; slug: string | null }; tokens?: Record<string, string>; next: number; sla: SlaHours; tickets: Ticket[]; comments: (TicketComment & { company_ticket: string })[] }

function seedDb(now = new Date()): Db {
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const T = (n: number, subject: string, priority: Ticket['priority'], hoursAgo: number, over: Partial<Ticket> = {}): Ticket => ({ id: `tk-${n}`, number: n, subject, description: '', status: 'open', priority, category: 'General', account_id: null, contact_id: null, owner_id: null,
    due_at: dueAt(at(-hoursAgo), priority), first_response_at: null, resolved_at: null, version: 1, created_at: at(-hoursAgo), updated_at: at(-hoursAgo), ...over });
  return { v: 1, next: 5, sla: { ...DEFAULT_SLA }, comments: [
    { id: 'tc-1', ticket_id: 'tk-2', company_ticket: 'tk-2', author_id: 'u-maya', body: 'Sent a reset link, please check.', internal: false, created_at: at(-20) },
    { id: 'tc-2', ticket_id: 'tk-2', company_ticket: 'tk-2', author_id: 'u-maya', body: 'Customer is on the old app version.', internal: true, created_at: at(-19) }],
  tickets: [
    T(1, 'POS terminal will not print receipts', 'urgent', 3, { account_id: 'ac-1', contact_id: 'ct-1', category: 'Hardware' }),
    T(2, 'Staff cannot log in to the portal', 'normal', 20, { owner_id: 'u-maya', account_id: 'ac-2', first_response_at: at(-20), category: 'Access' }),
    T(3, 'Invoice shows the wrong TRN', 'high', 30, { owner_id: 'u-omar', category: 'Billing' }),
    T(4, 'Request: export orders to CSV', 'low', 100, { status: 'resolved', owner_id: 'u-maya', first_response_at: at(-90), resolved_at: at(-50), category: 'Request' })] };
}
let db: Db = load();
function load(): Db { try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* start fresh */ } return seedDb(); }
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
export function resetDesk(now = new Date()) { db = seedDb(now); save(); }
const clone = <T,>(x: T): T => structuredClone(x);
let n = 0; const nid = (p: string) => `${p}-${Date.now().toString(36)}${(++n).toString(36)}`;

function who() { const h = hrHost(); return { h, id: h.userId, all: h.isAdmin || h.can('ticket', 'view_all') }; }
const need = (ok: boolean) => { if (!ok) throw new ApiError('FORBIDDEN'); };
const visible = (t: Ticket) => { const w = who(); return w.h.can('ticket', 'read') && (w.all || !t.owner_id || t.owner_id === w.id); };
fileGuards.ticket = (id, write) => { const t = db.tickets.find((x) => x.id === id); return !!t && visible(t) && (!write || who().h.can('ticket', 'edit')); };
const find = (id: string) => { const t = db.tickets.find((x) => x.id === id); if (!t || !visible(t)) throw new ApiError('NOT_FOUND'); return t; };

const kbOk = (a: 'read' | 'create' | 'edit') => hrHost().can('kb', a);
export const fakeDesk: DeskApi = {
  async kbRights() { return { canRead: kbOk('read'), canCreate: kbOk('create'), canEdit: kbOk('edit') }; },
  async articles() { need(kbOk('read')); const ed = kbOk('edit'); return clone((db.kb ?? []).filter((a) => a.status === 'published' || ed)); },
  async saveArticle(id, input: KbInput, version) {
    need(kbOk(id ? 'edit' : 'create')); if ((input.status ?? 'draft') === 'published') need(kbOk('edit')); db.kb ??= []; let a = id ? db.kb.find((x) => x.id === id) : undefined; if (id && !a) throw new ApiError('NOT_FOUND'); if (a && version !== undefined && version !== a.version) throw new ApiError('STALE_VERSION');
    const m = { ...(a ?? { id: '', title_en: '', title_ar: '', body_en: '', body_ar: '', category: '', audience: 'staff' as const, status: 'draft' as const, version: 0, updated_at: '' }), ...input };
    if (!m.title_en.trim() || m.title_en.length > 200 || m.title_ar.length > 200 || !m.body_en.trim() || m.body_en.length > 20000 || m.body_ar.length > 20000 || m.category.length > 60 || !['staff', 'public'].includes(m.audience) || !['draft', 'published'].includes(m.status)) throw new ApiError('INVALID_INPUT', 'values');
    if (!a) { a = { ...m, id: nid('kb') }; db.kb.push(a); } else Object.assign(a, m); a.version = (a.version || 0) + 1; a.updated_at = new Date().toISOString(); save(); return a.id;
  },
  async deleteArticle(id) { need(kbOk('edit')); const n = (db.kb ?? []).length; db.kb = (db.kb ?? []).filter((x) => x.id !== id); if (db.kb.length === n) throw new ApiError('NOT_FOUND'); save(); },
  async me() { const h = hrHost(); return { canRead: h.can('ticket', 'read'), canCreate: h.can('ticket', 'create'), canEdit: h.can('ticket', 'edit'), isAdmin: h.isAdmin }; },
  async tickets() { return clone(db.tickets.filter(visible).sort((a, b) => b.number - a.number)); },
  async comments(id) { find(id); return clone(db.comments.filter((c) => c.ticket_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at)).map(({ company_ticket: _x, ...c }) => c)); },
  async saveTicket(id, patch: TicketPatch, version) {
    const w = who(); need(w.h.can('ticket', id ? 'edit' : 'create'));
    const allowed = ['subject', 'description', 'status', 'priority', 'category', 'account_id', 'contact_id', 'owner_id'];
    for (const k of Object.keys(patch)) if (!allowed.includes(k)) throw new ApiError('INVALID_INPUT', k);
    if (patch.subject !== undefined && (patch.subject.trim().length < 1 || patch.subject.length > 200)) throw new ApiError('INVALID_INPUT', 'subject');
    if (patch.priority !== undefined && !TICKET_PRIORITIES.includes(patch.priority)) throw new ApiError('INVALID_INPUT', 'priority');
    if (patch.status !== undefined && !TICKET_STATUSES.includes(patch.status)) throw new ApiError('INVALID_INPUT', 'status');
    if ((patch.description ?? '').length > 5000 || (patch.category ?? '').length > 60) throw new ApiError('INVALID_INPUT', 'values');
    if (patch.account_id && !(await fakeApi.list('account')).some((a) => a.id === patch.account_id)) throw new ApiError('INVALID_INPUT', 'account_id');
    if (patch.contact_id && !(await fakeApi.list('contact')).some((c) => c.id === patch.contact_id)) throw new ApiError('INVALID_INPUT', 'contact_id');
    if (patch.owner_id && !w.h.users.some((u) => u.id === patch.owner_id)) throw new ApiError('INVALID_INPUT', 'owner_id');
    const now = new Date();
    if (!id) {
      if (patch.status !== undefined) throw new ApiError('INVALID_INPUT', 'status');
      if (!patch.subject?.trim()) throw new ApiError('INVALID_INPUT', 'subject');
      const priority = patch.priority ?? 'normal';
      const t: Ticket = { id: nid('tk'), number: db.next++, subject: patch.subject.trim(), description: patch.description ?? '', status: 'open', priority, category: patch.category ?? '', account_id: patch.account_id ?? null, contact_id: patch.contact_id ?? null, owner_id: patch.owner_id ?? null,
        due_at: dueAt(now, priority, db.sla), first_response_at: null, resolved_at: null, version: 1, created_at: now.toISOString(), updated_at: now.toISOString() };
      db.tickets.push(t); w.h.audit('create', 'ticket', t.id); save(); return t.id;
    }
    const t = find(id); if (version !== undefined && t.version !== version) throw new ApiError('STALE_VERSION');
    const priority = patch.priority ?? t.priority; const status = patch.status ?? t.status;
    Object.assign(t, { ...patch, subject: patch.subject?.trim() ?? t.subject, due_at: priority !== t.priority ? dueAt(t.created_at, priority, db.sla) : t.due_at,
      resolved_at: status === 'resolved' || status === 'closed' ? t.resolved_at ?? now.toISOString() : null, version: t.version + 1, updated_at: now.toISOString() });
    w.h.audit('update', 'ticket', t.id); save(); return t.id;
  },
  async addComment(id, body, internal) {
    const w = who(); need(w.h.can('ticket', 'edit')); const t = find(id); if (t.status === 'closed') throw new ApiError('TICKET_CLOSED');
    if (!body.trim() || body.length > 5000) throw new ApiError('INVALID_INPUT', 'body');
    const c = { id: nid('tc'), ticket_id: id, company_ticket: id, author_id: w.id, body: body.trim(), internal, created_at: new Date().toISOString() }; db.comments.push(c);
    if (!internal && !t.first_response_at) t.first_response_at = c.created_at; t.updated_at = c.created_at; save(); return c.id;
  },
  async sla() { need(who().h.can('ticket', 'read')); return { ...db.sla }; },
  async portal() { need(who().h.can('ticket', 'read')); return { ...(db.portal ?? { enabled: false, slug: null }) }; },
  async savePortal(enabled, slug) {
    need(who().h.isAdmin); const s = slug.trim().toLowerCase() || null; if (enabled && !s) throw new ApiError('INVALID_INPUT', 'slug'); if (s && !/^[a-z0-9-]{3,40}$/.test(s)) throw new ApiError('INVALID_INPUT', 'slug'); db.portal = { enabled, slug: s }; save();
  },
  async saveSla(hours) {
    need(who().h.isAdmin); for (const p of TICKET_PRIORITIES) if (!Number.isInteger(hours[p]) || hours[p] < 1 || hours[p] > 720) throw new ApiError('INVALID_INPUT', p);
    db.sla = { ...hours }; save();
  },
};

// ---------------------------------------------------------------- the public help portal (demo): same rules and limits as the database functions
const portalOpen = (slug: string) => { if (!db.portal?.enabled || db.portal.slug !== slug.toLowerCase()) throw new ApiError('PORTAL_CLOSED'); };
const tokenOk = (token: string) => /^[0-9a-f]{32}$/.test(token);
const byToken = (number: number, token: string) => { if (!tokenOk(token)) throw new ApiError('NOT_FOUND'); const t = db.tickets.find((x) => x.number === number && db.tokens?.[x.id] === token); if (!t) throw new ApiError('NOT_FOUND'); return t; };
export const fakePortal: PortalApi = {
  async articles(slug) { portalOpen(slug); return clone((db.kb ?? []).filter((a) => a.status === 'published' && a.audience === 'public').map(({ id, title_en, title_ar, body_en, body_ar, category }) => ({ id, title_en, title_ar, body_en, body_ar, category }))); },
  async create(slug, v) {
    portalOpen(slug); const name = v.name.trim(), email = v.email.trim().toLowerCase(), subject = v.subject.trim(), message = v.message.trim();
    if (!name || name.length > 120) throw new ApiError('INVALID_INPUT', 'name'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new ApiError('INVALID_INPUT', 'email'); if (!subject || subject.length > 200) throw new ApiError('INVALID_INPUT', 'subject'); if (!message || message.length > 5000) throw new ApiError('INVALID_INPUT', 'message');
    const day = Date.now() - 86_400_000; if (db.tickets.filter((t) => t.requester_email === email && db.tokens?.[t.id] && Date.parse(t.created_at) > day).length >= 5) throw new ApiError('RATE_LIMITED'); if (db.tickets.filter((t) => db.tokens?.[t.id] && Date.parse(t.created_at) > Date.now() - 3_600_000).length >= 200) throw new ApiError('RATE_LIMITED');
    const now = new Date(); const t: Ticket = { id: `tk-${Date.now().toString(36)}${db.next}`, number: db.next++, subject, description: message, status: 'open', priority: 'normal', category: 'Portal', account_id: null, contact_id: null, owner_id: null, due_at: dueAt(now, 'normal', db.sla), first_response_at: null, resolved_at: null, version: 1, created_at: now.toISOString(), updated_at: now.toISOString(), requester_name: name, requester_email: email };
    const token = (Date.now().toString(16) + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2) + '0'.repeat(32)).replace(/[^0-9a-f]/g, '').slice(0, 32); db.tickets.push(t); (db.tokens ??= {})[t.id] = token; save(); return { number: t.number, token };
  },
  async status(slug, number, token) { portalOpen(slug); const t = byToken(number, token); return clone({ number: t.number, subject: t.subject, status: t.status, created_at: t.created_at, message: t.description, files: publicFiles.list(t.id), replies: db.comments.filter((c) => c.ticket_id === t.id && !c.internal).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => ({ from_customer: !!c.from_customer, body: c.body, created_at: c.created_at })) }); },
  async attach(slug, number, token, f) { portalOpen(slug); const t = byToken(number, token); if (t.status === 'closed') throw new ApiError('TICKET_CLOSED'); publicFiles.add(t.id, f); },
  async reply(slug, number, token, body) {
    portalOpen(slug); const t = byToken(number, token); if (t.status === 'closed') throw new ApiError('TICKET_CLOSED'); const b = body.trim(); if (!b || b.length > 5000) throw new ApiError('INVALID_INPUT', 'body');
    if (db.comments.filter((c) => c.ticket_id === t.id && c.from_customer && Date.parse(c.created_at) > Date.now() - 86_400_000).length >= 20) throw new ApiError('RATE_LIMITED');
    db.comments.push({ id: `tc-${Date.now().toString(36)}${db.next++}`, ticket_id: t.id, company_ticket: t.id, author_id: null, body: b, internal: false, created_at: new Date().toISOString(), from_customer: true });
    if (t.status === 'resolved' || t.status === 'pending') { t.status = 'open'; t.resolved_at = null; } t.updated_at = new Date().toISOString(); save();
  },
};
