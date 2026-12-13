import type { CallRow } from '@/data/growthTypes';

/** two time ranges overlap when each starts before the other ends (touching ends do not overlap) */
export const overlaps = (a: { starts_at: string; ends_at: string }, b: { starts_at: string; ends_at: string }) => Date.parse(a.starts_at) < Date.parse(b.ends_at) && Date.parse(b.starts_at) < Date.parse(a.ends_at);
export function fmtDuration(s: number, ar = false): string { const [h, mi, se] = ar ? ['س', 'د', 'ث'] : ['h', 'm', 's']; const m = Math.floor(s / 60); const r = s % 60; return m >= 60 ? `${Math.floor(m / 60)}${h} ${m % 60}${mi}` : m ? `${m}${mi} ${String(r).padStart(2, '0')}${se}` : `${r}${se}`; }
export function callStats(rows: Pick<CallRow, 'outcome' | 'duration_s'>[]) {
  const answered = rows.filter((r) => r.outcome === 'answered'); const talk = answered.reduce((a, r) => a + r.duration_s, 0);
  return { total: rows.length, answered: answered.length, rate: rows.length ? Math.round((answered.length / rows.length) * 100) : 0, talk, average: answered.length ? Math.round(talk / answered.length) : 0 };
}
export const OUTCOMES = ['answered', 'no_answer', 'voicemail', 'busy', 'wrong_number'] as const;
