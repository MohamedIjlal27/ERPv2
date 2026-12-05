/** HR rules in pure TypeScript. The same rules run in SQL (migration 003); these power the in-browser demo and the unit tests. Dates are ISO strings (YYYY-MM-DD). Money is in fils. */
import { roundHalfEven } from './money';

export type EmployeeStatus = 'active' | 'probation' | 'on_leave' | 'left';
export interface Employee {
  id: string; user_id: string | null; manager_id: string | null; department_id: string | null; position_id: string | null; number: string; name_en: string; name_ar: string;
  work_email: string; work_phone: string; mobile: string; nationality: string; status: EmployeeStatus; hire_date: string | null; end_date: string | null;
  contract_type: 'unlimited' | 'limited' | 'part_time'; probation_end: string | null; emergency_name: string; emergency_phone: string; anonymised_at: string | null; version: number;
}
export interface LeaveType { id: string; code: string; name_en: string; name_ar: string; annual_days: number; paid: boolean; carry_cap: number; allow_half: boolean; requires_doc: boolean; active: boolean }
export interface LedgerEntry { id: string; employee_id: string; leave_type_id: string; days: number; kind: 'accrual' | 'usage' | 'adjustment' | 'carry_forward' | 'expiry' | 'reversal'; ref: string; at: string; note: string }
export interface LeaveRequest {
  id: string; employee_id: string; leave_type_id: string; start_date: string; end_date: string; half: 'am' | 'pm' | null; days: number; reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; approver_id: string | null; decided_by: string | null; decided_at: string | null; decision_note: string; version: number;
}

// ---------------------------------------------------------------- dates
const parse = (d: string) => { const [y, m, day] = d.split('-').map(Number) as [number, number, number]; return Date.UTC(y, m - 1, day); };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((parse(to) - parse(from)) / 86_400_000);
export const addDaysIso = (d: string, n: number) => fmt(parse(d) + n * 86_400_000);
export const isValidIsoDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && fmt(parse(d)) === d;
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

// ---------------------------------------------------------------- leave
export interface Calendar { weekend: number[]; holidays: Set<string> }
/** UAE default since 2022: Saturday and Sunday (0 = Sunday ... 6 = Saturday). Companies can change it. */
export const UAE_WEEKEND = [6, 0];
export function leaveDays(start: string, end: string, half: 'am' | 'pm' | null, cal: Calendar): number {
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || end < start) throw new Error('INVALID_INPUT');
  let n = 0;
  for (let d = parse(start); d <= parse(end); d += 86_400_000) {
    const iso = fmt(d); const dow = new Date(d).getUTCDay();
    if (!cal.weekend.includes(dow) && !cal.holidays.has(iso)) n++;
  }
  return half && n >= 1 ? n - 0.5 : n;
}
export const ledgerBalance = (entries: LedgerEntry[], employeeId: string, typeId: string) => Math.round(entries.filter((e) => e.employee_id === employeeId && e.leave_type_id === typeId).reduce((s, e) => s + e.days, 0) * 100) / 100;

export type LeaveProblem = { code: 'INVALID_INPUT' | 'NO_WORKING_DAYS' | 'OVERLAP' | 'INSUFFICIENT_BALANCE'; detail?: string };
export function checkLeaveRequest(input: { start: string; end: string; half: 'am' | 'pm' | null; type: LeaveType }, ctx: { cal: Calendar; balance: number; pendingDays: number; existing: Pick<LeaveRequest, 'start_date' | 'end_date' | 'half' | 'status'>[] }): { days: number } | LeaveProblem {
  const { start, end, half, type } = input;
  if (!isValidIsoDate(start) || !isValidIsoDate(end) || end < start) return { code: 'INVALID_INPUT', detail: 'dates' };
  if (half && (start !== end || !type.allow_half)) return { code: 'INVALID_INPUT', detail: 'half' };
  const days = leaveDays(start, end, half, ctx.cal);
  if (days <= 0) return { code: 'NO_WORKING_DAYS' };
  const clash = ctx.existing.some((r) => (r.status === 'pending' || r.status === 'approved') && r.start_date <= end && r.end_date >= start && !(r.half && half && r.half !== half));
  if (clash) return { code: 'OVERLAP' };
  if (type.paid && type.annual_days > 0 && days > ctx.balance - ctx.pendingDays) return { code: 'INSUFFICIENT_BALANCE', detail: String(ctx.balance - ctx.pendingDays) };
  return { days };
}
/** Monthly accrual: annual_days / 12, two decimals. Eligibility by length of service is NOT applied (needs legal review). */
export const monthlyAccrual = (annualDays: number) => Math.round((annualDays / 12) * 100) / 100;

// ---------------------------------------------------------------- org chart and visibility
export function managerChain(emps: Pick<Employee, 'id' | 'manager_id'>[], id: string): string[] {
  const by = new Map(emps.map((e) => [e.id, e])); const out: string[] = []; let cur = by.get(id)?.manager_id ?? null;
  while (cur && out.length < 50) { out.push(cur); cur = by.get(cur)?.manager_id ?? null; }
  return out;
}
export const wouldCycle = (emps: Pick<Employee, 'id' | 'manager_id'>[], id: string, newManager: string | null) => !!newManager && (newManager === id || managerChain(emps, newManager).includes(id));
/** viewer = the signed-in person's employee id (or null). Sees: HR, self, or anyone who reports (directly or not) to the viewer. */
export const canSeeEmployee = (emps: Pick<Employee, 'id' | 'manager_id'>[], viewer: { employeeId: string | null; isHr: boolean }, subject: string) =>
  viewer.isHr || (!!viewer.employeeId && (subject === viewer.employeeId || managerChain(emps, subject).includes(viewer.employeeId)));
export const canApproveFor = (emps: Pick<Employee, 'id' | 'manager_id'>[], viewer: { employeeId: string | null; isHr: boolean }, subject: string) =>
  subject !== viewer.employeeId && (viewer.isHr || (!!viewer.employeeId && managerChain(emps, subject).includes(viewer.employeeId)));

// ---------------------------------------------------------------- expiry reminders
export type ExpiryDoc = 'emirates_id' | 'passport' | 'visa' | 'labour_card';
export const EXPIRY_DOCS: ExpiryDoc[] = ['emirates_id', 'passport', 'visa', 'labour_card'];
/** 90, 60, 30, 7 days; -1 = already expired; null = nothing to say yet. */
export const expiryThreshold = (daysLeft: number): 90 | 60 | 30 | 7 | -1 | null => (daysLeft < 0 ? -1 : daysLeft <= 7 ? 7 : daysLeft <= 30 ? 30 : daysLeft <= 60 ? 60 : daysLeft <= 90 ? 90 : null);

// ---------------------------------------------------------------- gratuity: ESTIMATE ONLY, needs legal review
export interface GratuityEstimate { years: number; amount_fils: number; capped: boolean; status: 'needs legal review'; note: string }
/** 21 days of basic pay per year for the first 5 years, 30 days per year after, pro rata, nothing under 1 year, capped at 24 months of basic pay. */
export function gratuityStub(hire: string, end: string, basicMonthlyFils: number): GratuityEstimate {
  if (!isValidIsoDate(hire) || !isValidIsoDate(end) || end < hire || basicMonthlyFils < 0) throw new Error('INVALID_INPUT');
  const years = daysBetween(hire, end) / 365;
  if (years < 1) return { years: Math.round(years * 100) / 100, amount_fils: 0, capped: false, status: 'needs legal review', note: 'under one year: no gratuity in this estimate' };
  const first = Math.min(years, 5); const rest = Math.max(years - 5, 0); const daily = basicMonthlyFils / 30;
  const amt = daily * (21 * first + 30 * rest); const cap = basicMonthlyFils * 24;
  return { years: Math.round(years * 100) / 100, amount_fils: roundHalfEven(Math.min(amt, cap)), capped: amt > cap, status: 'needs legal review', note: 'estimate only; check the rule, limited contracts and resignation cases with a lawyer' };
}

// ---------------------------------------------------------------- WPS salary file (SIF), basic export. FORMAT TO VERIFY with your bank and MOHRE.
export interface SifLine { labour_card: string; bank_routing: string; iban: string; basic_fils: number; allowances_fils: number; deductions_fils: number; unpaid_days: number }
export interface SifInput { establishment_id: string; employer_routing: string; month: string; lines: SifLine[]; now: Date; reference?: string }
export type SifProblem = { line: number; field: string; code: 'REQUIRED' | 'BAD_IBAN' | 'BAD_CARD' | 'BAD_ROUTING' | 'NEGATIVE' };
const aed = (fils: number) => (fils / 100).toFixed(2);
export function validateSif(i: SifInput): SifProblem[] {
  const out: SifProblem[] = [];
  if (!/^\d{1,13}$/.test(i.establishment_id)) out.push({ line: 0, field: 'establishment_id', code: 'REQUIRED' });
  if (!/^\d{9}$/.test(i.employer_routing)) out.push({ line: 0, field: 'employer_routing', code: 'BAD_ROUTING' });
  i.lines.forEach((l, n) => {
    if (!/^\d{14}$/.test(l.labour_card)) out.push({ line: n + 1, field: 'labour_card', code: l.labour_card ? 'BAD_CARD' : 'REQUIRED' });
    if (!/^AE\d{21}$/.test(l.iban.replace(/\s/g, ''))) out.push({ line: n + 1, field: 'iban', code: l.iban ? 'BAD_IBAN' : 'REQUIRED' });
    if (!/^\d{9}$/.test(l.bank_routing)) out.push({ line: n + 1, field: 'bank_routing', code: l.bank_routing ? 'BAD_ROUTING' : 'REQUIRED' });
    if (l.basic_fils + l.allowances_fils - l.deductions_fils < 0) out.push({ line: n + 1, field: 'net', code: 'NEGATIVE' });
  });
  return out;
}
/** Draft salary file: one EDR record per person and one SCR trailer. Net pay (basic + allowances - deductions) goes in the fixed income column; variable income is not modelled. */
export function buildSif(i: SifInput): { file: string; total_fils: number; count: number } {
  const problems = validateSif(i); if (problems.length) throw Object.assign(new Error('INVALID_SIF'), { problems });
  const start = monthStart(`${i.month}`); const end = addDaysIso(`${addMonth(start)}`, -1); const period = daysBetween(start, end) + 1;
  let total = 0;
  const rows = i.lines.map((l) => { const net = l.basic_fils + l.allowances_fils - l.deductions_fils; total += net;
    return ['EDR', l.labour_card, l.bank_routing, l.iban.replace(/\s/g, ''), start, end, String(period), aed(net), '0.00', String(l.unpaid_days)].join(','); });
  const iso = i.now.toISOString(); const hhmm = iso.slice(11, 13) + iso.slice(14, 16);
  const mmyyyy = `${start.slice(5, 7)}${start.slice(0, 4)}`;
  const scr = ['SCR', i.establishment_id, i.employer_routing, iso.slice(0, 10), hhmm, mmyyyy, String(rows.length), aed(total), 'AED', i.reference ?? ''].join(',');
  return { file: [...rows, scr].join('\n') + '\n', total_fils: total, count: rows.length };
}
const addMonth = (d: string) => { const [y, m] = d.split('-').map(Number) as [number, number]; return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

/** Islamic (Umm al-Qura) date for a YYYY-MM-DD day, for display next to key dates. Display only; never used in calculations. */
export function hijriLabel(day: string, locale: 'en' | 'ar' = 'en'): string {
  try { return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-AE-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)); } catch { return ''; }
}
