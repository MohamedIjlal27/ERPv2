-- Credit notes and payment reminders.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'i', invoice_save(null, '{"customer_name":"Credit Co","lines":[{"description":"Goods","qty":10,"unit_price_fils":10000}]}'::jsonb); -- 1,000.00 + 50.00 VAT = 1,050.00
select invoice_issue((select v from ids where k = 'i'));
select t_raises(format($$select credit_note_create('%s', 1000, '')$$, (select v from ids where k = 'i')), 'REASON_REQUIRED', 'a reason is required');
select t_raises(format($$select credit_note_create('%s', 0, 'x')$$, (select v from ids where k = 'i')), 'INVALID_AMOUNT', 'a positive amount');
select t_raises(format($$select credit_note_create('%s', 100001, 'x')$$, (select v from ids where k = 'i')), 'INVALID_AMOUNT', 'cannot credit more than the invoice');
create temp table cn as select credit_note_create((select v from ids where k = 'i'), 20000, 'Damaged goods') n; grant select on cn to authenticated;
select t_eq((select n ~ '^CN-[0-9]{4}-[0-9]{6}$' from cn), true, 'numbered CN-year-sequence');
select t_eq((select credited_fils from invoice_v where id = (select v from ids where k = 'i')), 21000::bigint, '200.00 + 10.00 VAT credited');
select t_eq((select total_fils from credit_note_v where invoice_id = (select v from ids where k = 'i')), 21000::bigint, 'the note total');
select t_raises(format($$select invoice_void('%s', 'x')$$, (select v from ids where k = 'i')), 'INVALID_STATE', 'a credited invoice cannot be voided');
select t_raises(format($$select invoice_pay('%s', 84001, 'bank')$$, (select v from ids where k = 'i')), 'INVALID_AMOUNT', 'a receipt is limited to what is still owed (840.00)');
select invoice_pay((select v from ids where k = 'i'), 84000, 'bank');
select t_eq((select status from invoice_v where id = (select v from ids where k = 'i')), 'paid', 'paid plus credited settles it');
reset role;
select t_eq((select sum(l.debit_fils - l.credit_fils)::bigint from journal_line l join journal_entry e on e.id = l.entry_id where e.source = 'credit_note' and e.source_id = (select id from credit_note where invoice_id = (select v from ids where k = 'i'))), 0::bigint, 'the credit note entry balances');
select t_eq((select count(*) from journal_entry where source = 'credit_note' and source_id = (select id from credit_note where invoice_id = (select v from ids where k = 'i'))), 1::bigint, 'one entry');
-- reminders
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'o', invoice_save(null, '{"customer_name":"Late Co","due_date":null,"lines":[{"description":"x","qty":1,"unit_price_fils":10000}]}'::jsonb);
select invoice_issue((select v from ids where k = 'o')); select invoice_set_email((select v from ids where k = 'o'), 'Late@Example.test');
select t_raises(format($$select invoice_set_email('%s', 'bad')$$, (select v from ids where k = 'o')), 'INVALID_INPUT', 'a valid email');
select t_eq(invoice_remind(current_date), 0, 'not overdue yet');
select t_eq(invoice_remind(current_date + 40), 1, 'overdue: one reminder');
select t_eq(invoice_remind(current_date + 41), 0, 'not again within a week');
select t_eq(invoice_remind(current_date + 48), 1, 'again after a week');
reset role; select t_eq((select count(*) from email_event where kind = 'invoice_reminder' and to_email = 'late@example.test'), 2::bigint, 'two emails queued, in lower case');
set role authenticated; set request.jwt.claim.sub = :'rep2'; select t_raises($$select invoice_remind()$$, 'FORBIDDEN', 'a viewer cannot send reminders'); select t_raises($$select credit_note_create(gen_random_uuid(), 1, 'x')$$, 'FORBIDDEN', 'nor credit');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from credit_note_v), 0::bigint, 'another company sees nothing');
