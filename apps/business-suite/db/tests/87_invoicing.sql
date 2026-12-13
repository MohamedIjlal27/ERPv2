-- Invoicing: draft, from an accepted quote, issue (number, TRN, ledger), receipts, void, rights, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table co as select company_id id from user_profile where auth_user_id = :'admin'::uuid; grant select on co to authenticated;
select t_eq((select count(*) from permission_set where name in ('Billing', 'Billing viewer')), 2::bigint * (select count(*) from company), 'every company has the billing sets');
select t_eq((select count(*) from permission_set where name = 'Accountant' and (grants -> 'invoice' ->> 'pay') = 'true'), (select count(*) from company), 'accountants can invoice');
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id where p.auth_user_id = :'rep2'::uuid and s.name = 'Billing viewer' on conflict do nothing;
insert into ids select 'acct', id from account where company_id = (select id from co) and anonymised_at is null limit 1;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'inv', invoice_save(null, format('{"account_id":"%s","lines":[{"description":"Consulting","qty":10,"unit_price_fils":50000,"discount_bp":1000},{"description":"Travel","qty":1,"unit_price_fils":25000}]}', (select v from ids where k = 'acct'))::jsonb);
select t_eq((select subtotal_fils from invoice_v where id = (select v from ids where k = 'inv')), 475000::bigint, 'lines: 10 x 500.00 less 10% = 4,500.00, plus 250.00');
select t_eq((select vat_fils from invoice_v where id = (select v from ids where k = 'inv')), 23750::bigint, 'VAT 5% = 237.50');
select t_eq((select total_fils from invoice_v where id = (select v from ids where k = 'inv')), 498750::bigint, 'total 4,987.50');
select t_eq((select number is null and status = 'draft' from invoice_v where id = (select v from ids where k = 'inv')), true, 'a draft has no number');
select t_raises($$select invoice_save(null, '{"customer_name":"x","lines":[]}')$$, 'INVALID_INPUT', 'a draft needs lines');
select t_raises($$select invoice_save(null, '{"customer_name":"x","lines":[{"description":"a","qty":0,"unit_price_fils":1}]}')$$, 'INVALID_INPUT', 'a quantity of zero is refused');
select t_raises($$select invoice_save(null, '{"customer_name":"x","customer_trn":"123","lines":[{"description":"a","qty":1,"unit_price_fils":1}]}')$$, 'INVALID_INPUT', 'a TRN has 15 digits');
select invoice_save((select v from ids where k = 'inv'), '{"notes":"Thank you"}');
reset role; select t_eq((select count(*) from journal_entry where source = 'invoice' and source_id = (select v from ids where k = 'inv')), 0::bigint, 'a draft posts nothing');
set role authenticated; set request.jwt.claim.sub = :'admin';
create temp table num as select invoice_issue((select v from ids where k = 'inv')) n; grant select on num to authenticated;
select t_eq((select n ~ '^INV-[0-9]{4}-[0-9]{6}$' from num), true, 'numbered INV-year-sequence');
select t_raises(format($$select invoice_save('%s', '{"notes":"x"}')$$, (select v from ids where k = 'inv')), 'LOCKED', 'an issued invoice cannot be edited');
select t_raises(format($$select invoice_issue('%s')$$, (select v from ids where k = 'inv')), 'INVALID_STATE', 'nor issued twice');
reset role;
select t_eq((select sum(l.debit_fils)::bigint from journal_line l join journal_entry e on e.id = l.entry_id where e.source = 'invoice' and e.source_id = (select v from ids where k = 'inv')), 498750::bigint, 'receivable 4,987.50 booked against sales and output VAT');
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises(format($$select invoice_pay('%s', 498751, 'bank')$$, (select v from ids where k = 'inv')), 'INVALID_AMOUNT', 'cannot receive more than is owed');
select invoice_pay((select v from ids where k = 'inv'), 200000, 'bank', 'TT-1');
select t_eq((select status || paid_fils::text from invoice_v where id = (select v from ids where k = 'inv')), 'issued200000', 'part paid stays issued');
select t_raises(format($$select invoice_void('%s', 'oops')$$, (select v from ids where k = 'inv')), 'INVALID_STATE', 'a part-paid invoice cannot be voided');
select invoice_pay((select v from ids where k = 'inv'), 298750, 'cash');
select t_eq((select status from invoice_v where id = (select v from ids where k = 'inv')), 'paid', 'fully paid');
select t_raises(format($$select invoice_pay('%s', 1, 'bank')$$, (select v from ids where k = 'inv')), 'INVALID_STATE', 'a paid invoice takes no more');
-- a second invoice, voided
insert into ids select 'inv2', invoice_save(null, '{"customer_name":"Walk-in Co","lines":[{"description":"Item","qty":1,"unit_price_fils":10000}]}'::jsonb);
select invoice_issue((select v from ids where k = 'inv2'));
select t_raises(format($$select invoice_void('%s', '')$$, (select v from ids where k = 'inv2')), 'REASON_REQUIRED', 'a void needs a reason');
select invoice_void((select v from ids where k = 'inv2'), 'Issued in error');
reset role;
select t_eq((select status from invoice where id = (select v from ids where k = 'inv2')), 'void', 'voided');
select t_eq((select count(*) from journal_entry where source = 'reversal' and source_id = (select v from ids where k = 'inv2')), 1::bigint, 'and the entry is reversed');
select t_eq((select sum(l.debit_fils - l.credit_fils)::bigint from journal_line l join journal_entry e on e.id = l.entry_id where e.source_id = (select v from ids where k = 'inv2')), 0::bigint, 'net effect on the books is nil');
-- from a quote
create temp table qid as select id from quote where company_id = (select id from co) and status = 'accepted' limit 1; grant select on qid to authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'fq', invoice_from_quote((select id from qid));
reset role;
select t_eq((select total_fils from invoice where id = (select v from ids where k = 'fq')), (select grand_total from quote where id = (select id from qid)), 'the invoice equals the accepted quote');
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises(format($$select invoice_from_quote('%s')$$, (select id from qid)), 'ALREADY_INVOICED', 'one live invoice per quote');
select invoice_delete((select v from ids where k = 'fq')); select t_eq((select count(*) from invoice_v where id = (select v from ids where k = 'fq')), 0::bigint, 'a draft can be deleted');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from invoice_v) >= 2, true, 'a viewer can read');
select t_raises($$select invoice_save(null, '{"customer_name":"x","lines":[{"description":"a","qty":1,"unit_price_fils":1}]}')$$, 'FORBIDDEN', 'but cannot create');
select t_raises(format($$select invoice_pay('%s', 1, 'bank')$$, (select v from ids where k = 'inv')), 'FORBIDDEN', 'nor take a receipt');
set request.jwt.claim.sub = :'ro'; select t_eq((select count(*) from invoice_v), 0::bigint, 'no right: nothing visible');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from invoice_v), 0::bigint, 'another company sees nothing');
reset role;
-- no TRN, no tax invoice
update company set trn = null where id = (select id from co);
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'inv3', invoice_save(null, '{"customer_name":"x","lines":[{"description":"a","qty":1,"unit_price_fils":100}]}'::jsonb);
select t_raises(format($$select invoice_issue('%s')$$, (select v from ids where k = 'inv3')), 'TRN_REQUIRED', 'a company without a TRN cannot issue a tax invoice');
reset role; update company set trn = '100000000000003' where id = (select id from co);
