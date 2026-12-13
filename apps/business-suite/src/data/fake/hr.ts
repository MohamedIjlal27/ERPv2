import { decryptField, encryptField } from '@kit/crypto';
import { dubaiDate } from '@kit/dates';
import { addDaysIso, buildSif, canApproveFor, canSeeEmployee, checkLeaveRequest, daysBetween, EXPIRY_DOCS, expiryThreshold, gratuityStub, isValidIsoDate, ledgerBalance, monthlyAccrual, monthStart, UAE_WEEKEND, validateSif, wouldCycle,
  type Calendar, type Employee, type ExpiryDoc, type LeaveRequest, type LeaveType, type LedgerEntry } from '@/core/hr';
import { ApiError } from '../types';
import type { Application, AttendanceRow, Candidate, Department, ExpenseCategory, ExpenseClaim, ExpenseLine, Holiday, HrApi, HrDocument, HrMe, HrNotification, Opening, PayLine, PaySheet, Payslip, Position, PrivateDates, PrivateValues, Stage } from '../hrTypes';
import { currentPosition } from '@/core/geo';
import { fileGuards, hrHost, notifyChange } from './index';
import { makeTalent } from './talent';

const KEY = 'bs:fake:hr:v1';
/** DEMO KEY ONLY. In production the data key is random per company and stored wrapped by a master key held in a vault: it never sits in the browser. */
const DEMO_KEY = new Uint8Array(32).map((_, i) => (i * 7 + 3) & 255);
const PRIVATE_FIELDS: (keyof PrivateValues)[] = ['emirates_id', 'passport', 'visa', 'iban', 'salary', 'labour_card', 'allowances'];

interface PrivateRow { emirates_id_enc?: string; passport_enc?: string; visa_enc?: string; iban_enc?: string; salary_enc?: string; labour_card_enc?: string; emirates_id_expiry: string | null; passport_expiry: string | null; visa_expiry: string | null; labour_card_expiry: string | null }
interface Db {
  v: 1; seq: number; employees: Employee[]; departments: Department[]; positions: Position[]; leaveTypes: LeaveType[]; holidays: Holiday[]; ledger: LedgerEntry[]; requests: LeaveRequest[];
  attendance: AttendanceRow[]; stages: Stage[]; openings: Opening[]; candidates: Candidate[]; applications: Application[]; categories: ExpenseCategory[]; claims: ExpenseClaim[]; lines: ExpenseLine[];
  docs: HrDocument[]; priv: Record<string, PrivateRow>; notes: HrNotification[]; sheets: PaySheet[]; sheetLines: (PayLine & { sheet_id: string })[]; wps: { sheet_id: string; at: string; count: number; total_fils: number }[];
  settings: { establishment_id: string; bank_routing: string; retention_months: number; weekend_days: number[]; geo_logging: boolean }; seeded: boolean; plain: Record<string, PrivateValues & Partial<PrivateDates>>;
}

const emp = (id: string, o: Partial<Employee>): Employee => ({ id, user_id: null, manager_id: null, department_id: null, position_id: null, number: '', name_en: '', name_ar: '', work_email: '', work_phone: '', mobile: '', nationality: '', status: 'active',
  hire_date: null, end_date: null, contract_type: 'unlimited', probation_end: null, emergency_name: '', emergency_phone: '', anonymised_at: null, version: 1, ...o });

/** Invented people. Phone numbers and IDs follow obviously fake patterns. */
function seedDb(now = new Date()): Db {
  const today = dubaiDate(now); const year = today.slice(0, 4); const mi = Number(today.slice(5, 7));
  const d = (n: number) => addDaysIso(today, n);
  const departments: Department[] = [{ id: 'd-mgmt', name_en: 'Management', name_ar: 'الإدارة', parent_id: null, headcount_target: 2 }, { id: 'd-sales', name_en: 'Sales', name_ar: 'المبيعات', parent_id: null, headcount_target: 5 },
    { id: 'd-hr', name_en: 'HR and admin', name_ar: 'الموارد البشرية', parent_id: null, headcount_target: 2 }, { id: 'd-fin', name_en: 'Finance', name_ar: 'المالية', parent_id: null, headcount_target: 2 }, { id: 'd-ops', name_en: 'Operations', name_ar: 'العمليات', parent_id: null, headcount_target: 4 }];
  const positions: Position[] = [{ id: 'p-md', department_id: 'd-mgmt', title_en: 'Managing director', title_ar: 'المدير العام', headcount_target: 1 }, { id: 'p-sm', department_id: 'd-sales', title_en: 'Sales manager', title_ar: 'مدير مبيعات', headcount_target: 1 },
    { id: 'p-rep', department_id: 'd-sales', title_en: 'Sales executive', title_ar: 'تنفيذي مبيعات', headcount_target: 4 }, { id: 'p-hr', department_id: 'd-hr', title_en: 'HR manager', title_ar: 'مدير موارد بشرية', headcount_target: 1 },
    { id: 'p-acc', department_id: 'd-fin', title_en: 'Accountant', title_ar: 'محاسب', headcount_target: 2 }, { id: 'p-wh', department_id: 'd-ops', title_en: 'Warehouse operator', title_ar: 'مشغل مستودع', headcount_target: 3 }];
  const employees: Employee[] = [
    emp('e-hamad', { user_id: 'u-hamad', number: 'E-001', name_en: 'Hamad Al Suwaidi', name_ar: 'حمد السويدي', department_id: 'd-mgmt', position_id: 'p-md', work_email: 'hamad@demo.example', nationality: 'AE', hire_date: '2018-01-15', mobile: '0500000001' }),
    emp('e-noura', { user_id: 'u-noura', number: 'E-002', name_en: 'Noura Al Kaabi', name_ar: 'نورة الكعبي', manager_id: 'e-hamad', department_id: 'd-mgmt', position_id: 'p-md', work_email: 'noura@demo.example', nationality: 'AE', hire_date: '2018-03-01', mobile: '0500000002' }),
    emp('e-karim', { user_id: 'u-karim', number: 'E-003', name_en: 'Karim Haddad', name_ar: 'كريم حداد', manager_id: 'e-hamad', department_id: 'd-sales', position_id: 'p-sm', work_email: 'karim@demo.example', nationality: 'LB', hire_date: '2019-06-01', mobile: '0500000003', emergency_name: 'Rana Haddad', emergency_phone: '0500000103' }),
    emp('e-layla', { user_id: 'u-layla', number: 'E-004', name_en: 'Layla Mansour', name_ar: 'ليلى منصور', manager_id: 'e-hamad', department_id: 'd-sales', position_id: 'p-sm', work_email: 'layla@demo.example', nationality: 'JO', hire_date: '2020-02-10', mobile: '0500000004' }),
    emp('e-maya', { user_id: 'u-maya', number: 'E-005', name_en: 'Maya Joseph', name_ar: 'مايا جوزيف', manager_id: 'e-karim', department_id: 'd-sales', position_id: 'p-rep', work_email: 'maya@demo.example', nationality: 'IN', hire_date: '2022-03-01', mobile: '0500000005', emergency_name: 'Anil Joseph', emergency_phone: '0500000105' }),
    emp('e-omar', { user_id: 'u-omar', number: 'E-006', name_en: 'Omar Farouk', name_ar: 'عمر فاروق', manager_id: 'e-karim', department_id: 'd-sales', position_id: 'p-rep', work_email: 'omar@demo.example', nationality: 'EG', hire_date: '2022-05-01', mobile: '0500000006' }),
    emp('e-sana', { user_id: 'u-sana', number: 'E-007', name_en: 'Sana Iqbal', name_ar: 'سناء إقبال', manager_id: 'e-karim', department_id: 'd-sales', position_id: 'p-rep', work_email: 'sana@demo.example', nationality: 'PK', hire_date: d(-100), status: 'probation', probation_end: d(80), mobile: '0500000007' }),
    emp('e-dana', { user_id: 'u-dana', number: 'E-008', name_en: 'Dana Al Marri', name_ar: 'دانة المري', manager_id: 'e-hamad', department_id: 'd-hr', position_id: 'p-hr', work_email: 'dana@demo.example', nationality: 'AE', hire_date: '2021-09-01', mobile: '0500000008' }),
    emp('e-fatma', { number: 'E-009', name_en: 'Fatma Rahman', name_ar: 'فاطمة رحمن', manager_id: 'e-noura', department_id: 'd-fin', position_id: 'p-acc', work_email: 'fatma@demo.example', nationality: 'BD', hire_date: '2021-01-10', mobile: '0500000009' }),
    emp('e-ravi', { number: 'E-010', name_en: 'Ravi Menon', name_ar: 'رافي مينون', manager_id: 'e-layla', department_id: 'd-ops', position_id: 'p-wh', work_email: '', nationality: 'IN', hire_date: '2020-07-01', mobile: '0500000010', contract_type: 'limited' }),
    emp('e-yusuf', { number: 'E-011', name_en: 'Yusuf Demir', name_ar: '', manager_id: 'e-layla', department_id: 'd-ops', position_id: 'p-wh', nationality: 'TR', hire_date: '2019-01-05', end_date: '2020-12-31', status: 'left' }),
  ];
  const leaveTypes: LeaveType[] = [
    { id: 'lt-annual', code: 'annual', name_en: 'Annual leave', name_ar: 'إجازة سنوية', annual_days: 30, paid: true, carry_cap: 5, allow_half: true, requires_doc: false, active: true },
    { id: 'lt-sick', code: 'sick', name_en: 'Sick leave', name_ar: 'إجازة مرضية', annual_days: 15, paid: true, carry_cap: 0, allow_half: false, requires_doc: true, active: true },
    { id: 'lt-unpaid', code: 'unpaid', name_en: 'Unpaid leave', name_ar: 'إجازة بدون راتب', annual_days: 0, paid: false, carry_cap: 0, allow_half: true, requires_doc: false, active: true },
    { id: 'lt-maternity', code: 'maternity', name_en: 'Maternity leave', name_ar: 'إجازة وضع', annual_days: 0, paid: true, carry_cap: 0, allow_half: false, requires_doc: true, active: true },
    { id: 'lt-hajj', code: 'hajj', name_en: 'Hajj leave', name_ar: 'إجازة حج', annual_days: 0, paid: false, carry_cap: 0, allow_half: false, requires_doc: true, active: true },
  ];
  // public holidays are set by the company each year (Islamic dates move): these are placeholders to edit
  const holidays: Holiday[] = [{ day: `${year}-12-02`, name_en: 'National Day (placeholder)', name_ar: 'اليوم الوطني (مثال)' }, { day: `${year}-12-03`, name_en: 'National Day holiday (placeholder)', name_ar: 'عطلة اليوم الوطني (مثال)' }, { day: `${Number(year) + 1}-01-01`, name_en: 'New Year', name_ar: 'رأس السنة' }];
  const ledger: LedgerEntry[] = []; let seq = 1000; const nid = (p: string) => `${p}-${++seq}`;
  for (const e of employees.filter((x) => x.status !== 'left')) for (let m = 1; m <= mi; m++) for (const t of leaveTypes.filter((x) => x.paid && x.annual_days > 0)) {
    const at = `${year}-${String(m).padStart(2, '0')}-01`; if (e.hire_date && e.hire_date > at.slice(0, 7) + '-28') continue;
    ledger.push({ id: nid('lg'), employee_id: e.id, leave_type_id: t.id, days: monthlyAccrual(t.annual_days), kind: 'accrual', ref: `acc:${year}-${String(m).padStart(2, '0')}`, at, note: '' });
  }
  const nextMon = (() => { let x = d(7); while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = addDaysIso(x, 1); return x; })();
  const requests: LeaveRequest[] = [
    { id: 'lr-1', employee_id: 'e-maya', leave_type_id: 'lt-annual', start_date: nextMon, end_date: addDaysIso(nextMon, 1), half: null, days: 2, reason: 'Family visit', status: 'approved', approver_id: 'e-karim', decided_by: 'u-karim', decided_at: day(now, -2), decision_note: '', version: 2 },
    { id: 'lr-2', employee_id: 'e-omar', leave_type_id: 'lt-annual', start_date: addDaysIso(nextMon, 14), end_date: addDaysIso(nextMon, 16), half: null, days: 3, reason: '', status: 'pending', approver_id: 'e-karim', decided_by: null, decided_at: null, decision_note: '', version: 1 },
    { id: 'lr-3', employee_id: 'e-sana', leave_type_id: 'lt-sick', start_date: nextMon, end_date: nextMon, half: null, days: 1, reason: 'Doctor appointment', status: 'pending', approver_id: 'e-karim', decided_by: null, decided_at: null, decision_note: '', version: 1 },
  ];
  ledger.push({ id: nid('lg'), employee_id: 'e-maya', leave_type_id: 'lt-annual', days: -2, kind: 'usage', ref: 'req:lr-1', at: today, note: 'approved leave' });
  const attendance: AttendanceRow[] = [];
  for (const e of ['e-maya', 'e-omar', 'e-karim', 'e-sana', 'e-dana']) for (let k = 1; k <= 4; k++) { const dd = d(-k); const dow = new Date(`${dd}T00:00:00Z`).getUTCDay(); if (UAE_WEEKEND.includes(dow)) continue;
    attendance.push({ id: nid('at'), employee_id: e, check_in: `${dd}T05:${e === 'e-omar' ? '20' : '00'}:00Z`, check_out: `${dd}T14:05:00Z`, source: e === 'e-maya' ? 'mobile' : 'web', note: '' }); }
  const stages: Stage[] = [['New', 'جديد', 'open'], ['Screening', 'فرز', 'open'], ['Interview 1', 'مقابلة أولى', 'open'], ['Interview 2', 'مقابلة ثانية', 'open'], ['Offer', 'عرض', 'open'], ['Hired', 'تم التعيين', 'hired'], ['Rejected', 'مرفوض', 'rejected']]
    .map(([en, ar, kind], i) => ({ id: `rs-${i + 1}`, name_en: en as string, name_ar: ar as string, position: i + 1, kind: kind as Stage['kind'] }));
  const openings: Opening[] = [{ id: 'op-1', title_en: 'Sales executive', title_ar: 'تنفيذي مبيعات', department_id: 'd-sales', headcount: 2, status: 'open', description: 'B2B accounts in Dubai and Sharjah.' },
    { id: 'op-2', title_en: 'Warehouse operator', title_ar: 'مشغل مستودع', department_id: 'd-ops', headcount: 1, status: 'open', description: 'Night shift.' }];
  const candidates: Candidate[] = [['c-1', 'Aisha Noor', 'aisha@mail.example'], ['c-2', 'Bilal Chaudhry', 'bilal@mail.example'], ['c-3', 'Chen Wei', 'chen@mail.example'], ['c-4', 'Dalia Saad', 'dalia@mail.example']]
    .map(([id, name, email]) => ({ id: id as string, name: name as string, email: email as string, phone: '0500000200', source: 'careers page', consent_at: day(now, -9), anonymised_at: null }));
  const applications: Application[] = [['a-1', 'op-1', 'c-1', 'rs-3'], ['a-2', 'op-1', 'c-2', 'rs-2'], ['a-3', 'op-1', 'c-3', 'rs-1'], ['a-4', 'op-2', 'c-4', 'rs-5']]
    .map(([id, o, c, s]) => ({ id: id as string, opening_id: o as string, candidate_id: c as string, stage_id: s as string, rating: null, notes: '', rejected_reason: '', hired_employee_id: null, version: 1, applied_at: day(now, -7) }));
  const categories: ExpenseCategory[] = [{ id: 'xc-1', name_en: 'Travel', name_ar: 'سفر' }, { id: 'xc-2', name_en: 'Meals', name_ar: 'وجبات' }, { id: 'xc-3', name_en: 'Supplies', name_ar: 'مستلزمات' }, { id: 'xc-4', name_en: 'Other', name_ar: 'أخرى' }];
  const claims: ExpenseClaim[] = [
    { id: 'xcl-1', employee_id: 'e-maya', title: 'Client visit Abu Dhabi', status: 'submitted', total_fils: 37_050, decided_by: null, decided_at: null, decision_note: '', paid_at: null, version: 3, created_at: day(now, -3) },
    { id: 'xcl-2', employee_id: 'e-omar', title: 'Printer paper', status: 'draft', total_fils: 8_500, decided_by: null, decided_at: null, decision_note: '', paid_at: null, version: 2, created_at: day(now, -1) },
    { id: 'xcl-3', employee_id: 'e-karim', title: 'Team lunch', status: 'approved', total_fils: 54_000, decided_by: 'u-hamad', decided_at: day(now, -4), decision_note: '', paid_at: null, version: 4, created_at: day(now, -8) },
  ];
  const lines: ExpenseLine[] = [
    { id: 'xl-1', claim_id: 'xcl-1', category_id: 'xc-1', spent_on: d(-4), description: 'Taxi', amount_fils: 15_000, vat_fils: 714, receipt_path: '' }, { id: 'xl-2', claim_id: 'xcl-1', category_id: 'xc-2', spent_on: d(-4), description: 'Lunch', amount_fils: 22_050, vat_fils: 0, receipt_path: '' },
    { id: 'xl-3', claim_id: 'xcl-2', category_id: 'xc-3', spent_on: d(-2), description: 'Paper reams', amount_fils: 8_500, vat_fils: 405, receipt_path: '' }, { id: 'xl-4', claim_id: 'xcl-3', category_id: 'xc-2', spent_on: d(-9), description: 'Team lunch', amount_fils: 54_000, vat_fils: 2_571, receipt_path: '' },
  ];
  const docs: HrDocument[] = [{ id: 'dc-1', employee_id: 'e-maya', type: 'contract', name: 'Employment contract.pdf', storage_path: '', expires_on: null, restricted: true }, { id: 'dc-2', employee_id: 'e-maya', type: 'certificate', name: 'Sales training certificate.pdf', storage_path: '', expires_on: null, restricted: false }];
  const plain: Db['plain'] = {
    'e-maya': { salary: '9000', iban: 'AE070331234567890123456', emirates_id: '784-2000-0000001-1', labour_card: '12345678901234', visa_expiry: d(25), passport_expiry: d(400), emirates_id_expiry: d(300), labour_card_expiry: d(200) },
    'e-omar': { salary: '8000', iban: 'AE070331234567890123457', emirates_id: '784-2000-0000002-2', labour_card: '12345678901235', emirates_id_expiry: d(80), visa_expiry: d(500), passport_expiry: d(900) },
    'e-karim': { salary: '18000', allowances: '3000', iban: 'AE070331234567890123458', labour_card: '12345678901236', visa_expiry: d(700), emirates_id_expiry: d(600), passport_expiry: d(800) },
    'e-ravi': { salary: '3200', iban: 'AE070331234567890123459', labour_card: '12345678901237', passport_expiry: d(-10), visa_expiry: d(150), emirates_id_expiry: d(150) },
    'e-fatma': { salary: '7000', visa_expiry: d(200), emirates_id_expiry: d(220), passport_expiry: d(1000) },
  };
  return { v: 1, seq, employees, departments, positions, leaveTypes, holidays, ledger, requests, attendance, stages, openings, candidates, applications, categories, claims, lines, docs, priv: {}, notes: [], sheets: [], sheetLines: [], wps: [],
    settings: { establishment_id: '1234567', bank_routing: '987654321', retention_months: 24, weekend_days: [...UAE_WEEKEND], geo_logging: false }, seeded: false, plain };
}
function day(now: Date, n: number) { return new Date(now.getTime() + n * 86_400_000).toISOString(); }

let db: Db = load();
function load(): Db {
  try { const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null; if (raw) { const p = JSON.parse(raw) as Db; if (p.v === 1) return p; } } catch { /* start fresh */ }
  return seedDb();
}
function save() { try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* blocked */ } notifyChange(); }
/** Final pay sheets and their first salary-file export, as totals only: the demo ledger derives its payroll entries from this. */
export function payrollFeed() {
  return db.sheets.filter((s) => s.status === 'final').map((s) => { const ls = db.sheetLines.filter((l) => l.sheet_id === s.id); return { id: s.id, month: s.month, gross_fils: ls.reduce((n, l) => n + l.basic_fils + l.allowances_fils, 0), deductions_fils: ls.reduce((n, l) => n + l.deductions_fils, 0), paid_at: db.wps.filter((w) => w.sheet_id === s.id).map((w) => w.at).sort()[0] ?? null }; });
}
export function resetHr(now = new Date()) { db = seedDb(now); ready = null; talent.reset(); save(); }
let ready: Promise<void> | null = null;
/** Encrypts the demo values on first use so the stored record only ever holds ciphertext. */
function init(): Promise<void> {
  if (!ready) ready = (async () => {
    if (db.seeded) return;
    for (const [eid, v] of Object.entries(db.plain)) { await putPrivate(eid, { salary: v.salary, allowances: v.allowances, iban: v.iban, emirates_id: v.emirates_id, labour_card: v.labour_card, passport: v.passport, visa: v.visa }, v); }
    db.plain = {}; db.seeded = true; save();
  })();
  return ready;
}
const aad = (employeeId: string, field: string) => `employee:${employeeId}:${field}`;
async function putPrivate(employeeId: string, values: PrivateValues, dates: Partial<PrivateDates>) {
  const row: PrivateRow = db.priv[employeeId] ?? { emirates_id_expiry: null, passport_expiry: null, visa_expiry: null, labour_card_expiry: null };
  for (const f of PRIVATE_FIELDS) { const v = values[f]; if (v === undefined) continue; (row as unknown as Record<string, unknown>)[`${f}_enc`] = v === '' ? undefined : `enc:${await encryptField(v, DEMO_KEY, aad(employeeId, f))}`; }
  for (const k of ['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry'] as const) { const v = dates[k]; if (v !== undefined) { if (v !== null && !isValidIsoDate(v)) throw new ApiError('INVALID_INPUT', k); row[k] = v; } }
  db.priv[employeeId] = row;
}

// ---------------------------------------------------------------- who is calling
const clone = <T,>(x: T): T => structuredClone(x);
let nseq = 0; const nid = (p: string) => `${p}-${Date.now().toString(36)}${(++nseq).toString(36)}${++db.seq}`;
function who() {
  const h = hrHost(); const mine = db.employees.find((e) => e.user_id === h.userId && !e.anonymised_at) ?? null;
  const isHr = h.isAdmin || h.can('employee', 'view_all');
  return { h, mineId: mine?.id ?? null, isHr, viewer: { employeeId: mine?.id ?? null, isHr } };
}
const cal = (): Calendar => ({ weekend: db.settings.weekend_days, holidays: new Set(db.holidays.map((x) => x.day)) });
const seeEmp = (id: string) => { const w = who(); return canSeeEmployee(db.employees, w.viewer, id); };
const need = (ok: boolean) => { if (!ok) throw new ApiError('FORBIDDEN'); };
const todayIso = () => dubaiDate(new Date());

function notify(userId: string | null | undefined, kind: string, key: string, payload: Record<string, unknown>) {
  if (!userId || db.notes.some((n) => n.user_id === userId && n.kind === kind && n.key === key)) return 0;
  db.notes.push({ id: nid('hn'), user_id: userId, kind, key, payload, at: new Date().toISOString(), read: false }); return 1;
}

function expiryList(today: string) {
  const out: { employee_id: string; name: string; doc: ExpiryDoc; expires_on: string; days_left: number }[] = [];
  for (const e of db.employees) { if (e.status === 'left' || e.anonymised_at) continue; const p = db.priv[e.id]; if (!p) continue;
    for (const doc of EXPIRY_DOCS) { const exp = p[`${doc}_expiry`]; if (exp) out.push({ employee_id: e.id, name: e.name_en, doc, expires_on: exp, days_left: daysBetween(today, exp) }); } }
  return out.sort((a, b) => a.days_left - b.days_left);
}

// payroll decrypts only the two values the file needs, and the read is logged
async function readForPayroll(employeeId: string): Promise<{ iban?: string; labour_card?: string }> {
  const w = who(); w.h.audit('read', 'employee_private', employeeId, 'iban,labour_card'); const p = db.priv[employeeId]; const out: { iban?: string; labour_card?: string } = {};
  if (p?.iban_enc) out.iban = await decryptField(p.iban_enc.slice(4), DEMO_KEY, aad(employeeId, 'iban')); if (p?.labour_card_enc) out.labour_card = await decryptField(p.labour_card_enc.slice(4), DEMO_KEY, aad(employeeId, 'labour_card')); return out;
}

const talent = makeTalent({ db: () => db as never, ready: () => init(), can: (o, a) => hrHost().can(o as never, a as never), isHr: () => who().isHr, signedIn: () => hrHost().userId !== null && hrHost().userId !== undefined, changed: () => save() });
export const fakeHr: HrApi = {
  talent,
  async me() { await init(); const w = who(); return { employeeId: w.mineId, isHr: w.isHr, canEditEmployees: w.h.can('employee', 'edit'), canPrivate: w.h.can('hr_private', 'read'), canRecruit: w.h.can('recruitment', 'read'), canPayroll: w.h.can('payroll', 'read') } satisfies HrMe; },
  async directory() { await init(); const w = who(); if (!w.mineId && !w.isHr) return []; return clone(db.employees.filter((e) => e.status !== 'left')); },
  async employees() { await init(); return clone(db.employees.filter((e) => seeEmp(e.id))); },
  async saveEmployee(id, patch, version) {
    await init(); const w = who(); need(w.h.can('employee', id ? 'edit' : 'create'));
    const allowed = ['user_id', 'manager_id', 'department_id', 'position_id', 'number', 'name_en', 'name_ar', 'work_email', 'work_phone', 'mobile', 'nationality', 'status', 'hire_date', 'end_date', 'contract_type', 'probation_end', 'emergency_name', 'emergency_phone'];
    for (const k of Object.keys(patch)) if (!allowed.includes(k)) throw new ApiError('INVALID_INPUT', k);
    if (patch.manager_id && !db.employees.some((e) => e.id === patch.manager_id)) throw new ApiError('INVALID_INPUT', 'manager_id');
    if (id && wouldCycle(db.employees, id, patch.manager_id ?? null)) throw new ApiError('MANAGER_CYCLE');
    for (const k of ['hire_date', 'end_date', 'probation_end'] as const) { const v = patch[k]; if (v && !isValidIsoDate(v)) throw new ApiError('INVALID_INPUT', k); }
    const next = { ...(id ? db.employees.find((e) => e.id === id) : null), ...patch } as Employee;
    if (next.hire_date && next.end_date && next.end_date < next.hire_date) throw new ApiError('INVALID_INPUT', 'end_date');
    if (patch.number && db.employees.some((e) => e.number === patch.number && e.id !== id)) throw new ApiError('INVALID_INPUT', 'number');
    if (!id) {
      if (!patch.name_en?.trim()) throw new ApiError('INVALID_INPUT', 'name_en');
      const e = emp(nid('e'), { ...patch, name_en: patch.name_en.trim() }); db.employees.push(e); w.h.audit('create', 'employee', e.id); save(); return e.id;
    }
    const cur = db.employees.find((e) => e.id === id); if (!cur) throw new ApiError('NOT_FOUND');
    if (version !== undefined && cur.version !== version) throw new ApiError('STALE_VERSION');
    Object.assign(cur, patch, { version: cur.version + 1 }); w.h.audit('update', 'employee', cur.id, Object.keys(patch).join(',')); save(); return cur.id;
  },
  async departments() { await init(); return clone(db.departments); },
  async saveDepartment(id, patch) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); const name = (patch.name_en ?? (id ? db.departments.find((d) => d.id === id)?.name_en : '') ?? '').trim(); if (!name) throw new ApiError('INVALID_INPUT', 'name_en');
    if (db.departments.some((d) => d.name_en.toLowerCase() === name.toLowerCase() && d.id !== id)) throw new ApiError('DUPLICATE_NAME'); if (patch.parent_id && (patch.parent_id === id || !db.departments.some((d) => d.id === patch.parent_id))) throw new ApiError('INVALID_INPUT', 'parent_id');
    if (patch.headcount_target != null && patch.headcount_target < 0) throw new ApiError('INVALID_INPUT', 'values');
    if (!id) { const d = { id: nid('d'), name_en: name, name_ar: patch.name_ar ?? '', parent_id: patch.parent_id ?? null, headcount_target: patch.headcount_target ?? null }; db.departments.push(d); w.h.audit('create', 'department', d.id); save(); return d.id; }
    const d = db.departments.find((x) => x.id === id); if (!d) throw new ApiError('NOT_FOUND'); Object.assign(d, patch, { name_en: name }); w.h.audit('update', 'department', id); save(); return id;
  },
  async deleteDepartment(id) { await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); if (!db.departments.some((d) => d.id === id)) throw new ApiError('NOT_FOUND'); if (db.employees.some((e) => e.department_id === id) || db.departments.some((d) => d.parent_id === id)) throw new ApiError('IN_USE'); db.departments = db.departments.filter((d) => d.id !== id); save(); },
  async savePosition(id, patch) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); const title = (patch.title_en ?? (id ? db.positions.find((p) => p.id === id)?.title_en : '') ?? '').trim(); if (!title) throw new ApiError('INVALID_INPUT', 'title_en');
    if (patch.department_id && !db.departments.some((d) => d.id === patch.department_id)) throw new ApiError('INVALID_INPUT', 'department_id'); if (patch.headcount_target != null && patch.headcount_target < 0) throw new ApiError('INVALID_INPUT', 'values');
    if (!id) { const p = { id: nid('p'), department_id: patch.department_id ?? null, title_en: title, title_ar: patch.title_ar ?? '', headcount_target: patch.headcount_target ?? null }; db.positions.push(p); save(); return p.id; }
    const p = db.positions.find((x) => x.id === id); if (!p) throw new ApiError('NOT_FOUND'); Object.assign(p, patch, { title_en: title }); save(); return id;
  },
  async deletePosition(id) { await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); if (!db.positions.some((p) => p.id === id)) throw new ApiError('NOT_FOUND'); if (db.employees.some((e) => e.position_id === id)) throw new ApiError('IN_USE'); db.positions = db.positions.filter((p) => p.id !== id); save(); },
  async setHoliday(day, name_en, name_ar) { await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); if (!isValidIsoDate(day) || !name_en.trim()) throw new ApiError('INVALID_INPUT', 'holiday'); db.holidays = [...db.holidays.filter((h) => h.day !== day), { day, name_en: name_en.trim(), name_ar }].sort((a, b) => a.day.localeCompare(b.day)); save(); },
  async deleteHoliday(day) { await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); db.holidays = db.holidays.filter((h) => h.day !== day); save(); },
  async hrSettings() { await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit') || w.h.can('payroll', 'read')); return clone(db.settings); },
  async saveHrSettings(patch) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); const n = { ...db.settings, ...patch };
    if (!n.weekend_days.length || n.weekend_days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new ApiError('INVALID_INPUT', 'weekend_days'); if (!/^\d{0,13}$/.test(n.establishment_id)) throw new ApiError('INVALID_INPUT', 'establishment_id');
    if (typeof n.geo_logging !== 'boolean') throw new ApiError('INVALID_INPUT', 'geo_logging'); if (!/^(\d{9})?$/.test(n.bank_routing)) throw new ApiError('INVALID_INPUT', 'bank_routing'); if (!Number.isInteger(n.retention_months) || n.retention_months < 0 || n.retention_months > 240) throw new ApiError('INVALID_INPUT', 'values');
    db.settings = { ...n, weekend_days: [...n.weekend_days] }; w.h.audit('update', 'hr_setting', 'hr', 'HR settings changed'); save();
  },
  async positions() { await init(); return clone(db.positions); },

  // ---- sensitive
  async readPrivate(employeeId, fields) {
    await init(); const w = who(); if (!db.employees.some((e) => e.id === employeeId)) throw new ApiError('NOT_FOUND');
    need(w.h.isAdmin || w.h.can('hr_private', 'read') || employeeId === w.mineId);
    w.h.audit('read', 'employee_private', employeeId, fields.join(','));
    const p = db.priv[employeeId]; const out: PrivateValues & Partial<PrivateDates> = {}; if (!p) return out;
    for (const f of fields) { const tok = (p as unknown as Record<string, string | undefined>)[`${f}_enc`]; if (tok) (out as Record<string, string>)[f] = await decryptField(tok.slice(4), DEMO_KEY, aad(employeeId, f)); }
    return out;
  },
  async savePrivate(employeeId, values, dates = {}) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('hr_private', 'edit')); if (!db.employees.some((e) => e.id === employeeId)) throw new ApiError('NOT_FOUND');
    for (const k of Object.keys(values)) if (!PRIVATE_FIELDS.includes(k as keyof PrivateValues)) throw new ApiError('INVALID_INPUT', k);
    await putPrivate(employeeId, values, dates); w.h.audit('update', 'employee_private', employeeId, `fields: ${[...Object.keys(values), ...Object.keys(dates)].join(',')}`); save();
  },
  async expiryDates(employeeId) { await init(); if (!seeEmp(employeeId)) return null; const p = db.priv[employeeId]; return p ? { emirates_id_expiry: p.emirates_id_expiry, passport_expiry: p.passport_expiry, visa_expiry: p.visa_expiry, labour_card_expiry: p.labour_card_expiry } : null; },
  async expiryOverview(today = todayIso()) { await init(); return expiryList(today).filter((r) => seeEmp(r.employee_id)).filter((r) => r.days_left <= 90); },
  async expirySweep(today = todayIso()) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); let n = 0;
    const hrIds = w.h.holders('employee', 'view_all');
    const recipients = (owner: string | null) => new Set([...hrIds, ...(owner ? [owner] : [])]);
    for (const r of expiryList(today)) { const thr = expiryThreshold(r.days_left); if (thr === null) continue; const owner = db.employees.find((e) => e.id === r.employee_id)?.user_id ?? null;
      for (const uid of recipients(owner)) n += notify(uid, 'hr_expiry', `${r.employee_id}:${r.doc}:${thr}`, { employee_id: r.employee_id, document: r.doc, expires_on: r.expires_on, days_left: r.days_left, name: r.name }); }
    save(); return n;
  },
  async notifications() { await init(); const w = who(); return clone(db.notes.filter((n) => n.user_id === w.h.userId).sort((a, b) => b.at.localeCompare(a.at))); },
  async markRead(id) { const w = who(); const n = db.notes.find((x) => x.id === id && x.user_id === w.h.userId); if (n) { n.read = true; save(); } },
  async gratuity(employeeId) {
    await init(); const w = who(); need(w.isHr || employeeId === w.mineId); const e = db.employees.find((x) => x.id === employeeId); if (!e?.hire_date) return null;
    const salary = (await fakeHr.readPrivate(employeeId, ['salary'])).salary; if (!salary) return null;
    return gratuityStub(e.hire_date, e.end_date ?? todayIso(), Math.round(Number(salary) * 100));
  },

  // ---- leave
  async leaveTypes(all = false) { await init(); return clone(db.leaveTypes.filter((t) => all || t.active)); },
  async saveLeaveType(id, patch) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit'));
    if (!id && (!/^[a-z][a-z0-9_]{1,29}$/.test(String((patch as { code?: string }).code ?? '')) || !(patch.name_en ?? '').trim())) throw new ApiError('INVALID_INPUT', 'code');
    if (!id && db.leaveTypes.some((t) => t.code === (patch as { code?: string }).code)) throw new ApiError('DUPLICATE_CODE'); const { code: _c, ...rest } = patch as { code?: string } & typeof patch;
    if ((rest.annual_days ?? 0) < 0 || (rest.annual_days ?? 0) > 365 || (rest.carry_cap ?? 0) < 0) throw new ApiError('INVALID_INPUT', 'values');
    if (!id) { const t: LeaveType = { id: nid('lt'), code: (patch as { code: string }).code, name_en: patch.name_en!.trim(), name_ar: patch.name_ar ?? '', annual_days: patch.annual_days ?? 0, paid: patch.paid ?? true, carry_cap: patch.carry_cap ?? 0, allow_half: patch.allow_half ?? true, requires_doc: patch.requires_doc ?? false, active: patch.active ?? true }; db.leaveTypes.push(t); save(); return t.id; }
    const t = db.leaveTypes.find((x) => x.id === id); if (!t) throw new ApiError('NOT_FOUND'); Object.assign(t, rest); save(); return id;
  },
  async carryForward(year) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ApiError('INVALID_INPUT', 'year'); let n = 0; const end = `${year}-12-31`;
    for (const t of db.leaveTypes.filter((x) => x.active && x.paid && x.annual_days > 0)) for (const e of db.employees.filter((x) => x.status !== 'left')) {
      const bal = ledgerBalance(db.ledger.filter((l) => l.at <= end), e.id, t.id); const ref = `exp:${year}`; if (bal > t.carry_cap && !db.ledger.some((l) => l.employee_id === e.id && l.leave_type_id === t.id && l.ref === ref)) { db.ledger.push({ id: nid('lg'), employee_id: e.id, leave_type_id: t.id, days: -Math.round((bal - t.carry_cap) * 100) / 100, kind: 'expiry', ref, at: end, note: 'above the carry-over cap' }); n++; }
    }
    save(); return n;
  },
  async holidays() { await init(); return clone(db.holidays); },
  async balances(employeeId) { await init(); if (!seeEmp(employeeId)) throw new ApiError('NOT_FOUND'); return db.leaveTypes.filter((t) => t.active && t.paid && t.annual_days > 0).map((type) => ({ type: clone(type), balance: ledgerBalance(db.ledger, employeeId, type.id) })); },
  async ledger(employeeId) { await init(); if (!seeEmp(employeeId)) throw new ApiError('NOT_FOUND'); return clone(db.ledger.filter((l) => l.employee_id === employeeId).sort((a, b) => b.at.localeCompare(a.at))); },
  async leaveRequests() { await init(); return clone(db.requests.filter((r) => seeEmp(r.employee_id)).sort((a, b) => b.start_date.localeCompare(a.start_date))); },
  async requestLeave(input) {
    await init(); const w = who(); const empId = input.employee_id ?? w.mineId; if (!empId) throw new ApiError('FORBIDDEN');
    if (empId !== w.mineId) need(w.h.can('employee', 'edit'));
    const e = db.employees.find((x) => x.id === empId && x.status !== 'left'); if (!e) throw new ApiError('NOT_FOUND');
    const type = db.leaveTypes.find((t) => t.id === input.leave_type_id && t.active); if (!type) throw new ApiError('INVALID_INPUT', 'leave_type_id');
    const end = input.end_date || input.start_date;
    const res = checkLeaveRequest({ start: input.start_date, end, half: input.half ?? null, type }, { cal: cal(), balance: ledgerBalance(db.ledger, empId, type.id),
      pendingDays: db.requests.filter((r) => r.employee_id === empId && r.leave_type_id === type.id && r.status === 'pending').reduce((s, r) => s + r.days, 0), existing: db.requests.filter((r) => r.employee_id === empId) });
    if ('code' in res) throw new ApiError(res.code, res.detail);
    const r: LeaveRequest = { id: nid('lr'), employee_id: empId, leave_type_id: type.id, start_date: input.start_date, end_date: end, half: input.half ?? null, days: res.days, reason: input.reason ?? '', status: 'pending', approver_id: e.manager_id, decided_by: null, decided_at: null, decision_note: '', version: 1 };
    db.requests.push(r); w.h.audit('create', 'leave_request', r.id);
    notify(db.employees.find((x) => x.id === e.manager_id)?.user_id, 'hr_leave_request', `req:${r.id}`, { request_id: r.id }); save(); return r.id;
  },
  async decideLeave(id, decision, note = '', version) {
    await init(); const w = who(); const r = db.requests.find((x) => x.id === id); if (!r || !seeEmp(r.employee_id)) throw new ApiError('NOT_FOUND');
    if (version !== undefined && r.version !== version) throw new ApiError('STALE_VERSION');
    const type = db.leaveTypes.find((t) => t.id === r.leave_type_id)!; const stamp = { decided_by: w.h.userId, decided_at: new Date().toISOString() };
    if (decision === 'cancel') {
      if (r.employee_id !== w.mineId && !w.isHr) throw new ApiError('FORBIDDEN');
      if (r.status !== 'pending' && r.status !== 'approved') throw new ApiError('INVALID_STATE', r.status);
      if (r.status === 'approved' && type.paid && type.annual_days > 0 && !db.ledger.some((l) => l.ref === `rev:${r.id}`)) db.ledger.push({ id: nid('lg'), employee_id: r.employee_id, leave_type_id: r.leave_type_id, days: r.days, kind: 'reversal', ref: `rev:${r.id}`, at: todayIso(), note: 'cancelled leave' });
      Object.assign(r, stamp, { status: 'cancelled', version: r.version + 1 }); w.h.audit('update', 'leave_request', r.id, 'cancelled'); save(); return;
    }
    if (decision !== 'approve' && decision !== 'reject') throw new ApiError('INVALID_INPUT', 'decision');
    if (!canApproveFor(db.employees, w.viewer, r.employee_id)) throw new ApiError('FORBIDDEN');
    if (r.status !== 'pending') throw new ApiError('INVALID_STATE', r.status);
    if (decision === 'reject' && !note.trim()) throw new ApiError('REASON_REQUIRED');
    if (decision === 'approve' && type.paid && type.annual_days > 0) {
      const bal = ledgerBalance(db.ledger, r.employee_id, type.id); if (r.days > bal) throw new ApiError('INSUFFICIENT_BALANCE', String(bal));
      if (!db.ledger.some((l) => l.ref === `req:${r.id}`)) db.ledger.push({ id: nid('lg'), employee_id: r.employee_id, leave_type_id: type.id, days: -r.days, kind: 'usage', ref: `req:${r.id}`, at: todayIso(), note: 'approved leave' });
    }
    Object.assign(r, stamp, { status: decision === 'approve' ? 'approved' : 'rejected', decision_note: note, version: r.version + 1 });
    notify(db.employees.find((x) => x.id === r.employee_id)?.user_id, 'hr_leave_decision', `dec:${r.id}:${decision}`, { request_id: r.id, decision });
    w.h.audit('update', 'leave_request', r.id, decision); save();
  },
  async accrue(month) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); const m = monthStart(month); let n = 0;
    for (const t of db.leaveTypes.filter((x) => x.active && x.paid && x.annual_days > 0)) for (const e of db.employees.filter((x) => x.status !== 'left')) {
      if (e.hire_date && e.hire_date > addDaysIso(monthStart(addDaysIso(m, 32)), -1)) continue; const ref = `acc:${m.slice(0, 7)}`;
      if (db.ledger.some((l) => l.employee_id === e.id && l.leave_type_id === t.id && l.ref === ref)) continue;
      db.ledger.push({ id: nid('lg'), employee_id: e.id, leave_type_id: t.id, days: monthlyAccrual(t.annual_days), kind: 'accrual', ref, at: m, note: '' }); n++;
    }
    save(); return n;
  },
  async adjustLeave(employeeId, typeId, days, note) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); if (!days || !note.trim()) throw new ApiError('INVALID_INPUT', 'adjustment');
    if (!db.employees.some((e) => e.id === employeeId) || !db.leaveTypes.some((t) => t.id === typeId)) throw new ApiError('NOT_FOUND');
    db.ledger.push({ id: nid('lg'), employee_id: employeeId, leave_type_id: typeId, days, kind: 'adjustment', ref: '', at: todayIso(), note }); w.h.audit('update', 'leave_ledger', employeeId, `adjustment ${days} days: ${note}`); save();
  },

  // ---- attendance
  async attendance() { await init(); return clone(db.attendance.filter((a) => seeEmp(a.employee_id)).sort((a, b) => b.check_in.localeCompare(a.check_in))); },
  async checkIn(source = 'web') {
    await init(); const w = who(); if (!w.mineId) throw new ApiError('FORBIDDEN'); if (!['web', 'mobile', 'kiosk', 'manual'].includes(source)) throw new ApiError('INVALID_INPUT', 'source');
    if (db.attendance.some((a) => a.employee_id === w.mineId && !a.check_out)) throw new ApiError('ALREADY_CHECKED_IN');
    const a: AttendanceRow = { id: nid('at'), employee_id: w.mineId, check_in: new Date().toISOString(), check_out: null, source, note: '' };
    if (db.settings.geo_logging) { const g = await currentPosition(); if (g) { a.lat = g.lat; a.lng = g.lng; } }
    db.attendance.push(a); save(); return a.id;
  },
  async kiosk(number) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); const n = number.trim();
    const e = db.employees.find((x) => n !== '' && x.number === n && x.status !== 'left' && !x.anonymised_at); if (!e) throw new ApiError('NOT_FOUND');
    const open = db.attendance.find((x) => x.employee_id === e.id && !x.check_out);
    if (open) open.check_out = new Date().toISOString(); else db.attendance.push({ id: nid('at'), employee_id: e.id, check_in: new Date().toISOString(), check_out: null, source: 'kiosk', note: '' });
    save(); return { name_en: e.name_en, name_ar: e.name_ar, action: open ? 'out' : 'in' };
  },
  async checkOut() { await init(); const w = who(); if (!w.mineId) throw new ApiError('FORBIDDEN'); const a = db.attendance.find((x) => x.employee_id === w.mineId && !x.check_out); if (!a) throw new ApiError('NOT_CHECKED_IN'); a.check_out = new Date().toISOString(); save(); return a.id; },
  async autoclose(hours = 16) {
    await init(); const w = who(); need(w.h.isAdmin || w.h.can('employee', 'edit')); let n = 0;
    for (const a of db.attendance) if (!a.check_out && Date.parse(a.check_in) <= Date.now() - hours * 3_600_000) { a.check_out = new Date(Date.parse(a.check_in) + 8 * 3_600_000).toISOString(); a.note = `${a.note} auto-closed (forgot to check out)`.trim(); n++; }
    save(); return n;
  },

  // ---- recruitment
  async stages() { await init(); need(who().h.can('recruitment', 'read')); return clone(db.stages); },
  async openings() { await init(); need(who().h.can('recruitment', 'read')); return clone(db.openings); },
  async candidates() { await init(); need(who().h.can('recruitment', 'read')); return clone(db.candidates); },
  async applications() { await init(); need(who().h.can('recruitment', 'read')); return clone(db.applications); },
  async saveOpening(id, patch) {
    await init(); need(who().h.can('recruitment', 'edit')); const title = (patch.title_en ?? (id ? db.openings.find((o) => o.id === id)?.title_en : '') ?? '').trim(); if (!title) throw new ApiError('INVALID_INPUT', 'title_en');
    if (patch.department_id && !db.departments.some((d) => d.id === patch.department_id)) throw new ApiError('INVALID_INPUT', 'department_id'); if (patch.status && !['draft', 'open', 'closed'].includes(patch.status)) throw new ApiError('INVALID_INPUT', 'values'); if (patch.headcount != null && patch.headcount < 1) throw new ApiError('INVALID_INPUT', 'values');
    if (!id) { const o: Opening = { id: nid('op'), title_en: title, title_ar: patch.title_ar ?? '', department_id: patch.department_id ?? null, headcount: patch.headcount ?? 1, status: patch.status ?? 'open', description: patch.description ?? '' }; db.openings.push(o); save(); return o.id; }
    const o = db.openings.find((x) => x.id === id); if (!o) throw new ApiError('NOT_FOUND'); Object.assign(o, patch, { title_en: title }); save(); return id;
  },
  async addCandidate(v) {
    await init(); need(who().h.can('recruitment', 'edit')); if (!v.consent) throw new ApiError('CONSENT_REQUIRED'); if (!v.name.trim()) throw new ApiError('INVALID_INPUT', 'name');
    const c: Candidate = { id: nid('c'), name: v.name.trim(), email: v.email ?? '', phone: v.phone ?? '', source: v.source ?? '', consent_at: new Date().toISOString(), anonymised_at: null }; db.candidates.push(c); save(); return c.id;
  },
  async apply(openingId, candidateId) {
    await init(); need(who().h.can('recruitment', 'edit'));
    if (!db.openings.some((o) => o.id === openingId && o.status === 'open') || !db.candidates.some((c) => c.id === candidateId && !c.anonymised_at)) throw new ApiError('NOT_FOUND');
    if (db.applications.some((a) => a.opening_id === openingId && a.candidate_id === candidateId)) throw new ApiError('DUPLICATE_APPLICATION');
    const a: Application = { id: nid('a'), opening_id: openingId, candidate_id: candidateId, stage_id: db.stages[0]!.id, rating: null, notes: '', rejected_reason: '', hired_employee_id: null, version: 1, applied_at: new Date().toISOString() }; db.applications.push(a); save(); return a.id;
  },
  async moveApplication(id, stageId, version, reason = '') {
    await init(); need(who().h.can('recruitment', 'edit')); const a = db.applications.find((x) => x.id === id); if (!a) throw new ApiError('NOT_FOUND'); if (a.version !== version) throw new ApiError('STALE_VERSION');
    const s = db.stages.find((x) => x.id === stageId); if (!s) throw new ApiError('INVALID_INPUT', 'stage'); if (a.hired_employee_id) throw new ApiError('INVALID_STATE', 'hired');
    if (s.kind === 'hired') throw new ApiError('USE_HIRE'); if (s.kind === 'rejected' && !reason.trim()) throw new ApiError('REASON_REQUIRED');
    Object.assign(a, { stage_id: stageId, rejected_reason: s.kind === 'rejected' ? reason : '', version: a.version + 1 }); save();
  },
  async hire(applicationId, hireDate, departmentId = null) {
    await init(); const w = who(); need(w.h.can('recruitment', 'edit') && w.h.can('employee', 'create')); const a = db.applications.find((x) => x.id === applicationId); if (!a) throw new ApiError('NOT_FOUND');
    if (a.hired_employee_id) throw new ApiError('INVALID_STATE', 'hired'); if (!isValidIsoDate(hireDate)) throw new ApiError('INVALID_INPUT', 'hire_date');
    const c = db.candidates.find((x) => x.id === a.candidate_id)!; const hs = db.stages.find((s) => s.kind === 'hired'); if (!hs) throw new ApiError('INVALID_INPUT', 'stage');
    const [y, m, dd] = hireDate.split('-').map(Number) as [number, number, number]; const pe = new Date(Date.UTC(y, m + 5, dd)).toISOString().slice(0, 10);
    const e = emp(nid('e'), { name_en: c.name, mobile: c.phone, status: 'probation', hire_date: hireDate, probation_end: pe, department_id: departmentId ?? db.openings.find((o) => o.id === a.opening_id)?.department_id ?? null });
    db.employees.push(e); Object.assign(a, { stage_id: hs.id, hired_employee_id: e.id, version: a.version + 1 }); w.h.audit('create', 'employee', e.id, 'hired from recruitment'); save(); return e.id;
  },

  // ---- expenses
  async expenseCategories() { await init(); return clone(db.categories); },
  async claims() { await init(); return clone(db.claims.filter((c) => seeEmp(c.employee_id)).sort((a, b) => b.created_at.localeCompare(a.created_at))); },
  async claimLines(claimId) { await init(); const c = db.claims.find((x) => x.id === claimId); if (!c || !seeEmp(c.employee_id)) throw new ApiError('NOT_FOUND'); return clone(db.lines.filter((l) => l.claim_id === claimId)); },
  async saveClaim(id, title, lines, version) {
    await init(); const w = who(); if (!w.mineId) throw new ApiError('FORBIDDEN'); if (!title.trim()) throw new ApiError('INVALID_INPUT', 'title');
    for (const l of lines) if (!(l.amount_fils > 0) || l.vat_fils < 0 || !Number.isInteger(l.amount_fils)) throw new ApiError('INVALID_INPUT', 'amount');
    let c = id ? db.claims.find((x) => x.id === id && x.employee_id === w.mineId) : undefined;
    if (id) { if (!c) throw new ApiError('NOT_FOUND'); if (c.status !== 'draft') throw new ApiError('LOCKED', c.status); if (version !== undefined && c.version !== version) throw new ApiError('STALE_VERSION'); }
    else { c = { id: nid('xcl'), employee_id: w.mineId, title: '', status: 'draft', total_fils: 0, decided_by: null, decided_at: null, decision_note: '', paid_at: null, version: 1, created_at: new Date().toISOString() }; db.claims.push(c); }
    db.lines = db.lines.filter((l) => l.claim_id !== c!.id); for (const l of lines) db.lines.push({ ...l, id: nid('xl'), claim_id: c.id });
    Object.assign(c, { title: title.trim(), total_fils: lines.reduce((s, l) => s + l.amount_fils, 0), version: c.version + 1 }); save(); return c.id;
  },
  async submitClaim(id) { await init(); const w = who(); const c = db.claims.find((x) => x.id === id && x.employee_id === w.mineId); if (!c) throw new ApiError('NOT_FOUND'); if (c.status !== 'draft') throw new ApiError('INVALID_STATE', c.status); if (!db.lines.some((l) => l.claim_id === id)) throw new ApiError('NO_LINES'); Object.assign(c, { status: 'submitted', version: c.version + 1 }); save(); },
  async decideClaim(id, decision, note = '', version) {
    await init(); const w = who(); const c = db.claims.find((x) => x.id === id); if (!c || !seeEmp(c.employee_id)) throw new ApiError('NOT_FOUND'); if (!canApproveFor(db.employees, w.viewer, c.employee_id)) throw new ApiError('FORBIDDEN');
    if (version !== undefined && c.version !== version) throw new ApiError('STALE_VERSION'); if (c.status !== 'submitted') throw new ApiError('INVALID_STATE', c.status);
    if (decision !== 'approve' && decision !== 'reject') throw new ApiError('INVALID_INPUT', 'decision'); if (decision === 'reject' && !note.trim()) throw new ApiError('REASON_REQUIRED');
    Object.assign(c, { status: decision === 'approve' ? 'approved' : 'rejected', decided_by: w.h.userId, decided_at: new Date().toISOString(), decision_note: note, version: c.version + 1 }); w.h.audit('update', 'expense_claim', c.id, decision); save();
  },
  async markPaid(id) { await init(); const w = who(); need(w.isHr); const c = db.claims.find((x) => x.id === id); if (!c) throw new ApiError('NOT_FOUND'); if (c.status !== 'approved') throw new ApiError('INVALID_STATE', c.status); Object.assign(c, { status: 'paid', paid_at: new Date().toISOString(), version: c.version + 1 }); save(); },

  // ---- documents
  async documents(employeeId) { await init(); const w = who(); if (!seeEmp(employeeId)) throw new ApiError('NOT_FOUND'); return clone(db.docs.filter((d) => d.employee_id === employeeId && (!d.restricted || w.isHr || employeeId === w.mineId))); },
  async addDocument(employeeId, v) { await init(); const w = who(); need(w.h.can('employee', 'edit')); if (!db.employees.some((e) => e.id === employeeId)) throw new ApiError('NOT_FOUND'); const d: HrDocument = { id: nid('dc'), employee_id: employeeId, ...v }; db.docs.push(d); w.h.audit('create', 'hr_document', d.id); save(); return d.id; },

  // ---- pay sheet and WPS
  async paySheets() { await init(); need(who().h.can('payroll', 'read')); return clone(db.sheets.sort((a, b) => b.month.localeCompare(a.month))); },
  async paySheet(id) {
    await init(); const w = who(); need(w.h.can('payroll', 'read')); const sheet = db.sheets.find((s) => s.id === id); if (!sheet) throw new ApiError('NOT_FOUND'); w.h.audit('read', 'pay_sheet', id, 'lines');
    return { sheet: clone(sheet), lines: clone(db.sheetLines.filter((l) => l.sheet_id === id)).map(({ sheet_id: _s, ...l }) => l) };
  },
  async savePaySheet(month, lines) {
    await init(); const w = who(); need(w.h.can('payroll', 'edit')); const m = monthStart(month); if (!isValidIsoDate(m)) throw new ApiError('INVALID_INPUT', 'month');
    let s = db.sheets.find((x) => x.month === m); if (s?.status === 'final') throw new ApiError('LOCKED', 'final'); if (!s) { s = { id: nid('ps'), month: m, status: 'draft' }; db.sheets.push(s); }
    db.sheetLines = db.sheetLines.filter((l) => l.sheet_id !== s!.id);
    for (const l of lines) { const e = db.employees.find((x) => x.id === l.employee_id); if (!e) throw new ApiError('NOT_FOUND', 'employee'); if (!(l.basic_fils >= 0)) throw new ApiError('INVALID_INPUT', 'basic');
      db.sheetLines.push({ sheet_id: s.id, employee_id: l.employee_id, name: e.name_en, basic_fils: l.basic_fils, allowances_fils: l.allowances_fils ?? 0, deductions_fils: l.deductions_fils ?? 0, unpaid_days: l.unpaid_days ?? 0, bank_routing: l.bank_routing ?? '' }); }
    w.h.audit('update', 'pay_sheet', s.id, 'lines saved (amounts not logged)'); save(); return s.id;
  },
  async finalizePaySheet(id) {
    await init(); need(who().h.can('payroll', 'edit')); const s = db.sheets.find((x) => x.id === id); if (!s || s.status !== 'draft') throw new ApiError('INVALID_STATE'); s.status = 'final';
    for (const l of db.sheetLines.filter((x) => x.sheet_id === id)) { const e = db.employees.find((x) => x.id === l.employee_id); if (e && e.status !== 'left' && !e.anonymised_at) notify(e.user_id, 'hr_payslip', `payslip:${id}:${e.id}`, { month: s.month.slice(0, 7), line_id: `${id}:${e.id}` }); }
    save();
  },
  async myPayslips() { await init(); const w = who(); if (!w.mineId) return []; return db.sheets.filter((s) => s.status === 'final' && db.sheetLines.some((l) => l.sheet_id === s.id && l.employee_id === w.mineId)).sort((a, b) => b.month.localeCompare(a.month)).map((s) => ({ id: `${s.id}:${w.mineId}`, month: s.month })); },
  async payslipsOfSheet(sid) { await init(); need(who().h.can('payroll', 'read')); if (!db.sheets.some((s) => s.id === sid)) throw new ApiError('NOT_FOUND'); return db.sheetLines.filter((l) => l.sheet_id === sid).map((l) => ({ id: `${sid}:${l.employee_id}`, employee_id: l.employee_id, name: db.employees.find((e) => e.id === l.employee_id)?.name_en ?? '' })).sort((a, b) => a.name.localeCompare(b.name)); },
  async payslip(lineId): Promise<Payslip> {
    await init(); const w = who(); const [sid, eid] = lineId.split(':'); const s = db.sheets.find((x) => x.id === sid); const l = db.sheetLines.find((x) => x.sheet_id === sid && x.employee_id === eid); const e = db.employees.find((x) => x.id === eid);
    if (!s || !l || !e) throw new ApiError('NOT_FOUND'); const payroll = w.h.can('payroll', 'read'); if (!(payroll || (e.id === w.mineId && s.status === 'final'))) throw new ApiError('NOT_FOUND');
    w.h.audit('read', 'payslip', lineId, 'pay');
    return { line_id: lineId, month: s.month, status: s.status, company: w.h.companyName, employee: { name_en: e.name_en, name_ar: e.name_ar, number: e.number, hire_date: e.hire_date, department: db.departments.find((d) => d.id === e.department_id)?.name_en ?? null, position: db.positions.find((p) => p.id === e.position_id)?.title_en ?? null },
      basic_fils: l.basic_fils, allowances_fils: l.allowances_fils, deductions_fils: l.deductions_fils, unpaid_days: l.unpaid_days, net_fils: l.basic_fils + l.allowances_fils - l.deductions_fils };
  },
  async wpsFile(id) {
    await init(); const w = who(); need(w.h.can('payroll', 'read')); const s = db.sheets.find((x) => x.id === id); if (!s) throw new ApiError('NOT_FOUND'); if (s.status !== 'final') throw new ApiError('INVALID_STATE', 'sheet must be final');
    const lines = []; for (const l of db.sheetLines.filter((x) => x.sheet_id === id)) { const p = await readForPayroll(l.employee_id);
      lines.push({ labour_card: p.labour_card ?? '', iban: p.iban ?? '', bank_routing: l.bank_routing, basic_fils: l.basic_fils, allowances_fils: l.allowances_fils, deductions_fils: l.deductions_fils, unpaid_days: l.unpaid_days }); }
    const input = { establishment_id: db.settings.establishment_id, employer_routing: db.settings.bank_routing, month: s.month, lines, now: new Date() };
    const problems = validateSif(input); if (problems.length) return { problems };
    const out = buildSif(input); db.wps.push({ sheet_id: id, at: new Date().toISOString(), count: out.count, total_fils: out.total_fils }); w.h.audit('export', 'pay_sheet', id, `WPS file, ${out.count} lines`); save(); return out;
  },
  // ---- privacy
  async exportEmployee(id) {
    await init(); const w = who(); need(w.h.isAdmin || id === w.mineId); const e = db.employees.find((x) => x.id === id); if (!e) throw new ApiError('NOT_FOUND');
    const p = db.priv[id]; w.h.audit('export', 'employee', id, 'subject access export');
    return { employee: clone(e), leave_requests: clone(db.requests.filter((r) => r.employee_id === id)), leave_ledger: clone(db.ledger.filter((l) => l.employee_id === id)), attendance: clone(db.attendance.filter((a) => a.employee_id === id)),
      expense_claims: clone(db.claims.filter((c) => c.employee_id === id)), documents: db.docs.filter((d) => d.employee_id === id).map((d) => ({ type: d.type, name: d.name, expires_on: d.expires_on })),
      private_fields_held: p ? PRIVATE_FIELDS.filter((f) => (p as unknown as Record<string, unknown>)[`${f}_enc`]) : [] };
  },
  async anonymise(id) {
    await init(); const w = who(); need(w.h.isAdmin); const e = db.employees.find((x) => x.id === id); if (!e) throw new ApiError('NOT_FOUND');
    if (e.status !== 'left' || !e.end_date) throw new ApiError('NOT_A_LEAVER');
    const limit = new Date(`${todayIso()}T00:00:00Z`); limit.setUTCMonth(limit.getUTCMonth() - db.settings.retention_months); if (e.end_date > limit.toISOString().slice(0, 10)) throw new ApiError('RETENTION_NOT_REACHED', String(db.settings.retention_months));
    Object.assign(e, { name_en: 'Former employee', name_ar: '', work_email: '', work_phone: '', mobile: '', nationality: '', emergency_name: '', emergency_phone: '', user_id: null, anonymised_at: new Date().toISOString(), version: e.version + 1 });
    delete db.priv[id]; db.docs = db.docs.filter((d) => d.employee_id !== id); for (const r of db.requests) if (r.employee_id === id) { r.reason = ''; r.decision_note = ''; }
    w.h.audit('privacy', 'employee', id, 'leaver anonymised after retention period'); save();
  },
};

fileGuards.hr_document = (id, write) => { const d = db.docs.find((x) => x.id === id); if (!d) return false; const w = who(); return write ? w.h.can('employee', 'edit') : seeEmp(d.employee_id) && (!d.restricted || w.isHr || d.employee_id === w.mineId); };
fileGuards.hr_expense = (id, write) => { const c = db.claims.find((x) => x.id === id); if (!c || !seeEmp(c.employee_id)) return false; const w = who(); return !write || c.employee_id === w.mineId || w.isHr; };
