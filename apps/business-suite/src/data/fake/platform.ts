import { ApiError } from '../types';
import type { BackupRow, IntegrationRow, PlatformApi, Provider, SmsRow } from '../growthTypes';
import { growthHost, publicHost } from './index';
import { hash } from './automation';

// Same rules as the database functions (integration_*, sms_send, backup_*, sandbox_*, api_contacts). Demo only: the carrier and every connection are simulated.
export interface PlatDb { conns: IntegrationRow[]; sms: SmsRow[]; backups: (BackupRow & { data: { lead: unknown[]; contact: unknown[]; account: unknown[] } })[] }
export const emptyPlat = (): PlatDb => ({ conns: [], sms: [], backups: [] });
const PROVIDERS: Provider[] = ['sms', 'whatsapp', 'email', 'calendar', 'payments', 'slack', 'accounting', 'ads'];
const bad = (c: string) => new ApiError('INVALID_INPUT', c);
const need = (a: 'read' | 'create') => { const h = growthHost(); if (!h.can('automation', a)) throw new ApiError('FORBIDDEN'); return h; };
const admin = () => { const h = growthHost(); if (!h.isAdmin()) throw new ApiError('FORBIDDEN'); return h; };
const rows = (h: ReturnType<typeof growthHost>) => ({ lead: h.db().leads as unknown as { id: string }[], contact: h.db().contacts as unknown as { id: string }[], account: h.db().accounts as unknown as { id: string }[] });

export const fakePlatform: PlatformApi = {
  async integrations() { const h = need('read'); return structuredClone(h.gr.platform.conns); },
  async connect(provider, account) { const h = admin(); const a = account.trim(); if (!PROVIDERS.includes(provider) || !a || a.length > 80) throw bad('values'); const c = h.gr.platform.conns; const x = c.find((y) => y.provider === provider); if (x) x.account = a; else c.push({ provider, account: a, connected_at: h.now(), last_sync_at: null, synced: 0 }); h.done(); },
  async setLive(provider, live) { const h = admin(); const x = h.gr.platform.conns.find((y) => y.provider === provider); if (!x) throw new ApiError('NOT_CONNECTED'); x.live = !!live; h.done(); },
  async disconnect(provider) { const h = admin(); const p = h.gr.platform; if (!p.conns.some((x) => x.provider === provider)) throw new ApiError('NOT_FOUND'); p.conns = p.conns.filter((x) => x.provider !== provider); h.done(); },
  async sync(provider) { const h = admin(); const c = h.gr.platform.conns.find((x) => x.provider === provider); if (!c) throw new ApiError('NOT_CONNECTED'); const n = h.leads().length + h.contacts().length; c.last_sync_at = h.now(); c.synced += n; h.done(); return n; },
  async sms() { const h = need('read'); return structuredClone(h.gr.platform.sms.filter((s) => h.isAdmin() || s.created_by === h.userId())).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async sendSms(to, body, ref) {
    const h = need('create'); const ph = to.replace(/[\s-]/g, ''); const b = body.trim();
    if (!/^\+?[0-9]{8,15}$/.test(ph) || b.length < 1 || b.length > 480) throw bad('values');
    if (!h.gr.platform.conns.some((x) => x.provider === 'sms')) throw new ApiError('NOT_CONNECTED');
    const ok = !/0000$/.test(ph); h.gr.platform.sms.push({ id: h.id('sm'), to_phone: ph, body: b, status: ok ? 'sent' : 'failed', error: ok ? null : 'carrier refused the number', ref_type: ref?.type ?? null, ref_id: ref?.id ?? null, created_by: h.userId(), created_at: h.now() }); h.done(); return ok ? 'sent' : 'failed';
  },
  async backups() { const h = growthHost(); if (!h.isAdmin()) return []; return h.gr.platform.backups.map(({ data: _d, ...b }) => structuredClone(b)).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async createBackup(label) {
    const h = admin(); const l = label.trim(); if (!l || l.length > 80) throw bad('label'); const d = structuredClone(rows(h)); const id = h.id('bk');
    h.gr.platform.backups.push({ id, label: l, kind: 'manual', counts: { lead: d.lead.length, contact: d.contact.length, account: d.account.length }, created_at: h.now(), data: d }); h.done(); return id;
  },
  async restoreBackup(id) {
    const h = admin(); const b = h.gr.platform.backups.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); const cur = rows(h); const out = { lead: 0, contact: 0, account: 0 };
    for (const k of ['account', 'contact', 'lead'] as const) for (const r of b.data[k] as { id: string }[]) if (!cur[k].some((x) => x.id === r.id)) { cur[k].push(structuredClone(r)); out[k]++; }
    h.done(); return out;
  },
  async exportBackup(id) { const h = admin(); const b = h.gr.platform.backups.find((x) => x.id === id); if (!b) throw new ApiError('NOT_FOUND'); return { label: b.label, taken_at: b.created_at, data: structuredClone(b.data) }; },
  async deleteBackup(id) { const h = admin(); const p = h.gr.platform; if (!p.backups.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); p.backups = p.backups.filter((x) => x.id !== id); h.done(); },
  async sandboxCount() { const h = need('read'); return h.isAdmin() ? h.leads().filter((l) => l.source === 'sandbox').length : 0; },
  async loadSandbox() {
    const h = admin(); let n = 0;
    for (const [f, l, c, city, ind, rt] of [['Layla', 'Hassan', 'Palm Trading', 'Dubai', 'Retail', 'hot'], ['Omar', 'Khalid', 'Gulf Logistics', 'Abu Dhabi', 'Logistics', 'warm'], ['Sara', 'Nasser', 'Oasis Clinic', 'Sharjah', 'Healthcare', 'cold'], ['Yusuf', 'Rahman', 'Marina Cafe', 'Dubai', 'Food', 'warm'], ['Mina', 'Farid', 'Desert Build', 'Ajman', 'Construction', 'hot']] as const)
      if (!h.leads().some((x) => x.source === 'sandbox' && x.first_name === f && x.last_name === l)) { h.addLead({ first_name: f, last_name: l, company_name: c, city, industry: ind, rating: rt, source: 'sandbox', email: `${f.toLowerCase()}@sandbox.example` }, null); n++; }
    h.done(); return n;
  },
  async clearSandbox() { const h = admin(); const ls = h.db().leads; let n = 0; for (let i = ls.length - 1; i >= 0; i--) if (ls[i]?.source === 'sandbox') { ls.splice(i, 1); n++; } h.done(); return n; },
  async apiContacts(key) { const h = publicHost(); const k = h.gr.automation.keys.find((x) => x.hash === hash(key ?? '') && !x.revoked_at && x.scopes.includes('read_contacts')); if (!k) throw new ApiError('FORBIDDEN'); k.last_used_at = h.now(); h.done(); return [...h.contacts()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100).map((c) => ({ id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email, created_at: c.created_at })); },
};
