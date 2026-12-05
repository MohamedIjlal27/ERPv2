import { describe, expect, it } from 'vitest';
import { addDaysIso, buildSif, canApproveFor, canSeeEmployee, checkLeaveRequest, expiryThreshold, gratuityStub, ledgerBalance, leaveDays, managerChain, monthlyAccrual, UAE_WEEKEND, validateSif, wouldCycle, type Calendar, type LeaveType } from './hr';

const cal: Calendar = { weekend: UAE_WEEKEND, holidays: new Set(['2027-01-01']) };
const annual: LeaveType = { id: 't', code: 'annual', name_en: 'Annual', name_ar: '', annual_days: 30, paid: true, carry_cap: 5, allow_half: true, requires_doc: false, active: true };
const emps = [{ id: 'ceo', manager_id: null }, { id: 'mgr', manager_id: 'ceo' }, { id: 'rep', manager_id: 'mgr' }, { id: 'peer', manager_id: 'mgr' }, { id: 'other', manager_id: 'ceo' }];

describe('leave days', () => {
  it('skips Saturday, Sunday and public holidays', () => {
    expect(leaveDays('2027-01-01', '2027-01-05', null, cal)).toBe(2);   // Fri holiday, Sat, Sun, Mon, Tue
    expect(leaveDays('2027-01-04', '2027-01-08', null, cal)).toBe(5);
    expect(leaveDays('2027-01-09', '2027-01-10', null, cal)).toBe(0);
  });
  it('a half day is 0.5 and a weekend half day is nothing', () => {
    expect(leaveDays('2027-01-04', '2027-01-04', 'am', cal)).toBe(0.5);
    expect(leaveDays('2027-01-09', '2027-01-09', 'am', cal)).toBe(0);
  });
  it('another company can have a Friday-Saturday weekend', () => {
    expect(leaveDays('2027-01-03', '2027-01-09', null, { weekend: [5, 6], holidays: new Set() })).toBe(5);
  });
  it('rejects bad or reversed dates', () => {
    expect(() => leaveDays('2027-02-30', '2027-03-01', null, cal)).toThrow('INVALID_INPUT');
    expect(() => leaveDays('2027-03-02', '2027-03-01', null, cal)).toThrow('INVALID_INPUT');
  });
});

describe('leave request checks', () => {
  const base = { cal, balance: 7.5, pendingDays: 0, existing: [] };
  it('accepts a request inside the balance', () => expect(checkLeaveRequest({ start: '2027-01-04', end: '2027-01-05', half: null, type: annual }, base)).toEqual({ days: 2 }));
  it('refuses more than the balance, counting pending requests', () => {
    expect(checkLeaveRequest({ start: '2027-02-01', end: '2027-02-12', half: null, type: annual }, base)).toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
    expect(checkLeaveRequest({ start: '2027-02-01', end: '2027-02-04', half: null, type: annual }, { ...base, pendingDays: 5 })).toMatchObject({ code: 'INSUFFICIENT_BALANCE', detail: '2.5' });
  });
  it('refuses overlap with pending or approved, but not with rejected', () => {
    const ex = (status: 'pending' | 'rejected') => [{ start_date: '2027-01-04', end_date: '2027-01-06', half: null, status }];
    expect(checkLeaveRequest({ start: '2027-01-05', end: '2027-01-05', half: null, type: annual }, { ...base, existing: ex('pending') })).toEqual({ code: 'OVERLAP' });
    expect(checkLeaveRequest({ start: '2027-01-05', end: '2027-01-05', half: null, type: annual }, { ...base, existing: ex('rejected') })).toEqual({ days: 1 });
  });
  it('a morning and an afternoon half day on one date do not clash', () => {
    const ex = [{ start_date: '2027-01-04', end_date: '2027-01-04', half: 'am' as const, status: 'approved' as const }];
    expect(checkLeaveRequest({ start: '2027-01-04', end: '2027-01-04', half: 'pm', type: annual }, { ...base, existing: ex })).toEqual({ days: 0.5 });
    expect(checkLeaveRequest({ start: '2027-01-04', end: '2027-01-04', half: 'am', type: annual }, { ...base, existing: ex })).toEqual({ code: 'OVERLAP' });
  });
  it('half days only for single days and types that allow them', () => {
    expect(checkLeaveRequest({ start: '2027-01-04', end: '2027-01-05', half: 'am', type: annual }, base)).toMatchObject({ code: 'INVALID_INPUT' });
    expect(checkLeaveRequest({ start: '2027-01-04', end: '2027-01-04', half: 'am', type: { ...annual, allow_half: false } }, base)).toMatchObject({ code: 'INVALID_INPUT' });
  });
  it('unpaid leave has no balance limit; a weekend-only request is refused', () => {
    expect(checkLeaveRequest({ start: '2027-02-01', end: '2027-02-26', half: null, type: { ...annual, paid: false, annual_days: 0 } }, { ...base, balance: 0 })).toEqual({ days: 20 });
    expect(checkLeaveRequest({ start: '2027-01-09', end: '2027-01-10', half: null, type: annual }, base)).toEqual({ code: 'NO_WORKING_DAYS' });
  });
});

describe('ledger and accrual', () => {
  it('sums usage, accrual and reversal into a balance', () => {
    const mk = (days: number, kind: 'accrual' | 'usage' | 'reversal') => ({ id: Math.random().toString(), employee_id: 'e', leave_type_id: 't', days, kind, ref: '', at: '2026-01-01', note: '' });
    expect(ledgerBalance([mk(2.5, 'accrual'), mk(2.5, 'accrual'), mk(-2, 'usage'), mk(2, 'reversal')], 'e', 't')).toBe(5);
    expect(ledgerBalance([mk(2.5, 'accrual')], 'other', 't')).toBe(0);
  });
  it('accrues a twelfth of the yearly allowance', () => { expect(monthlyAccrual(30)).toBe(2.5); expect(monthlyAccrual(15)).toBe(1.25); expect(monthlyAccrual(22)).toBe(1.83); });
});

describe('org chart and visibility', () => {
  it('builds the manager chain and refuses cycles', () => {
    expect(managerChain(emps, 'rep')).toEqual(['mgr', 'ceo']);
    expect(wouldCycle(emps, 'ceo', 'rep')).toBe(true);
    expect(wouldCycle(emps, 'rep', 'rep')).toBe(true);
    expect(wouldCycle(emps, 'rep', 'other')).toBe(false);
    expect(wouldCycle(emps, 'rep', null)).toBe(false);
  });
  it('stops on a corrupt loop in the data', () => expect(managerChain([{ id: 'a', manager_id: 'b' }, { id: 'b', manager_id: 'a' }], 'a').length).toBeLessThanOrEqual(50));
  it('people see themselves, their reports (at any depth) and nobody else; HR sees all', () => {
    const v = (employeeId: string | null, isHr = false) => ({ employeeId, isHr });
    expect(canSeeEmployee(emps, v('rep'), 'rep')).toBe(true);
    expect(canSeeEmployee(emps, v('rep'), 'peer')).toBe(false);
    expect(canSeeEmployee(emps, v('mgr'), 'rep')).toBe(true);
    expect(canSeeEmployee(emps, v('ceo'), 'rep')).toBe(true);
    expect(canSeeEmployee(emps, v('rep'), 'mgr')).toBe(false);
    expect(canSeeEmployee(emps, v(null, true), 'rep')).toBe(true);
    expect(canSeeEmployee(emps, v(null), 'rep')).toBe(false);
  });
  it('nobody approves their own request, not even HR', () => {
    expect(canApproveFor(emps, { employeeId: 'mgr', isHr: false }, 'rep')).toBe(true);
    expect(canApproveFor(emps, { employeeId: 'rep', isHr: false }, 'rep')).toBe(false);
    expect(canApproveFor(emps, { employeeId: 'rep', isHr: true }, 'rep')).toBe(false);
    expect(canApproveFor(emps, { employeeId: 'peer', isHr: false }, 'rep')).toBe(false);
  });
});

describe('expiry thresholds', () => {
  it('maps days left to the reminder level', () => {
    expect([100, 90, 61, 60, 31, 30, 8, 7, 0, -1].map(expiryThreshold)).toEqual([null, 90, 90, 60, 60, 30, 30, 7, 7, -1]);
  });
});

describe('gratuity stub (needs legal review)', () => {
  it('nothing under a year', () => expect(gratuityStub('2026-01-01', '2026-06-30', 1_000_000).amount_fils).toBe(0));
  it('21 days per year for the first 5 years (exactly 3 years)', () => expect(gratuityStub('2020-01-01', addDaysIso('2020-01-01', 1095), 1_000_000).amount_fils).toBe(2_100_000));
  it('30 days a year after the fifth (8 years: 5 x 21 + 3 x 30 days)', () => expect(gratuityStub('2010-01-01', addDaysIso('2010-01-01', 2920), 1_000_000).amount_fils).toBe(6_500_000));
  it('caps at 24 months of basic pay and says so', () => { const g = gratuityStub('1990-01-01', '2040-01-01', 1_000_000); expect(g.amount_fils).toBe(24_000_000); expect(g.capped).toBe(true); });
  it('always carries the legal review flag', () => expect(gratuityStub('2015-01-01', '2026-01-01', 500_000).status).toBe('needs legal review'));
  it('rejects bad input', () => { expect(() => gratuityStub('2026-01-01', '2025-01-01', 1)).toThrow(); expect(() => gratuityStub('2020-01-01', '2026-01-01', -1)).toThrow(); });
});

describe('WPS salary file (draft format, to verify with the bank)', () => {
  const line = { labour_card: '12345678901234', bank_routing: '123456789', iban: 'AE070331234567890123456', basic_fils: 1_000_000, allowances_fils: 200_000, deductions_fils: 50_000, unpaid_days: 1 };
  const input = { establishment_id: '1234567', employer_routing: '987654321', month: '2026-12-01', lines: [line, { ...line, labour_card: '22345678901234', basic_fils: 800_000, allowances_fils: 0, deductions_fils: 0, unpaid_days: 0 }], now: new Date('2026-12-28T09:05:00Z') };
  it('writes one EDR per person and one SCR trailer with the total', () => {
    const r = buildSif(input); const rows = r.file.trim().split('\n');
    expect(rows).toHaveLength(3); expect(r.count).toBe(2); expect(r.total_fils).toBe(1_950_000);
    expect(rows[0]).toBe('EDR,12345678901234,123456789,AE070331234567890123456,2026-12-01,2026-12-31,31,11500.00,0.00,1');
    expect(rows[2]).toBe('SCR,1234567,987654321,2026-12-28,0905,122026,2,19500.00,AED,');
  });
  it('refuses a file with missing or malformed values instead of writing a bad file', () => {
    const bad = { ...input, lines: [{ ...line, iban: 'AE12' }, { ...line, labour_card: '' }, { ...line, bank_routing: '' }] };
    expect(validateSif(bad).map((p) => `${p.line}:${p.field}:${p.code}`)).toEqual(['1:iban:BAD_IBAN', '2:labour_card:REQUIRED', '3:bank_routing:REQUIRED']);
    expect(() => buildSif(bad)).toThrow('INVALID_SIF');
  });
  it('flags a negative net pay and a missing establishment id', () => {
    expect(validateSif({ ...input, lines: [{ ...line, deductions_fils: 9_999_999 }] }).some((p) => p.code === 'NEGATIVE')).toBe(true);
    expect(validateSif({ ...input, establishment_id: '' })[0]).toMatchObject({ field: 'establishment_id' });
  });
  it('accepts an IBAN written with spaces', () => expect(validateSif({ ...input, lines: [{ ...line, iban: 'AE07 0331 2345 6789 0123 456' }] })).toEqual([]));
});
