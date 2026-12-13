-- Bank reconciliation: import with de-duplication, candidates, match rules, auto-match, booking charges, summary, rights.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table acc as select a.system_key k, a.id from ledger_account a where a.company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid) and a.system_key is not null; grant select on acc to authenticated;
select (current_date - 10)::text d1, (current_date - 9)::text d2, (current_date - 8)::text d3, (current_date - 7)::text d4, (current_date - 6)::text d5, current_date::text d6 \gset
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'je1', journal_post((:'d1')::date, 'Customer transfer', format('[{"account_id":"%s","debit_fils":500000},{"account_id":"%s","credit_fils":500000}]', (select id from acc where k = 'bank'), (select id from acc where k = 'equity'))::jsonb);
insert into ids select 'je2', journal_post((:'d3')::date, 'Rent', format('[{"account_id":"%s","debit_fils":120000},{"account_id":"%s","credit_fils":120000}]', (select id from acc where k = 'opex'), (select id from acc where k = 'bank'))::jsonb);
select t_eq((bank_import(('[{"date":"' || :'d2' || '","amount_fils":500000,"description":"TRANSFER IN"},{"date":"' || :'d4' || '","amount_fils":-120000,"description":"RENT"},{"date":"' || :'d5' || '","amount_fils":-2500,"description":"BANK CHARGE"},{"date":"' || :'d5' || '","amount_fils":-2500,"description":"BANK CHARGE"}]')::jsonb) ->> 'added')::int, 4, 'four lines imported (two identical lines in one file are both kept)');
select t_eq((bank_import(('[{"date":"' || :'d2' || '","amount_fils":500000,"description":"TRANSFER IN"},{"date":"' || :'d4' || '","amount_fils":-120000,"description":"RENT"},{"date":"' || :'d5' || '","amount_fils":-2500,"description":"BANK CHARGE"},{"date":"' || :'d5' || '","amount_fils":-2500,"description":"BANK CHARGE"}]')::jsonb) ->> 'skipped')::int, 4, 'importing the same file again skips everything');
select t_raises($$select bank_import('[{"date":"nope","amount_fils":1}]')$$, 'INVALID_INPUT', 'a bad date is refused');
select t_raises($$select bank_import('[{"date":"2020-01-01","amount_fils":0}]')$$, 'INVALID_INPUT', 'a zero amount is refused');
insert into ids select 'in', id from bank_line_v where description = 'TRANSFER IN'; insert into ids select 'rent', id from bank_line_v where description = 'RENT'; insert into ids select 'fee1', min(id::text)::uuid from bank_line_v where description = 'BANK CHARGE';
select t_eq((select count(*) from bank_candidates((select v from ids where k = 'in'))) >= 1, true, 'the transfer has a candidate in the ledger');
select t_raises(format($$select bank_match('%s', (select journal_line_id from bank_candidates('%s') limit 1))$$, (select v from ids where k = 'rent'), (select v from ids where k = 'in')), 'AMOUNT_MISMATCH', 'amounts must agree');
select t_eq(bank_auto_match(), 2, 'auto-match pairs the transfer and the rent (the two charges have no ledger line)');
select t_eq((select status from bank_line_v where id = (select v from ids where k = 'in')), 'matched', 'matched');
select t_raises(format($$select bank_match('%s', '%s')$$, (select v from ids where k = 'in'), (select journal_line_id from bank_line_v where id = (select v from ids where k = 'in'))), 'INVALID_STATE', 'a matched line is not matched again');
select bank_unmatch((select v from ids where k = 'in')); select t_eq((select status from bank_line_v where id = (select v from ids where k = 'in')), 'unmatched', 'unmatching releases it');
select bank_match((select v from ids where k = 'in'), (select journal_line_id from bank_candidates((select v from ids where k = 'in')) limit 1));
select bank_book((select v from ids where k = 'fee1'), (select id from acc where k = 'opex'), 'Bank charge');
select bank_ignore((select id from bank_line_v where description = 'BANK CHARGE' and status = 'unmatched'));
select t_eq((select count(*) from bank_line_v where status = 'matched' and line_date >= current_date - 10), 3::bigint, 'transfer, rent and the booked charge are matched');
select t_eq(((select bank_reconciliation(current_date)) ->> 'unmatched_statement_count')::int, 0, 'nothing left on the statement');
select t_eq((((select bank_reconciliation(current_date)) ->> 'statement_total_fils')::bigint), 500000::bigint - 120000 - 2500, 'the statement total excludes ignored lines');
select t_raises(format($$select bank_match('%s', '%s')$$, (select v from ids where k = 'fee1'), (select journal_line_id from bank_line_v where id = (select v from ids where k = 'in'))), 'INVALID_STATE', 'a matched statement line cannot take another');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select bank_import('[{"date":"2020-01-01","amount_fils":1}]')$$, 'FORBIDDEN', 'a viewer cannot import');
select t_eq((select count(*) from bank_line_v) >= 4, true, 'but can read');
set request.jwt.claim.sub = :'ro'; select t_eq((select count(*) from bank_line_v), 0::bigint, 'no right: nothing visible');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from bank_line_v), 0::bigint, 'another company sees nothing');
reset role;
