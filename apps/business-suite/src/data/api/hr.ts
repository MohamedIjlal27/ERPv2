import { daysBetween, EXPIRY_DOCS, expiryThreshold, gratuityStub, type Employee, type LeaveRequest, type LeaveType, type LedgerEntry } from '@/core/hr';
import type { Application, AttendanceLine, AttendanceRule, CareersSetting, CareersView, Checklist, ChecklistTemplate, Interview, Offer, Payout, TalentApi, AttendanceRow, Candidate, Department, ExpenseCategory, ExpenseClaim, ExpenseLine, Holiday, HrApi, HrDocument, HrNotification, Opening, PayLine, PaySheet, Payslip, Position, PrivateDates, Stage } from '../hrTypes';
import { currentPosition } from '@/core/geo';
import { ApiError } from '../types';
import type { SbCtx } from './ctx';

type R = Record<string, unknown>;
const todayDubai = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10);
/** a directory row only has the public columns: fill the rest so every screen can read an Employee */
const asEmployee = (r: R): Employee => ({ user_id: null, manager_id: null, department_id: null, position_id: null, number: '', name_en: '', name_ar: '', work_email: '', work_phone: '', mobile: '', nationality: '', status: 'active', hire_date: null, end_date: null, contract_type: 'unlimited', probation_end: null, emergency_name: '', emergency_phone: '', anonymised_at: null, version: 1, ...r }) as Employee;

/** HR over the Node server. Encrypted fields never pass through the database in clear: reading and writing them goes through the `hr-private` server function (see server/src/functions.ts). */
export function makeSqlHr(ctx: SbCtx): HrApi {
  const sb = ctx.sb; const rows = <T = R>(table: string, f: (q: ReturnType<typeof sb.from>) => ReturnType<typeof sb.from> = (q) => q) => ctx.q<T[]>(f(sb.from(table).select('*')));
  const expiryRows = async () => { const [exp, dir] = await Promise.all([rows('employee_expiry_v'), rows('directory_v')]); return { exp, name: (id: string) => String(dir.find((d) => d.id === id)?.name_en ?? '') }; };
  const talent: TalentApi = {
    async interviews() { ctx.me(); return rows<Interview>('hr_interview_v'); },
    async saveInterview(id, v) { return ctx.write(() => ctx.rpc<string>('hr_interview_save', { p_id: id, p: v })); },
    async cancelInterview(id) { await ctx.write(() => ctx.rpc('hr_interview_cancel', { p_id: id })); },
    async scoreInterview(id, v) { await ctx.write(() => ctx.rpc('hr_interview_score', { p_id: id, p: v })); },
    async offers() { ctx.me(); return (await rows<R>('hr_offer_v')).map((o) => ({ ...o, salary_fils: Number(o.salary_fils) }) as unknown as Offer); },
    async saveOffer(appId, v) { return ctx.write(() => ctx.rpc<string>('hr_offer_save', { p_application: appId, p: v })); },
    async setOfferStatus(id, status) { await ctx.write(() => ctx.rpc('hr_offer_status', { p_id: id, p_status: status })); },
    async pool() { ctx.me(); return rows<{ candidate_id: string; note: string }>('hr_talent_pool_v'); },
    async setPool(candidateId, on, note = '') { await ctx.write(() => ctx.rpc('hr_pool_set', { p_candidate: candidateId, p_on: on, p_note: note })); },
    async careers() { ctx.me(); const r = await ctx.q<R | null>(sb.from('hr_careers_setting_v').select('*').maybeSingle()); return { slug: (r?.slug as string) ?? null, enabled: r?.enabled === true, intro: (r?.intro as string) ?? '' }; },
    async saveCareers(v) { await ctx.write(() => ctx.rpc('hr_careers_save', { p: v })); },
    async careersView(slug) { return ctx.rpc<CareersView>('careers_view', { p_slug: slug }); },
    async careersApply(slug, v) { await ctx.write(() => ctx.rpc('careers_apply', { p_slug: slug, p: v })); },
    async templates() { ctx.me(); return rows<ChecklistTemplate>('hr_checklist_template_v'); },
    async saveTemplate(id, v) { return ctx.write(() => ctx.rpc<string>('hr_checklist_template_save', { p_id: id, p: v })); },
    async deleteTemplate(id) { await ctx.write(() => ctx.rpc('hr_checklist_template_delete', { p_id: id })); },
    async checklists() { ctx.me(); return rows<Checklist>('hr_checklist_v'); },
    async startChecklist(employeeId, templateId) { return ctx.write(() => ctx.rpc<string>('hr_checklist_start', { p_employee: employeeId, p_template: templateId })); },
    async tick(id, index, done) { await ctx.write(() => ctx.rpc('hr_checklist_tick', { p_id: id, p_index: index, p_done: done })); },
    async attendanceRule() { ctx.me(); const r = await ctx.q<R | null>(sb.from('hr_attendance_rule_v').select('*').maybeSingle()); return { work_start: String(r?.work_start ?? '09:00').slice(0, 5), grace_minutes: Number(r?.grace_minutes ?? 10), std_minutes: Number(r?.std_minutes ?? 480) }; },
    async saveAttendanceRule(v) { await ctx.write(() => ctx.rpc('hr_attendance_rule_save', { p: v })); },
    async attendanceReport(month) { ctx.me(); return ctx.rpc<AttendanceLine[]>('hr_attendance_report', { p_month: `${month}-01` }); },
    async payouts() { return (await ctx.rpc<Payout[]>('hr_expense_payout_list', {})).map((p) => ({ ...p, total_fils: Number(p.total_fils) })); },
    async markPayouts(ids) { return ctx.write(() => ctx.rpc<number>('hr_expense_payout_mark', { p_ids: ids })); },
  };
  const api: HrApi = {
    talent,
    async me() { ctx.me(); return { employeeId: ctx.employeeId, isHr: ctx.isAdmin || ctx.can('employee', 'view_all'), canEditEmployees: ctx.can('employee', 'edit'), canPrivate: ctx.can('hr_private', 'read'), canRecruit: ctx.can('recruitment', 'read'), canPayroll: ctx.can('payroll', 'read') }; },
    async directory() { ctx.me(); return (await rows('directory_v')).map(asEmployee); },
    async employees() { ctx.me(); return (await rows('employee_v')).map(asEmployee); },
    async saveEmployee(id, patch, version) { return ctx.write(() => ctx.rpc<string>('employee_save', { p_id: id, p: patch, p_version: version ?? null })); },
    async departments() { ctx.me(); return rows<Department>('department_v'); },
    async saveDepartment(id, patch) { return ctx.write(() => ctx.rpc<string>('department_save', { p_id: id, p: patch })); },
    async deleteDepartment(id) { await ctx.write(() => ctx.rpc('department_delete', { p_id: id })); },
    async savePosition(id, patch) { return ctx.write(() => ctx.rpc<string>('position_save', { p_id: id, p: patch })); },
    async deletePosition(id) { await ctx.write(() => ctx.rpc('position_delete', { p_id: id })); },
    async setHoliday(day, name_en, name_ar) { await ctx.write(() => ctx.rpc('holiday_set', { p_day: day, p_name_en: name_en, p_name_ar: name_ar })); },
    async deleteHoliday(day) { await ctx.write(() => ctx.rpc('holiday_delete', { p_day: day })); },
    async hrSettings() { ctx.me(); const r = await ctx.q<R | null>(sb.from('hr_setting_v').select('*').maybeSingle()); if (!r) throw new ApiError('FORBIDDEN'); return { establishment_id: r.establishment_id as string, bank_routing: r.bank_routing as string, retention_months: Number(r.retention_months), weekend_days: r.weekend_days as number[], geo_logging: r.geo_logging === true }; },
    async saveHrSettings(patch) { await ctx.write(() => ctx.rpc('hr_settings_save', { p: patch })); },
    async positions() { ctx.me(); return rows<Position>('job_position_v'); },

    async readPrivate(employeeId, fields) { ctx.me(); return ctx.invoke('hr-private', { op: 'read', employee_id: employeeId, fields }); },
    async savePrivate(employeeId, values, dates = {}) { await ctx.write(() => ctx.invoke('hr-private', { op: 'save', employee_id: employeeId, values, dates })); },
    async expiryDates(employeeId) { ctx.me(); const r = await ctx.q<PrivateDates | null>(sb.from('employee_expiry_v').select('emirates_id_expiry,passport_expiry,visa_expiry,labour_card_expiry').eq('employee_id', employeeId).maybeSingle()); return r ?? null; },
    async expiryOverview(today = todayDubai()) {
      ctx.me(); const { exp, name } = await expiryRows(); const out = [];
      for (const e of exp) for (const doc of EXPIRY_DOCS) { const d = e[`${doc}_expiry`] as string | null; if (!d) continue; const left = daysBetween(today, d); if (expiryThreshold(left) !== null) out.push({ employee_id: e.employee_id as string, name: name(e.employee_id as string), doc, expires_on: d, days_left: left }); }
      return out.sort((a, b) => a.days_left - b.days_left);
    },
    async expirySweep(today = todayDubai()) { return ctx.write(() => ctx.rpc<number>('expiry_sweep', { p_today: today })); },
    async notifications() { const s = ctx.me(); const r = await ctx.q<R[]>(sb.from('notification').select('*').eq('user_id', s.user.id).order('created_at', { ascending: false }).limit(50)); return r.map((n) => ({ id: n.id as string, user_id: n.user_id as string, kind: n.kind as string, key: String((n.payload as R).key ?? ''), payload: n.payload as R, at: n.created_at as string, read: !!n.read_at }) satisfies HrNotification); },
    async markRead(id) { await ctx.write(() => ctx.q(sb.from('notification').update({ read_at: new Date().toISOString() }).eq('id', id))); },
    async gratuity(employeeId) {
      ctx.me(); const e = await ctx.q<R | null>(sb.from('employee_v').select('hire_date,end_date').eq('id', employeeId).maybeSingle()); if (!e?.hire_date) return null;
      const salary = (await api.readPrivate(employeeId, ['salary'])).salary; if (!salary) return null;
      return gratuityStub(e.hire_date as string, (e.end_date as string | null) ?? todayDubai(), Math.round(Number(salary) * 100));
    },

    async leaveTypes(all = false) { ctx.me(); return (await rows<LeaveType>('leave_type_v')).filter((t) => all || t.active).map((t) => ({ ...t, annual_days: Number(t.annual_days), carry_cap: Number(t.carry_cap) })); },
    async saveLeaveType(id, patch) { return ctx.write(() => ctx.rpc<string>('leave_type_save', { p_id: id, p: patch })); },
    async carryForward(year) { return ctx.write(() => ctx.rpc<number>('leave_carry_forward', { p_year: year })); },
    async holidays() { ctx.me(); return rows<Holiday>('public_holiday_v'); },
    async balances(employeeId) {
      ctx.me(); const [types, bal] = await Promise.all([api.leaveTypes(), ctx.q<R[]>(sb.from('leave_balance_v').select('*').eq('employee_id', employeeId))]);
      return types.filter((t) => t.active && t.paid && t.annual_days > 0).map((type) => ({ type, balance: Number(bal.find((b) => b.leave_type_id === type.id)?.balance ?? 0) }));
    },
    async ledger(employeeId) { ctx.me(); return (await ctx.q<R[]>(sb.from('leave_ledger_v').select('*').eq('employee_id', employeeId).order('at', { ascending: false }))).map((l) => ({ ...l, days: Number(l.days) })) as unknown as LedgerEntry[]; },
    async leaveRequests() { ctx.me(); return (await ctx.q<R[]>(sb.from('leave_request_v').select('*').order('start_date', { ascending: false }))).map((r) => ({ ...r, days: Number(r.days) })) as unknown as LeaveRequest[]; },
    async requestLeave(input) { return ctx.write(() => ctx.rpc<string>('leave_request_create', { p: { employee_id: input.employee_id ?? null, leave_type_id: input.leave_type_id, start_date: input.start_date, end_date: input.end_date ?? input.start_date, half: input.half ?? null, reason: input.reason ?? '' } })); },
    async decideLeave(id, decision, note = '', version) { await ctx.write(() => ctx.rpc('leave_decide', { p_id: id, p_decision: decision, p_note: note, p_version: version ?? null })); },
    async accrue(month) { return ctx.write(() => ctx.rpc<number>('leave_accrue', { p_month: month })); },
    async adjustLeave(employeeId, typeId, days, note) { await ctx.write(() => ctx.rpc('leave_adjust', { p_emp: employeeId, p_type: typeId, p_days: days, p_note: note })); },

    async attendance() { ctx.me(); return rows<AttendanceRow>('attendance_v', (q) => q.order('check_in', { ascending: false }).limit(500)); },
    async checkIn(source = 'web') {
      const geo = (await ctx.q<{ geo_logging?: boolean } | null>(sb.from('hr_setting_v').select('geo_logging').maybeSingle()).catch(() => null))?.geo_logging === true ? await currentPosition() : null;
      return ctx.write(() => ctx.rpc<string>('attendance_check_in', { p_source: source, p_note: '', p_lat: geo?.lat ?? null, p_lng: geo?.lng ?? null }));
    },
    async kiosk(number) { return ctx.write(() => ctx.rpc<{ name_en: string; name_ar: string; action: 'in' | 'out' }>('attendance_kiosk', { p_number: number })); },
    async checkOut() { return ctx.write(() => ctx.rpc<string>('attendance_check_out', {})); },
    async autoclose(hours = 16) { return ctx.write(() => ctx.rpc<number>('attendance_autoclose', { p_hours: hours })); },

    async stages() { ctx.need('recruitment', 'read'); return rows<Stage>('recruitment_stage_v', (q) => q.order('position')); },
    async openings() { ctx.need('recruitment', 'read'); return rows<Opening>('job_opening_v'); },
    async candidates() { ctx.need('recruitment', 'read'); return rows<Candidate>('candidate_v'); },
    async applications() { ctx.need('recruitment', 'read'); return rows<Application>('application_v'); },
    async saveOpening(id, patch) { return ctx.write(() => ctx.rpc<string>('opening_save', { p_id: id, p: patch })); },
    async addCandidate(v) { return ctx.write(() => ctx.rpc<string>('candidate_add', { p: { name: v.name, email: v.email ?? '', phone: v.phone ?? '', source: v.source ?? '', consent: v.consent } })); },
    async apply(openingId, candidateId) { return ctx.write(() => ctx.rpc<string>('application_create', { p_opening: openingId, p_candidate: candidateId })); },
    async moveApplication(id, stageId, version, reason = '') { await ctx.write(() => ctx.rpc('application_move', { p_id: id, p_stage: stageId, p_version: version, p_reason: reason })); },
    async hire(applicationId, hireDate, departmentId = null) { return ctx.write(() => ctx.rpc<string>('application_hire', { p_id: applicationId, p_hire_date: hireDate, p_department: departmentId })); },

    async expenseCategories() { ctx.me(); return rows<ExpenseCategory>('expense_category_v'); },
    async claims() { ctx.me(); return (await ctx.q<R[]>(sb.from('expense_claim_v').select('*').order('created_at', { ascending: false }))).map((c) => ({ ...c, total_fils: Number(c.total_fils) })) as unknown as ExpenseClaim[]; },
    async claimLines(claimId) { ctx.me(); return (await ctx.q<R[]>(sb.from('expense_line_v').select('*').eq('claim_id', claimId))).map((l) => ({ ...l, amount_fils: Number(l.amount_fils), vat_fils: Number(l.vat_fils) })) as unknown as ExpenseLine[]; },
    async saveClaim(id, title, lines, version) { return ctx.write(() => ctx.rpc<string>('expense_save', { p_id: id, p_title: title, p_lines: lines, p_version: version ?? null })); },
    async submitClaim(id) { await ctx.write(() => ctx.rpc('expense_submit', { p_id: id })); },
    async decideClaim(id, decision, note = '', version) { await ctx.write(() => ctx.rpc('expense_decide', { p_id: id, p_decision: decision, p_note: note, p_version: version ?? null })); },
    async markPaid(id) { await ctx.write(() => ctx.rpc('expense_mark_paid', { p_id: id })); },

    async documents(employeeId) { ctx.me(); return rows<HrDocument>('hr_document_v', (q) => q.eq('employee_id', employeeId)); },
    async addDocument(employeeId, v) { return ctx.write(() => ctx.rpc<string>('hr_document_add', { p_employee: employeeId, p: v })); },

    async paySheets() { ctx.need('payroll', 'read'); return (await ctx.rpc<R[]>('pay_sheet_list', {})).map((s) => ({ id: s.id as string, month: s.month as string, status: s.status as PaySheet['status'] })); },
    async paySheet(id) {
      ctx.need('payroll', 'read'); const r = await ctx.rpc<{ month: string; status: PaySheet['status']; lines: R[] }>('pay_sheet_read', { p_id: id });
      return { sheet: { id, month: r.month, status: r.status }, lines: r.lines.map((l) => ({ employee_id: l.employee_id as string, name: l.name as string, basic_fils: Number(l.basic_fils), allowances_fils: Number(l.allowances_fils), deductions_fils: Number(l.deductions_fils), unpaid_days: Number(l.unpaid_days), bank_routing: (l.bank_routing as string) ?? '' }) satisfies PayLine) };
    },
    async savePaySheet(month, lines) { return ctx.write(() => ctx.rpc<string>('pay_sheet_save', { p_month: month, p_lines: lines })); },
    async finalizePaySheet(id) { await ctx.write(() => ctx.rpc('pay_sheet_finalize', { p_id: id })); },
    async myPayslips() { ctx.me(); return (await ctx.rpc<R[]>('my_payslips', {})).map((r) => ({ id: r.id as string, month: r.month as string })); },
    async payslipsOfSheet(sheetId) { ctx.need('payroll', 'read'); return (await ctx.rpc<R[]>('payslips_of_sheet', { p_sheet: sheetId })).map((r) => ({ id: r.id as string, employee_id: r.employee_id as string, name: r.name as string })); },
    async payslip(lineId) { ctx.me(); const p = await ctx.rpc<Payslip>('payslip_read', { p_line: lineId }); return { ...p, basic_fils: Number(p.basic_fils), allowances_fils: Number(p.allowances_fils), deductions_fils: Number(p.deductions_fils), unpaid_days: Number(p.unpaid_days), net_fils: Number(p.net_fils) }; },
    async wpsFile(id) { ctx.need('payroll', 'read'); return ctx.invoke('wps-export', { sheet_id: id }); },

    async exportEmployee(id) { return ctx.rpc('employee_export', { p_emp: id }); },
    async anonymise(id) { await ctx.write(() => ctx.rpc('employee_anonymise', { p_emp: id })); },
  };
  return api;
}
