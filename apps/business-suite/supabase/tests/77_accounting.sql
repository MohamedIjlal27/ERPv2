-- Accounting: automatic postings balance, entries are immutable, reversals, period lock, reports and permissions.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table co as select id from company where name like 'Gulf%'; grant select on co to authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'rep1'::uuid and s.name = 'Accountant') or (p.auth_user_id = :'rep2'::uuid and s.name = 'Accounts viewer') on conflict do nothing;
create temp table acc as select system_key k, id from ledger_account where company_id = (select id from co) and system_key is not null; grant select on acc to authenticated;
select t_eq((select count(*) from ledger_account where company_id = (select id from co)) >= 14, true, 'every company has a chart of accounts');
-- the entries that exist so far (earlier tests paid orders, received goods): they must all balance, and the books must balance
select t_eq((select count(*) from (select entry_id from journal_line group by entry_id having sum(debit_fils) <> sum(credit_fils)) x), 0::bigint, 'every automatic entry so far balances');
select t_eq((select count(*) > 0 from journal_entry where source = 'receipt'), true, 'goods received posted themselves');
select t_eq((select count(*) > 0 from journal_entry where source = 'supplier_payment'), true, 'supplier payments posted themselves');
select t_eq((select count(*) > 0 from journal_entry where source = 'order'), true, 'paid orders posted themselves');
select t_eq((select sum(debit_fils) - sum(credit_fils) from journal_line l join ledger_account a on a.id = l.account_id where a.company_id = (select id from co) and a.system_key = 'payable') < 0, true, 'goods received but not fully paid leave a payable');
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq((balance_sheet(current_date) ->> 'balanced')::boolean, true, 'the balance sheet balances');
select t_eq((select count(*) from jsonb_array_elements(trial_balance(current_date)) t where false), 0::bigint, 'trial balance runs');
select t_eq((select sum((t ->> 'debit_fils')::bigint) - sum((t ->> 'credit_fils')::bigint) from jsonb_array_elements(trial_balance(current_date)) t), 0::numeric, 'trial balance: debits equal credits');
insert into ids select 'je', journal_post(current_date, 'Opening capital', format('[{"account_id":"%s","debit_fils":10000000},{"account_id":"%s","credit_fils":10000000}]', (select id from acc where k = 'bank'), (select id from acc where k = 'equity'))::jsonb);
select t_raises(format($$select journal_post(current_date, 'bad', '[{"account_id":"%s","debit_fils":100},{"account_id":"%s","credit_fils":90}]')$$, (select id from acc where k = 'bank'), (select id from acc where k = 'equity')), 'UNBALANCED', 'an unbalanced journal is refused');
select t_raises($$select journal_post(current_date, 'one line', '[{"account_id":"00000000-0000-0000-0000-0000000000aa","debit_fils":100}]')$$, 'INVALID_INPUT', 'a journal needs two or more lines');
select t_raises(format($$select journal_post(current_date, 'both', '[{"account_id":"%s","debit_fils":100,"credit_fils":100},{"account_id":"%s","credit_fils":0}]')$$, (select id from acc where k = 'bank'), (select id from acc where k = 'equity')), 'INVALID_INPUT', 'a line is a debit or a credit, not both');
select t_raises(format($$select journal_post(current_date, 'unknown', '[{"account_id":"%s","debit_fils":100},{"account_id":"00000000-0000-0000-0000-0000000000aa","credit_fils":100}]')$$, (select id from acc where k = 'bank')), 'INVALID_INPUT', 'an unknown account is refused');
select t_eq((select number from journal_entry_v where id = (select v from ids where k = 'je')) ~ '^JE-[0-9]{4}-[0-9]{6}$', true, 'numbered JE-year-sequence');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select journal_post(current_date, 'x', '[]')$$, 'FORBIDDEN', 'a viewer cannot post');
select t_eq((select count(*) > 0 from journal_entry_v), true, 'but can read');
select t_raises(format($$select journal_reverse('%s')$$, (select v from ids where k = 'je')), 'FORBIDDEN', 'nor reverse');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from journal_entry_v), 0::bigint, 'a person without the right sees no entries');
select t_raises($$select trial_balance(current_date)$$, 'FORBIDDEN', 'nor reports');
set request.jwt.claim.sub = :'rep1';
insert into ids select 'rev', journal_reverse((select v from ids where k = 'je'), current_date, '');
select t_raises(format($$select journal_reverse('%s')$$, (select v from ids where k = 'je')), 'ALREADY_REVERSED', 'an entry is reversed once');
select t_raises(format($$select journal_reverse('%s')$$, (select v from ids where k = 'rev')), 'INVALID_STATE', 'and a reversal is not reversed');
select t_eq((select sum(debit_fils) - sum(credit_fils) from journal_line_v where entry_id in ((select v from ids where k = 'je'), (select v from ids where k = 'rev')) and account_id = (select id from acc where k = 'bank')), 0::numeric, 'a reversal cancels the original');
reset role;
select t_raises($$update journal_entry set memo = 'x'$$, 'LEDGER_IMMUTABLE', 'entries cannot be edited, even by the owner role');
select t_raises($$delete from journal_line$$, 'LEDGER_IMMUTABLE', 'nor lines deleted');
select t_raises(format($q$do $x$ begin insert into journal_line (entry_id, company_id, account_id, debit_fils) values ('%s', '%s', '%s', 5); set constraints all immediate; end $x$$q$, (select v from ids where k = 'je'), (select id from co), (select id from acc where k = 'bank')), 'UNBALANCED', 'a line added alone to an entry makes it unbalanced');
set role authenticated; set request.jwt.claim.sub = :'rep1';
select accounting_lock(current_date - 1);
select t_raises(format($$select journal_post(current_date - 5, 'old', '[{"account_id":"%s","debit_fils":100},{"account_id":"%s","credit_fils":100}]')$$, (select id from acc where k = 'bank'), (select id from acc where k = 'equity')), 'PERIOD_LOCKED', 'nothing can be posted into a locked period');
select journal_post(current_date, 'today is open', format('[{"account_id":"%s","debit_fils":100},{"account_id":"%s","credit_fils":100}]', (select id from acc where k = 'bank'), (select id from acc where k = 'equity'))::jsonb);
select accounting_lock(null);
-- chart of accounts
insert into ids select 'acct', ledger_account_save(null, '{"code":"6200","name_en":"Rent","type":"expense"}');
select t_raises($$select ledger_account_save(null, '{"code":"6200","name_en":"Dup","type":"expense"}')$$, 'DUPLICATE_CODE', 'account codes are unique');
select t_raises($$select ledger_account_save(null, '{"code":"x","name_en":"Bad","type":"expense"}')$$, 'INVALID_INPUT', 'a code is 3 to 8 digits');
select t_raises(format($$select ledger_account_save('%s', '{"active":false}')$$, (select id from acc where k = 'bank')), 'SYSTEM_ACCOUNT', 'accounts the system posts to cannot be switched off');
select ledger_account_save((select id from acc where k = 'bank'), '{"name_en":"Main bank account"}');
select journal_post(current_date, 'Rent', format('[{"account_id":"%s","debit_fils":250000},{"account_id":"%s","credit_fils":250000}]', (select v from ids where k = 'acct'), (select id from acc where k = 'bank'))::jsonb);
select t_raises(format($$select ledger_account_save('%s', '{"type":"asset"}')$$, (select v from ids where k = 'acct')), 'ACCOUNT_IN_USE', 'an account with postings keeps its type');
select t_eq((profit_and_loss(current_date - 30, current_date) ->> 'profit_fils')::bigint = (profit_and_loss(current_date - 30, current_date) ->> 'income_fils')::bigint - (profit_and_loss(current_date - 30, current_date) ->> 'expenses_fils')::bigint, true, 'profit is income less expenses');
select t_eq((vat_summary(current_date - 30, current_date) ->> 'net_vat_fils')::bigint = (vat_summary(current_date - 30, current_date) ->> 'output_vat_fils')::bigint - (vat_summary(current_date - 30, current_date) ->> 'input_vat_fils')::bigint, true, 'net VAT is output less input');
select t_eq((general_ledger((select id from acc where k = 'bank'), current_date - 30, current_date) -> 'lines') is not null, true, 'the ledger of an account lists its lines');
select t_raises($$select profit_and_loss(current_date, current_date - 1)$$, 'INVALID_INPUT', 'a period must run forwards');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from journal_entry_v), 0::bigint, 'another company sees no entries');
reset role;
