import { ApiError } from '../types';
import { KEY_SCOPES, type ApiKeyRow, AutomationApi, DeliveryRow, SignalKind, SignalRow, SignalRule, Territory, WebhookRow } from '../growthTypes';
import { growthHost, publicHost } from './index';

// Same rules as the database functions (api_key_*, webhook_*, signal_*, territory_*). Demo only: delivery is simulated, hashes are not cryptographic.
export interface AutoDb { keys: (ApiKeyRow & { hash: string })[]; hooks: WebhookRow[]; deliveries: DeliveryRow[]; rules: SignalRule[]; signals: SignalRow[]; territories: Territory[] }
export const emptyAuto = (): AutoDb => ({ keys: [], hooks: [], deliveries: [], rules: [{ kind: 'stale_deal', days: 14, active: true }, { kind: 'hot_lead_untouched', days: 3, active: true }, { kind: 'overdue_task', days: 1, active: true }, { kind: 'quote_unanswered', days: 7, active: true }], signals: [], territories: [] });
export const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(16).padStart(8, '0'); };
const bad = (c: string) => new ApiError('INVALID_INPUT', c);
const rand = () => Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 10)).join('');
const need = (a: 'read' | 'create') => { const h = growthHost(); if (!h.can('automation', a)) throw new ApiError('FORBIDDEN'); return h; };
const admin = () => { const h = growthHost(); if (!h.isAdmin()) throw new ApiError('FORBIDDEN'); return h; };
const DAY = 86400000;
/** called by the demo store when a lead is created or an opportunity is won */
export function queueHook(gr: { automation: AutoDb }, id: (p: string) => string, now: string, event: string, payload: Record<string, unknown>) {
  for (const w of gr.automation.hooks.filter((x) => x.active && (x.events as string[]).includes(event))) gr.automation.deliveries.push({ id: id('wd'), webhook_id: w.id, event, payload, signature: hash(w.secret + JSON.stringify(payload)), status: 'pending', attempts: 0, response_code: null, created_at: now, last_attempt_at: null });
}
const sendOne = (h: ReturnType<typeof growthHost>, d: DeliveryRow) => { const w = h.gr.automation.hooks.find((x) => x.id === d.webhook_id); const ok = !!w && !/^https:\/\/[^/]*fail/i.test(w.url); d.attempts += 1; d.last_attempt_at = h.now(); d.status = ok ? 'sent' : 'failed'; d.response_code = ok ? 200 : 503; if (w) w.failed = h.gr.automation.deliveries.filter((x) => x.webhook_id === w.id && x.status === 'failed').length; return d.status; };

export const fakeAutomation: AutomationApi = {
  async me() { const h = growthHost(); return { read: h.can('automation', 'read'), create: h.can('automation', 'create'), admin: h.isAdmin() }; },
  async keys() { const h = growthHost(); if (!h.isAdmin()) return []; return h.gr.automation.keys.map(({ hash: _h, ...k }) => structuredClone(k)); },
  async createKey(name, scopes) {
    const h = admin(); const n = name.trim(); if (!n || n.length > 60 || !scopes.length || scopes.some((s) => !KEY_SCOPES.includes(s))) throw bad('values');
    const k = `sk_${rand()}`; h.gr.automation.keys.push({ id: h.id('ak'), name: n, prefix: k.slice(0, 7), scopes: [...scopes], last_used_at: null, revoked_at: null, created_at: h.now(), hash: hash(k) }); h.done(); return k;
  },
  async setKeyLimits(id, expiresOn, ips) {
    const h = admin(); const k = h.gr.automation.keys.find((x) => x.id === id && !x.revoked_at); if (!k) throw new ApiError('NOT_FOUND');
    if (expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || new Date(`${expiresOn}T23:59:59+04:00`).getTime() <= Date.now())) throw bad('expires_at');
    if (ips.length > 20 || ips.some((i) => !/^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+)(\/\d{1,3})?$/i.test(i))) throw bad('ip');
    k.expires_at = expiresOn ? new Date(`${expiresOn}T23:59:59+04:00`).toISOString() : null; k.allowed_ips = [...ips]; h.done();
  },
  async revokeKey(id) { const h = admin(); const k = h.gr.automation.keys.find((x) => x.id === id && !x.revoked_at); if (!k) throw new ApiError('NOT_FOUND'); k.revoked_at = h.now(); h.done(); },
  async apiLeads(key) {
    const h = publicHost(); const k = h.gr.automation.keys.find((x) => x.hash === hash(key ?? '') && !x.revoked_at && x.scopes.includes('read_leads')); if (!k) throw new ApiError('FORBIDDEN'); k.last_used_at = h.now(); h.done();
    return [...h.leads()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100).map((l) => ({ id: l.id, first_name: l.first_name, last_name: l.last_name, company_name: l.company_name, status: l.status, created_at: l.created_at }));
  },
  async webhooks() { const h = growthHost(); if (!h.isAdmin()) return []; return structuredClone(h.gr.automation.hooks); },
  async saveWebhook(id, w) {
    const h = admin(); const url = w.url.trim(); if (!/^https:\/\/[^\s/]+(\/\S*)?$/.test(url) || url.length > 300 || !w.events.length || w.events.some((e) => !['lead.created', 'opportunity.won', 'activity.created'].includes(e))) throw bad('values');
    if (id) { const x = h.gr.automation.hooks.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, { url, events: [...w.events], active: w.active }); h.done(); return id; }
    const nid = h.id('wh'); h.gr.automation.hooks.push({ id: nid, url, events: [...w.events], secret: `whsec_${rand().slice(0, 24)}`, active: true, created_at: h.now(), failed: 0 }); h.done(); return nid;
  },
  async deleteWebhook(id) { const h = admin(); const a = h.gr.automation; if (!a.hooks.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); a.hooks = a.hooks.filter((x) => x.id !== id); a.deliveries = a.deliveries.filter((d) => d.webhook_id !== id); h.done(); },
  async testWebhook(id) { const h = admin(); const w = h.gr.automation.hooks.find((x) => x.id === id); if (!w) throw new ApiError('NOT_FOUND'); h.gr.automation.deliveries.push({ id: h.id('wd'), webhook_id: id, event: 'ping', payload: { ping: true }, signature: hash(w.secret + '{"ping":true}'), status: 'pending', attempts: 0, response_code: null, created_at: h.now(), last_attempt_at: null }); h.done(); },
  async deliveries() { const h = growthHost(); if (!h.isAdmin()) return []; return structuredClone(h.gr.automation.deliveries).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100); },
  async sendDelivery(id) { const h = admin(); const d = h.gr.automation.deliveries.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); const s = d.status === 'sent' ? 'sent' : sendOne(h, d); h.done(); return s as 'sent' | 'failed'; },
  async sendPending() { const h = admin(); const todo = h.gr.automation.deliveries.filter((d) => d.status !== 'sent' && d.attempts < 5).slice(0, 50); todo.forEach((d) => sendOne(h, d)); h.done(); return todo.length; },
  async rules() { const h = need('read'); return structuredClone(h.gr.automation.rules); },
  async setRule(kind, days, active) { const h = need('create'); if (!Number.isInteger(days) || days < 1 || days > 365) throw bad('days'); const r = h.gr.automation.rules.find((x) => x.kind === kind); if (!r) throw new ApiError('NOT_FOUND'); r.days = days; r.active = active; h.done(); },
  async signals() { const h = need('read'); return structuredClone(h.gr.automation.signals.filter((s) => h.isAdmin() || s.owner_id === h.userId())).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async scan() {
    const h = need('create'); const a = h.gr.automation; const db = h.db(); const now = Date.now(); let n = 0; const day = h.now().slice(0, 10); const rule = (k: SignalKind) => a.rules.find((r) => r.kind === k && r.active);
    for (const s of a.signals) if (s.status === 'snoozed' && s.snooze_until && s.snooze_until <= day) { s.status = 'open'; s.snooze_until = null; }
    const live = (k: string, sid: string) => a.signals.some((s) => s.kind === k && s.subject_id === sid && s.status !== 'resolved');
    const open = (kind: SignalKind, type: string, sid: string, message: string, owner: string | null) => { if (live(kind, sid)) return; a.signals.push({ id: h.id('sg'), kind, subject_type: type, subject_id: sid, message, owner_id: owner, status: 'open', snooze_until: null, created_at: h.now() }); n++; };
    const old = (iso: string, d: number) => Date.parse(iso) < now - d * DAY;
    const stale = rule('stale_deal'); const staleDays = a.rules.find((r) => r.kind === 'stale_deal')!.days;
    if (stale) for (const o of db.opportunities) if (!o.is_closed && old(o.updated_at, stale.days)) open('stale_deal', 'opportunity', o.id, `No movement for ${stale.days}+ days: ${o.name}`, o.owner_id);
    for (const s of a.signals) if (s.kind === 'stale_deal' && s.status !== 'resolved' && !db.opportunities.some((o) => o.id === s.subject_id && !o.is_closed && old(o.updated_at, staleDays))) s.status = 'resolved';
    const hot = rule('hot_lead_untouched');
    if (hot) for (const l of db.leads) if (l.rating === 'hot' && !['converted', 'unqualified'].includes(l.status) && old(l.created_at, hot.days) && !db.activities.some((x) => x.related_type === 'lead' && x.related_id === l.id && !old(x.created_at, hot.days))) open('hot_lead_untouched', 'lead', l.id, `Hot lead not contacted for ${hot.days}+ days: ${`${l.first_name} ${l.last_name}`.trim() || 'unnamed'}`, l.owner_id);
    for (const s of a.signals) if (s.kind === 'hot_lead_untouched' && s.status !== 'resolved' && db.leads.some((l) => l.id === s.subject_id && (['converted', 'unqualified'].includes(l.status) || l.rating !== 'hot'))) s.status = 'resolved';
    const over = rule('overdue_task');
    if (over) for (const x of db.activities) if (x.kind === 'task' && !x.done_at && x.due_date && x.due_date < new Date(now - (over.days - 1) * DAY).toISOString().slice(0, 10)) open('overdue_task', 'activity', x.id, `Overdue task: ${x.subject}`, x.owner_id);
    for (const s of a.signals) if (s.kind === 'overdue_task' && s.status !== 'resolved' && db.activities.some((x) => x.id === s.subject_id && x.done_at)) s.status = 'resolved';
    const qu = rule('quote_unanswered');
    if (qu) for (const q of db.quotes) if (q.status === 'sent' && old(q.updated_at, qu.days)) open('quote_unanswered', 'quote', q.id, `Quote ${q.number} sent ${qu.days}+ days ago, no answer`, q.owner_id);
    for (const s of a.signals) if (s.kind === 'quote_unanswered' && s.status !== 'resolved' && db.quotes.some((q) => q.id === s.subject_id && q.status !== 'sent')) s.status = 'resolved';
    h.done(); return n;
  },
  async setSignal(id, status, days) {
    const h = need('create'); if (!['open', 'acked', 'snoozed', 'resolved'].includes(status) || (status === 'snoozed' && (!days || days < 1 || days > 90))) throw bad('values');
    const s = h.gr.automation.signals.find((x) => x.id === id && (h.isAdmin() || x.owner_id === h.userId())); if (!s) throw new ApiError('NOT_FOUND'); s.status = status; s.snooze_until = status === 'snoozed' ? new Date(Date.now() + days! * DAY).toISOString().slice(0, 10) : null; h.done();
  },
  async territories() { const h = need('read'); return structuredClone(h.gr.automation.territories); },
  async saveTerritory(id, t) {
    const h = need('create'); if (!h.userExists(t.owner_id)) throw new ApiError('NOT_FOUND'); const name = t.name.trim(); const city = t.city.trim(); const industry = t.industry.trim();
    if (!name || name.length > 60 || city.length > 60 || industry.length > 60 || (!city && !industry) || !Number.isInteger(t.priority) || t.priority < 1 || t.priority > 1000) throw bad('values');
    const row = { name, city, industry, owner_id: t.owner_id, priority: t.priority, active: t.active ?? true };
    if (id) { const x = h.gr.automation.territories.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, row); h.done(); return id; }
    const nid = h.id('tr'); h.gr.automation.territories.push({ id: nid, ...row }); h.done(); return nid;
  },
  async deleteTerritory(id) { const h = need('create'); const a = h.gr.automation; if (!a.territories.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); a.territories = a.territories.filter((x) => x.id !== id); h.done(); },
  async applyTerritories() {
    const h = need('create'); if (!h.isAdmin()) throw new ApiError('FORBIDDEN'); const rules = h.gr.automation.territories.filter((t) => t.active).sort((a, b) => a.priority - b.priority); let n = 0;
    for (const l of h.leads()) { if (['converted', 'unqualified'].includes(l.status)) continue; const m = rules.find((t) => (!t.city || t.city.toLowerCase() === l.city.trim().toLowerCase()) && (!t.industry || t.industry.toLowerCase() === l.industry.trim().toLowerCase())); if (m && l.owner_id !== m.owner_id) { l.owner_id = m.owner_id; l.updated_at = h.now(); n++; } }
    h.done(); return n;
  },
};
