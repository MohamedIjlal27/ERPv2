import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeHttpKit, type HttpKit } from '../../src/data/server/testkit';
import { dispatchEmails } from '../src/emails.ts';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port || process.env.SUITE_KIT !== 'http')('payslips through the Node server', () => {
  let k: HttpKit;
  beforeAll(async () => { k = makeHttpKit(port); await k.db.owner((q) => q('delete from email_event')); });
  afterAll(async () => { await k.db.owner((q) => q("delete from pay_sheet where month = '2027-03-01'")); await k.close(); });   // the shared test database must look as before
  it('payroll prepares and finalises; the person gets a notice without amounts and sees only their own payslip; reads are logged', async () => {
    await k.as('dana@demo.ae'); const emps = await k.hr.employees(); const maya = emps.find((e) => e.name_en === 'Maya')!; const omar = emps.find((e) => e.name_en === 'Omar')!;
    expect(await k.code(k.hr.paySheets())).toBe('FORBIDDEN');   // HR without payroll
    await k.as('hamad@demo.ae'); const sid = await k.hr.savePaySheet('2027-03-01', [{ employee_id: maya.id, basic_fils: 900_000, allowances_fils: 100_000, deductions_fils: 25_000 }, { employee_id: omar.id, basic_fils: 700_000 }]);
    const lines = await k.hr.payslipsOfSheet(sid); const mine = lines.find((l) => l.name === 'Maya')!; const theirs = lines.find((l) => l.name === 'Omar')!; expect((await k.hr.payslip(mine.id)).status).toBe('draft');
    await k.as('maya@demo.ae'); expect((await k.hr.myPayslips()).some((p) => p.month === '2027-03-01')).toBe(false); expect(await k.code(k.hr.payslip(mine.id))).toBe('NOT_FOUND');
    await k.as('hamad@demo.ae'); await k.hr.finalizePaySheet(sid);
    const mails: { to: string; subject: string; body: string }[] = []; await dispatchEmails(k.db, { send: async (m) => { mails.push(m); } }, 'https://app.example.com');
    const notice = mails.filter((m) => m.subject.includes('payslip')); expect(notice.map((m) => m.to).sort()).toEqual(['maya@demo.ae', 'omar@demo.ae']); expect(notice[0]!.body).toContain('/hr/payslips'); expect(notice.every((m) => !/AED|9000|7000|1000/.test(m.body))).toBe(true);
    await k.as('maya@demo.ae'); expect((await k.hr.myPayslips()).some((p) => p.month === '2027-03-01')).toBe(true); const p = await k.hr.payslip(mine.id); expect(p).toMatchObject({ net_fils: 975_000, basic_fils: 900_000, status: 'final' }); expect(p.employee.name_en).toBe('Maya');
    expect(await k.code(k.hr.payslip(theirs.id))).toBe('NOT_FOUND'); expect(await k.code(k.hr.payslipsOfSheet(sid))).toBe('FORBIDDEN');
    await k.as('karim@demo.ae'); expect(await k.code(k.hr.payslip(mine.id))).toBe('NOT_FOUND');   // a manager is not payroll
    await k.as('hamad@demo.ae'); const logged = (await k.db.owner((q) => q("select count(*)::int as n from audit_log where object = 'payslip' and action = 'read' and record_id = $1", [mine.id]))).rows[0] as { n: number }; expect(logged.n).toBe(2);   // the payroll preview and the person's own read
  });
});
