import { beforeEach, describe, expect, it } from 'vitest';
import { addDaysIso } from '@/core/hr';
import { fakeApi, resetDb } from './index';
import { fakeHr as hr, resetHr } from './hr';

const NOW = new Date('2026-12-05T08:00:00Z');
const as = async (u: string) => { await fakeApi.signIn(u); };
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
beforeEach(() => { resetDb(NOW); resetHr(NOW); });

describe('who sees whom', () => {
  it('directory for staff; full records only for self, reports and HR', async () => {
    await as('u-maya'); expect((await hr.directory()).length).toBe(10); expect((await hr.employees()).map((e) => e.id)).toEqual(['e-maya']);
    await as('u-karim'); expect((await hr.employees()).map((e) => e.id).sort()).toEqual(['e-karim', 'e-maya', 'e-omar', 'e-sana']);
    await as('u-hamad'); expect((await hr.employees()).length).toBe(11);
    await as('u-dana'); expect((await hr.employees()).length).toBe(11);
    await as('u-omar'); expect((await hr.employees()).some((e) => e.id === 'e-maya')).toBe(false);
  });
  it('signed-out callers get nothing', async () => { await fakeApi.signOut(); expect(await code(hr.employees())).toBe('FORBIDDEN'); });
});

describe('employees', () => {
  it('only HR creates or edits; unknown keys and org loops are refused', async () => {
    await as('u-maya'); expect(await code(hr.saveEmployee(null, { name_en: 'X' }))).toBe('FORBIDDEN');
    await as('u-dana'); const id = await hr.saveEmployee(null, { name_en: 'Zaid', number: 'E-100', hire_date: '2026-02-01' });
    expect(await code(hr.saveEmployee(null, { name_en: 'Dup', number: 'E-100' }))).toBe('INVALID_INPUT');
    expect(await code(hr.saveEmployee(id, { salary: '5' } as never))).toBe('INVALID_INPUT');
    expect(await code(hr.saveEmployee('e-hamad', { manager_id: 'e-maya' }))).toBe('MANAGER_CYCLE');
    expect(await code(hr.saveEmployee(id, { name_en: 'y' }, 99))).toBe('STALE_VERSION');
    expect(await code(hr.saveEmployee(id, { hire_date: '2026-02-30' }))).toBe('INVALID_INPUT');
  });
});

describe('sensitive values', () => {
  it('stores ciphertext only, and refuses unauthorised reads', async () => {
    await as('u-dana'); await hr.savePrivate('e-sana', { salary: '6500', iban: 'AE070331234567890123470' });
    expect((await hr.readPrivate('e-sana', ['salary'])).salary).toBe('6500');
    await as('u-sana'); expect((await hr.readPrivate('e-sana', ['iban'])).iban).toBe('AE070331234567890123470');
    await as('u-karim'); expect(await code(hr.readPrivate('e-maya', ['salary']))).toBe('FORBIDDEN');
    await as('u-omar'); expect(await code(hr.readPrivate('e-maya', ['salary']))).toBe('FORBIDDEN');
    expect(await code(hr.savePrivate('e-omar', { salary: '1' }))).toBe('FORBIDDEN');
  });
  it('logs each successful read and never puts values in the log', async () => {
    await as('u-dana'); await hr.readPrivate('e-maya', ['salary', 'iban']); await fakeApi.signIn('u-noura');
    const log = await fakeApi.audit({ object: 'employee_private' });
    expect(log.some((l) => l.action === 'read' && l.note === 'salary,iban')).toBe(true);
    expect(JSON.stringify(log)).not.toContain('9000'); expect(JSON.stringify(log)).not.toContain('AE0703312345');
  });
  it('a read is logged without telling screens to reload (otherwise logging a read would trigger another read)', async () => {
    await as('u-dana'); await hr.me(); let n = 0; const off = fakeApi.subscribe(() => { n++; }); await hr.readPrivate('e-maya', ['salary']); off(); expect(n).toBe(0);
  });
  it('rejects unknown private fields and bad expiry dates', async () => {
    await as('u-dana'); expect(await code(hr.savePrivate('e-maya', { favourite: 'x' } as never))).toBe('INVALID_INPUT');
    expect(await code(hr.savePrivate('e-maya', {}, { visa_expiry: 'tomorrow' }))).toBe('INVALID_INPUT');
  });
  it('expiry dates (not numbers) are visible to the person and manager, not a peer', async () => {
    await as('u-karim'); expect((await hr.expiryDates('e-maya'))?.visa_expiry).toBeTruthy();
    await as('u-omar'); expect(await hr.expiryDates('e-maya')).toBeNull();
  });
});

describe('leave', () => {
  it('balance is the ledger sum: 12 months of accrual', async () => {
    await as('u-omar'); const b = await hr.balances('e-omar'); expect(b.find((x) => x.type.code === 'annual')?.balance).toBe(30);
  });
  it('requests are checked: weekend, balance, overlap, half days', async () => {
    await as('u-omar');
    expect(await code(hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-01-09', end_date: '2027-01-10' }))).toBe('NO_WORKING_DAYS');
    expect(await code(hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-03-01', end_date: '2027-04-30' }))).toBe('INSUFFICIENT_BALANCE');
    expect(await code(hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-03-01', end_date: '2027-03-02', half: 'am' }))).toBe('INVALID_INPUT');
    const id = await hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-03-01', half: 'pm' });
    expect((await hr.leaveRequests()).find((r) => r.id === id)?.days).toBe(0.5);
    expect(await code(hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-03-01', half: 'pm' }))).toBe('OVERLAP');
  });
  it('approval writes the ledger once; cancelling reverses it; nobody approves their own', async () => {
    await as('u-omar'); const id = await hr.requestLeave({ leave_type_id: 'lt-annual', start_date: '2027-03-01', end_date: '2027-03-02' });
    expect(await code(hr.decideLeave(id, 'approve'))).toBe('FORBIDDEN');
    await as('u-maya'); expect(await code(hr.decideLeave(id, 'approve'))).toBe('NOT_FOUND');
    await as('u-karim'); expect(await code(hr.decideLeave(id, 'reject'))).toBe('REASON_REQUIRED'); await hr.decideLeave(id, 'approve');
    expect(await code(hr.decideLeave(id, 'approve'))).toBe('INVALID_STATE');
    expect((await hr.balances('e-omar')).find((x) => x.type.code === 'annual')?.balance).toBe(28);
    await as('u-omar'); await hr.decideLeave(id, 'cancel');
    expect((await hr.balances('e-omar')).find((x) => x.type.code === 'annual')?.balance).toBe(30);
    expect((await hr.ledger('e-omar')).filter((l) => l.ref === `req:${id}` || l.ref === `rev:${id}`).length).toBe(2);
  });
  it('accrual is idempotent and adjustments need a reason', async () => {
    await as('u-dana'); expect(await hr.accrue('2027-01-15')).toBe(20); expect(await hr.accrue('2027-01-01')).toBe(0);
    expect(await code(hr.adjustLeave('e-omar', 'lt-annual', 3, ''))).toBe('INVALID_INPUT');
    await hr.adjustLeave('e-omar', 'lt-annual', 3, 'carried over'); expect((await hr.balances('e-omar')).find((x) => x.type.code === 'annual')?.balance).toBe(35.5);
    await as('u-maya'); expect(await code(hr.accrue('2027-02-01'))).toBe('FORBIDDEN');
  });
  it('a stale decision is refused', async () => { await as('u-karim'); expect(await code(hr.decideLeave('lr-2', 'approve', '', 99))).toBe('STALE_VERSION'); });
});

describe('attendance', () => {
  it('one open check-in, check-out needs one, and a manager sees reports only', async () => {
    await as('u-maya'); await hr.checkIn('mobile'); expect(await code(hr.checkIn())).toBe('ALREADY_CHECKED_IN'); await hr.checkOut(); expect(await code(hr.checkOut())).toBe('NOT_CHECKED_IN');
    expect(await code(hr.checkIn('telepathy' as never))).toBe('INVALID_INPUT');
    await as('u-karim'); expect((await hr.attendance()).every((a) => ['e-karim', 'e-maya', 'e-omar', 'e-sana'].includes(a.employee_id))).toBe(true);
    await as('u-omar'); expect((await hr.attendance()).some((a) => a.employee_id === 'e-maya')).toBe(false);
  });
  it('HR closes forgotten check-ins', async () => {
    await as('u-maya'); expect(await code(hr.autoclose())).toBe('FORBIDDEN');
    await as('u-omar'); await hr.checkIn(); await as('u-dana'); expect(await hr.autoclose(0)).toBe(1);
    expect((await hr.attendance()).find((a) => a.employee_id === 'e-omar' && a.note.includes('auto-closed'))).toBeTruthy();
  });
});

describe('recruitment', () => {
  it('needs the right, consent, one application per opening, reasons for rejection, and hiring creates the employee', async () => {
    await as('u-maya'); expect(await code(hr.candidates())).toBe('FORBIDDEN');
    await as('u-dana'); expect(await code(hr.addCandidate({ name: 'Rana', consent: false }))).toBe('CONSENT_REQUIRED');
    const c = await hr.addCandidate({ name: 'Rana Saleh', consent: true }); const a = await hr.apply('op-1', c);
    expect(await code(hr.apply('op-1', c))).toBe('DUPLICATE_APPLICATION');
    expect(await code(hr.moveApplication(a, 'rs-7', 1))).toBe('REASON_REQUIRED'); expect(await code(hr.moveApplication(a, 'rs-6', 1))).toBe('USE_HIRE');
    await hr.moveApplication(a, 'rs-3', 1); expect(await code(hr.moveApplication(a, 'rs-4', 1))).toBe('STALE_VERSION');
    const e = await hr.hire(a, '2027-02-01'); const emp = (await hr.employees()).find((x) => x.id === e)!;
    expect(emp.status).toBe('probation'); expect(emp.probation_end).toBe('2027-08-01'); expect(await code(hr.hire(a, '2027-02-01'))).toBe('INVALID_STATE');
  });
});

describe('expenses', () => {
  it('server totals, locking, no self-approval, HR marks paid', async () => {
    await as('u-maya'); const id = await hr.saveClaim(null, 'Visit', [{ category_id: null, spent_on: '2026-12-01', description: 'Taxi', amount_fils: 15_000, vat_fils: 714, receipt_path: '' }, { category_id: null, spent_on: '2026-12-01', description: 'Lunch', amount_fils: 22_050, vat_fils: 0, receipt_path: '' }]);
    expect((await hr.claims()).find((c) => c.id === id)?.total_fils).toBe(37_050);
    expect(await code(hr.saveClaim(null, 'Bad', [{ category_id: null, spent_on: '2026-12-01', description: '', amount_fils: 0, vat_fils: 0, receipt_path: '' }]))).toBe('INVALID_INPUT');
    const empty = await hr.saveClaim(null, 'Empty', []); expect(await code(hr.submitClaim(empty))).toBe('NO_LINES');
    await hr.submitClaim(id); expect(await code(hr.saveClaim(id, 'x', []))).toBe('LOCKED'); expect(await code(hr.decideClaim(id, 'approve'))).toBe('FORBIDDEN');
    await as('u-omar'); expect((await hr.claims()).some((c) => c.id === id)).toBe(false);
    await as('u-karim'); expect(await code(hr.decideClaim(id, 'reject'))).toBe('REASON_REQUIRED'); await hr.decideClaim(id, 'approve');
    expect(await code(hr.markPaid(id))).toBe('FORBIDDEN'); await as('u-dana'); await hr.markPaid(id); expect(await code(hr.markPaid(id))).toBe('INVALID_STATE');
  });
});

describe('expiry reminders', () => {
  it('sends once per level to HR and the person, and again at the next level', async () => {
    await as('u-dana'); const first = await hr.expirySweep('2026-12-05'); expect(first).toBeGreaterThan(0); expect(await hr.expirySweep('2026-12-05')).toBe(0);
    const mine = await hr.notifications(); expect(mine.some((n) => n.kind === 'hr_expiry' && n.payload.document === 'passport' && (n.payload.days_left as number) < 0)).toBe(true);
    await as('u-maya'); expect((await hr.notifications()).some((n) => n.payload.document === 'visa')).toBe(true);
    await as('u-sana'); expect((await hr.notifications()).length).toBe(0);
    await as('u-dana'); expect(await hr.expirySweep(addDaysIso('2026-12-05', 20))).toBeGreaterThan(0);
    await as('u-maya'); expect(await code(hr.expirySweep())).toBe('FORBIDDEN');
  });
});

describe('pay sheet and WPS file', () => {
  const lines = [{ employee_id: 'e-maya', basic_fils: 900_000, allowances_fils: 100_000, bank_routing: '123456789' }, { employee_id: 'e-omar', basic_fils: 800_000, unpaid_days: 1, bank_routing: '123456789' }];
  it('only payroll sees it, the file needs a final sheet, and every read and export is logged', async () => {
    await as('u-dana'); expect(await code(hr.savePaySheet('2026-12-01', lines))).toBe('FORBIDDEN');
    await as('u-hamad'); const id = await hr.savePaySheet('2026-12-17', lines); expect((await hr.paySheet(id)).sheet.month).toBe('2026-12-01');
    expect(await code(hr.wpsFile(id))).toBe('INVALID_STATE'); await hr.finalizePaySheet(id); expect(await code(hr.savePaySheet('2026-12-01', lines))).toBe('LOCKED');
    const f = await hr.wpsFile(id); expect('file' in f && f.count).toBe(2); expect('file' in f && f.file).toContain('EDR,12345678901234,123456789,AE070331234567890123456,2026-12-01,2026-12-31,31,10000.00');
    await as('u-noura'); const log = await fakeApi.audit({ object: 'pay_sheet' }); expect(log.some((l) => l.action === 'export')).toBe(true); expect(JSON.stringify(log)).not.toContain('900000');
  });
  it('returns a list of problems instead of a bad file', async () => {
    await as('u-hamad'); const id = await hr.savePaySheet('2026-11-01', [{ employee_id: 'e-fatma', basic_fils: 700_000, bank_routing: '' }]); await hr.finalizePaySheet(id);
    const f = await hr.wpsFile(id); expect('problems' in f && f.problems.map((p) => p.field).sort()).toEqual(['bank_routing', 'iban', 'labour_card']);
  });
});

describe('gratuity and privacy', () => {
  it('gives an estimate to HR or the person, marked for legal review', async () => {
    await as('u-maya'); const g = await hr.gratuity('e-maya'); expect(g?.status).toBe('needs legal review'); expect(g!.amount_fils).toBeGreaterThan(0);
    await as('u-omar'); expect(await code(hr.gratuity('e-maya'))).toBe('FORBIDDEN');
  });
  it('subject export for self or admin; anonymise only leavers past retention', async () => {
    await as('u-maya'); const x = (await hr.exportEmployee('e-maya')) as { private_fields_held: string[] }; expect(x.private_fields_held).toContain('salary'); expect(JSON.stringify(x)).not.toContain('enc:');
    expect(await code(hr.exportEmployee('e-omar'))).toBe('FORBIDDEN');
    await as('u-dana'); expect(await code(hr.anonymise('e-yusuf'))).toBe('FORBIDDEN');
    await as('u-noura'); expect(await code(hr.anonymise('e-maya'))).toBe('NOT_A_LEAVER'); await hr.anonymise('e-yusuf');
    expect((await hr.employees()).find((e) => e.id === 'e-yusuf')?.name_en).toBe('Former employee');
  });
});
