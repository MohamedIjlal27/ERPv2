import { describe, expect, it } from 'vitest';
import { cellFor, monthDays, peopleAway, shiftMonth } from './leaveGrid';
import type { LeaveRequest } from './hr';

const r = (o: Partial<LeaveRequest>): LeaveRequest => ({ id: 'r', employee_id: 'e1', leave_type_id: 't', start_date: '2026-12-10', end_date: '2026-12-12', half: null, days: 3, reason: '', status: 'approved', approver_id: null, decided_by: null, decided_at: null, decision_note: '', version: 1, ...o });
describe('leave grid', () => {
  it('has the right number of days and marks the UAE weekend (Saturday and Sunday)', () => {
    const d = monthDays('2026-12'); expect(d).toHaveLength(31); expect(d.find((x) => x.iso === '2026-12-05')?.weekend).toBe(true); expect(d.find((x) => x.iso === '2026-12-07')?.weekend).toBe(false); expect(monthDays('2028-02')).toHaveLength(29);
  });
  it('moves between months across the year', () => { expect(shiftMonth('2026-12', 1)).toBe('2027-01'); expect(shiftMonth('2026-01', -1)).toBe('2025-12'); });
  it('shows approved over pending, ignores rejected, and lists only people with leave in the month', () => {
    const reqs = [r({ status: 'pending', id: 'p' }), r({ status: 'approved', id: 'a', start_date: '2026-12-11', end_date: '2026-12-11' }), r({ employee_id: 'e2', status: 'rejected' }), r({ employee_id: 'e3', start_date: '2027-01-02', end_date: '2027-01-03' })];
    expect(cellFor(reqs, 'e1', '2026-12-10').state).toBe('pending'); expect(cellFor(reqs, 'e1', '2026-12-11').state).toBe('approved'); expect(cellFor(reqs, 'e1', '2026-12-13').state).toBeNull(); expect(cellFor(reqs, 'e2', '2026-12-10').state).toBeNull();
    expect(peopleAway(reqs, '2026-12')).toEqual(['e1']);
  });
});
