-- Payroll in the ledger: finalising books the month once, the salary file books the payment once, only totals, period lock respected.
\set ceo '00000000-0000-0000-0000-000000000c01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into ids select 'maya', id from employee where name_en = 'Maya'; insert into ids select 'karim', id from employee where name_en = 'Karim';
select t_eq((select count(*) from ledger_account where system_key in ('salaries', 'salaries_payable', 'deductions_payable')), 3::bigint * (select count(*) from company), 'every company has the three payroll accounts');
set role authenticated; set request.jwt.claim.sub = :'ceo';
insert into ids select 'sheet', pay_sheet_save('2027-03-01', format('[{"employee_id":"%s","basic_fils":1000000,"allowances_fils":200000,"deductions_fils":50000},{"employee_id":"%s","basic_fils":800000}]', (select v from ids where k = 'maya'), (select v from ids where k = 'karim'))::jsonb);
reset role;
select t_eq((select count(*) from journal_entry where source = 'payroll' and source_id = (select v from ids where k = 'sheet')), 0::bigint, 'a draft sheet posts nothing');
set role authenticated; set request.jwt.claim.sub = :'ceo'; select pay_sheet_finalize((select v from ids where k = 'sheet')); reset role;
select t_eq((select entry_date::text from journal_entry where source_id = (select v from ids where k = 'sheet') and source = 'payroll'), '2027-03-31', 'booked at the end of the month');
create temp table je as select l.debit_fils d, l.credit_fils c, a.system_key k from journal_line l join ledger_account a on a.id = l.account_id join journal_entry e on e.id = l.entry_id where e.source = 'payroll' and e.source_id = (select v from ids where k = 'sheet');
select t_eq((select d from je where k = 'salaries'), 2000000::bigint, 'expense = basic + allowances = 20,000.00');
select t_eq((select c from je where k = 'salaries_payable'), 1950000::bigint, 'payable = net pay');
select t_eq((select c from je where k = 'deductions_payable'), 50000::bigint, 'deductions held = 500.00');
select t_eq((select count(*) from journal_entry where source = 'payroll' and source_id = (select v from ids where k = 'sheet')), 1::bigint, 'one entry per sheet');
set role authenticated; set request.jwt.claim.sub = :'ceo';
select wps_export_log((select v from ids where k = 'sheet'), 2, 1950000, 'hash1'); select wps_export_log((select v from ids where k = 'sheet'), 2, 1950000, 'hash2'); reset role;
select t_eq((select count(*) from journal_entry where source = 'payroll_payment' and source_id = (select v from ids where k = 'sheet')), 1::bigint, 'the payment is booked once, however often the file is exported');
select t_eq((select sum(l.debit_fils)::bigint from journal_line l join journal_entry e on e.id = l.entry_id where e.source = 'payroll_payment' and e.source_id = (select v from ids where k = 'sheet')), 1950000::bigint, 'salaries payable cleared by the net pay');
select t_eq((select sum(l.debit_fils - l.credit_fils)::bigint from journal_line l join ledger_account a on a.id = l.account_id join journal_entry e on e.id = l.entry_id where a.system_key = 'salaries_payable' and e.source_id = (select v from ids where k = 'sheet')), 0::bigint, 'payable is zero after payment');
select t_eq((select count(*) from audit_log where object = 'journal_entry' and note like '%50000%'), 0::bigint, 'no per-person amount is written to the audit log');
