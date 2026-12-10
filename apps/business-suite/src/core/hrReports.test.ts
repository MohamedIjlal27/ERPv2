import { describe, expect, it } from 'vitest';
import type { Employee, LeaveRequest, LeaveType } from './hr';
import { attendanceReport, expiryBands, headcountOn, headcountReport, leaveUsageReport, movementsReport, recruitmentReport } from './hrReports';

const E = (id: string, o: Partial<Employee> = {}): Employee => ({ id, user_id: null, manager_id: null, department_id: 'd1', position_id: null, number: id, name_en: id, name_ar: '', work_email: '', work_phone: '', mobile: '', nationality: '', status: 'active', hire_date: '2025-01-01', end_date: null, contract_type: 'unlimited', probation_end: null, emergency_name: '', emergency_phone: '', anonymised_at: null, version: 1, ...o });
const depts = [{ id: 'd1', name_en: 'Sales', name_ar: 'المبيعات' }, { id: 'd2', name_en: 'Ops', name_ar: 'العمليات' }];
describe('headcount', () => {
  it('counts people now by department and status; people who left are listed but not counted; erased people are ignored', () => {
    const r = headcountReport([E('a'), E('b', { status: 'probation' }), E('c', { department_id: 'd2' }), E('d', { status: 'left', end_date: '2026-03-01' }), E('e', { department_id: null }), E('f', { anonymised_at: '2026-01-01' })], depts);
    expect(r.total_now).toBe(4); expect(r.rows[0]).toMatchObject({ department: 'Sales', active: 1, probation: 1, left: 1, total_now: 2 }); expect(r.rows.find((x) => x.department === '—')!.total_now).toBe(1);
  });
  it('headcount on a day respects hire and end dates', () => { const es = [E('a', { hire_date: '2026-02-01' }), E('b', { end_date: '2026-03-15', status: 'left' })]; expect(headcountOn(es, '2026-01-31')).toBe(1); expect(headcountOn(es, '2026-02-01')).toBe(2); expect(headcountOn(es, '2026-03-15')).toBe(1); });
});
describe('movements', () => {
  it('hires and leavers per month with turnover on the average headcount', () => {
    const es = [E('a', { hire_date: '2025-01-01' }), E('b', { hire_date: '2025-01-01' }), E('c', { hire_date: '2026-02-10' }), E('d', { hire_date: '2025-01-01', status: 'left', end_date: '2026-03-20' })];
    const r = movementsReport(es, '2026-01-01', '2026-03-31'); expect(r.months.map((m) => [m.month, m.hires, m.leavers])).toEqual([['2026-01', 0, 0], ['2026-02', 1, 0], ['2026-03', 0, 1]]);
    expect(r.start_headcount).toBe(3); expect(r.end_headcount).toBe(3); expect(r.turnover_pct).toBe(33.3); expect(movementsReport([], '2026-01-01', '2026-01-31').turnover_pct).toBeNull();
  });
  it('spans a year end', () => { expect(movementsReport([], '2026-11-01', '2027-02-28').months.map((m) => m.month)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']); });
});
describe('leave usage', () => {
  const types: LeaveType[] = [{ id: 't1', code: 'annual', name_en: 'Annual', name_ar: 'سنوية', annual_days: 30, paid: true, carry_cap: 5, allow_half: true, requires_doc: false, active: true }];
  const R = (o: Partial<LeaveRequest>): LeaveRequest => ({ id: 'r', employee_id: 'a', leave_type_id: 't1', start_date: '2026-03-02', end_date: '2026-03-03', half: null, days: 2, reason: '', status: 'approved', approver_id: null, decided_by: null, decided_at: null, decision_note: '', version: 1, ...o });
  it('counts approved leave starting in the range only, by type and department', () => {
    const r = leaveUsageReport([R({}), R({ days: 1.5, employee_id: 'c' }), R({ status: 'pending' }), R({ start_date: '2026-05-01' })], types, [E('a'), E('c', { department_id: 'd2' })], depts, '2026-03-01', '2026-03-31');
    expect(r.days).toBe(3.5); expect(r.requests).toBe(2); expect(r.rows.map((x) => [x.department, x.days])).toEqual([['Sales', 2], ['Ops', 1.5]]);
  });
});
describe('attendance', () => {
  it('hours by department from closed check-ins in range, never per person', () => {
    const day = (iso: string) => iso.slice(0, 10); const r = attendanceReport([{ employee_id: 'a', check_in: '2026-03-02T05:00:00Z', check_out: '2026-03-02T13:30:00Z' }, { employee_id: 'a', check_in: '2026-03-03T05:00:00Z', check_out: null }, { employee_id: 'c', check_in: '2026-04-01T05:00:00Z', check_out: '2026-04-01T13:00:00Z' }], [E('a'), E('c', { department_id: 'd2' })], depts, '2026-03-01', '2026-03-31', day);
    expect(r.rows).toEqual([{ department: 'Sales', people: 1, days: 1, hours: 8.5, avg_hours_per_day: 8.5 }]); expect(r.hours).toBe(8.5); expect(JSON.stringify(r)).not.toContain('"a"');
  });
});
describe('recruitment and expiry', () => {
  it('shows where this period\'s applications are and the average days to hire', () => {
    const stages = [{ id: 's1', name_en: 'Applied', name_ar: '', position: 1, kind: 'open' as const }, { id: 's2', name_en: 'Hired', name_ar: '', position: 2, kind: 'hired' as const }];
    const r = recruitmentReport([{ stage_id: 's1', applied_at: '2026-03-01T00:00:00Z', hired_employee_id: null }, { stage_id: 's2', applied_at: '2026-03-02T00:00:00Z', hired_employee_id: 'x' }, { stage_id: 's1', applied_at: '2026-01-01T00:00:00Z', hired_employee_id: null }], { x: '2026-03-12' }, stages, '2026-03-01', '2026-03-31');
    expect(r).toMatchObject({ applications: 2, hired: 1, avg_days_to_hire: 10 }); expect(r.rows.map((x) => x.applications)).toEqual([1, 1]);
  });
  it('puts documents in expiry bands', () => { expect(expiryBands([{ doc: 'visa', days_left: -3 }, { doc: 'visa', days_left: 10 }, { doc: 'visa', days_left: 45 }, { doc: 'visa', days_left: 80 }, { doc: 'visa', days_left: 200 }, { doc: 'passport', days_left: 5 }])).toEqual([{ doc: 'passport', expired: 0, within30: 1, within60: 0, within90: 0 }, { doc: 'visa', expired: 1, within30: 1, within60: 1, within90: 1 }]); });
});
