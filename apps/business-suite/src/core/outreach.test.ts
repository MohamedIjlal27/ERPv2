import { describe, expect, it } from 'vitest';
import type { FormField } from '@/data/growthTypes';
import { checkSubmission, dueSteps, fieldsOk, ratingSummary, slugOk, stepsOk } from './outreach';

const st = (day: number, kind: 'task' | 'message' = 'task', body = '') => ({ day, kind, title: 't', body });
describe('outreach rules', () => {
  it('steps: days never go backwards, messages need text', () => { expect(stepsOk([st(0), st(3), st(3)])).toBe(true); expect(stepsOk([st(3), st(1)])).toBe(false); expect(stepsOk([st(0, 'message', '')])).toBe(false); expect(stepsOk([st(400)])).toBe(false); expect(stepsOk([st(1.5)])).toBe(false); });
  it('due steps come from the next one on, up to today', () => { const s = [st(0), st(0), st(5)]; expect(dueSteps('2026-12-01', 0, s, '2026-12-01').length).toBe(2); expect(dueSteps('2026-12-01', 2, s, '2026-12-05').length).toBe(0); expect(dueSteps('2026-12-01', 2, s, '2026-12-06').length).toBe(1); expect(dueSteps('2026-12-01', 1, s, '2026-12-08').length).toBe(2); });
  it('slugs and fields', () => { expect(slugOk('contact-us')).toBe(true); expect(slugOk('x')).toBe(false); expect(slugOk('-bad')).toBe(false); const f = (key: FormField['key']): FormField => ({ key, label: key, type: 'text', required: false }); expect(fieldsOk([f('email')])).toBe(true); expect(fieldsOk([f('first_name')])).toBe(false); expect(fieldsOk([f('email'), f('email')])).toBe(false); });
  it('a submission is checked against the form', () => {
    const f: FormField[] = [{ key: 'first_name', label: 'Name', type: 'text', required: true }, { key: 'email', label: 'Email', type: 'email', required: false }, { key: 'phone', label: 'Phone', type: 'phone', required: false }];
    expect(checkSubmission(f, { first_name: 'A', email: 'a@x.ae' }).bad).toBeNull(); expect(checkSubmission(f, { email: 'a@x.ae' }).bad).toBe('first_name'); expect(checkSubmission(f, { first_name: 'A', email: 'no' }).bad).toBe('email'); expect(checkSubmission(f, { first_name: 'A', phone: '12' }).bad).toBe('phone'); expect(checkSubmission(f, { first_name: 'A' }).bad).toBe('email');
  });
  it('rating summary', () => { expect(ratingSummary([{ status: 'rated', rating: 5 }, { status: 'rated', rating: 2 }, { status: 'sent', rating: null }])).toEqual({ sent: 3, rated: 2, average: 3.5, dist: [0, 1, 0, 0, 1] }); });
});
