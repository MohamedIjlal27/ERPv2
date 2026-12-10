import { DEFAULT_SLA, dueAt } from '@/core/desk';
import { ApiError } from '../types';
import { TICKET_PRIORITIES, TICKET_STATUSES, type DeskApi, type SlaHours, type Ticket, type TicketComment, type TicketPatch } from '../deskTypes';
import { fakeApi, hrHost, notifyChange } from './index';

const KEY = 'bs:fake:desk:v1';
interface Db { v: 1; next: number; sla: SlaHours; tickets: Ticket[]; comments: (TicketComment & { company_ticket: string })[] }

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
const find = (id: string) => { const t = db.tickets.find((x) => x.id === id); if (!t || !visible(t)) throw new ApiError('NOT_FOUND'); return t; };

export const fakeDesk: DeskApi = {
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
  async saveSla(hours) {
    need(who().h.isAdmin); for (const p of TICKET_PRIORITIES) if (!Number.isInteger(hours[p]) || hours[p] < 1 || hours[p] > 720) throw new ApiError('INVALID_INPUT', p);
    db.sla = { ...hours }; save();
  },
};
