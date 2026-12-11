-- Warehouses: stock can sit in several places. inventory.on_hand stays the company total, so every existing flow (sales, purchases, production) is untouched.
-- Only stock held in an extra warehouse is stored (stock_location). The main warehouse holds the rest: on_hand minus the extra warehouses. Online sales and production draw from the main warehouse.
-- Permission: reuses "shop_inventory" (read to see, edit to move stock).

create or replace function can_see_stock() returns boolean language sql stable security definer set search_path = public as $$
  select has_perm('shop_inventory', 'read') or has_perm('shop_inventory', 'edit') or has_perm('shop_catalog', 'read')
$$;
create table warehouse (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, code text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name_en text not null check (length(btrim(name_en)) between 1 and 80), name_ar text not null default '' check (length(name_ar) <= 80), is_main boolean not null default false,
  active boolean not null default true, created_at timestamptz not null default now(), unique (company_id, code)
);
create unique index on warehouse (company_id) where is_main;
create table stock_location (warehouse_id uuid not null references warehouse(id) on delete cascade, variant_id uuid not null references shop_variant(id) on delete cascade,
  company_id uuid not null references company(id) on delete cascade, qty int not null check (qty >= 0), primary key (warehouse_id, variant_id));
create index on stock_location (variant_id);
create table tr_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table stock_transfer (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null,
  from_id uuid not null references warehouse(id) on delete restrict, to_id uuid not null references warehouse(id) on delete restrict, note text not null default '' check (length(note) <= 500),
  by_user uuid references user_profile(id) on delete set null, at timestamptz not null default now(), unique (company_id, number), check (from_id <> to_id)
);
create table stock_transfer_line (id uuid primary key default gen_random_uuid(), transfer_id uuid not null references stock_transfer(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  variant_id uuid not null references shop_variant(id) on delete restrict, qty int not null check (qty between 1 and 1000000));
create index on stock_transfer (company_id, at desc); create index on stock_transfer_line (transfer_id);
alter table warehouse enable row level security; alter table stock_location enable row level security; alter table tr_counter enable row level security;
alter table stock_transfer enable row level security; alter table stock_transfer_line enable row level security;
revoke all on warehouse, stock_location, tr_counter, stock_transfer, stock_transfer_line from anon, authenticated;
create trigger aud_warehouse after insert or update on warehouse for each row execute function audit_row('warehouse');
create trigger aud_transfer after insert on stock_transfer for each row execute function audit_row('stock_transfer');
create view warehouse_v as select w.* from warehouse w where w.company_id = current_company() and can_see_stock();
create view stock_transfer_v as select t.* from stock_transfer t where t.company_id = current_company() and can_see_stock();
create view stock_transfer_line_v as select l.* from stock_transfer_line l where l.company_id = current_company() and can_see_stock();
grant select on warehouse_v, stock_transfer_v, stock_transfer_line_v to authenticated;

-- An extra warehouse can never hold more than the company owns: selling or using stock that is held elsewhere is refused.
create or replace function inventory_guard_locations() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.on_hand < coalesce((select sum(qty) from stock_location where variant_id = new.variant_id), 0) then raise exception 'STOCK_IN_OTHER_WAREHOUSE'; end if;
  return new;
end $$;
create trigger trg_inventory_locations before update of on_hand on inventory for each row execute function inventory_guard_locations();

-- Stock per warehouse for every variant that has any: the main warehouse gets the remainder.
create or replace function warehouse_stock(p_variant uuid default null) returns table (warehouse_id uuid, variant_id uuid, qty int) language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not can_see_stock() then raise exception 'FORBIDDEN'; end if;
  return query
    select w.id, i.variant_id, case when w.is_main then i.on_hand - coalesce((select sum(s.qty)::int from stock_location s where s.variant_id = i.variant_id), 0) else s.qty end
    from inventory i join warehouse w on w.company_id = i.company_id and w.active
    left join stock_location s on s.warehouse_id = w.id and s.variant_id = i.variant_id
    where i.company_id = current_company() and (p_variant is null or i.variant_id = p_variant) and (w.is_main or s.qty is not null);
end $$;

create or replace function warehouse_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('shop_inventory', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then insert into warehouse (company_id, code, name_en, name_ar) values (v_cid, upper(p ->> 'code'), p ->> 'name_en', coalesce(p ->> 'name_ar', '')) returning id into v_id;
    else
      perform 1 from warehouse where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
      if coalesce((p ->> 'active')::boolean, true) = false and (exists (select 1 from warehouse where id = p_id and is_main) or exists (select 1 from stock_location where warehouse_id = p_id and qty > 0)) then perform err('IN_USE'); end if;
      update warehouse set name_en = coalesce(p ->> 'name_en', name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), active = coalesce((p ->> 'active')::boolean, active) where id = p_id;
    end if;
  exception when unique_violation then perform err('DUPLICATE_CODE'); when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

-- Moves stock between two warehouses straight away and keeps a numbered record.
create or replace function stock_transfer_create(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_from warehouse; v_to warehouse; v_id uuid; v_n int; v_year int := extract(year from now())::int; e jsonb; v_var uuid; v_qty int; v_have int; v_seen uuid[] := '{}';
begin
  if v_cid is null or not has_perm('shop_inventory', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into v_from from warehouse where id = nullif(p ->> 'from_id', '')::uuid and company_id = v_cid and active; select * into v_to from warehouse where id = nullif(p ->> 'to_id', '')::uuid and company_id = v_cid and active;
  if v_from.id is null or v_to.id is null or v_from.id = v_to.id then perform err('INVALID_INPUT', 'warehouse'); end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 100 then perform err('INVALID_INPUT', 'lines'); end if;
  insert into tr_counter (company_id, year, n) values (v_cid, v_year, 1) on conflict (company_id, year) do update set n = tr_counter.n + 1 returning n into v_n;
  insert into stock_transfer (company_id, number, from_id, to_id, note, by_user) values (v_cid, format('TR-%s-%s', v_year, lpad(v_n::text, 6, '0')), v_from.id, v_to.id, coalesce(p ->> 'note', ''), current_profile_id()) returning id into v_id;
  for e in select * from jsonb_array_elements(p -> 'lines') loop
    begin v_var := (e ->> 'variant_id')::uuid; v_qty := (e ->> 'qty')::int; exception when invalid_text_representation then perform err('INVALID_INPUT', 'lines'); end;
    if v_qty is null or v_qty < 1 or v_var = any (v_seen) then perform err('INVALID_INPUT', 'lines'); end if; v_seen := v_seen || v_var;
    perform 1 from inventory where variant_id = v_var and company_id = v_cid for update; if not found then perform err('INVALID_INPUT', 'variant_id'); end if;
    select qty into v_have from warehouse_stock(v_var) where warehouse_id = v_from.id; if coalesce(v_have, 0) < v_qty then perform err('INSUFFICIENT_STOCK'); end if;
    if not v_from.is_main then
      update stock_location set qty = qty - v_qty where warehouse_id = v_from.id and variant_id = v_var;
    end if;
    if not v_to.is_main then
      insert into stock_location (warehouse_id, variant_id, company_id, qty) values (v_to.id, v_var, v_cid, v_qty) on conflict (warehouse_id, variant_id) do update set qty = stock_location.qty + v_qty;
    end if;
    delete from stock_location where qty = 0;
    insert into stock_transfer_line (transfer_id, company_id, variant_id, qty) values (v_id, v_cid, v_var, v_qty);
  end loop;
  return v_id;
end $$;

create or replace function bootstrap_warehouse(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into warehouse (company_id, code, name_en, name_ar, is_main) values (p_company, 'MAIN', 'Main warehouse', 'المستودع الرئيسي', true) on conflict do nothing;
end $$;
create or replace function company_warehouse_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_warehouse(new.id); return new; end $$;
create trigger trg_company_warehouse after insert on company for each row execute function company_warehouse_bootstrap();
select bootstrap_warehouse(id) from company;
grant execute on function can_see_stock() to authenticated;
revoke all on function bootstrap_warehouse(uuid), company_warehouse_bootstrap(), inventory_guard_locations() from public, anon, authenticated;
revoke all on function warehouse_stock(uuid), warehouse_save(uuid, jsonb), stock_transfer_create(jsonb) from public, anon;
grant execute on function warehouse_stock(uuid), warehouse_save(uuid, jsonb), stock_transfer_create(jsonb) to authenticated;
