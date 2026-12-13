import { render } from '@/core/inbox';
import { checkSubmission, dueSteps, fieldsOk, ratingSummary, slugOk, stepsOk } from '@/core/outreach';
import { ApiError } from '../types';
import type { Cadence, CadenceEnrollment, MsgThread, OutForm, OutreachApi, FormSubmission, ReviewRow, ReviewSetting } from '../growthTypes';
import { growthHost, publicHost } from './index';

// Same rules as the database functions (cadence_*, outreach_form_*, form_public_*, review_*). Demo only.
export interface OutreachDb { cadences: Cadence[]; enrollments: CadenceEnrollment[]; forms: OutForm[]; submissions: FormSubmission[]; reviews: ReviewRow[]; setting: ReviewSetting }
export const emptyOutreach = (): OutreachDb => ({
  cadences: [{ id: 'cd-1', name: 'Welcome new leads', active: true, steps: [{ day: 0, kind: 'message', title: 'Say hello', body: 'Hi {{first_name}}, thanks for your interest. Can we call you this week?' }, { day: 2, kind: 'task', title: 'Call the lead', body: '' }, { day: 7, kind: 'task', title: 'Last check-in', body: '' }] }],
  enrollments: [],
  forms: [{ id: 'fm-1', name: 'Contact us', slug: 'contact-us', title: 'Talk to us', intro: 'Tell us what you need and we will call you back.', thanks: 'Thank you. We will be in touch.', consent_text: 'Send me news and offers', cadence_id: 'cd-1', owner_id: null, active: true, submissions: 0,
    fields: [{ key: 'first_name', label: 'Your name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'phone', label: 'Phone', type: 'phone', required: false }, { key: 'message', label: 'How can we help?', type: 'textarea', required: false }] }],
  submissions: [], reviews: [], setting: { review_url: '', review_threshold: 4, review_message: 'Hi {{first_name}}, how did we do? Please rate us: {{link}}' },
});
const dubaiToday = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
const need = (a: 'read' | 'create' | 'edit') => { const h = growthHost(); if (!h.can('outreach', a)) throw new ApiError('FORBIDDEN'); return h; };
const bad = (c: string) => new ApiError('INVALID_INPUT', c);
const subjectOf = (h: ReturnType<typeof growthHost>, type: string, id: string) => (type === 'lead' ? h.leads().find((l) => l.id === id) : h.contacts().find((c) => c.id === id));
const seen = (h: ReturnType<typeof growthHost>, type: 'lead' | 'contact', id: string) => h.canSee(type, id);
/** a message into the person's inbox thread on the stand-in channel */
export function postOut(gr: { inbox: { threads: MsgThread[]; messages: { id: string; thread_id: string; direction: 'in' | 'out' | 'bot'; body: string; created_at: string }[] } }, id: (p: string) => string, now: string, o: { channel: 'whatsapp' | 'email'; handle: string; name: string; contact_id: string | null; lead_id: string | null; body: string }) {
  let t = gr.inbox.threads.find((x) => x.channel === o.channel && x.handle.trim().toLowerCase() === o.handle.trim().toLowerCase());
  if (!t) { t = { id: id('th'), channel: o.channel, handle: o.handle, display_name: o.name, contact_id: o.contact_id, lead_id: o.lead_id, status: 'open', assignee_id: null, unread: 0, last_at: now, last_text: '' }; gr.inbox.threads.push(t); }
  gr.inbox.messages.push({ id: id('mm'), thread_id: t.id, direction: 'out', body: o.body, created_at: now }); t.last_at = now; t.last_text = o.body.slice(0, 200);
}
/** a person writes back: their active cadences stop */
export function stopOnReply(gr: { outreach: OutreachDb }, t: MsgThread) {
  for (const e of gr.outreach.enrollments) if (e.status === 'active' && ((e.subject_type === 'contact' && e.subject_id === t.contact_id) || (e.subject_type === 'lead' && e.subject_id === t.lead_id))) { e.status = 'stopped'; e.stopped_reason = 'replied'; }
}
const email = (v: Record<string, unknown>) => String(v.email ?? ''); const phoneOf = (v: Record<string, unknown>) => String(v.mobile || v.phone || '');

export const fakeOutreach: OutreachApi = {
  async me() { const h = growthHost(); return { read: h.can('outreach', 'read'), create: h.can('outreach', 'create'), edit: h.can('outreach', 'edit') }; },
  async cadences() { return structuredClone(need('read').gr.outreach.cadences); },
  async saveCadence(id, c) {
    const h = need('edit'); const name = c.name.trim(); if (!name || name.length > 80 || !stepsOk(c.steps)) throw bad('steps');
    if (h.gr.outreach.cadences.some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new ApiError('DUPLICATE_NAME');
    const row = { name, active: c.active, steps: c.steps.map((s) => ({ day: s.day, kind: s.kind, title: s.title.trim(), body: s.body.trim() })) };
    if (id) { const x = h.gr.outreach.cadences.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, row); h.done(); return id; }
    const nid = h.id('cd'); h.gr.outreach.cadences.push({ id: nid, ...row }); h.done(); return nid;
  },
  async deleteCadence(id) { const h = need('edit'); if (!h.gr.outreach.cadences.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); const o = h.gr.outreach; o.cadences = o.cadences.filter((x) => x.id !== id); o.enrollments = o.enrollments.filter((e) => e.cadence_id !== id); o.forms.forEach((f) => { if (f.cadence_id === id) f.cadence_id = null; }); h.done(); },
  async enrollments() { const h = need('read'); return structuredClone(h.gr.outreach.enrollments.filter((e) => seen(h, e.subject_type, e.subject_id))); },
  async enroll(cid, type, sid) {
    const h = need('create'); if (!h.gr.outreach.cadences.some((x) => x.id === cid && x.active)) throw new ApiError('NOT_FOUND');
    const s = subjectOf(h, type, sid); if (!s || (type === 'lead' && (s as { status: string }).status === 'converted') || !seen(h, type as 'lead' | 'contact', sid)) throw new ApiError('NOT_FOUND');
    if (h.gr.outreach.enrollments.some((e) => e.cadence_id === cid && e.subject_id === sid && e.status === 'active')) throw new ApiError('ALREADY_ENROLLED');
    const e: CadenceEnrollment = { id: h.id('ce'), cadence_id: cid, subject_type: type, subject_id: sid, owner_id: s.owner_id ?? h.userId(), started_on: dubaiToday(), step_index: 0, status: 'active', stopped_reason: '' }; h.gr.outreach.enrollments.push(e); h.done(); return e.id;
  },
  async stopEnrollment(id) { const h = need('create'); const e = h.gr.outreach.enrollments.find((x) => x.id === id && x.status === 'active'); if (!e) throw new ApiError('NOT_FOUND'); e.status = 'stopped'; e.stopped_reason = 'stopped by hand'; h.done(); },
  async runCadences() {
    const h = need('create'); let n = 0; const today = dubaiToday();
    for (const e of h.gr.outreach.enrollments) {
      if (e.status !== 'active') continue; const c = h.gr.outreach.cadences.find((x) => x.id === e.cadence_id); if (!c) continue;
      for (const st of dueSteps(e.started_on, e.step_index, c.steps, today)) {
        const s = subjectOf(h, e.subject_type, e.subject_id) as Record<string, unknown> | undefined; const owner = e.owner_id ?? h.userId();
        if (s) {
          const ph = phoneOf(s); const em = email(s); const name = `${String(s.first_name ?? '')} ${String(s.last_name ?? '')}`.trim(); const co = e.subject_type === 'lead' ? String(s.company_name ?? '') : h.accountName(String(s.account_id ?? ''));
          if (st.kind === 'message' && (ph || em)) { const body = render(st.body, { first_name: String(s.first_name ?? ''), last_name: String(s.last_name ?? ''), company: co }); postOut(h.gr, h.id, h.now(), { channel: ph ? 'whatsapp' : 'email', handle: ph || em, name, contact_id: e.subject_type === 'contact' ? e.subject_id : null, lead_id: e.subject_type === 'lead' ? e.subject_id : null, body }); }
          else h.addActivity({ kind: 'task', subject: st.title.slice(0, 200), due_date: today, related_type: e.subject_type, related_id: e.subject_id, description: st.kind === 'message' ? `No phone or email on file. Send by hand: ${st.body.slice(0, 800)}` : `Cadence: ${c.name}` }, owner);
        }
        e.step_index += 1; n += 1;
      }
      if (e.step_index >= c.steps.length) e.status = 'done';
    }
    h.done(); return n;
  },
  async forms() { const h = need('read'); return structuredClone(h.gr.outreach.forms).map((f) => ({ ...f, submissions: h.gr.outreach.submissions.filter((s) => s.form_id === f.id).length })); },
  async saveForm(id, f) {
    const h = need('edit'); const o = h.gr.outreach; const name = f.name.trim(); if (!name || name.length > 80 || !slugOk(f.slug) || !fieldsOk(f.fields) || f.title.length > 120 || f.intro.length > 1000 || f.thanks.length > 500 || f.consent_text.length > 500) throw bad('fields');
    if (f.cadence_id && !o.cadences.some((c) => c.id === f.cadence_id)) throw new ApiError('NOT_FOUND');
    if (o.forms.some((x) => x.id !== id && (x.name.toLowerCase() === name.toLowerCase() || x.slug === f.slug))) throw new ApiError('DUPLICATE_NAME');
    const row = { ...f, name, thanks: f.thanks.trim() || 'Thank you. We will be in touch.' };
    if (id) { const x = o.forms.find((y) => y.id === id); if (!x) throw new ApiError('NOT_FOUND'); Object.assign(x, row); h.done(); return id; }
    const nid = h.id('fm'); o.forms.push({ id: nid, ...row, submissions: 0 }); h.done(); return nid;
  },
  async deleteForm(id) { const h = need('edit'); const o = h.gr.outreach; if (!o.forms.some((x) => x.id === id)) throw new ApiError('NOT_FOUND'); o.forms = o.forms.filter((x) => x.id !== id); o.submissions = o.submissions.filter((s) => s.form_id !== id); h.done(); },
  async submissions(fid) { const h = need('read'); return structuredClone(h.gr.outreach.submissions.filter((s) => s.form_id === fid && (!s.lead_id || seen(h, 'lead', s.lead_id)))).reverse(); },
  async formView(slug) { const p = publicHost(); const f = p.gr.outreach.forms.find((x) => x.slug === slug.toLowerCase() && x.active); if (!f) throw new ApiError('NOT_FOUND'); return { name: f.name, title: f.title, intro: f.intro, fields: structuredClone(f.fields), consent_text: f.consent_text, company: p.company }; },
  async formSubmit(slug, values, consent) {
    const p = publicHost(); const o = p.gr.outreach; const f = o.forms.find((x) => x.slug === slug.toLowerCase() && x.active); if (!f) throw new ApiError('NOT_FOUND');
    if (o.submissions.filter((s) => s.form_id === f.id && Date.parse(s.created_at) > Date.now() - 3600000).length >= 30) throw new ApiError('RATE_LIMITED');
    const { clean, bad: b } = checkSubmission(f.fields, values); if (b) throw bad(b);
    const em = (clean.email ?? '').toLowerCase(); const lead = em ? p.leads().find((l) => l.email.toLowerCase() === em && l.status !== 'converted') : undefined; let lid = lead?.id ?? null; const owner = f.owner_id ?? p.adminId();
    if (!lid) {
      const fn = clean.first_name ?? ''; let ln = clean.last_name ?? ''; if (!fn && !ln) ln = em.split('@')[0] || (clean.phone ?? '');
      lid = p.addLead({ first_name: fn.slice(0, 120), last_name: ln.slice(0, 120), company_name: (clean.company_name ?? '').slice(0, 200), email: em, phone: clean.phone ?? '', source: 'web form', description: (clean.message ?? '').slice(0, 1000) }, owner);
      if (consent) p.addConsent('lead', lid, `form ${f.slug}`);
      if (f.cadence_id && o.cadences.some((c) => c.id === f.cadence_id && c.active)) o.enrollments.push({ id: p.id('ce'), cadence_id: f.cadence_id, subject_type: 'lead', subject_id: lid, owner_id: owner, started_on: dubaiToday(), step_index: 0, status: 'active', stopped_reason: '' });
    }
    o.submissions.push({ id: p.id('fs'), form_id: f.id, lead_id: lid, values: clean, created_at: p.now() }); p.done(); return { thanks: f.thanks };
  },
  async reviewSetting() { return structuredClone(need('read').gr.outreach.setting); },
  async saveReviewSetting(s) { const h = need('edit'); if ((s.review_url && (!/^https:\/\//.test(s.review_url) || s.review_url.length > 300)) || s.review_threshold < 2 || s.review_threshold > 5 || !s.review_message.trim() || s.review_message.length > 500) throw bad('values'); h.gr.outreach.setting = { ...s }; h.done(); },
  async requestReview(cid) {
    const h = need('create'); const c = h.contacts().find((x) => x.id === cid && !x.anonymised_at); if (!c || !h.canSee('contact', cid)) throw new ApiError('NOT_FOUND');
    const o = h.gr.outreach; if (o.reviews.some((r) => r.contact_id === cid && r.status === 'sent' && Date.parse(r.created_at) > Date.now() - 30 * 86400000)) throw new ApiError('ALREADY_REQUESTED');
    const token = `${h.id('rv')}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`; const r: ReviewRow = { id: h.id('rr'), contact_id: cid, token, status: 'sent', rating: null, comment: '', created_at: h.now(), rated_at: null }; o.reviews.push(r);
    const ph = phoneOf(c as unknown as Record<string, unknown>); const em = c.email;
    if (ph || em) postOut(h.gr, h.id, h.now(), { channel: ph ? 'whatsapp' : 'email', handle: ph || em, name: `${c.first_name} ${c.last_name}`.trim(), contact_id: c.id, lead_id: null, body: render(o.setting.review_message, { first_name: c.first_name, last_name: c.last_name }).replace('{{link}}', `/r/${token}`) });
    h.done(); return { id: r.id, token };
  },
  async reviews() { const h = need('read'); return structuredClone(h.gr.outreach.reviews.filter((r) => h.canSee('contact', r.contact_id))).reverse(); },
  async reviewView(token) { const p = publicHost(); const r = p.gr.outreach.reviews.find((x) => x.token === token); if (!r) throw new ApiError('NOT_FOUND'); return { company: p.company, first_name: p.contacts().find((c) => c.id === r.contact_id)?.first_name ?? '', status: r.status }; },
  async reviewSubmit(token, rating, comment) {
    const p = publicHost(); const o = p.gr.outreach; const r = o.reviews.find((x) => x.token === token); if (!r) throw new ApiError('NOT_FOUND'); if (r.status === 'rated') throw new ApiError('ALREADY_RATED');
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 1000) throw bad('rating');
    r.status = 'rated'; r.rating = rating; r.comment = comment.trim(); r.rated_at = p.now();
    if (rating < o.setting.review_threshold) { const c = p.contacts().find((x) => x.id === r.contact_id); p.addActivity({ kind: 'task', subject: `Follow up: ${rating} star review from ${`${c?.first_name ?? ''} ${c?.last_name ?? ''}`.trim()}`, due_date: dubaiToday(), related_type: 'contact', related_id: r.contact_id, description: comment.slice(0, 500) }, c?.owner_id ?? p.adminId()); }
    p.done(); return { share_url: rating >= o.setting.review_threshold && o.setting.review_url ? o.setting.review_url : null };
  },
};
export { ratingSummary };
