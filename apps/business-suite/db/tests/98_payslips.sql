-- Payslips: own payslip only once final, payroll staff any, reads logged, notice without amounts.
\set ceo '00000000-0000-0000-0000-000000000c01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set hr '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into ids select 'maya', id from employee where name_en = 'Maya'; insert into ids select 'karim', id from employee where name_en = 'Karim';

set role authenticated; set request.jwt.claim.sub = :'ceo';
insert into ids select 'sheet', pay_sheet_save('2027-02-01', format('[{"employee_id":"%s","basic_fils":1000000,"allowances_fils":200000,"deductions_fils":50000,"unpaid_days":1},{"employee_id":"%s","basic_fils":800000}]', (select v from ids where k = 'maya'), (select v from ids where k = 'karim'))::jsonb);
insert into ids select 'line_maya', id from payslips_of_sheet((select v from ids where k = 'sheet')) where name = 'Maya';
insert into ids select 'line_karim', id from payslips_of_sheet((select v from ids where k = 'sheet')) where name = 'Karim';
select t_eq((select count(*) from payslips_of_sheet((select v from ids where k = 'sheet'))), 2::bigint, 'payroll lists who is on the sheet');
select t_eq((payslip_read((select v from ids where k = 'line_maya')) ->> 'net_fils')::bigint, 1150000::bigint, 'payroll can preview a draft: net = basic + allowances - deductions');
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from my_payslips() where month = '2027-02-01'), 0::bigint, 'a draft sheet gives the person no payslip yet');
select t_raises(format($$select payslip_read('%s')$$, (select v from ids where k = 'line_maya')), 'NOT_FOUND', 'and they cannot read it');
set request.jwt.claim.sub = :'hr'; select t_raises(format($$select payslips_of_sheet('%s')$$, (select v from ids where k = 'sheet')), 'FORBIDDEN', 'HR without the payroll right cannot list a sheet');
set request.jwt.claim.sub = :'ceo'; select pay_sheet_finalize((select v from ids where k = 'sheet'));
reset role;
select t_eq((select count(*) from notification where kind = 'hr_payslip' and payload ->> 'month' = '2027-02'), 2::bigint, 'finalising notifies each person in the app');
select t_eq((select count(*) from email_event where kind = 'payslip_ready' and payload ->> 'month' = '2027-02'), (select count(*) from employee e left join user_profile u on u.id = e.user_id where e.id in (select v from ids where k in ('maya', 'karim')) and coalesce(nullif(btrim(e.work_email), ''), u.email) is not null), 'and by email where there is an address');
select t_eq((select count(*) from email_event where kind = 'payslip_ready' and payload::text ~ '[0-9]{5,}'), 0::bigint, 'the notice carries no amounts');
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from my_payslips() where month = '2027-02-01'), 1::bigint, 'once final, the person sees their payslip');
select t_eq((payslip_read((select v from ids where k = 'line_maya')) ->> 'net_fils')::bigint, 1150000::bigint, 'with the right net');
select t_eq(payslip_read((select v from ids where k = 'line_maya')) -> 'employee' ->> 'name_en', 'Maya', 'and their details');
select t_raises(format($$select payslip_read('%s')$$, (select v from ids where k = 'line_karim')), 'NOT_FOUND', 'but not a colleague''s');
set request.jwt.claim.sub = :'rep2'; select t_raises(format($$select payslip_read('%s')$$, (select v from ids where k = 'line_maya')), 'NOT_FOUND', 'nor can another person');
set request.jwt.claim.sub = :'mgr'; select t_raises(format($$select payslip_read('%s')$$, (select v from ids where k = 'line_maya')), 'NOT_FOUND', 'not even their manager without the payroll right');
set request.jwt.claim.sub = :'badmin'; select t_raises(format($$select payslip_read('%s')$$, (select v from ids where k = 'line_maya')), 'NOT_FOUND', 'another company sees nothing');
select t_eq((select count(*) from my_payslips()), 0::bigint, 'and has no payslips of ours');
reset role;
select t_eq((select count(*) from audit_log where object = 'payslip' and action = 'read' and record_id in (select v from ids where k in ('line_maya', 'line_karim'))), 3::bigint, 'every successful read was logged (a payroll preview and the person twice)');
