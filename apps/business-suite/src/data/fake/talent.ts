import { ApiError } from '../types';
import type { AttendanceRule, Checklist, ChecklistTemplate, Interview, Offer, TalentApi } from '../hrTypes';

/** Demo store for the hiring and people-ops extras. It reads the HR store (candidates, applications, employees, claims, attendance) through `h` and keeps its own rows under its own key. */
interface Tdb { interviews: Interview[]; offers: Offer[]; pool: { candidate_id: string; note: string }[]; tpl: ChecklistTemplate[]; lists: Checklist[]; rule: AttendanceRule; careers: { slug: string | null; enabled: boolean; intro: string }; seq: number }
export interface TalentHost {
  db: () => { candidates: { id: string; name: string; email: string; phone: string; source: string; consent_at: string; anonymised_at: string | null }[]; applications: { id: string; opening_id: string; candidate_id: string; stage_id: string; rating: number | null; notes: string; rejected_reason: string; hired_employee_id: string | null; version: number; applied_at: string }[];
    openings: { id: string; title_en: string; title_ar: string; description: string; status: string }[]; stages: { id: string; kind: string; position: number }[]; employees: { id: string }[]; claims: { id: string; employee_id: string; title: string; status: string; total_fils: number; paid_at: string | null; version: number }[];
    attendance: { employee_id: string; check_in: string; check_out: string | null }[] };
  ready: () => Promise<void>; can: (o: string, a: string) => boolean; isHr: () => boolean; signedIn: () => boolean; changed: () => void;
}
const KEY = 'bs:fake:talent:v1';
const blank = (): Tdb => ({ interviews: [], offers: [], pool: [], tpl: [{ id: 't-on', name: 'New joiner', kind: 'onboarding', items: ['Sign the contract', 'Issue laptop and badge', 'Add to payroll', 'Introduce the team'] }, { id: 't-off', name: 'Leaver', kind: 'offboarding', items: ['Collect laptop and badge', 'Close system access', 'Final pay check', 'Exit interview'] }], lists: [], rule: { work_start: '09:00', grace_minutes: 10, std_minutes: 480 }, careers: { slug: null, enabled: false, intro: '' }, seq: 0 });
const load = (): Tdb => { try { const r = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (r) return JSON.parse(r) as Tdb; } catch { /* fresh */ } return blank(); };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const dubaiParts = (iso: string) => { const d = new Date(new Date(iso).getTime() + 4 * 3_600_000); return { day: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; };

export function makeTalent(h: TalentHost): TalentApi & { reset(): void } {
  let t = load(); const save = () => { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* blocked */ } h.changed(); };
  const nid = (p: string) => `${p}-${Date.now().toString(36)}${++t.seq}`;
  const rec = async (a: 'read' | 'edit') => { await h.ready(); if (!h.can('recruitment', a)) throw new ApiError('FORBIDDEN'); return h.db(); };
  const ppl = async () => { await h.ready(); if (!h.signedIn()) throw new ApiError('FORBIDDEN'); return h.db(); };
  const hrOnly = async () => { await h.ready(); if (!h.isHr()) throw new ApiError('FORBIDDEN'); return h.db(); };
  const num = (v: unknown, lo: number, hi: number, f: string) => { if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw new ApiError('INVALID_INPUT', f); return v; };
  const company = async (slug: string) => { await h.ready(); if (!t.careers.enabled || !t.careers.slug || t.careers.slug !== (slug ?? '').toLowerCase()) throw new ApiError('NOT_FOUND'); return h.db(); };
  return {
    reset() { t = blank(); save(); },
    async interviews() { await rec('read'); return clone(t.interviews); },
    async saveInterview(id, v) {
      const d = await rec('edit'); if (!d.applications.some((a) => a.id === v.application_id)) throw new ApiError('NOT_FOUND');
      if (!['in_person', 'video', 'phone'].includes(v.mode) || Number.isNaN(Date.parse(v.scheduled_at))) throw new ApiError('INVALID_INPUT', 'values');
      if (id) { const i = t.interviews.find((x) => x.id === id && x.status === 'scheduled'); if (!i) throw new ApiError('NOT_FOUND'); Object.assign(i, { scheduled_at: v.scheduled_at, mode: v.mode }); save(); return id; }
      const i: Interview = { id: nid('iv'), application_id: v.application_id, scheduled_at: v.scheduled_at, interviewer_id: null, mode: v.mode, status: 'scheduled', skills: null, communication: null, culture: null, recommendation: null, notes: '' }; t.interviews.push(i); save(); return i.id;
    },
    async cancelInterview(id) { await rec('edit'); const i = t.interviews.find((x) => x.id === id && x.status === 'scheduled'); if (!i) throw new ApiError('NOT_FOUND'); i.status = 'cancelled'; save(); },
    async scoreInterview(id, v) {
      await rec('edit'); const i = t.interviews.find((x) => x.id === id && x.status === 'scheduled'); if (!i) throw new ApiError('NOT_FOUND');
      const s = num(v.skills, 1, 5, 'values'); const c = num(v.communication, 1, 5, 'values'); const u = num(v.culture, 1, 5, 'values'); if (!['hire', 'hold', 'reject'].includes(v.recommendation) || (v.notes ?? '').length > 1000) throw new ApiError('INVALID_INPUT', 'values');
      Object.assign(i, { status: 'done', skills: s, communication: c, culture: u, recommendation: v.recommendation, notes: (v.notes ?? '').trim() }); save();
    },
    async offers() { const d = await rec('edit'); void d; return clone(t.offers); },
    async saveOffer(appId, v) {
      const d = await rec('edit'); if (!d.applications.some((a) => a.id === appId)) throw new ApiError('NOT_FOUND');
      if (!Number.isInteger(v.salary_fils) || v.salary_fils <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(v.start_date) || !Number.isInteger(v.probation_months) || v.probation_months < 0 || v.probation_months > 6) throw new ApiError('INVALID_INPUT', 'values');
      const o = t.offers.find((x) => x.application_id === appId); if (o) { if (o.status !== 'draft') throw new ApiError('LOCKED'); Object.assign(o, v); save(); return o.id; }
      const n: Offer = { id: nid('of'), application_id: appId, status: 'draft', ...v }; t.offers.push(n); save(); return n.id;
    },
    async setOfferStatus(id, status) {
      await rec('edit'); const o = t.offers.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND');
      if (!((o.status === 'draft' && status === 'sent') || (o.status === 'sent' && (status === 'accepted' || status === 'declined')))) throw new ApiError('INVALID_STATE', o.status); o.status = status; save();
    },
    async pool() { await rec('read'); return clone(t.pool); },
    async setPool(cid, on, note = '') {
      const d = await rec('edit'); if (!d.candidates.some((c) => c.id === cid && !c.anonymised_at)) throw new ApiError('NOT_FOUND'); if (note.length > 300) throw new ApiError('INVALID_INPUT', 'note');
      t.pool = t.pool.filter((p) => p.candidate_id !== cid); if (on) t.pool.push({ candidate_id: cid, note: note.trim() }); save();
    },
    async careers() { await rec('read'); return clone(t.careers); },
    async saveCareers(v) {
      await rec('edit'); const slug = (v.slug ?? '').trim().toLowerCase() || null; if (slug && !/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw new ApiError('INVALID_INPUT', 'values'); if ((v.intro ?? '').length > 500) throw new ApiError('INVALID_INPUT', 'values');
      t.careers = { slug, enabled: v.enabled === true, intro: (v.intro ?? '').trim() }; save();
    },
    async careersView(slug) { const d = await company(slug); return { company: 'Demo company', intro: t.careers.intro, openings: d.openings.filter((o) => o.status === 'open').map((o) => ({ id: o.id, title_en: o.title_en, title_ar: o.title_ar, description: o.description })) }; },
    async careersApply(slug, v) {
      const d = await company(slug); if (v.consent !== true) throw new ApiError('CONSENT_REQUIRED');
      const name = (v.name ?? '').trim(); const email = (v.email ?? '').trim().toLowerCase();
      if (!name || name.length > 100 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200 || (v.phone ?? '').length > 30) throw new ApiError('INVALID_INPUT', 'values');
      if (!d.openings.some((o) => o.id === v.opening_id && o.status === 'open')) throw new ApiError('NOT_FOUND');
      const st = [...d.stages].filter((s) => s.kind === 'open').sort((a, b) => a.position - b.position)[0]; if (!st) throw new ApiError('NOT_FOUND', 'stage');
      let c = d.candidates.find((x) => x.email.toLowerCase() === email && !x.anonymised_at);
      if (!c) { c = { id: nid('c'), name, email, phone: (v.phone ?? '').trim(), source: 'careers page', consent_at: new Date().toISOString(), anonymised_at: null }; d.candidates.push(c); }
      if (d.applications.some((a) => a.opening_id === v.opening_id && a.candidate_id === c!.id)) throw new ApiError('ALREADY_APPLIED');
      d.applications.push({ id: nid('a'), opening_id: v.opening_id, candidate_id: c.id, stage_id: st.id, rating: null, notes: '', rejected_reason: '', hired_employee_id: null, version: 1, applied_at: new Date().toISOString() }); save();
    },
    async templates() { await ppl(); return clone(t.tpl); },
    async saveTemplate(id, v) {
      await h.ready(); if (!h.can('employee', 'edit')) throw new ApiError('FORBIDDEN'); const items = (v.items ?? []).map((x) => x.trim()).filter(Boolean);
      if (!v.name?.trim() || v.name.trim().length > 60 || !['onboarding', 'offboarding'].includes(v.kind) || items.length < 1 || items.length > 30) throw new ApiError('INVALID_INPUT', 'values');
      if (id) { const x = t.tpl.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, { name: v.name.trim(), kind: v.kind, items }); save(); return id; }
      const n: ChecklistTemplate = { id: nid('t'), name: v.name.trim(), kind: v.kind, items }; t.tpl.push(n); save(); return n.id;
    },
    async deleteTemplate(id) { await h.ready(); if (!h.can('employee', 'edit')) throw new ApiError('FORBIDDEN'); if (!t.tpl.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); t.tpl = t.tpl.filter((x) => x.id !== id); save(); },
    async checklists() { await ppl(); return clone(t.lists); },
    async startChecklist(empId, tplId) {
      await h.ready(); if (!h.can('employee', 'edit')) throw new ApiError('FORBIDDEN'); if (!h.db().employees.some((e) => e.id === empId)) throw new ApiError('NOT_FOUND', 'employee'); const p = t.tpl.find((x) => x.id === tplId); if (!p) throw new ApiError('NOT_FOUND', 'template');
      const c: Checklist = { id: nid('ck'), employee_id: empId, name: p.name, kind: p.kind, items: p.items.map((x) => ({ t: x, done: false })), completed_at: null }; t.lists.push(c); save(); return c.id;
    },
    async tick(id, index, done) {
      await h.ready(); if (!h.can('employee', 'edit')) throw new ApiError('FORBIDDEN'); const c = t.lists.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); if (!Number.isInteger(index) || index < 1 || index > c.items.length) throw new ApiError('INVALID_INPUT', 'index');
      c.items[index - 1]!.done = done === true; c.completed_at = c.items.every((i) => i.done) ? new Date().toISOString() : null; save();
    },
    async attendanceRule() { await ppl(); return clone(t.rule); },
    async saveAttendanceRule(v) {
      await h.ready(); if (!h.can('employee', 'edit')) throw new ApiError('FORBIDDEN'); if (!/^\d{2}:\d{2}$/.test(v.work_start) || !Number.isInteger(v.grace_minutes) || v.grace_minutes < 0 || v.grace_minutes > 120 || !Number.isInteger(v.std_minutes) || v.std_minutes < 60 || v.std_minutes > 960) throw new ApiError('INVALID_INPUT', 'values');
      t.rule = { ...v }; save();
    },
    async attendanceReport(month) {
      const d = await hrOnly(); const out = new Map<string, { employee_id: string; days: number; late_days: number; late_minutes: number; overtime_minutes: number }>(); const [sh, sm] = t.rule.work_start.split(':').map(Number) as [number, number];
      for (const a of d.attendance) {
        const p = dubaiParts(a.check_in); if (!p.day.startsWith(month)) continue; const late = Math.max(0, p.min - (sh * 60 + sm)); const lateMin = late > t.rule.grace_minutes ? late : 0;
        const over = a.check_out ? Math.max(0, Math.floor((Date.parse(a.check_out) - Date.parse(a.check_in)) / 60000) - t.rule.std_minutes) : 0;
        const r = out.get(a.employee_id) ?? { employee_id: a.employee_id, days: 0, late_days: 0, late_minutes: 0, overtime_minutes: 0 }; r.days++; if (lateMin) r.late_days++; r.late_minutes += lateMin; r.overtime_minutes += over; out.set(a.employee_id, r);
      }
      return [...out.values()];
    },
    async payouts() { const d = await hrOnly(); return d.claims.filter((c) => c.status === 'approved').map((c) => ({ claim_id: c.id, employee_id: c.employee_id, title: c.title, total_fils: c.total_fils })); },
    async markPayouts(ids) { const d = await hrOnly(); let n = 0; for (const c of d.claims) if (ids.includes(c.id) && c.status === 'approved') { c.status = 'paid'; c.paid_at = new Date().toISOString(); c.version++; n++; } if (n) h.changed(); return n; },
  };
}
