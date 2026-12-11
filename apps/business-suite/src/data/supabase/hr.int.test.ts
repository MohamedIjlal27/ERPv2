import { beforeAll, describe, expect, it } from 'vitest';
import { makeKit, type Kit } from './testkit';

const port = Number(process.env.SUITE_PGPORT ?? 0);
describe.skipIf(!port)('Supabase adapter (HR and the encrypted-field function) against the real database', () => {
  let k: Kit; const ids: Record<string, string> = {};
  beforeAll(async () => { k = makeKit(port); await k.as('dana@demo.ae'); for (const e of await k.hr.employees()) ids[e.name_en] = e.id; });

  it('shows each person only their own record, their team, or everyone to HR', async () => {
    expect((await k.hr.employees()).length).toBe(5); expect(Object.keys(ids).sort()).toEqual(['Dana', 'Hamad', 'Karim', 'Maya', 'Omar']);
    await k.as('maya@demo.ae'); expect((await k.hr.employees()).map((e) => e.name_en)).toEqual(['Maya']); expect((await k.hr.directory()).length).toBe(5); const me = await k.hr.me(); expect(me.isHr).toBe(false); expect(me.employeeId).toBe(ids.Maya);
    await k.as('karim@demo.ae'); expect((await k.hr.employees()).map((e) => e.name_en).sort()).toEqual(['Karim', 'Maya', 'Omar']); await k.as('bea@other.ae'); expect(await k.hr.employees()).toEqual([]);
  });

  it('employee records: HR edits, others cannot, stale and looping edits are refused', async () => {
    await k.as('maya@demo.ae'); expect(await k.code(k.hr.saveEmployee(null, { name_en: 'X' }))).toBe('FORBIDDEN');
    await k.as('dana@demo.ae'); const id = await k.hr.saveEmployee(null, { name_en: 'Zaid Al Falasi', number: 'E-100', hire_date: '2026-02-01' }); ids.Zaid = id;
    expect(await k.code(k.hr.saveEmployee(null, { name_en: 'Dup', number: 'E-100' }))).toBe('INVALID_INPUT'); expect(await k.code(k.hr.saveEmployee(id, { name_en: 'y' }, 99))).toBe('STALE_VERSION');
    expect(await k.code(k.hr.saveEmployee(ids.Hamad!, { manager_id: ids.Maya }))).toBe('MANAGER_CYCLE'); await k.hr.saveEmployee(id, { manager_id: ids.Karim, department_id: null }, 2); expect((await k.hr.employees()).find((e) => e.id === id)?.manager_id).toBe(ids.Karim);
  });

  it('encrypted fields: ciphertext only in the database, read by HR or the person, refused to colleagues and managers, bound to the person and field', async () => {
    await k.as('dana@demo.ae'); await k.hr.savePrivate(ids.Maya!, { salary: '9000', iban: 'AE070331234567890123456', emirates_id: '784-2000-0000001-1', labour_card: '12345678901234' }, { visa_expiry: '2026-12-30', passport_expiry: '2026-10-01' });
    const raw = await k.svc.from('employee_private').select('*').eq('employee_id', ids.Maya!); const row = (raw.data as Record<string, string>[])[0]!; expect(row.salary_enc).toMatch(/^enc:v1\./); expect(JSON.stringify(row)).not.toContain('9000'); expect(JSON.stringify(row)).not.toContain('AE0703312345');
    expect((await k.hr.readPrivate(ids.Maya!, ['salary', 'iban'])).salary).toBe('9000'); await k.as('maya@demo.ae'); expect((await k.hr.readPrivate(ids.Maya!, ['iban'])).iban).toBe('AE070331234567890123456');
    expect(await k.code(k.hr.readPrivate(ids.Omar!, ['salary']))).toBe('FORBIDDEN'); await k.as('karim@demo.ae'); expect(await k.code(k.hr.readPrivate(ids.Maya!, ['salary']))).toBe('FORBIDDEN'); expect(await k.code(k.hr.savePrivate(ids.Maya!, { salary: '1' }))).toBe('FORBIDDEN');
    await k.as('dana@demo.ae'); await k.hr.savePrivate(ids.Omar!, { salary: '8000' });   // move Maya's salary token onto Omar: it must not decrypt there
    const maya = (await k.svc.from('employee_private').select('salary_enc').eq('employee_id', ids.Maya!)).data as { salary_enc: string }[]; await k.svc.from('employee_private').update({ salary_enc: maya[0]!.salary_enc }).eq('employee_id', ids.Omar!);
    expect(await k.code(k.hr.readPrivate(ids.Omar!, ['salary']))).toBe('DECRYPT_FAILED'); await k.hr.savePrivate(ids.Omar!, { salary: '8000' }); expect((await k.hr.readPrivate(ids.Omar!, ['salary'])).salary).toBe('8000');
    expect(await k.code(k.hr.savePrivate(ids.Omar!, { favourite: 'x' } as never))).toBe('INVALID_INPUT');
    await k.as('noura@demo.ae'); const log = await k.api.audit({ object: 'employee_private' }); expect(log.filter((a) => a.action === 'read').length).toBeGreaterThanOrEqual(3); expect(JSON.stringify(log)).not.toContain('9000');
  });

  it('expiry dates are visible to the person and manager; the sweep sends each reminder once; notifications can be read and marked', async () => {
    await k.as('karim@demo.ae'); expect((await k.hr.expiryDates(ids.Maya!))?.visa_expiry).toBe('2026-12-30'); await k.as('omar@demo.ae'); expect(await k.hr.expiryDates(ids.Maya!)).toBeNull();
    await k.as('dana@demo.ae'); const over = await k.hr.expiryOverview('2026-12-05'); expect(over.some((r) => r.doc === 'visa' && r.days_left === 25)).toBe(true); expect(over.some((r) => r.doc === 'passport' && r.days_left < 0)).toBe(true);
    expect(await k.hr.expirySweep('2026-12-05')).toBeGreaterThan(0); expect(await k.hr.expirySweep('2026-12-05')).toBe(0); expect((await k.hr.notifications()).some((n) => n.kind === 'hr_expiry' && n.payload.document === 'passport')).toBe(true);
    await k.as('maya@demo.ae'); const mine = await k.hr.notifications(); const n = mine.find((x) => x.kind === 'hr_expiry')!; expect(n.read).toBe(false); await k.hr.markRead(n.id); expect((await k.hr.notifications()).find((x) => x.id === n.id)?.read).toBe(true);
    expect(await k.code(k.hr.expirySweep())).toBe('FORBIDDEN');
  });

  it('leave: accrual, balance, request, approval by the manager, nobody approves their own, cancel reverses', async () => {
    await k.as('dana@demo.ae'); expect(await k.hr.accrue('2026-12-01')).toBeGreaterThan(0); expect(await k.hr.accrue('2026-12-15')).toBe(0);
    await k.as('maya@demo.ae'); const types = await k.hr.leaveTypes(); const annual = types.find((t) => t.code === 'annual')!; const before = (await k.hr.balances(ids.Maya!)).find((b) => b.type.id === annual.id)!.balance; expect(before).toBeGreaterThan(0);
    expect(await k.code(k.hr.requestLeave({ leave_type_id: annual.id, start_date: '2027-01-09', end_date: '2027-01-10' }))).toBe('NO_WORKING_DAYS');
    const rid = await k.hr.requestLeave({ leave_type_id: annual.id, start_date: '2027-03-01', end_date: '2027-03-02', reason: 'family' }); expect(await k.code(k.hr.requestLeave({ leave_type_id: annual.id, start_date: '2027-03-02' }))).toBe('OVERLAP');
    expect(await k.code(k.hr.decideLeave(rid, 'approve'))).toBe('FORBIDDEN'); await k.as('omar@demo.ae'); expect(await k.code(k.hr.decideLeave(rid, 'approve'))).toBe('NOT_FOUND');
    await k.as('karim@demo.ae'); const req = (await k.hr.leaveRequests()).find((r) => r.id === rid)!; expect(req.days).toBe(2); expect(await k.code(k.hr.decideLeave(rid, 'reject'))).toBe('REASON_REQUIRED'); await k.hr.decideLeave(rid, 'approve', '', req.version);
    expect((await k.hr.balances(ids.Maya!)).find((b) => b.type.id === annual.id)!.balance).toBe(before - 2); expect((await k.hr.ledger(ids.Maya!)).some((l) => l.kind === 'usage' && l.days === -2)).toBe(true);
    await k.as('maya@demo.ae'); await k.hr.decideLeave(rid, 'cancel'); expect((await k.hr.balances(ids.Maya!)).find((b) => b.type.id === annual.id)!.balance).toBe(before);
  });

  it('attendance: one open check-in, a check-out needs one, a manager sees the team', async () => {
    await k.as('maya@demo.ae'); await k.hr.checkIn('mobile'); expect(await k.code(k.hr.checkIn())).toBe('ALREADY_CHECKED_IN'); await k.hr.checkOut(); expect(await k.code(k.hr.checkOut())).toBe('NOT_CHECKED_IN');
    await k.as('karim@demo.ae'); expect((await k.hr.attendance()).some((a) => a.employee_id === ids.Maya)).toBe(true); await k.as('omar@demo.ae'); expect((await k.hr.attendance()).some((a) => a.employee_id === ids.Maya)).toBe(false);
  });

  it('recruitment: needs the right and consent, then hiring creates the employee on probation', async () => {
    await k.as('maya@demo.ae'); expect(await k.code(k.hr.candidates())).toBe('FORBIDDEN'); await k.as('dana@demo.ae'); const co = k.ctx.me().company.id;
    await k.svc.from('job_opening').insert({ company_id: co, title_en: 'Sales executive', status: 'open' }); const op = (await k.hr.openings())[0]!;
    expect(await k.code(k.hr.addCandidate({ name: 'Rana Saleh', consent: false }))).toBe('CONSENT_REQUIRED'); const cid = await k.hr.addCandidate({ name: 'Rana Saleh', email: 'rana@x.ae', consent: true });
    const aid = await k.hr.apply(op.id, cid); expect(await k.code(k.hr.apply(op.id, cid))).toBe('DUPLICATE_APPLICATION'); const st = await k.hr.stages(); expect(st).toHaveLength(7);
    expect(await k.code(k.hr.moveApplication(aid, st.find((s) => s.kind === 'rejected')!.id, 1))).toBe('REASON_REQUIRED'); expect(await k.code(k.hr.moveApplication(aid, st.find((s) => s.kind === 'hired')!.id, 1))).toBe('USE_HIRE');
    const eid = await k.hr.hire(aid, '2027-02-01'); const e = (await k.hr.employees()).find((x) => x.id === eid)!; expect(e.status).toBe('probation'); expect(e.probation_end).toBe('2027-08-01');
  });

  it('expenses: submit, manager approves, HR marks reimbursed, no self-approval', async () => {
    await k.as('maya@demo.ae'); const id = await k.hr.saveClaim(null, 'Client visit', [{ category_id: null, spent_on: '2026-12-01', description: 'Taxi', amount_fils: 15_000, vat_fils: 714, receipt_path: '' }, { category_id: null, spent_on: '2026-12-01', description: 'Lunch', amount_fils: 22_050, vat_fils: 0, receipt_path: '' }]);
    expect((await k.hr.claims()).find((c) => c.id === id)?.total_fils).toBe(37_050); expect((await k.hr.claimLines(id))).toHaveLength(2); await k.hr.submitClaim(id); expect(await k.code(k.hr.decideClaim(id, 'approve'))).toBe('FORBIDDEN');
    await k.as('karim@demo.ae'); const c = (await k.hr.claims()).find((x) => x.id === id)!; await k.hr.decideClaim(id, 'approve', '', c.version); await k.as('dana@demo.ae'); await k.hr.markPaid(id); expect((await k.hr.claims()).find((x) => x.id === id)?.status).toBe('paid');
  });

  it('documents: HR adds them; a restricted one is invisible to colleagues', async () => {
    await k.as('dana@demo.ae'); await k.hr.addDocument(ids.Maya!, { type: 'contract', name: 'Employment contract.pdf', storage_path: '', expires_on: null, restricted: true }); expect((await k.hr.documents(ids.Maya!)).length).toBe(1);
    await k.as('karim@demo.ae'); expect((await k.hr.documents(ids.Maya!)).length).toBe(0); await k.as('maya@demo.ae'); expect((await k.hr.documents(ids.Maya!)).length).toBe(1);
  });

  it('pay sheet to a bank file: problems are listed first, then the file is built from decrypted values and logged', async () => {
    await k.as('hamad@demo.ae'); const co = k.ctx.me().company.id; await k.svc.from('hr_setting').update({ establishment_id: '1234567', bank_routing: '987654321' }).eq('company_id', co);
    await k.as('dana@demo.ae'); await k.hr.savePrivate(ids.Omar!, { iban: 'AE070331234567890123457', labour_card: '12345678901235' }); await k.as('maya@demo.ae'); expect(await k.code(k.hr.savePaySheet('2026-12-01', []))).toBe('FORBIDDEN');
    await k.as('hamad@demo.ae');
    const bad = await k.hr.savePaySheet('2026-11-17', [{ employee_id: ids.Maya!, basic_fils: 900_000 }]); expect(await k.code(k.hr.wpsFile(bad))).toBe('INVALID_STATE'); await k.hr.finalizePaySheet(bad);
    const prob = await k.hr.wpsFile(bad); expect('problems' in prob && prob.problems.some((p) => p.field === 'bank_routing')).toBe(true); expect(await k.code(k.hr.savePaySheet('2026-11-01', []))).toBe('LOCKED');
    const sid = await k.hr.savePaySheet('2026-12-17', [{ employee_id: ids.Maya!, basic_fils: 900_000, allowances_fils: 100_000, bank_routing: '123456789' }, { employee_id: ids.Omar!, basic_fils: 800_000, unpaid_days: 1, bank_routing: '123456789' }]);
    expect((await k.hr.paySheet(sid)).sheet.month).toBe('2026-12-01'); expect((await k.hr.paySheets()).length).toBeGreaterThanOrEqual(2); await k.hr.finalizePaySheet(sid);
    const out = await k.hr.wpsFile(sid); expect('file' in out).toBe(true); if ('file' in out) { expect(out.count).toBe(2); expect(out.file).toContain('EDR,12345678901234,123456789,AE070331234567890123456,2026-12-01,2026-12-31,31,10000.00,0.00,0'); expect(out.file).toContain('SCR,1234567,987654321'); }
    await k.as('noura@demo.ae'); const log = await k.api.audit({ object: 'pay_sheet' }); expect(log.some((a) => a.action === 'export')).toBe(true); expect(log.some((a) => a.action === 'read')).toBe(true); expect(JSON.stringify(log)).not.toContain('900000');
  });

  it('end-of-service estimate from the decrypted salary (marked for legal review); own export; leavers only for anonymise', async () => {
    await k.as('maya@demo.ae'); const g = await k.hr.gratuity(ids.Maya!); expect(g?.status).toBe('needs legal review'); expect(g!.amount_fils).toBeGreaterThan(0);
    const ex = (await k.hr.exportEmployee(ids.Maya!)) as { employee: { name_en: string }; private_fields_held: string[] }; expect(ex.employee.name_en).toBe('Maya'); expect(ex.private_fields_held).toContain('salary'); expect(JSON.stringify(ex)).not.toContain('enc:');
    expect(await k.code(k.hr.exportEmployee(ids.Omar!))).toBe('FORBIDDEN'); await k.as('noura@demo.ae'); expect(await k.code(k.hr.anonymise(ids.Maya!))).toBe('NOT_A_LEAVER');
  });

  it('kiosk: HR checks a person in and out by number, a colleague cannot; location is stored only when the company allows it', async () => {
    await k.as('dana@demo.ae'); await k.hr.saveEmployee(ids.Omar!, { number: 'K-77' }); expect((await k.hr.kiosk('K-77')).action).toBe('in'); expect((await k.hr.kiosk('K-77')).action).toBe('out');
    expect(await k.code(k.hr.kiosk('nope'))).toBe('NOT_FOUND'); await k.as('maya@demo.ae'); expect(await k.code(k.hr.kiosk('K-77'))).toBe('FORBIDDEN');
    await k.as('dana@demo.ae'); expect((await k.hr.hrSettings()).geo_logging).toBe(false);
  });
  it('allowances: encrypted like the salary, read by HR or the person, refused to a colleague', async () => {
    await k.as('dana@demo.ae'); await k.hr.savePrivate(ids.Omar!, { allowances: '1200' }); const raw = (await k.svc.from('employee_private').select('*').eq('employee_id', ids.Omar!)).data as Record<string, string>[]; expect(raw[0]!.allowances_enc).toMatch(/^enc:v1\./);
    expect((await k.hr.readPrivate(ids.Omar!, ['allowances'])).allowances).toBe('1200'); await k.as('omar@demo.ae'); expect((await k.hr.readPrivate(ids.Omar!, ['allowances'])).allowances).toBe('1200'); await k.as('maya@demo.ae'); expect(await k.code(k.hr.readPrivate(ids.Omar!, ['allowances']))).toBe('FORBIDDEN');
  });
});
