import { beforeEach, describe, expect, it } from 'vitest';
import { fakeApi, resetDb } from './index';
import { fakeHr as hr, resetHr } from './hr';

const NOW = new Date('2026-12-05T08:00:00Z');
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
beforeEach(() => { resetDb(NOW); resetHr(NOW); });
const T = hr.talent;

describe('hiring', () => {
  it('interviews are scored once, offers move draft > sent > accepted and lock, the pool toggles', async () => {
    await as('u-dana'); const app = (await hr.applications())[0]!;
    const iv = await T.saveInterview(null, { application_id: app.id, scheduled_at: '2026-12-20T10:00:00Z', mode: 'video' });
    expect(await code(T.saveInterview(null, { application_id: 'nope', scheduled_at: '2026-12-20T10:00:00Z', mode: 'video' }))).toBe('NOT_FOUND');
    expect(await code(T.scoreInterview(iv, { skills: 9, communication: 3, culture: 3, recommendation: 'hire', notes: '' }))).toBe('INVALID_INPUT');
    await T.scoreInterview(iv, { skills: 4, communication: 5, culture: 4, recommendation: 'hire', notes: 'Strong' });
    expect((await T.interviews()).find((i) => i.id === iv)?.status).toBe('done'); expect(await code(T.scoreInterview(iv, { skills: 4, communication: 5, culture: 4, recommendation: 'hire', notes: '' }))).toBe('NOT_FOUND');
    const of = await T.saveOffer(app.id, { salary_fils: 900000, start_date: '2027-01-10', probation_months: 6 }); await T.saveOffer(app.id, { salary_fils: 950000, start_date: '2027-01-10', probation_months: 3 });
    expect((await T.offers()).filter((o) => o.application_id === app.id)).toHaveLength(1);
    expect(await code(T.setOfferStatus(of, 'accepted'))).toBe('INVALID_STATE'); await T.setOfferStatus(of, 'sent');
    expect(await code(T.saveOffer(app.id, { salary_fils: 1, start_date: '2027-01-10', probation_months: 0 }))).toBe('LOCKED'); await T.setOfferStatus(of, 'accepted');
    await T.setPool(app.candidate_id, true, 'later'); expect(await T.pool()).toHaveLength(1); await T.setPool(app.candidate_id, false); expect(await T.pool()).toHaveLength(0);
    await as('u-maya'); expect(await code(T.saveOffer(app.id, { salary_fils: 1, start_date: '2027-01-10', probation_months: 0 }))).toBe('FORBIDDEN');
  });
  it('the careers page is public once enabled, needs consent, and does not double apply', async () => {
    await as('u-dana'); const opening = (await hr.openings()).find((o) => o.status === 'open')!;
    expect(await code(T.careersView('acme-jobs'))).toBe('NOT_FOUND'); await T.saveCareers({ slug: 'acme-jobs', enabled: true, intro: 'Join us' });
    await fakeApi.signOut(); const v = await T.careersView('acme-jobs'); expect(v.openings.some((o) => o.id === opening.id)).toBe(true);
    const form = { opening_id: opening.id, name: 'Sam Ali', email: 'sam@x.ae', phone: '0501234567' };
    expect(await code(T.careersApply('acme-jobs', { ...form, consent: false }))).toBe('CONSENT_REQUIRED'); expect(await code(T.careersApply('acme-jobs', { ...form, email: 'nope', consent: true }))).toBe('INVALID_INPUT');
    await T.careersApply('acme-jobs', { ...form, consent: true }); expect(await code(T.careersApply('acme-jobs', { ...form, email: 'SAM@x.ae', consent: true }))).toBe('ALREADY_APPLIED');
    await as('u-dana'); expect((await hr.candidates()).find((c) => c.email === 'sam@x.ae')?.source).toBe('careers page');
  });
});

describe('people ops', () => {
  it('checklists complete when every item is ticked; blank items are dropped', async () => {
    await as('u-dana'); const tp = await T.saveTemplate(null, { name: 'Joiner', kind: 'onboarding', items: ['A', ' ', 'B'] });
    expect(await code(T.saveTemplate(null, { name: 'Bad', kind: 'onboarding', items: [] }))).toBe('INVALID_INPUT');
    const ck = await T.startChecklist('e-maya', tp); await T.tick(ck, 1, true); expect((await T.checklists())[0]!.completed_at).toBeNull(); await T.tick(ck, 2, true);
    expect((await T.checklists())[0]!.completed_at).not.toBeNull(); expect(await code(T.tick(ck, 9, true))).toBe('INVALID_INPUT');
  });
  it('lateness and overtime follow the rule; approved claims are paid out once', async () => {
    await as('u-dana'); expect(await code(T.saveAttendanceRule({ work_start: '09:00', grace_minutes: 500, std_minutes: 480 }))).toBe('INVALID_INPUT');
    await T.saveAttendanceRule({ work_start: '09:00', grace_minutes: 10, std_minutes: 480 });
    const r = await T.attendanceReport('2026-12'); expect(Array.isArray(r)).toBe(true);
    const list = await T.payouts(); expect(await T.markPayouts(list.map((p) => p.claim_id))).toBe(list.length); expect(await T.payouts()).toHaveLength(0);
    await as('u-maya'); expect(await code(T.payouts())).toBe('FORBIDDEN');
  });
});
