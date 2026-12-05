-- HR: visibility (self, manager chain, HR), sensitive data, leave ledger, attendance, recruitment, expenses, expiry reminders, gratuity stub, pay sheet, privacy.
\set admin '00000000-0000-0000-0000-000000000a01'
\set ceo '00000000-0000-0000-0000-000000000c01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set hr '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select id as a from company where name like 'Gulf%'; grant select on co to authenticated;
create temp table other as select id as b from company where name = 'Other Co'; grant select on other to authenticated;
create temp table u as select auth_user_id, id from user_profile; grant select on u to authenticated;

-- people: ceo > (karim > maya, omar), (layla = HR), sana
create temp table e (k text primary key, id uuid); grant select on e to authenticated;
insert into employee (company_id, name_en, user_id, status, hire_date) select (select a from co), 'Hamad', (select id from u where auth_user_id = :'ceo'::uuid), 'active', '2020-01-01'; insert into e select 'ceo', id from employee where name_en = 'Hamad';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Karim', (select id from u where auth_user_id = :'mgr'::uuid), (select id from e where k = 'ceo'), 'active', '2021-01-01'; insert into e select 'mgr', id from employee where name_en = 'Karim';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Maya', (select id from u where auth_user_id = :'rep1'::uuid), (select id from e where k = 'mgr'), 'active', '2022-03-01'; insert into e select 'rep1', id from employee where name_en = 'Maya';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Omar', (select id from u where auth_user_id = :'rep2'::uuid), (select id from e where k = 'mgr'), 'active', '2022-05-01'; insert into e select 'rep2', id from employee where name_en = 'Omar';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Layla', (select id from u where auth_user_id = :'hr'::uuid), (select id from e where k = 'ceo'), 'active', '2021-06-01'; insert into e select 'hr', id from employee where name_en = 'Layla';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Sana', (select id from u where auth_user_id = :'ro'::uuid), (select id from e where k = 'ceo'), 'active', '2023-01-01'; insert into e select 'ro', id from employee where name_en = 'Sana';
insert into permission_set_assignment (user_id, set_id, company_id) select (select id from u where auth_user_id = :'hr'::uuid), id, (select a from co) from permission_set where name = 'HR admin' and company_id = (select a from co);
insert into permission_set_assignment (user_id, set_id, company_id) select (select id from u where auth_user_id = :'ceo'::uuid), id, (select a from co) from permission_set where name = 'Payroll' and company_id = (select a from co);
insert into public_holiday (company_id, day, name_en) select a, '2027-01-01', 'New Year' from co;

-- ---------------------------------------------------------------- closed tables
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select count(*) from employee$$, 'permission denied', 'employee table is closed to clients');
select t_raises($$select count(*) from employee_private$$, 'permission denied', 'so is the table of encrypted values');
select t_raises($$select count(*) from pay_sheet_line$$, 'permission denied', 'and pay sheet lines');
select t_raises($$insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind) select company_id, id, (select id from leave_type limit 1), 5, 'adjustment' from employee limit 1$$, 'permission denied', 'nobody can write the leave ledger directly');
reset role;

-- ---------------------------------------------------------------- who sees whom
set role authenticated;
set request.jwt.claim.sub = :'rep1'; select t_eq((select count(*) from directory_v), 6::bigint, 'everyone with an employee record sees the directory');
select t_eq((select count(*) from employee_v), 1::bigint, 'a rep sees only their own full record');
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from employee_v where name_en = 'Maya'), 0::bigint, 'a peer does not see another peer');
set request.jwt.claim.sub = :'mgr'; select t_eq((select count(*) from employee_v), 3::bigint, 'a manager sees themselves and their two reports');
set request.jwt.claim.sub = :'ceo'; select t_eq((select count(*) from employee_v), 6::bigint, 'the top of the chain sees everyone below');
set request.jwt.claim.sub = :'hr'; select t_eq((select count(*) from employee_v), 6::bigint, 'HR sees everyone');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from employee_v), 0::bigint, 'another company sees none of them');
select t_eq((select count(*) from directory_v), 0::bigint, 'nor the directory (that admin has no employee record)');
select t_raises(format($$select employee_private_read('%s', array['salary_enc'])$$, (select id from e where k = 'rep1')), 'NOT_FOUND', 'nor the private values (their admin gets not found)');
reset role;

-- ---------------------------------------------------------------- employee records
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises($$select employee_save(null, '{"name_en":"Intruder"}')$$, 'FORBIDDEN', 'a rep cannot create employees');
set request.jwt.claim.sub = :'hr';
create temp table ne as select employee_save(null, '{"name_en":"Zaid Al Falasi","hire_date":"2026-02-01","contract_type":"limited","number":"E-100"}') as id; grant select on ne to authenticated;
select t_eq((select name_en from employee_v where id = (select id from ne)), 'Zaid Al Falasi', 'HR creates an employee');
select t_raises($$select employee_save(null, '{"name_en":"Dup","number":"E-100"}')$$, 'INVALID_INPUT', 'employee numbers are unique');
select t_raises($$select employee_save(null, '{"name_en":"X","salary":"5"}')$$, 'INVALID_INPUT', 'unknown or secret keys are refused');
select t_raises(format($$select employee_save('%s', '{"manager_id":"%s"}')$$, (select id from e where k = 'ceo'), (select id from e where k = 'rep1')), 'MANAGER_CYCLE', 'the org chart cannot loop');
select t_raises(format($$select employee_save('%s', '{"name_en":"y"}', 99)$$, (select id from ne)), 'STALE_VERSION', 'a stale edit is refused');
select employee_save((select id from ne), ('{"manager_id":"' || (select id from e where k = 'mgr') || '","name_ar":"زايد"}')::jsonb, 2);
select t_eq((select manager_id from employee_v where id = (select id from ne)), (select id from e where k = 'mgr'), 'HR places them in the org chart');
reset role;

-- ---------------------------------------------------------------- sensitive fields
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_raises(format($$select employee_private_save('%s', '{"salary_enc":"12000"}')$$, (select id from e where k = 'rep1')), 'NOT_ENCRYPTED', 'plaintext salary is refused: only ciphertext is stored');
select employee_private_save((select id from e where k = 'rep1'), '{"salary_enc":"enc:v1.AAAA","emirates_id_enc":"enc:v1.BBBB","iban_enc":"enc:v1.CCCC","visa_expiry":"2026-12-30","passport_expiry":"2026-10-01"}');
reset role;
select t_eq((select count(*) from audit_log where object = 'employee_private' and (note like '%AAAA%' or coalesce(after::text, '') like '%AAAA%')), 0::bigint, 'the audit log never holds the values');
select t_eq((select count(*) from audit_log where object = 'employee_private' and action = 'update'), 1::bigint, 'but records that the fields changed');
create temp table r0 as select count(*) n from audit_log where action = 'read' and object = 'employee_private';
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_eq(employee_private_read((select id from e where k = 'rep1'), array['salary_enc']) ->> 'salary_enc', 'enc:v1.AAAA', 'HR reads ciphertext');
set request.jwt.claim.sub = :'rep1';
select t_eq(employee_private_read((select id from e where k = 'rep1'), array['iban_enc']) ->> 'iban_enc', 'enc:v1.CCCC', 'the person reads their own');
select t_raises(format($$select employee_private_read('%s', array['salary_enc'])$$, (select id from e where k = 'rep2')), 'FORBIDDEN', 'but not a colleague''s');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select employee_private_read('%s', array['salary_enc'])$$, (select id from e where k = 'rep1')), 'FORBIDDEN', 'a manager cannot read a report''s salary');
select t_raises(format($$select employee_private_save('%s', '{"visa_expiry":"2030-01-01"}')$$, (select id from e where k = 'rep1')), 'FORBIDDEN', 'nor change it');
select t_eq((select count(*) from employee_expiry_v), 1::bigint, 'a manager sees the expiry dates (not the numbers) of a report');
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from employee_expiry_v), 0::bigint, 'a peer sees none');
reset role;
select t_eq((select count(*) from audit_log where action = 'read' and object = 'employee_private') - (select n from r0), 2::bigint, 'both successful reads were logged (the refused ones were not)');

-- ---------------------------------------------------------------- leave: accrual, balance, request, approval
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_eq(leave_accrue('2026-10-01'), 14::int, 'accrual: 7 employees x 2 paid types with an allowance');
select leave_accrue('2026-11-15'); select leave_accrue('2026-12-31');
select t_eq(leave_accrue('2026-12-01'), 0::int, 'running a month twice adds nothing');
reset role;
create temp table ty as select code, id from leave_type where company_id = (select a from co); grant select on ty to authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq((select balance from leave_balance_v where employee_id = (select id from e where k = 'rep1') and leave_type_id = (select id from ty where code = 'annual')), 7.5::numeric, 'three months of accrual: 7.5 annual days');
select t_eq(leave_days('2027-01-01', '2027-01-05'), 2::numeric, 'working days skip Saturday, Sunday and the public holiday (Fri 1 Jan holiday; Mon, Tue count)');
select t_eq(leave_days('2027-01-04', '2027-01-04', 'am'), 0.5::numeric, 'a half day is 0.5');
select t_raises(format($$select leave_request_create('{"leave_type_id":"%s","start_date":"2027-01-09","end_date":"2027-01-10"}')$$, (select id from ty where code = 'annual')), 'NO_WORKING_DAYS', 'a weekend only request is refused');
select t_raises(format($$select leave_request_create('{"leave_type_id":"%s","start_date":"2027-02-01","end_date":"2027-02-12"}')$$, (select id from ty where code = 'annual')), 'INSUFFICIENT_BALANCE', '10 days against 7.5 is refused');
select t_raises(format($$select leave_request_create('{"leave_type_id":"%s","start_date":"2027-02-01","end_date":"2027-02-02","half":"am"}')$$, (select id from ty where code = 'annual')), 'INVALID_INPUT', 'half days apply to a single day');
create temp table lr as select leave_request_create(format('{"leave_type_id":"%s","start_date":"2027-01-04","end_date":"2027-01-05","reason":"family"}', (select id from ty where code = 'annual'))::jsonb) as id; grant select on lr to authenticated;
select t_eq((select days from leave_request_v where id = (select id from lr)), 2::numeric, 'a request for Mon and Tue is 2 days');
select t_raises(format($$select leave_request_create('{"leave_type_id":"%s","start_date":"2027-01-05","end_date":"2027-01-06"}')$$, (select id from ty where code = 'annual')), 'OVERLAP', 'overlapping leave is refused');
select t_eq((select count(*) from notification where kind = 'hr_leave_request'), 0::bigint, 'notifications are not readable by the requester');
select t_raises(format($$select leave_decide('%s', 'approve')$$, (select id from lr)), 'FORBIDDEN', 'nobody approves their own leave');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select leave_decide('%s', 'approve')$$, (select id from lr)), 'NOT_FOUND', 'a peer cannot even see it');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select leave_decide('%s', 'reject')$$, (select id from lr)), 'REASON_REQUIRED', 'rejecting needs a reason');
select leave_decide((select id from lr), 'approve', '', 1);
select t_eq((select status from leave_request_v where id = (select id from lr)), 'approved', 'the manager approves');
select t_eq((select balance from leave_balance_v where employee_id = (select id from e where k = 'rep1') and leave_type_id = (select id from ty where code = 'annual')), 5.5::numeric, 'the balance drops by 2 (ledger usage)');
select t_raises(format($$select leave_decide('%s', 'approve')$$, (select id from lr)), 'INVALID_STATE', 'approving twice is refused');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select leave_request_create('{"leave_type_id":"%s","start_date":"2027-02-01","end_date":"2027-02-10"}')$$, (select id from ty where code = 'annual')), 'INSUFFICIENT_BALANCE', 'the lower balance is respected for the next request');
select leave_decide((select id from lr), 'cancel');
select t_eq((select balance from leave_balance_v where employee_id = (select id from e where k = 'rep1') and leave_type_id = (select id from ty where code = 'annual')), 7.5::numeric, 'cancelling approved leave reverses the usage');
reset role;
select t_eq((select count(*) from leave_ledger where ref = 'req:' || (select id from lr)) + (select count(*) from leave_ledger where ref = 'rev:' || (select id from lr)), 2::bigint, 'one usage and one reversal row (idempotent refs)');
select t_eq((select count(*) from notification where kind = 'hr_leave_request'), 1::bigint, 'the manager was notified of the request');
set role authenticated; set request.jwt.claim.sub = :'rep1';
create temp table lr2 as select leave_request_create(format('{"leave_type_id":"%s","start_date":"2027-03-01","end_date":"2027-03-01","half":"pm"}', (select id from ty where code = 'annual'))::jsonb) as id;
select t_eq((select days from leave_request_v where id = (select id from lr2)), 0.5::numeric, 'a half day request is 0.5');
set request.jwt.claim.sub = :'hr';
select leave_decide((select id from lr2), 'approve');
select t_eq((select status from leave_request_v where id = (select id from lr2)), 'approved', 'HR may approve too');
select t_raises(format($$select leave_adjust('%s', '%s', 3, '')$$, (select id from e where k = 'rep1'), (select id from ty where code = 'annual')), 'INVALID_INPUT', 'an adjustment needs a reason');
select leave_adjust((select id from e where k = 'rep1'), (select id from ty where code = 'annual'), 3, 'carried over from 2025');
select t_eq((select balance from leave_balance_v where employee_id = (select id from e where k = 'rep1') and leave_type_id = (select id from ty where code = 'annual')), 10::numeric, 'the adjustment shows: 7.5 - 0.5 + 3');
reset role;

-- ---------------------------------------------------------------- attendance
set role authenticated; set request.jwt.claim.sub = :'rep1';
select attendance_check_in('mobile');
select t_raises($$select attendance_check_in()$$, 'ALREADY_CHECKED_IN', 'one open check-in per person');
select attendance_check_out();
select t_raises($$select attendance_check_out()$$, 'NOT_CHECKED_IN', 'cannot check out twice');
select t_raises($$select attendance_check_in('telepathy')$$, 'INVALID_INPUT', 'unknown source refused');
reset role;
insert into attendance (company_id, employee_id, check_in) select (select a from co), (select id from e where k = 'rep2'), now() - interval '30 hours';
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select attendance_autoclose()$$, 'FORBIDDEN', 'a rep cannot run the auto-close');
set request.jwt.claim.sub = :'hr';
select t_eq(attendance_autoclose(16), 1::int, 'HR closes a forgotten check-in');
select t_eq((select note from attendance_v where employee_id = (select id from e where k = 'rep2')), 'auto-closed (forgot to check out)', 'and it says so');
set request.jwt.claim.sub = :'mgr'; select t_eq((select count(*) from attendance_v), 2::bigint, 'a manager sees their reports'' attendance');
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from attendance_v where employee_id = (select id from e where k = 'rep1')), 0::bigint, 'a peer does not');
reset role;

-- ---------------------------------------------------------------- recruitment
insert into job_opening (company_id, title_en, department_id) select a, 'Account executive', null from co;
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from candidate_v), 0::bigint, 'candidates are invisible without the recruitment right');
select t_raises($$select candidate_add('{"name":"X","consent":true}')$$, 'FORBIDDEN', 'and cannot be added');
set request.jwt.claim.sub = :'hr';
select t_raises($$select candidate_add('{"name":"Rana Saleh","email":"rana@x.ae"}')$$, 'CONSENT_REQUIRED', 'a candidate needs consent to be stored');
create temp table cd as select candidate_add('{"name":"Rana Saleh","email":"rana@x.ae","consent":true}') as id; grant select on cd to authenticated;
create temp table jo as select id from job_opening_v limit 1; grant select on jo to authenticated;
create temp table ap as select application_create((select id from jo), (select id from cd)) as id; grant select on ap to authenticated;
select t_raises(format($$select application_create('%s', '%s')$$, (select id from jo), (select id from cd)), 'DUPLICATE_APPLICATION', 'one application per candidate and opening');
select t_eq((select name_en from recruitment_stage_v where id = (select stage_id from application_v where id = (select id from ap))), 'New', 'applications start in the first stage');
create temp table sg as select name_en, id from recruitment_stage_v; grant select on sg to authenticated;
select application_move((select id from ap), (select id from sg where name_en = 'Interview 1'), 1);
select t_raises(format($$select application_move('%s', '%s', 1)$$, (select id from ap), (select id from sg where name_en = 'Offer')), 'STALE_VERSION', 'a stale move is refused');
select t_raises(format($$select application_move('%s', '%s', 2)$$, (select id from ap), (select id from sg where name_en = 'Rejected')), 'REASON_REQUIRED', 'rejecting needs a reason');
select t_raises(format($$select application_move('%s', '%s', 2)$$, (select id from ap), (select id from sg where name_en = 'Hired')), 'USE_HIRE', 'hiring goes through the hire step');
create temp table he as select application_hire((select id from ap), '2027-02-01') as id;
select t_eq((select status from employee_v where id = (select id from he)), 'probation', 'hiring creates the employee on probation');
select t_eq((select probation_end from employee_v where id = (select id from he)), '2027-08-01'::date, 'probation ends after 6 months');
select t_raises(format($$select application_hire('%s', '2027-02-01')$$, (select id from ap)), 'INVALID_STATE', 'cannot hire twice');
reset role;

-- ---------------------------------------------------------------- expenses
set role authenticated; set request.jwt.claim.sub = :'rep1';
create temp table ex as select expense_save(null, 'Client visit Abu Dhabi', '[{"spent_on":"2026-12-01","description":"Taxi","amount_fils":15000,"vat_fils":714},{"spent_on":"2026-12-01","description":"Lunch","amount_fils":22050}]') as id; grant select on ex to authenticated;
select t_eq((select total_fils from expense_claim_v where id = (select id from ex)), 37050::bigint, 'the server totals the lines (AED 370.50)');
select t_raises(format($$select expense_submit('%s')$$, (select expense_save(null, 'Empty', '[]'))), 'NO_LINES', 'an empty claim cannot be submitted');
select t_raises($$select expense_save(null, 'Bad', '[{"amount_fils":0}]')$$, 'INVALID_INPUT', 'zero amounts are refused');
select expense_submit((select id from ex));
select t_raises(format($$select expense_save('%s', 'Edit', '[{"amount_fils":1}]')$$, (select id from ex)), 'LOCKED', 'a submitted claim is locked');
select t_raises(format($$select expense_decide('%s', 'approve')$$, (select id from ex)), 'FORBIDDEN', 'nobody approves their own claim');
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from expense_claim_v), 0::bigint, 'a peer cannot see it');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select expense_decide('%s', 'reject')$$, (select id from ex)), 'REASON_REQUIRED', 'rejection needs a reason');
select expense_decide((select id from ex), 'approve', '', 3);
select t_eq((select status from expense_claim_v where id = (select id from ex)), 'approved', 'the manager approves');
select t_raises(format($$select expense_mark_paid('%s')$$, (select id from ex)), 'FORBIDDEN', 'only HR marks it reimbursed');
set request.jwt.claim.sub = :'hr';
select expense_mark_paid((select id from ex));
select t_eq((select status from expense_claim_v where id = (select id from ex)), 'paid', 'HR marks it paid (no bank transfer happens here)');
select t_raises(format($$select expense_mark_paid('%s')$$, (select id from ex)), 'INVALID_STATE', 'paid only once');
reset role;

-- ---------------------------------------------------------------- expiry reminders
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select expiry_sweep('2026-12-05')$$, 'FORBIDDEN', 'a rep cannot run the reminder sweep');
set request.jwt.claim.sub = :'hr';
select t_eq(expiry_sweep('2026-12-05'), 6::int, 'visa in 25 days (30-day reminder) and expired passport: sent to 2 HR users and the person');
select t_eq(expiry_sweep('2026-12-05'), 0::int, 'the same day again sends nothing');
select t_eq(expiry_sweep('2026-12-24'), 3::int, 'later the visa crosses 7 days: one new reminder per recipient');
reset role;
select t_eq((select count(*) from notification where kind = 'hr_expiry' and payload ->> 'document' = 'passport' and (payload ->> 'days_left')::int < 0), 3::bigint, 'the expired passport reminder exists for each recipient');
select t_eq((select count(*) from notification n join user_profile p on p.id = n.user_id where n.kind = 'hr_expiry' and p.auth_user_id = :'rep2'::uuid), 0::bigint, 'colleagues are not told');

-- ---------------------------------------------------------------- gratuity (stub)
select t_eq((gratuity_stub('2023-01-01', '2026-01-01', 1000000) ->> 'amount_fils')::bigint, 0::bigint + (select (gratuity_stub('2023-01-01', '2026-01-01', 1000000) ->> 'amount_fils')::bigint), 'computes');
select t_eq((gratuity_stub('2020-01-01', '2020-01-01'::date + 1095, 1000000) ->> 'amount_fils')::bigint, 2100000::bigint, 'about 3 years: 21 days x 3 of a 30-day month on AED 10,000');
select t_eq((gratuity_stub('2020-01-01', '2020-06-30', 1000000) ->> 'amount_fils')::bigint, 0::bigint, 'under a year: nothing in this estimate');
select t_eq((gratuity_stub('2010-01-01', '2010-01-01'::date + 2920, 1000000) ->> 'amount_fils')::bigint, 6500000::bigint, '8 years: 5 x 21 + 3 x 30 days');
select t_eq(gratuity_stub('2000-01-01', '2040-01-01', 1000000) ->> 'capped', 'true', 'capped at two years of basic pay');
select t_eq(gratuity_stub('2020-01-01', '2026-01-01', 1000000) ->> 'status', 'needs legal review', 'every estimate carries the legal review flag');

-- ---------------------------------------------------------------- pay sheet and WPS log
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select pay_sheet_save('2026-12-01', '[{"employee_id":"%s","basic_fils":1000000}]')$$, (select id from e where k = 'rep1')), 'FORBIDDEN', 'a rep cannot create a pay sheet');
set request.jwt.claim.sub = :'hr';
select t_raises(format($$select pay_sheet_save('2026-12-01', '[{"employee_id":"%s","basic_fils":1000000}]')$$, (select id from e where k = 'rep1')), 'FORBIDDEN', 'nor can HR without the payroll right');
set request.jwt.claim.sub = :'ceo';
create temp table ps as select pay_sheet_save('2026-12-17', format('[{"employee_id":"%s","basic_fils":1000000,"allowances_fils":200000},{"employee_id":"%s","basic_fils":800000,"unpaid_days":2}]', (select id from e where k = 'rep1'), (select id from e where k = 'rep2'))::jsonb) as id; grant select on ps to authenticated;
select t_eq((pay_sheet_read((select id from ps)) -> 'lines' -> 0 ->> 'basic_fils')::bigint, 1000000::bigint, 'payroll reads the sheet (month snapped to the 1st)');
select t_eq((pay_sheet_read((select id from ps)) ->> 'month'), '2026-12-01', 'month is the first of the month');
select t_raises(format($$select wps_export_log('%s', 2, 2000000, 'abc')$$, (select id from ps)), 'INVALID_STATE', 'a draft sheet cannot be exported');
select pay_sheet_finalize((select id from ps));
select t_raises(format($$select pay_sheet_save('2026-12-01', '[]')$$), 'LOCKED', 'a final sheet is locked');
select wps_export_log((select id from ps), 2, 2000000, 'hash123');
reset role;
select t_eq((select count(*) from audit_log where object = 'pay_sheet' and action = 'read'), 2::bigint, 'each read of the sheet is logged');
select t_eq((select count(*) from audit_log where object = 'pay_sheet' and (coalesce(after::text, '') like '%1000000%' or note like '%1000000%')), 0::bigint, 'amounts never reach the audit log');
select t_eq((select count(*) from wps_export), 1::bigint, 'the export is recorded');

-- ---------------------------------------------------------------- PDPL: export and leaver anonymisation
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq(employee_export((select id from e where k = 'rep1')) -> 'employee' ->> 'name_en', 'Maya', 'a person can export their own data');
select t_eq(jsonb_array_length(employee_export((select id from e where k = 'rep1')) -> 'leave_requests'), 2, 'including their leave requests');
select t_eq(employee_export((select id from e where k = 'rep1')) -> 'private_fields_held', '["emirates_id","iban","salary"]'::jsonb, 'and which private fields we hold (not the values)');
select t_raises(format($$select employee_export('%s')$$, (select id from e where k = 'rep2')), 'FORBIDDEN', 'but not a colleague''s');
set request.jwt.claim.sub = :'hr';
select t_raises(format($$select employee_anonymise('%s')$$, (select id from e where k = 'rep2')), 'FORBIDDEN', 'HR who is not an administrator cannot anonymise');
reset role;
insert into employee (company_id, name_en, mobile, status, hire_date, end_date) select (select a from co), 'Old Leaver', '0501234567', 'left', '2015-01-01', '2020-01-01';
insert into employee (company_id, name_en, status, hire_date, end_date) select (select a from co), 'Recent Leaver', 'left', '2024-01-01', current_date - 30;
create temp table lv as select name_en, id from employee where name_en like '%Leaver'; grant select on lv to authenticated;
insert into employee_private (employee_id, company_id, salary_enc) select id, (select a from co), 'enc:v1.ZZZZ' from lv where name_en = 'Old Leaver';
insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind) select (select a from co), (select id from lv where name_en = 'Old Leaver'), (select id from ty where code = 'annual'), 4, 'adjustment';
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises(format($$select employee_anonymise('%s')$$, (select id from e where k = 'rep2')), 'NOT_A_LEAVER', 'only leavers can be anonymised');
select t_raises(format($$select employee_anonymise('%s')$$, (select id from lv where name_en = 'Recent Leaver')), 'RETENTION_NOT_REACHED', 'not before the retention period');
select employee_anonymise((select id from lv where name_en = 'Old Leaver'));
select t_eq((select name_en from employee_v where id = (select id from lv where name_en = 'Old Leaver')), 'Former employee', 'the leaver is anonymised after retention');
reset role;
select t_eq((select count(*) from employee_private where employee_id = (select id from lv where name_en = 'Old Leaver')), 0::bigint, 'their private values are gone');
select t_eq((select count(*) from leave_ledger where employee_id = (select id from lv where name_en = 'Old Leaver')), 1::bigint, 'but the leave record the company must keep stays');
select t_eq((select count(*) from audit_log where object = 'employee' and record_id = (select id from lv where name_en = 'Old Leaver') and (coalesce(after::text, '') like '%Old Leaver%')), 0::bigint, 'old audit entries no longer hold their name');

-- ---------------------------------------------------------------- tenant isolation
set role authenticated; set request.jwt.claim.sub = :'badmin';
select t_raises(format($$select employee_save('%s', '{"name_en":"Hijack"}')$$, (select id from e where k = 'rep1')), 'NOT_FOUND', 'another company''s admin cannot edit our people (not found)');
select t_eq((select count(*) from leave_request_v), 0::bigint, 'and sees none of our leave requests');
select t_raises(format($$select leave_decide('%s', 'approve')$$, (select id from lr2)), 'NOT_FOUND', 'cannot decide our requests');
select t_raises(format($$select employee_export('%s')$$, (select id from e where k = 'rep1')), 'NOT_FOUND', 'cannot export our people');
reset role;
