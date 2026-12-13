import type { CadenceStep, FormField, FormKey, ReviewRow } from '@/data/growthTypes';

export const FORM_KEYS: FormKey[] = ['first_name', 'last_name', 'company_name', 'email', 'phone', 'message'];
/** same rule as the database function cadence_steps_ok: whole days 0..365 that never go backwards, a title, and text for a message */
export function stepsOk(steps: CadenceStep[]): boolean {
  if (steps.length > 30) return false; let last = -1;
  for (const s of steps) {
    if (!Number.isInteger(s.day) || s.day < 0 || s.day > 365 || s.day < last) return false;
    if (s.kind !== 'task' && s.kind !== 'message') return false; if (!s.title.trim() || s.title.length > 120) return false; if (s.kind === 'message' && (!s.body.trim() || s.body.length > 1000)) return false; last = s.day;
  }
  return true;
}
const dayMs = 86400000;
/** the steps that are due on a day: those from the next one on whose day has come (days counted from the start date) */
export function dueSteps(startedOn: string, stepIndex: number, steps: CadenceStep[], today: string): CadenceStep[] {
  const age = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${startedOn}T00:00:00Z`)) / dayMs); const out: CadenceStep[] = [];
  for (let i = stepIndex; i < steps.length && steps[i]!.day <= age; i++) out.push(steps[i]!); return out;
}
export const slugOk = (s: string) => /^[a-z0-9][a-z0-9-]{2,39}$/.test(s);
export function fieldsOk(fields: FormField[]): boolean {
  if (fields.length < 1 || fields.length > 12) return false; const seen = new Set<string>();
  for (const f of fields) { if (!FORM_KEYS.includes(f.key) || seen.has(f.key) || !f.label.trim() || f.label.length > 80) return false; seen.add(f.key); }
  return seen.has('email') || seen.has('phone');
}
/** the values a visitor typed, checked against the form: required, shape of email and phone, length; returns the first bad field */
export function checkSubmission(fields: FormField[], values: Record<string, string>): { clean: Record<string, string>; bad: string | null } {
  const clean: Record<string, string> = {};
  for (const f of fields) {
    const v = (values[f.key] ?? '').trim(); clean[f.key] = v;
    if (v.length > 1000 || (f.required && !v)) return { clean, bad: f.key };
    if (f.key === 'email' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return { clean, bad: f.key };
    if (f.key === 'phone' && v && (v.replace(/\D/g, '').length < 7 || v.replace(/\D/g, '').length > 15)) return { clean, bad: f.key };
  }
  if (!clean.email && !clean.phone) return { clean, bad: 'email' };
  return { clean, bad: null };
}
export function ratingSummary(rows: Pick<ReviewRow, 'status' | 'rating'>[]) {
  const rated = rows.filter((r) => r.status === 'rated' && r.rating); const dist = [1, 2, 3, 4, 5].map((n) => rated.filter((r) => r.rating === n).length);
  return { sent: rows.length, rated: rated.length, average: rated.length ? Math.round((rated.reduce((a, r) => a + (r.rating ?? 0), 0) / rated.length) * 10) / 10 : 0, dist };
}
