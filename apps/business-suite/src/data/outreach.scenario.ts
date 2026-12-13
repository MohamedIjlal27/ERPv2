import { expect } from 'vitest';
import type { DataApi } from './types';

/** Cadences (steps run once, stop on reply), public forms (one lead per email, validation), reviews (rated once, low rating makes a task); run against every data layer. */
export async function outreachScenario(api: DataApi, as: (who: 'admin' | 'staff') => Promise<void>, code: (p: Promise<unknown>) => Promise<string>) {
  const o = api.outreach; const tag = `${Date.now() % 100000}`; await as('staff');
  expect(await code(o.saveCadence(null, { name: `C${tag}`, steps: [], active: true }))).toBe('FORBIDDEN'); expect(await code(o.saveForm(null, { name: `F${tag}`, slug: `f-${tag}`, title: '', intro: '', thanks: '', consent_text: '', fields: [{ key: 'email', label: 'Email', type: 'email', required: true }], cadence_id: null, owner_id: null, active: true }))).toBe('FORBIDDEN');
  await as('admin');
  expect(await code(o.saveCadence(null, { name: `Bad${tag}`, steps: [{ day: 3, kind: 'task', title: 'a', body: '' }, { day: 1, kind: 'task', title: 'b', body: '' }], active: true }))).toBe('INVALID_INPUT'); expect(await code(o.saveCadence(null, { name: `Bad${tag}`, steps: [{ day: 1, kind: 'message', title: 'a', body: '' }], active: true }))).toBe('INVALID_INPUT');
  const cad = await o.saveCadence(null, { name: `Welcome ${tag}`, active: true, steps: [{ day: 0, kind: 'message', title: 'Hello', body: 'Hi {{first_name}}, welcome!' }, { day: 0, kind: 'task', title: `Call ${tag}`, body: '' }, { day: 9, kind: 'task', title: 'Later', body: '' }] });
  expect(await code(o.saveCadence(null, { name: `welcome ${tag}`, steps: [], active: true }))).toBe('DUPLICATE_NAME');
  await as('staff'); expect(await code(o.saveCadence(cad, { name: 'x', steps: [], active: true }))).toBe('FORBIDDEN');
  const lead = await api.create('lead', { first_name: 'Dina', last_name: `Cad${tag}`, phone: `050${String(Date.now()).slice(-7)}`, email: `dina${tag}@x.ae` });
  const en = await o.enroll(cad, 'lead', lead); expect(await code(o.enroll(cad, 'lead', lead))).toBe('ALREADY_ENROLLED');
  expect(await o.runCadences()).toBeGreaterThanOrEqual(2); const e1 = (await o.enrollments()).find((e) => e.id === en)!; expect(e1.step_index).toBe(2); expect(e1.status).toBe('active');
  expect((await api.list('activity')).filter((a) => a.subject === `Call ${tag}`).length).toBe(1); expect(await o.runCadences()).toBe(0);
  const th = (await api.inbox.threads()).find((t) => t.lead_id === lead); expect(th).toBeTruthy(); expect((await api.inbox.messages(th!.id)).some((m) => m.body === 'Hi Dina, welcome!')).toBe(true);
  await api.inbox.receive('whatsapp', th!.handle, '', 'thanks'); expect((await o.enrollments()).find((e) => e.id === en)!.status).toBe('stopped');
  // forms
  await as('admin'); const bad = { name: `F${tag}`, slug: `f-${tag}`, title: 'Talk', intro: '', thanks: 'Thanks!', consent_text: 'Send me offers', cadence_id: cad, owner_id: null, active: true };
  expect(await code(o.saveForm(null, { ...bad, slug: 'x', fields: [{ key: 'email', label: 'E', type: 'email', required: true }] }))).toBe('INVALID_INPUT'); expect(await code(o.saveForm(null, { ...bad, fields: [{ key: 'first_name', label: 'N', type: 'text', required: true }] }))).toBe('INVALID_INPUT');
  const fm = await o.saveForm(null, { ...bad, fields: [{ key: 'first_name', label: 'Name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: true }, { key: 'message', label: 'Message', type: 'textarea', required: false }] });
  const pv = await o.formView(`f-${tag}`); expect(pv.fields.length).toBe(3); expect(await code(o.formView('no-such-form'))).toBe('NOT_FOUND');
  expect(await code(o.formSubmit(`f-${tag}`, { first_name: 'Rana', email: 'nope' }, false))).toBe('INVALID_INPUT'); expect(await code(o.formSubmit(`f-${tag}`, { email: `r${tag}@x.ae` }, false))).toBe('INVALID_INPUT');
  const before = (await api.list('lead')).length; expect((await o.formSubmit(`f-${tag}`, { first_name: 'Rana', email: `Rana${tag}@x.ae`, message: 'Hello' }, true)).thanks).toBe('Thanks!'); await o.formSubmit(`f-${tag}`, { first_name: 'Rana', email: `rana${tag}@X.ae` }, false);
  expect((await api.list('lead')).length).toBe(before + 1); const subs = await o.submissions(fm); expect(subs.length).toBe(2); expect((await o.forms()).find((f) => f.id === fm)!.submissions).toBe(2);
  const newLead = (await api.list('lead')).find((l) => String(l.email).toLowerCase() === `rana${tag}@x.ae`)!; expect(newLead.source).toBe('web form'); expect((await o.enrollments()).some((e) => e.subject_id === newLead.id && e.status === 'active')).toBe(true);
  // reviews
  expect(await code(o.saveReviewSetting({ review_url: 'http://insecure', review_threshold: 4, review_message: 'x' }))).toBe('INVALID_INPUT'); await o.saveReviewSetting({ review_url: 'https://example.com/review', review_threshold: 4, review_message: 'Hi {{first_name}}, rate us: {{link}}' });
  await as('staff'); const c = await api.create('contact', { first_name: 'Hana', last_name: `Rev${tag}`, mobile: `050${String(Date.now()).slice(-7)}` }); const r = await o.requestReview(c); expect(await code(o.requestReview(c))).toBe('ALREADY_REQUESTED');
  expect((await api.inbox.threads()).some((t) => t.contact_id === c)).toBe(true);
  expect((await o.reviewView(r.token)).first_name).toBe('Hana'); expect(await code(o.reviewView('wrong'))).toBe('NOT_FOUND'); expect(await code(o.reviewSubmit(r.token, 9, ''))).toBe('INVALID_INPUT');
  expect((await o.reviewSubmit(r.token, 2, 'Slow service')).share_url).toBeNull(); expect(await code(o.reviewSubmit(r.token, 5, ''))).toBe('ALREADY_RATED');
  expect((await api.list('activity')).some((a) => String(a.subject).startsWith('Follow up: 2 star review'))).toBe(true); expect((await o.reviews()).find((x) => x.id === r.id)!.rating).toBe(2);
  const c2 = await api.create('contact', { first_name: 'Happy', last_name: `Rev${tag}` }); const r2 = await o.requestReview(c2); expect((await o.reviewSubmit(r2.token, 5, '')).share_url).toBe('https://example.com/review');
  await as('admin'); await o.deleteForm(fm); await o.deleteCadence(cad); expect(await code(o.deleteCadence(cad))).toBe('NOT_FOUND');
}
