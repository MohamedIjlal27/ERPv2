-- Accounting: a double-entry ledger. Shop sales, refunds, goods received and supplier payments post themselves; accountants add manual journals and reverse mistakes.
-- Entries can never be changed or deleted (only reversed by a new entry), must balance, and cannot fall inside a locked period.
-- Permission object "accounting": read, post, admin (chart of accounts and period lock).
-- WORDING AND TREATMENT (VAT, revenue timing, cost of sales) MUST BE REVIEWED BY YOUR ACCOUNTANT BEFORE YOU RELY ON THESE REPORTS FOR A VAT RETURN OR ACCOUNTS.

create table ledger_account (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{3,8}$'), name_en text not null check (length(btrim(name_en)) between 1 and 100), name_ar text not null default '' check (length(name_ar) <= 100),
  type text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')), system_key text, active boolean not null default true, created_at timestamptz not null default now(),
  unique (company_id, code)
);
create unique index on ledger_account (company_id, system_key) where system_key is not null;
create table je_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table journal_entry (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null, entry_date date not null,
  memo text not null default '' check (length(memo) <= 300), source text not null check (source in ('manual', 'order', 'refund', 'receipt', 'supplier_payment', 'reversal')), source_id uuid, source_key text,
  reverses uuid references journal_entry(id) on delete restrict, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), unique (company_id, number)
);
create unique index on journal_entry (company_id, source_key) where source_key is not null;
create unique index on journal_entry (reverses) where reverses is not null;
create index on journal_entry (company_id, entry_date);
create table journal_line (
  id uuid primary key default gen_random_uuid(), entry_id uuid not null references journal_entry(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  account_id uuid not null references ledger_account(id) on delete restrict, debit_fils bigint not null default 0 check (debit_fils >= 0), credit_fils bigint not null default 0 check (credit_fils >= 0),
  memo text not null default '' check (length(memo) <= 200), check ((debit_fils > 0) <> (credit_fils > 0))
);
create index on journal_line (entry_id); create index on journal_line (account_id);
create table accounting_setting (company_id uuid primary key references company(id) on delete cascade, locked_until date);
alter table ledger_account enable row level security; alter table je_counter enable row level security; alter table journal_entry enable row level security; alter table journal_line enable row level security; alter table accounting_setting enable row level security;
revoke all on ledger_account, je_counter, journal_entry, journal_line, accounting_setting from anon, authenticated;
create trigger aud_ledger_account after insert or update on ledger_account for each row execute function audit_row('ledger_account');
create trigger aud_journal_entry after insert on journal_entry for each row execute function audit_row('journal_entry');

-- nothing in the ledger is ever edited or removed, not even by the owner role; a company can only disappear as a whole
create or replace function ledger_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from company where id = old.company_id) then return old; end if;
  raise exception 'LEDGER_IMMUTABLE';
end $$;
create trigger journal_entry_immutable before update or delete on journal_entry for each row execute function ledger_immutable();
create trigger journal_line_immutable before update or delete on journal_line for each row execute function ledger_immutable();
-- every entry must balance when the transaction ends
create or replace function ledger_check_balanced() returns trigger language plpgsql security definer set search_path = public as $$
declare d bigint; c bigint;
begin
  select coalesce(sum(debit_fils), 0), coalesce(sum(credit_fils), 0) into d, c from journal_line where entry_id = new.entry_id;
  if d <> c then raise exception 'UNBALANCED'; end if; return null;
end $$;
create constraint trigger journal_line_balanced after insert on journal_line deferrable initially deferred for each row execute function ledger_check_balanced();

create view ledger_account_v as select a.* from ledger_account a where a.company_id = current_company() and has_perm('accounting', 'read');
create view journal_entry_v as select e.* from journal_entry e where e.company_id = current_company() and has_perm('accounting', 'read');
create view journal_line_v as select l.* from journal_line l where l.company_id = current_company() and has_perm('accounting', 'read');
create view accounting_setting_v as select s.* from accounting_setting s where s.company_id = current_company() and has_perm('accounting', 'read');
grant select on ledger_account_v, journal_entry_v, journal_line_v, accounting_setting_v to authenticated;

create or replace function dubai_date(p timestamptz) returns date language sql immutable as $$ select (p at time zone 'Asia/Dubai')::date $$;

-- the default chart of accounts (editable; the accounts that automatic postings use carry a system key)
create or replace function bootstrap_accounting(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into ledger_account (company_id, code, name_en, name_ar, type, system_key) values
    (p_company, '1000', 'Cash on hand', 'النقد في الصندوق', 'asset', 'cash'), (p_company, '1010', 'Bank', 'البنك', 'asset', 'bank'), (p_company, '1100', 'Accounts receivable', 'الذمم المدينة', 'asset', 'receivable'),
    (p_company, '1300', 'Inventory', 'المخزون', 'asset', 'inventory'), (p_company, '1400', 'VAT recoverable (input)', 'ضريبة القيمة المضافة المستردة', 'asset', 'vat_input'),
    (p_company, '2000', 'Accounts payable', 'الذمم الدائنة', 'liability', 'payable'), (p_company, '2100', 'VAT payable (output)', 'ضريبة القيمة المضافة المستحقة', 'liability', 'vat_output'),
    (p_company, '3000', 'Owner''s equity', 'حقوق الملاك', 'equity', 'equity'), (p_company, '3100', 'Retained earnings', 'الأرباح المحتجزة', 'equity', 'retained'),
    (p_company, '4000', 'Sales', 'المبيعات', 'income', 'sales'), (p_company, '4900', 'Sales returns', 'مرتجعات المبيعات', 'income', 'sales_returns'),
    (p_company, '5000', 'Cost of goods sold', 'تكلفة البضاعة المباعة', 'expense', 'cogs'), (p_company, '6000', 'Operating expenses', 'المصروفات التشغيلية', 'expense', 'opex'), (p_company, '6100', 'Bank charges', 'رسوم بنكية', 'expense', null)
  on conflict do nothing;
  insert into accounting_setting (company_id) values (p_company) on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Accountant', '{"accounting":{"read":true,"post":true,"admin":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Accounts viewer', '{"accounting":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_accounting_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_accounting(new.id); return new; end $$;
create trigger trg_company_accounting after insert on company for each row execute function company_accounting_bootstrap();
select bootstrap_accounting(id) from company;

-- the one door into the ledger. Lines name an account by system key or id; zero lines are dropped; the same source key never posts twice.
-- Automatic postings (strict = false) quietly do nothing for a company that has no chart of accounts.
create or replace function ledger_post(p_company uuid, p_date date, p_memo text, p_source text, p_source_id uuid, p_key text, p_lines jsonb, p_strict boolean default false, p_reverses uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n int; v_year int := extract(year from p_date)::int; e jsonb; v_acc uuid; v_d bigint; v_c bigint; v_dsum bigint := 0; v_csum bigint := 0; v_lock date; v_cnt int := 0;
begin
  if not exists (select 1 from ledger_account where company_id = p_company) then if p_strict then perform err('NO_CHART'); end if; return null; end if;
  if p_key is not null then select id into v_id from journal_entry where company_id = p_company and source_key = p_key; if found then return v_id; end if; end if;
  select locked_until into v_lock from accounting_setting where company_id = p_company; if v_lock is not null and p_date <= v_lock then perform err('PERIOD_LOCKED', v_lock::text); end if;
  insert into je_counter (company_id, year, n) values (p_company, v_year, 1) on conflict (company_id, year) do update set n = je_counter.n + 1 returning n into v_n;
  insert into journal_entry (company_id, number, entry_date, memo, source, source_id, source_key, reverses, created_by) values (p_company, format('JE-%s-%s', v_year, lpad(v_n::text, 6, '0')), p_date, left(coalesce(p_memo, ''), 300), p_source, p_source_id, p_key, p_reverses, current_profile_id()) returning id into v_id;
  for e in select * from jsonb_array_elements(p_lines) loop
    v_d := coalesce((e ->> 'debit_fils')::bigint, 0); v_c := coalesce((e ->> 'credit_fils')::bigint, 0); continue when v_d = 0 and v_c = 0;
    if coalesce(e ->> 'key', '') <> '' then select id into v_acc from ledger_account where company_id = p_company and system_key = e ->> 'key' and active; else select id into v_acc from ledger_account where company_id = p_company and id = nullif(e ->> 'account_id', '')::uuid and active; end if;
    if v_acc is null then perform err('INVALID_INPUT', 'account'); end if;
    begin insert into journal_line (entry_id, company_id, account_id, debit_fils, credit_fils, memo) values (v_id, p_company, v_acc, v_d, v_c, left(coalesce(e ->> 'memo', ''), 200)); exception when check_violation then perform err('INVALID_INPUT', 'amount'); end;
    v_dsum := v_dsum + v_d; v_csum := v_csum + v_c; v_cnt := v_cnt + 1;
  end loop;
  if v_cnt < 2 then perform err('INVALID_INPUT', 'lines'); end if;
  if v_dsum <> v_csum then perform err('UNBALANCED', (v_dsum - v_csum)::text); end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- automatic postings
create or replace function post_order_paid() returns trigger language plpgsql security definer set search_path = public as $$
declare v_cost bigint; v_acc text; d bigint; v_net bigint; v_vat bigint;
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' then
    v_acc := case when new.payment_method = 'cod' then 'cash' else 'bank' end;
    select coalesce(sum(l.qty * v.cost_fils), 0) into v_cost from shop_order_line l join shop_variant v on v.id = l.variant_id where l.order_id = new.id and v.cost_fils is not null;
    perform ledger_post(new.company_id, dubai_date(coalesce(new.paid_at, now())), 'Order ' || new.number, 'order', new.id, 'order:' || new.id || ':paid', jsonb_build_array(
      jsonb_build_object('key', v_acc, 'debit_fils', new.total_fils), jsonb_build_object('key', 'sales', 'credit_fils', new.net_fils), jsonb_build_object('key', 'vat_output', 'credit_fils', new.vat_fils),
      jsonb_build_object('key', 'cogs', 'debit_fils', v_cost), jsonb_build_object('key', 'inventory', 'credit_fils', v_cost)));
  end if;
  if new.refunded_fils > old.refunded_fils then
    d := new.refunded_fils - old.refunded_fils; v_net := half_even(d::numeric * new.net_fils / new.total_fils); v_vat := d - v_net;
    perform ledger_post(new.company_id, dubai_date(now()), 'Refund ' || new.number, 'refund', new.id, 'refund:' || new.id || ':' || new.refunded_fils, jsonb_build_array(
      jsonb_build_object('key', 'sales_returns', 'debit_fils', v_net), jsonb_build_object('key', 'vat_output', 'debit_fils', v_vat), jsonb_build_object('key', 'bank', 'credit_fils', d)));
  end if;
  return new;
end $$;
create trigger shop_order_ledger after update of payment_status, refunded_fils on shop_order for each row execute function post_order_paid();

create or replace function post_receipt() returns trigger language plpgsql security definer set search_path = public as $$
declare o purchase_order;
begin
  select * into o from purchase_order where id = new.order_id;
  perform ledger_post(new.company_id, dubai_date(new.received_at), 'Goods received ' || o.number, 'receipt', new.id, 'receipt:' || new.id, jsonb_build_array(
    jsonb_build_object('key', 'inventory', 'debit_fils', new.value_fils), jsonb_build_object('key', 'vat_input', 'debit_fils', new.vat_fils), jsonb_build_object('key', 'payable', 'credit_fils', new.value_fils + new.vat_fils)));
  return new;
end $$;
create trigger purchase_receipt_ledger after insert on purchase_receipt for each row execute function post_receipt();
create or replace function post_supplier_payment() returns trigger language plpgsql security definer set search_path = public as $$
declare o purchase_order;
begin
  select * into o from purchase_order where id = new.order_id;
  perform ledger_post(new.company_id, new.paid_on, 'Supplier payment ' || o.number, 'supplier_payment', new.id, 'supplier_payment:' || new.id, jsonb_build_array(
    jsonb_build_object('key', 'payable', 'debit_fils', new.amount_fils), jsonb_build_object('key', case when new.method = 'cash' then 'cash' else 'bank' end, 'credit_fils', new.amount_fils)));
  return new;
end $$;
create trigger supplier_payment_ledger after insert on supplier_payment for each row execute function post_supplier_payment();

-- ---------------------------------------------------------------- what people do
create or replace function journal_post(p_date date, p_memo text, p_lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  if p_date is null or p_date > current_date + 31 then perform err('INVALID_INPUT', 'date'); end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 2 and 100 then perform err('INVALID_INPUT', 'lines'); end if;
  return ledger_post(current_company(), p_date, p_memo, 'manual', null, null, p_lines, true);
exception when invalid_text_representation or invalid_datetime_format then perform err('INVALID_INPUT', 'values');
end $$;
create or replace function journal_reverse(p_id uuid, p_date date default current_date, p_memo text default '') returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); e journal_entry; v_lines jsonb;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  select * into e from journal_entry where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  if e.source = 'reversal' then perform err('INVALID_STATE', 'reversal'); end if;
  if exists (select 1 from journal_entry where reverses = p_id) then perform err('ALREADY_REVERSED'); end if;
  select jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit_fils', l.credit_fils, 'credit_fils', l.debit_fils, 'memo', l.memo)) into v_lines from journal_line l where l.entry_id = p_id;
  return (select ledger_post(v_cid, coalesce(p_date, current_date), coalesce(nullif(btrim(p_memo), ''), 'Reversal of ' || e.number), 'reversal', p_id, null, v_lines, true, p_id));
end $$;
create or replace function ledger_account_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; a ledger_account;
begin
  if v_cid is null or not has_perm('accounting', 'admin') then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then
      insert into ledger_account (company_id, code, name_en, name_ar, type) values (v_cid, btrim(coalesce(p ->> 'code', '')), coalesce(btrim(p ->> 'name_en'), ''), coalesce(p ->> 'name_ar', ''), coalesce(p ->> 'type', '')) returning id into v_id;
    else
      select * into a from ledger_account where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
      if a.system_key is not null and ((p ? 'code' and p ->> 'code' <> a.code) or (p ? 'type' and p ->> 'type' <> a.type) or (p ? 'active' and (p ->> 'active')::boolean = false)) then perform err('SYSTEM_ACCOUNT'); end if;
      if (p ? 'code' and p ->> 'code' <> a.code) or (p ? 'type' and p ->> 'type' <> a.type) then if exists (select 1 from journal_line where account_id = p_id) then perform err('ACCOUNT_IN_USE'); end if; end if;
      update ledger_account set code = coalesce(p ->> 'code', code), name_en = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), type = coalesce(p ->> 'type', type), active = coalesce((p ->> 'active')::boolean, active) where id = p_id;
    end if;
  exception when unique_violation then perform err('DUPLICATE_CODE'); when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
-- close a period: nothing can be posted on or before this date
create or replace function accounting_lock(p_date date) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_old date;
begin
  if v_cid is null or not has_perm('accounting', 'admin') then raise exception 'FORBIDDEN'; end if;
  select locked_until into v_old from accounting_setting where company_id = v_cid;
  if p_date is not null and p_date > current_date then perform err('INVALID_INPUT', 'date'); end if;
  update accounting_setting set locked_until = p_date where company_id = v_cid;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (v_cid, current_profile_id(), 'update', 'accounting_setting', v_cid, format('period lock %s -> %s', coalesce(v_old::text, 'none'), coalesce(p_date::text, 'none')));
end $$;

-- ---------------------------------------------------------------- reports (read-only; each needs the accounting read right)
create or replace function acct_balances(p_company uuid, p_from date, p_to date) returns table (id uuid, code text, name_en text, name_ar text, type text, system_key text, debit_fils bigint, credit_fils bigint) language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name_en, a.name_ar, a.type, a.system_key, coalesce(sum(l.debit_fils), 0)::bigint, coalesce(sum(l.credit_fils), 0)::bigint
  from ledger_account a left join journal_line l on l.account_id = a.id and exists (select 1 from journal_entry e where e.id = l.entry_id and (p_from is null or e.entry_date >= p_from) and e.entry_date <= p_to)
  where a.company_id = p_company group by a.id order by a.code
$$;
create or replace function trial_balance(p_asof date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name_en', b.name_en, 'name_ar', b.name_ar, 'type', b.type, 'debit_fils', b.debit_fils, 'credit_fils', b.credit_fils) order by b.code) from acct_balances(current_company(), null, p_asof) b where b.debit_fils + b.credit_fils > 0), '[]');
end $$;
create or replace function profit_and_loss(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_inc jsonb; v_exp jsonb; v_i bigint; v_e bigint;
begin
  if current_company() is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  if p_to < p_from or p_to - p_from > 800 then perform err('INVALID_INPUT', 'dates'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_ar', name_ar, 'amount_fils', credit_fils - debit_fils) order by code), '[]'), coalesce(sum(credit_fils - debit_fils), 0) into v_inc, v_i from acct_balances(current_company(), p_from, p_to) where type = 'income' and debit_fils + credit_fils > 0;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_ar', name_ar, 'amount_fils', debit_fils - credit_fils) order by code), '[]'), coalesce(sum(debit_fils - credit_fils), 0) into v_exp, v_e from acct_balances(current_company(), p_from, p_to) where type = 'expense' and debit_fils + credit_fils > 0;
  return jsonb_build_object('income', v_inc, 'expenses', v_exp, 'income_fils', v_i, 'expenses_fils', v_e, 'profit_fils', v_i - v_e);
end $$;
create or replace function balance_sheet(p_asof date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_a jsonb; v_l jsonb; v_q jsonb; v_ta bigint; v_tl bigint; v_tq bigint; v_earn bigint;
begin
  if current_company() is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_ar', name_ar, 'amount_fils', debit_fils - credit_fils) order by code), '[]'), coalesce(sum(debit_fils - credit_fils), 0) into v_a, v_ta from acct_balances(current_company(), null, p_asof) where type = 'asset' and debit_fils + credit_fils > 0;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_ar', name_ar, 'amount_fils', credit_fils - debit_fils) order by code), '[]'), coalesce(sum(credit_fils - debit_fils), 0) into v_l, v_tl from acct_balances(current_company(), null, p_asof) where type = 'liability' and debit_fils + credit_fils > 0;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name_en', name_en, 'name_ar', name_ar, 'amount_fils', credit_fils - debit_fils) order by code), '[]'), coalesce(sum(credit_fils - debit_fils), 0) into v_q, v_tq from acct_balances(current_company(), null, p_asof) where type = 'equity' and debit_fils + credit_fils > 0;
  select coalesce(sum(case when type = 'income' then credit_fils - debit_fils when type = 'expense' then credit_fils - debit_fils else 0 end), 0) into v_earn from acct_balances(current_company(), null, p_asof) where type in ('income', 'expense');
  return jsonb_build_object('assets', v_a, 'liabilities', v_l, 'equity', v_q, 'assets_fils', v_ta, 'liabilities_fils', v_tl, 'equity_fils', v_tq, 'earnings_fils', v_earn, 'balanced', v_ta = v_tl + v_tq + v_earn);
end $$;
-- the figures a VAT return is built from: output VAT on sales less returns, input VAT on purchases, and the difference
create or replace function vat_summary(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_out bigint; v_in bigint; v_sales bigint; v_ret bigint; v_purch bigint;
begin
  if current_company() is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  if p_to < p_from or p_to - p_from > 800 then perform err('INVALID_INPUT', 'dates'); end if;
  select coalesce(sum(credit_fils - debit_fils) filter (where system_key = 'vat_output'), 0), coalesce(sum(debit_fils - credit_fils) filter (where system_key = 'vat_input'), 0), coalesce(sum(credit_fils) filter (where system_key = 'sales'), 0), coalesce(sum(debit_fils) filter (where system_key = 'sales_returns'), 0)
    into v_out, v_in, v_sales, v_ret from acct_balances(current_company(), p_from, p_to);
  select coalesce(sum(value_fils), 0) into v_purch from purchase_receipt where company_id = current_company() and dubai_date(received_at) between p_from and p_to;
  return jsonb_build_object('output_vat_fils', v_out, 'input_vat_fils', v_in, 'net_vat_fils', v_out - v_in, 'sales_fils', v_sales - v_ret, 'purchases_fils', v_purch);
end $$;
create or replace function general_ledger(p_account uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cid uuid := current_company(); a ledger_account; v_open bigint;
begin
  if v_cid is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into a from ledger_account where id = p_account and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  if p_to < p_from or p_to - p_from > 800 then perform err('INVALID_INPUT', 'dates'); end if;
  select coalesce(sum(l.debit_fils - l.credit_fils), 0) into v_open from journal_line l join journal_entry e on e.id = l.entry_id where l.account_id = p_account and e.entry_date < p_from;
  return jsonb_build_object('account', jsonb_build_object('code', a.code, 'name_en', a.name_en, 'name_ar', a.name_ar, 'type', a.type), 'opening_fils', v_open, 'lines', coalesce((select jsonb_agg(jsonb_build_object('entry_id', e.id, 'number', e.number, 'date', e.entry_date, 'memo', e.memo, 'line_memo', l.memo, 'debit_fils', l.debit_fils, 'credit_fils', l.credit_fils) order by e.entry_date, e.number)
    from journal_line l join journal_entry e on e.id = l.entry_id where l.account_id = p_account and e.entry_date between p_from and p_to), '[]'));
end $$;
revoke all on function ledger_post(uuid, date, text, text, uuid, text, jsonb, boolean, uuid), acct_balances(uuid, date, date), dubai_date(timestamptz), bootstrap_accounting(uuid), company_accounting_bootstrap(), post_order_paid(), post_receipt(), post_supplier_payment() from public, anon, authenticated;
revoke all on function journal_post(date, text, jsonb), journal_reverse(uuid, date, text), ledger_account_save(uuid, jsonb), accounting_lock(date), trial_balance(date), profit_and_loss(date, date), balance_sheet(date), vat_summary(date, date), general_ledger(uuid, date, date) from public, anon;
grant execute on function journal_post(date, text, jsonb), journal_reverse(uuid, date, text), ledger_account_save(uuid, jsonb), accounting_lock(date), trial_balance(date), profit_and_loss(date, date), balance_sheet(date), vat_summary(date, date), general_ledger(uuid, date, date) to authenticated;
