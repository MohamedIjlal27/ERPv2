import { describe, expect, it } from 'vitest';
import { callStats, fmtDuration, overlaps } from './collab';

describe('collaboration rules', () => {
  it('overlap: touching ends do not clash', () => { const m = (s: string, e: string) => ({ starts_at: `2027-01-10T${s}:00Z`, ends_at: `2027-01-10T${e}:00Z` }); expect(overlaps(m('09:00', '10:00'), m('09:30', '10:30'))).toBe(true); expect(overlaps(m('09:00', '10:00'), m('10:00', '11:00'))).toBe(false); expect(overlaps(m('09:00', '12:00'), m('10:00', '11:00'))).toBe(true); });
  it('durations read naturally', () => { expect(fmtDuration(45)).toBe('45s'); expect(fmtDuration(125)).toBe('2m 05s'); expect(fmtDuration(3900)).toBe('1h 5m'); });
  it('call stats count answered calls only for talk time', () => { expect(callStats([{ outcome: 'answered', duration_s: 100 }, { outcome: 'answered', duration_s: 200 }, { outcome: 'no_answer', duration_s: 0 }, { outcome: 'busy', duration_s: 5 }])).toEqual({ total: 4, answered: 2, rate: 50, talk: 300, average: 150 }); expect(callStats([]).rate).toBe(0); });
});
