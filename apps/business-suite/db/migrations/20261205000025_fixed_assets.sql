-- Fixed assets: a register, straight-line depreciation by month and disposal, all posted to the ledger.
-- Rights come from accounting: read to see the register, post to register, depreciate and dispose.
-- Method: straight line, whole months, the first month is the month of purchase, nothing in the month of disposal; any rounding left over goes in the last month. Treatment needs an accountant's review.

alter table journal_entry drop constraint journal_entry_source_check;
alter table journal_entry add constraint journal_entry_source_check check (source in ('manual', 'order', 'refund', 'receipt', 'supplier_payment', 'reversal', 'payroll', 'payroll_payment', 'asset_purchase', 'depreciation', 'asset_disposal'));

create table fa_counter (company_id uuid primary key references company(id) on delete cascade, n int not null default 0);
create table fixed_asset (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null, name text not null check (length(btrim(name)) between 1 and 120),
  cost_fils bigint not null check (cost_fils > 0), salvage_fils bigint not null default 0 check (salvage_fils >= 0), purchased_on date not null, life_months int not null check (life_months between 1 and 600),
  status text not null default 'active' check (status in ('active', 'disposed')), disposed_on date, proceeds_fils bigint, note text not null default '' check (length(note) <= 500),
  created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), unique (company_id, number), check (salvage_fils < cost_fils)
);
create table asset_depreciation (asset_id uuid not null references fixed_asset(id) on delete cascade, month date not null check (month = date_trunc('month', month)::date), company_id uuid not null references company(id) on delete cascade,
  amount_fils bigint not null check (amount_fils >= 0), primary key (asset_id, month));
create index on fixed_asset (company_id, status);
alter table fa_counter enable row level security; alter table fixed_asset enable row level security; alter table asset_depreciation enable row level security;
revoke all on fa_counter, fixed_asset, asset_depreciation from anon, authenticated;
create trigger aud_fixed_asset after insert or update on fixed_asset for each row execute function audit_row('fixed_asset');
create view fixed_asset_v as select a.*, coalesce((select sum(d.amount_fils) from asset_depreciation d where d.asset_id = a.id), 0)::bigint as accumulated_fils from fixed_asset a where a.company_id = current_company() and has_perm('accounting', 'read');
grant select on fixed_asset_v to authenticated;

create or replace function bootstrap_asset_accounts(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
declare r record; v_code int;
begin
  if not exists (select 1 from ledger_account where company_id = p_company) then return; end if;
  for r in select * from (values (1500, 'Fixed assets', 'الأصول الثابتة', 'asset', 'fixed_assets'), (1590, 'Accumulated depreciation', 'مجمع الإهلاك', 'asset', 'accum_depr'), (6400, 'Depreciation expense', 'مصروف الإهلاك', 'expense', 'depreciation'), (4800, 'Gain or loss on asset disposal', 'ربح أو خسارة بيع الأصول', 'income', 'asset_disposal')) t(code, name_en, name_ar, type, system_key) loop
    continue when exists (select 1 from ledger_account where company_id = p_company and system_key = r.system_key);
    v_code := r.code; while exists (select 1 from ledger_account where company_id = p_company and code = v_code::text) loop v_code := v_code + 1; end loop;
    insert into ledger_account (company_id, code, name_en, name_ar, type, system_key) values (p_company, v_code::text, r.name_en, r.name_ar, r.type, r.system_key);
  end loop;
end $$;
create or replace function company_asset_accounts_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_asset_accounts(new.id); return new; end $$;
create trigger trg_company_asset_accounts after insert on company for each row execute function company_asset_accounts_bootstrap();
select bootstrap_asset_accounts(id) from company;

-- the amount for the k-th month (0-based): equal shares, the rounding left over in the last month
create or replace function depreciation_amount(p_cost bigint, p_salvage bigint, p_life int, p_k int) returns bigint language sql immutable as $$
  select case when p_k >= p_life or p_k < 0 then 0 when p_k = p_life - 1 then (p_cost - p_salvage) - ((p_cost - p_salvage) / p_life) * (p_life - 1) else (p_cost - p_salvage) / p_life end
$$;

create or replace function asset_register(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid; v_n int; v_cost bigint; v_vat bigint; v_from text := coalesce(p ->> 'paid_from', 'bank'); v_on date;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  if v_from not in ('bank', 'cash', 'payable', 'none') then perform err('INVALID_INPUT', 'paid_from'); end if;
  begin v_cost := (p ->> 'cost_fils')::bigint; v_vat := coalesce((p ->> 'vat_fils')::bigint, 0); v_on := (p ->> 'purchased_on')::date; exception when others then perform err('INVALID_INPUT', 'values'); end;
  if v_vat < 0 then perform err('INVALID_INPUT', 'vat_fils'); end if;
  insert into fa_counter (company_id, n) values (v_cid, 1) on conflict (company_id) do update set n = fa_counter.n + 1 returning n into v_n;
  begin
    insert into fixed_asset (company_id, number, name, cost_fils, salvage_fils, purchased_on, life_months, note, created_by)
      values (v_cid, 'FA-' || lpad(v_n::text, 6, '0'), p ->> 'name', v_cost, coalesce((p ->> 'salvage_fils')::bigint, 0), v_on, (p ->> 'life_months')::int, coalesce(p ->> 'note', ''), current_profile_id()) returning id into v_id;
  exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  if v_from <> 'none' then
    perform ledger_post(v_cid, v_on, 'Asset ' || 'FA-' || lpad(v_n::text, 6, '0'), 'asset_purchase', v_id, 'asset_buy:' || v_id,
      jsonb_build_array(jsonb_build_object('key', 'fixed_assets', 'debit_fils', v_cost), jsonb_build_object('key', 'vat_input', 'debit_fils', v_vat), jsonb_build_object('key', v_from, 'credit_fils', v_cost + v_vat)), true);
  end if;
  return v_id;
end $$;

create or replace function asset_update(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  perform 1 from fixed_asset where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  begin update fixed_asset set name = coalesce(p ->> 'name', name), note = coalesce(p ->> 'note', note) where id = p_id; exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
end $$;

-- books every month not yet booked, up to and including p_month, one entry per month
create or replace function asset_depreciate(p_month date) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_end date := date_trunc('month', p_month)::date; v_m date; v_from date; a fixed_asset; v_k int; v_amt bigint; v_total bigint; v_entries int := 0; v_dispose_month date;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  select min((date_trunc('month', f.purchased_on) + (coalesce((select count(*) from asset_depreciation d where d.asset_id = f.id), 0) || ' months')::interval)::date) into v_from
    from fixed_asset f where f.company_id = v_cid and f.status = 'active' and (select count(*) from asset_depreciation d where d.asset_id = f.id) < f.life_months;
  if v_from is null then return 0; end if;
  v_m := v_from;
  while v_m <= v_end loop
    v_total := 0;
    for a in select * from fixed_asset f where f.company_id = v_cid and f.status = 'active' and date_trunc('month', f.purchased_on) <= v_m for update loop
      continue when exists (select 1 from asset_depreciation where asset_id = a.id and month = v_m);
      select count(*) into v_k from asset_depreciation where asset_id = a.id; continue when v_k >= a.life_months;
      v_amt := depreciation_amount(a.cost_fils, a.salvage_fils, a.life_months, v_k);
      insert into asset_depreciation (asset_id, month, company_id, amount_fils) values (a.id, v_m, v_cid, v_amt); v_total := v_total + v_amt;
    end loop;
    if v_total > 0 then
      perform ledger_post(v_cid, (v_m + interval '1 month - 1 day')::date, 'Depreciation ' || to_char(v_m, 'YYYY-MM'), 'depreciation', null, 'depr:' || to_char(v_m, 'YYYY-MM'),
        jsonb_build_array(jsonb_build_object('key', 'depreciation', 'debit_fils', v_total), jsonb_build_object('key', 'accum_depr', 'credit_fils', v_total)), true);
      v_entries := v_entries + 1;
    end if;
    v_m := (v_m + interval '1 month')::date;
  end loop;
  return v_entries;
end $$;

create or replace function asset_dispose(p_id uuid, p_on date, p_proceeds bigint, p_to text) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); a fixed_asset; v_acc bigint; v_nbv bigint; v_due int;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  if p_proceeds < 0 or p_to not in ('bank', 'cash') or p_on is null then perform err('INVALID_INPUT', 'values'); end if;
  select * into a from fixed_asset where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if a.status <> 'active' then perform err('INVALID_STATE'); end if; if p_on < a.purchased_on then perform err('INVALID_INPUT', 'date'); end if;
  -- depreciation must be up to date for every whole month before the disposal month
  select least(a.life_months, greatest(0, (extract(year from age(date_trunc('month', p_on), date_trunc('month', a.purchased_on))) * 12 + extract(month from age(date_trunc('month', p_on), date_trunc('month', a.purchased_on))))::int)) into v_due;
  if (select count(*) from asset_depreciation where asset_id = a.id) < v_due then perform err('DEPRECIATION_DUE'); end if;
  select coalesce(sum(amount_fils), 0) into v_acc from asset_depreciation where asset_id = a.id; v_nbv := a.cost_fils - v_acc;
  perform ledger_post(v_cid, p_on, 'Disposal ' || a.number, 'asset_disposal', a.id, 'asset_sell:' || a.id, jsonb_build_array(
    jsonb_build_object('key', p_to, 'debit_fils', p_proceeds), jsonb_build_object('key', 'accum_depr', 'debit_fils', v_acc), jsonb_build_object('key', 'asset_disposal', 'debit_fils', greatest(v_nbv - p_proceeds, 0)),
    jsonb_build_object('key', 'asset_disposal', 'credit_fils', greatest(p_proceeds - v_nbv, 0)), jsonb_build_object('key', 'fixed_assets', 'credit_fils', a.cost_fils)), true);
  update fixed_asset set status = 'disposed', disposed_on = p_on, proceeds_fils = p_proceeds where id = a.id;
end $$;
revoke all on function bootstrap_asset_accounts(uuid), company_asset_accounts_bootstrap(), depreciation_amount(bigint, bigint, int, int) from public, anon, authenticated;
revoke all on function asset_register(jsonb), asset_update(uuid, jsonb), asset_depreciate(date), asset_dispose(uuid, date, bigint, text) from public, anon;
grant execute on function asset_register(jsonb), asset_update(uuid, jsonb), asset_depreciate(date), asset_dispose(uuid, date, bigint, text) to authenticated;
