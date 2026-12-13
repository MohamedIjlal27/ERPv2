import type { Employee, ExpiryDoc, GratuityEstimate, LeaveRequest, LeaveType, LedgerEntry, SifProblem } from '@/core/hr';

export interface Department { id: string; name_en: string; name_ar: string; parent_id: string | null; headcount_target: number | null }
export interface Position { id: string; department_id: string | null; title_en: string; title_ar: string; headcount_target: number | null }
export interface HrSettings { establishment_id: string; bank_routing: string; retention_months: number; weekend_days: number[]; geo_logging: boolean }
export interface Holiday { day: string; name_en: string; name_ar: string }
export interface AttendanceRow { id: string; employee_id: string; check_in: string; check_out: string | null; source: 'web' | 'mobile' | 'kiosk' | 'manual'; note: string; lat?: number | null; lng?: number | null }
export interface Stage { id: string; name_en: string; name_ar: string; position: number; kind: 'open' | 'hired' | 'rejected' }
export interface Opening { id: string; title_en: string; title_ar: string; department_id: string | null; headcount: number; status: 'draft' | 'open' | 'closed'; description: string }
export interface Candidate { id: string; name: string; email: string; phone: string; source: string; consent_at: string; anonymised_at: string | null }
export interface Application { id: string; opening_id: string; candidate_id: string; stage_id: string; rating: number | null; notes: string; rejected_reason: string; hired_employee_id: string | null; version: number; applied_at: string }
export interface ExpenseCategory { id: string; name_en: string; name_ar: string }
export interface ExpenseLine { id: string; claim_id: string; category_id: string | null; spent_on: string; description: string; amount_fils: number; vat_fils: number; receipt_path: string }
export interface ExpenseClaim { id: string; employee_id: string; title: string; status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'paid'; total_fils: number; decided_by: string | null; decided_at: string | null; decision_note: string; paid_at: string | null; version: number; created_at: string }
export interface HrDocument { id: string; employee_id: string; type: 'contract' | 'id' | 'visa' | 'passport' | 'certificate' | 'other'; name: string; storage_path: string; expires_on: string | null; restricted: boolean }
export interface HrNotification { id: string; user_id: string; kind: string; key: string; payload: Record<string, unknown>; at: string; read: boolean }
export interface PaySheet { id: string; month: string; status: 'draft' | 'final' }
export interface PayLineInput { employee_id: string; basic_fils: number; allowances_fils?: number; deductions_fils?: number; unpaid_days?: number; bank_routing?: string }
export interface PayLine extends PayLineInput { name: string; allowances_fils: number; deductions_fils: number; unpaid_days: number; bank_routing: string }
export interface Payslip { line_id: string; month: string; status: 'draft' | 'final'; company: string; employee: { name_en: string; name_ar: string; number: string; hire_date: string | null; department: string | null; position: string | null }; basic_fils: number; allowances_fils: number; deductions_fils: number; unpaid_days: number; net_fils: number }
export interface PrivateValues { emirates_id?: string; passport?: string; visa?: string; iban?: string; salary?: string; labour_card?: string; /** monthly allowances in AED (housing, transport…) */ allowances?: string }
export interface PrivateDates { emirates_id_expiry: string | null; passport_expiry: string | null; visa_expiry: string | null; labour_card_expiry: string | null }
export interface HrMe { employeeId: string | null; isHr: boolean; canEditEmployees: boolean; canPrivate: boolean; canRecruit: boolean; canPayroll: boolean }
export interface LeaveInput { employee_id?: string; leave_type_id: string; start_date: string; end_date?: string; half?: 'am' | 'pm' | null; reason?: string }
export interface Balance { type: LeaveType; balance: number }
export interface ExpiryRow { employee_id: string; name: string; doc: ExpiryDoc; expires_on: string; days_left: number }
export type EmployeeInput = Partial<Pick<Employee, 'user_id' | 'manager_id' | 'department_id' | 'position_id' | 'number' | 'name_en' | 'name_ar' | 'work_email' | 'work_phone' | 'mobile' | 'nationality' | 'status' | 'hire_date' | 'end_date' | 'contract_type' | 'probation_end' | 'emergency_name' | 'emergency_phone'>>;

/** What the HR screens use. Same shape for the in-browser demo and (later) Supabase. Every method re-checks rights on the server side. */
export interface Interview { id: string; application_id: string; scheduled_at: string; interviewer_id: string | null; mode: 'in_person' | 'video' | 'phone'; status: 'scheduled' | 'done' | 'cancelled'; skills: number | null; communication: number | null; culture: number | null; recommendation: 'hire' | 'hold' | 'reject' | null; notes: string }
export interface Offer { id: string; application_id: string; salary_fils: number; start_date: string; probation_months: number; status: 'draft' | 'sent' | 'accepted' | 'declined' }
export interface ChecklistTemplate { id: string; name: string; kind: 'onboarding' | 'offboarding'; items: string[] }
export interface Checklist { id: string; employee_id: string; name: string; kind: string; items: { t: string; done: boolean }[]; completed_at: string | null }
export interface AttendanceRule { work_start: string; grace_minutes: number; std_minutes: number }
export interface AttendanceLine { employee_id: string; days: number; late_days: number; late_minutes: number; overtime_minutes: number }
export interface CareersSetting { slug: string | null; enabled: boolean; intro: string }
export interface CareersView { company: string; intro: string; openings: { id: string; title_en: string; title_ar: string; description: string }[] }
export interface Payout { claim_id: string; employee_id: string; title: string; total_fils: number }
/** Hiring and people-ops extras: interviews, offers, talent pool, careers page, checklists, attendance rules, expense payouts. */
export interface TalentApi {
  interviews(): Promise<Interview[]>;
  saveInterview(id: string | null, v: { application_id: string; scheduled_at: string; mode: Interview['mode'] }): Promise<string>;
  cancelInterview(id: string): Promise<void>;
  scoreInterview(id: string, v: { skills: number; communication: number; culture: number; recommendation: 'hire' | 'hold' | 'reject'; notes: string }): Promise<void>;
  offers(): Promise<Offer[]>;
  saveOffer(applicationId: string, v: { salary_fils: number; start_date: string; probation_months: number }): Promise<string>;
  setOfferStatus(id: string, status: 'sent' | 'accepted' | 'declined'): Promise<void>;
  pool(): Promise<{ candidate_id: string; note: string }[]>;
  setPool(candidateId: string, on: boolean, note?: string): Promise<void>;
  careers(): Promise<CareersSetting>;
  saveCareers(v: CareersSetting): Promise<void>;
  careersView(slug: string): Promise<CareersView>;
  careersApply(slug: string, v: { opening_id: string; name: string; email: string; phone?: string; consent: boolean }): Promise<void>;
  templates(): Promise<ChecklistTemplate[]>;
  saveTemplate(id: string | null, v: { name: string; kind: ChecklistTemplate['kind']; items: string[] }): Promise<string>;
  deleteTemplate(id: string): Promise<void>;
  checklists(): Promise<Checklist[]>;
  startChecklist(employeeId: string, templateId: string): Promise<string>;
  tick(id: string, index: number, done: boolean): Promise<void>;
  attendanceRule(): Promise<AttendanceRule>;
  saveAttendanceRule(v: AttendanceRule): Promise<void>;
  attendanceReport(month: string): Promise<AttendanceLine[]>;
  payouts(): Promise<Payout[]>;
  markPayouts(claimIds: string[]): Promise<number>;
}

export interface HrApi {
  talent: TalentApi;
  me(): Promise<HrMe>;
  directory(): Promise<Employee[]>;
  employees(): Promise<Employee[]>;
  saveEmployee(id: string | null, patch: EmployeeInput, version?: number): Promise<string>;
  departments(): Promise<Department[]>;
  positions(): Promise<Position[]>;
  // sensitive
  readPrivate(employeeId: string, fields: (keyof PrivateValues)[]): Promise<PrivateValues & Partial<PrivateDates>>;
  savePrivate(employeeId: string, values: PrivateValues, dates?: Partial<PrivateDates>): Promise<void>;
  expiryDates(employeeId: string): Promise<PrivateDates | null>;
  expiryOverview(today?: string): Promise<ExpiryRow[]>;
  expirySweep(today?: string): Promise<number>;
  notifications(): Promise<HrNotification[]>;
  markRead(id: string): Promise<void>;
  gratuity(employeeId: string): Promise<GratuityEstimate | null>;
  saveDepartment(id: string | null, patch: Partial<Omit<Department, 'id'>>): Promise<string>;
  deleteDepartment(id: string): Promise<void>;
  savePosition(id: string | null, patch: Partial<Omit<Position, 'id'>>): Promise<string>;
  deletePosition(id: string): Promise<void>;
  setHoliday(day: string, name_en: string, name_ar: string): Promise<void>;
  deleteHoliday(day: string): Promise<void>;
  hrSettings(): Promise<HrSettings>;
  saveHrSettings(patch: Partial<HrSettings>): Promise<void>;
  // leave
  /** active types (or every type, for the editor) */
  leaveTypes(all?: boolean): Promise<LeaveType[]>;
  saveLeaveType(id: string | null, patch: Partial<Omit<LeaveType, 'id'>>): Promise<string>;
  /** year end: balances above each type's carry-over cap lapse (needs legal review) */
  carryForward(year: number): Promise<number>;
  holidays(): Promise<Holiday[]>;
  balances(employeeId: string): Promise<Balance[]>;
  ledger(employeeId: string): Promise<LedgerEntry[]>;
  leaveRequests(): Promise<LeaveRequest[]>;
  requestLeave(input: LeaveInput): Promise<string>;
  decideLeave(id: string, decision: 'approve' | 'reject' | 'cancel', note?: string, version?: number): Promise<void>;
  accrue(month: string): Promise<number>;
  adjustLeave(employeeId: string, typeId: string, days: number, note: string): Promise<void>;
  // attendance
  attendance(): Promise<AttendanceRow[]>;
  checkIn(source?: AttendanceRow['source']): Promise<string>;
  checkOut(): Promise<string>;
  /** the kiosk page: a person with the employee edit right checks someone in, or out when already in, by employee number */
  kiosk(number: string): Promise<{ name_en: string; name_ar: string; action: 'in' | 'out' }>;
  autoclose(hours?: number): Promise<number>;
  // recruitment
  stages(): Promise<Stage[]>;
  openings(): Promise<Opening[]>;
  candidates(): Promise<Candidate[]>;
  applications(): Promise<Application[]>;
  saveOpening(id: string | null, patch: Partial<Omit<Opening, 'id'>>): Promise<string>;
  addCandidate(v: { name: string; email?: string; phone?: string; source?: string; consent: boolean }): Promise<string>;
  apply(openingId: string, candidateId: string): Promise<string>;
  moveApplication(id: string, stageId: string, version: number, reason?: string): Promise<void>;
  hire(applicationId: string, hireDate: string, departmentId?: string | null): Promise<string>;
  // expenses
  expenseCategories(): Promise<ExpenseCategory[]>;
  claims(): Promise<ExpenseClaim[]>;
  claimLines(claimId: string): Promise<ExpenseLine[]>;
  saveClaim(id: string | null, title: string, lines: Omit<ExpenseLine, 'id' | 'claim_id'>[], version?: number): Promise<string>;
  submitClaim(id: string): Promise<void>;
  decideClaim(id: string, decision: 'approve' | 'reject', note?: string, version?: number): Promise<void>;
  markPaid(id: string): Promise<void>;
  // documents
  documents(employeeId: string): Promise<HrDocument[]>;
  addDocument(employeeId: string, v: Omit<HrDocument, 'id' | 'employee_id'>): Promise<string>;
  // pay sheet and WPS (a manual monthly record, not a payroll run)
  paySheets(): Promise<PaySheet[]>;
  paySheet(id: string): Promise<{ sheet: PaySheet; lines: PayLine[] }>;
  savePaySheet(month: string, lines: PayLineInput[]): Promise<string>;
  finalizePaySheet(id: string): Promise<void>;
  /** my payslips (final sheets only), the people on a sheet for payroll, and one payslip (every read is logged) */
  myPayslips(): Promise<{ id: string; month: string }[]>;
  payslipsOfSheet(sheetId: string): Promise<{ id: string; employee_id: string; name: string }[]>;
  payslip(lineId: string): Promise<Payslip>;
  wpsFile(id: string): Promise<{ file: string; count: number; total_fils: number } | { problems: SifProblem[] }>;
  // privacy
  exportEmployee(id: string): Promise<unknown>;
  anonymise(id: string): Promise<void>;
}
