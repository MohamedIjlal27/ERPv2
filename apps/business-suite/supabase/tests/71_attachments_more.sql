-- Files on HR documents, expense receipts and products.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set hr '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into ids select 'maya', id from employee where name_en = 'Maya';
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'claim', expense_save(null, 'Receipts test', '[{"spent_on":"2027-01-05","description":"Taxi","amount_fils":5000}]');
insert into ids select 'r1', attachment_add('hr_expense', (select v from ids where k = 'claim'), 'taxi.pdf', 'application/pdf', 1000, repeat('b', 64), 'co/rcpt-1');
select t_eq((select count(*) from attachment_list('hr_expense', (select v from ids where k = 'claim'))), 1::bigint, 'the claimant adds a receipt and sees it');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select attachment_add('hr_expense', '%s', 'x.pdf', 'application/pdf', 10, repeat('b', 64), 'co/rcpt-2')$$, (select v from ids where k = 'claim')), 'NOT_FOUND', 'a colleague cannot add to it');
select t_eq((select count(*) from attachment_list('hr_expense', (select v from ids where k = 'claim'))), 0::bigint, 'nor list its receipts');
set request.jwt.claim.sub = :'mgr';
select t_eq((select count(*) from attachment_list('hr_expense', (select v from ids where k = 'claim'))), 1::bigint, 'the manager can read the receipts');
select t_raises(format($$select attachment_add('hr_expense', '%s', 'x.pdf', 'application/pdf', 10, repeat('b', 64), 'co/rcpt-3')$$, (select v from ids where k = 'claim')), 'FORBIDDEN', 'but not add one');
set request.jwt.claim.sub = :'hr';
select t_eq((attachment_add('hr_expense', (select v from ids where k = 'claim'), 'hr.pdf', 'application/pdf', 10, repeat('b', 64), 'co/rcpt-4') is not null), true, 'HR can add one');
select hr_document_add((select v from ids where k = 'maya'), '{"type":"contract","name":"Contract.pdf","restricted":true}');
insert into ids select 'doc', id from hr_document_v where name = 'Contract.pdf';
select t_eq((attachment_add('hr_document', (select v from ids where k = 'doc'), 'contract.pdf', 'application/pdf', 10, repeat('c', 64), 'co/doc-1') is not null), true, 'HR attaches a file to an HR document');
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from attachment_list('hr_document', (select v from ids where k = 'doc'))), 1::bigint, 'the person sees the file of their own restricted document');
select t_raises(format($$select attachment_add('hr_document', '%s', 'x.pdf', 'application/pdf', 10, repeat('c', 64), 'co/doc-2')$$, (select v from ids where k = 'doc')), 'FORBIDDEN', 'but cannot add to it');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from attachment_list('hr_document', (select v from ids where k = 'doc'))), 0::bigint, 'a colleague sees no files of it');
