// People reports, computed from the records a person is already allowed to see (so a manager's report covers their team, HR's covers everyone).
import { addDaysIso, daysBetween, type Employee, type LeaveRequest, type LeaveType } from './hr';

export interface DeptLite { id: string; name_en: string; name_ar: string }
const dept = (depts: DeptLite[], id: string | null) => depts.find((d) => d.id === id);
export const NO_DEPT = '—';

export interface HeadcountRow { department: string; department_ar: string; active: number; probation: number; on_leave: number; left: number; total_now: number }
/** who works here now, by department and status ('left' people are counted separately, not in the total) */
export function headcountReport(emps: Employee[], depts: DeptLite[]): { rows: HeadcountRow[]; total_now: number } {
  const rows = new Map<string, HeadcountRow>();
  for (const e of emps.filter((x) => !x.anonymised_at)) {
    const d = dept(depts, e.department_id); const key = d?.id ?? '';
    const r = rows.get(key) ?? { department: d?.name_en ?? NO_DEPT, department_ar: d?.name_ar ?? NO_DEPT, active: 0, probation: 0, on_leave: 0, left: 0, total_now: 0 }; rows.set(key, r);
    r[e.status]++; if (e.status !== 'left') r.total_now++;
  }
  const list = [...rows.values()].sort((a, b) => b.total_now - a.total_now || a.department.localeCompare(b.department));
  return { rows: list, total_now: list.reduce((n, r) => n + r.total_now, 0) };
}

const monthOf = (d: string) => d.slice(0, 7);
function monthsBetween(from: string, to: string): string[] { const out: string[] = []; let y = Number(from.slice(0, 4)); let m = Number(from.slice(5, 7)); const ey = Number(to.slice(0, 4)); const em = Number(to.slice(5, 7)); while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } return out; }
/** headcount on a day: hired on or before it and not yet gone */
export const headcountOn = (emps: Employee[], day: string): number => emps.filter((e) => !e.anonymised_at && e.hire_date && e.hire_date <= day && (!e.end_date || e.end_date > day)).length;
export interface MovementsReport { months: { month: string; hires: number; leavers: number }[]; hires: number; leavers: number; start_headcount: number; end_headcount: number; turnover_pct: number | null }
/** hires and leavers per month in a range, and turnover = leavers over the average headcount (null when there was nobody) */
export function movementsReport(emps: Employee[], from: string, to: string): MovementsReport {
  const live = emps.filter((e) => !e.anonymised_at); const months = monthsBetween(from, to).map((m) => ({ month: m, hires: 0, leavers: 0 }));
  for (const e of live) {
    if (e.hire_date && e.hire_date >= from && e.hire_date <= to) { const r = months.find((x) => x.month === monthOf(e.hire_date!)); if (r) r.hires++; }
    if (e.end_date && e.status === 'left' && e.end_date >= from && e.end_date <= to) { const r = months.find((x) => x.month === monthOf(e.end_date!)); if (r) r.leavers++; }
  }
  const hires = months.reduce((n, m) => n + m.hires, 0); const leavers = months.reduce((n, m) => n + m.leavers, 0); const start = headcountOn(live, addDaysIso(from, -1)); const end = headcountOn(live, to); const avg = (start + end) / 2;
  return { months, hires, leavers, start_headcount: start, end_headcount: end, turnover_pct: avg > 0 ? Math.round((leavers / avg) * 1000) / 10 : null };
}

export interface LeaveUsageRow { type: string; type_ar: string; department: string; requests: number; days: number }
/** approved leave that starts in the range, by type and department */
export function leaveUsageReport(reqs: LeaveRequest[], types: LeaveType[], emps: Employee[], depts: DeptLite[], from: string, to: string): { rows: LeaveUsageRow[]; days: number; requests: number } {
  const rows = new Map<string, LeaveUsageRow>();
  for (const r of reqs) {
    if (r.status !== 'approved' || r.start_date < from || r.start_date > to) continue;
    const t = types.find((x) => x.id === r.leave_type_id); const e = emps.find((x) => x.id === r.employee_id); const d = dept(depts, e?.department_id ?? null); const key = `${t?.id ?? ''}|${d?.id ?? ''}`;
    const row = rows.get(key) ?? { type: t?.name_en ?? '?', type_ar: t?.name_ar ?? '?', department: d?.name_en ?? NO_DEPT, requests: 0, days: 0 }; rows.set(key, row); row.requests++; row.days = Math.round((row.days + Number(r.days)) * 100) / 100;
  }
  const list = [...rows.values()].sort((a, b) => b.days - a.days);
  return { rows: list, days: Math.round(list.reduce((n, r) => n + r.days, 0) * 100) / 100, requests: list.reduce((n, r) => n + r.requests, 0) };
}

export interface AttendanceRowLite { employee_id: string; check_in: string; check_out: string | null }
export interface AttendanceSummaryRow { department: string; people: number; days: number; hours: number; avg_hours_per_day: number }
/** hours worked by department (closed check-ins only, Dubai date of check-in inside the range); never per person */
export function attendanceReport(rows: AttendanceRowLite[], emps: Employee[], depts: DeptLite[], from: string, to: string, dubaiDay: (iso: string) => string): { rows: AttendanceSummaryRow[]; hours: number } {
  const agg = new Map<string, { department: string; people: Set<string>; days: Set<string>; ms: number }>();
  for (const a of rows) {
    if (!a.check_out) continue; const day = dubaiDay(a.check_in); if (day < from || day > to) continue;
    const e = emps.find((x) => x.id === a.employee_id); const d = dept(depts, e?.department_id ?? null); const key = d?.id ?? ''; const r = agg.get(key) ?? { department: d?.name_en ?? NO_DEPT, people: new Set(), days: new Set(), ms: 0 }; agg.set(key, r);
    r.people.add(a.employee_id); r.days.add(`${a.employee_id}|${day}`); r.ms += Date.parse(a.check_out) - Date.parse(a.check_in);
  }
  const list = [...agg.values()].map((r) => ({ department: r.department, people: r.people.size, days: r.days.size, hours: Math.round(r.ms / 36_000) / 100, avg_hours_per_day: r.days.size ? Math.round(r.ms / r.days.size / 36_000) / 100 : 0 })).sort((a, b) => b.hours - a.hours);
  return { rows: list, hours: Math.round(list.reduce((n, r) => n + r.hours, 0) * 100) / 100 };
}

export interface FunnelRow { stage: string; stage_ar: string; kind: 'open' | 'hired' | 'rejected'; applications: number }
/** where this period's applications are now, plus average days from application to the hire date of the person hired */
export function recruitmentReport(apps: { stage_id: string; applied_at: string; hired_employee_id: string | null }[], hireDates: Record<string, string | null | undefined>, stages: { id: string; name_en: string; name_ar: string; position: number; kind: 'open' | 'hired' | 'rejected' }[], from: string, to: string): { rows: FunnelRow[]; applications: number; hired: number; avg_days_to_hire: number | null } {
  const inRange = apps.filter((a) => a.applied_at.slice(0, 10) >= from && a.applied_at.slice(0, 10) <= to);
  const rows = [...stages].sort((a, b) => a.position - b.position).map((s) => ({ stage: s.name_en, stage_ar: s.name_ar, kind: s.kind, applications: inRange.filter((a) => a.stage_id === s.id).length }));
  const hired = inRange.filter((a) => a.hired_employee_id && hireDates[a.hired_employee_id]); const avg = hired.length ? Math.round(hired.reduce((n, a) => n + Math.max(0, daysBetween(a.applied_at.slice(0, 10), hireDates[a.hired_employee_id!]!)), 0) / hired.length * 10) / 10 : null;
  return { rows, applications: inRange.length, hired: inRange.filter((a) => a.hired_employee_id).length, avg_days_to_hire: avg };
}

export interface ExpiryBandRow { doc: string; expired: number; within30: number; within60: number; within90: number }
export function expiryBands(rows: { doc: string; days_left: number }[]): ExpiryBandRow[] {
  const m = new Map<string, ExpiryBandRow>();
  for (const r of rows) { const x = m.get(r.doc) ?? { doc: r.doc, expired: 0, within30: 0, within60: 0, within90: 0 }; m.set(r.doc, x); if (r.days_left < 0) x.expired++; else if (r.days_left <= 30) x.within30++; else if (r.days_left <= 60) x.within60++; else if (r.days_left <= 90) x.within90++; }
  return [...m.values()].sort((a, b) => a.doc.localeCompare(b.doc));
}
