-- Manufacturing: a bill of materials says what goes into a finished item; a production order makes some batches of it, taking the components out of stock and the finished goods in.
-- Permission object "manufacturing": read, create, edit (plan), complete (the shop floor confirms what was made).
-- The finished item's cost becomes the cost of the components used, per unit. Components in and finished goods out net to nothing in the ledger, so nothing is posted.

create table bom (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, variant_id uuid not null references shop_variant(id) on delete restrict,
  yield_qty int not null default 1 check (yield_qty between 1 and 100000), note text not null default '' check (length(note) <= 500), active boolean not null default true,
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index on bom (company_id, variant_id) where active;
create table bom_line (id uuid primary key default gen_random_uuid(), bom_id uuid not null references bom(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  variant_id uuid not null references shop_variant(id) on delete restrict, qty int not null check (qty between 1 and 100000), unique (bom_id, variant_id));
create table mo_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table production_order (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null, bom_id uuid not null references bom(id) on delete restrict,
  runs int not null check (runs between 1 and 10000), status text not null default 'draft' check (status in ('draft', 'released', 'done', 'cancelled')), planned_on date, note text not null default '' check (length(note) <= 500),
  produced_qty int not null default 0, cost_fils bigint not null default 0, completed_at timestamptz, version int not null default 1, created_by uuid references user_profile(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (company_id, number)
);
create index on production_order (company_id, status);
alter table bom enable row level security; alter table bom_line enable row level security; alter table mo_counter enable row level security; alter table production_order enable row level security;
revoke all on bom, bom_line, mo_counter, production_order from anon, authenticated;
create trigger aud_bom after insert or update on bom for each row execute function audit_row('bom');
create trigger aud_production after insert or update on production_order for each row execute function audit_row('production_order');
create view bom_v as select b.* from bom b where b.company_id = current_company() and has_perm('manufacturing', 'read');
create view bom_line_v as select l.* from bom_line l where l.company_id = current_company() and has_perm('manufacturing', 'read');
create view production_order_v as select o.* from production_order o where o.company_id = current_company() and has_perm('manufacturing', 'read');
grant select on bom_v, bom_line_v, production_order_v to authenticated;

create or replace function bom_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; e jsonb; v_fin uuid;
begin
  if v_cid is null or not has_perm('manufacturing', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then
    perform 1 from bom where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
    if (p ? 'version') and (p ->> 'version')::int <> (select version from bom where id = p_id) then perform err('STALE_VERSION'); end if;
    if exists (select 1 from production_order where bom_id = p_id and status in ('draft', 'released')) and p ? 'lines' then perform err('IN_USE'); end if;
  end if;
  v_fin := coalesce(nullif(p ->> 'variant_id', '')::uuid, (select variant_id from bom where id = p_id));
  if v_fin is null or not exists (select 1 from shop_variant where id = v_fin and company_id = v_cid) then perform err('INVALID_INPUT', 'variant_id'); end if;
  if p ? 'lines' and (jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') not between 1 and 100) then perform err('INVALID_INPUT', 'lines'); end if;
  begin
    if p_id is null then insert into bom (company_id, variant_id, yield_qty, note, active) values (v_cid, v_fin, coalesce((p ->> 'yield_qty')::int, 1), coalesce(p ->> 'note', ''), coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else update bom set variant_id = v_fin, yield_qty = coalesce((p ->> 'yield_qty')::int, yield_qty), note = coalesce(p ->> 'note', note), active = coalesce((p ->> 'active')::boolean, active), version = version + 1, updated_at = now() where id = p_id; end if;
  exception when unique_violation then perform err('DUPLICATE_BOM'); when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  if p ? 'lines' then
    delete from bom_line where bom_id = v_id;
    for e in select * from jsonb_array_elements(p -> 'lines') loop
      if (e ->> 'variant_id')::uuid = v_fin then perform err('INVALID_INPUT', 'component'); end if;
      if not exists (select 1 from shop_variant where id = (e ->> 'variant_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'variant_id'); end if;
      begin insert into bom_line (bom_id, company_id, variant_id, qty) values (v_id, v_cid, (e ->> 'variant_id')::uuid, (e ->> 'qty')::int); exception when check_violation or unique_violation or invalid_text_representation then perform err('INVALID_INPUT', 'lines'); end;
    end loop;
  end if;
  return v_id;
end $$;
create or replace function production_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; o production_order; v_n int; v_year int := extract(year from now())::int;
begin
  if v_cid is null or not has_perm('manufacturing', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then select * into o from production_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if o.status <> 'draft' then perform err('LOCKED'); end if; end if;
  if nullif(p ->> 'bom_id', '') is not null and not exists (select 1 from bom where id = (p ->> 'bom_id')::uuid and company_id = v_cid and active) then perform err('INVALID_INPUT', 'bom_id'); end if;
  begin
    if p_id is null then
      if nullif(p ->> 'bom_id', '') is null then perform err('INVALID_INPUT', 'bom_id'); end if;
      insert into mo_counter (company_id, year, n) values (v_cid, v_year, 1) on conflict (company_id, year) do update set n = mo_counter.n + 1 returning n into v_n;
      insert into production_order (company_id, number, bom_id, runs, planned_on, note, created_by) values (v_cid, format('MO-%s-%s', v_year, lpad(v_n::text, 6, '0')), (p ->> 'bom_id')::uuid, coalesce((p ->> 'runs')::int, 1), nullif(p ->> 'planned_on', '')::date, coalesce(p ->> 'note', ''), current_profile_id()) returning id into v_id;
    else update production_order set bom_id = coalesce(nullif(p ->> 'bom_id', '')::uuid, bom_id), runs = coalesce((p ->> 'runs')::int, runs), planned_on = case when p ? 'planned_on' then nullif(p ->> 'planned_on', '')::date else planned_on end, note = coalesce(p ->> 'note', note), version = version + 1, updated_at = now() where id = p_id; end if;
  exception when check_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function production_set_status(p_id uuid, p_to text, p_version int) returns void language plpgsql security definer set search_path = public as $$
declare o production_order;
begin
  if current_company() is null or not has_perm('manufacturing', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into o from production_order where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  if o.version <> p_version then perform err('STALE_VERSION'); end if;
  if not ((o.status = 'draft' and p_to in ('released', 'cancelled')) or (o.status = 'released' and p_to = 'cancelled')) then perform err('INVALID_TRANSITION', o.status || '->' || p_to); end if;
  update production_order set status = p_to, version = version + 1, updated_at = now() where id = p_id;
end $$;
-- the floor confirms the batches are made: components go out (never below what is reserved for shoppers), finished goods come in, and the finished item's cost is the components' cost per unit
create or replace function production_complete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); o production_order; b bom; l record; v_need int; v_cost bigint := 0; v_out int; v_free int;
begin
  if v_cid is null or not has_perm('manufacturing', 'complete') then raise exception 'FORBIDDEN'; end if;
  select * into o from production_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if o.status <> 'released' then perform err('INVALID_STATE', o.status); end if;
  select * into b from bom where id = o.bom_id;
  for l in select bl.variant_id, bl.qty, v.sku, v.cost_fils from bom_line bl join shop_variant v on v.id = bl.variant_id where bl.bom_id = b.id order by bl.variant_id loop
    v_need := l.qty * o.runs; select on_hand - reserved into v_free from inventory where variant_id = l.variant_id for update;
    if v_free is null or v_free < v_need then perform err('SHORT_OF_STOCK', l.sku || ':' || coalesce(v_free, 0) || '/' || v_need); end if;
    update inventory set on_hand = on_hand - v_need where variant_id = l.variant_id;
    insert into inventory_move (company_id, variant_id, delta, kind, ref, note, by_user) values (v_cid, l.variant_id, -v_need, 'adjust', o.number, 'used in production', current_profile_id());
    v_cost := v_cost + v_need * coalesce(l.cost_fils, 0);
  end loop;
  v_out := b.yield_qty * o.runs;
  update inventory set on_hand = on_hand + v_out where variant_id = b.variant_id;
  insert into inventory_move (company_id, variant_id, delta, kind, ref, note, by_user) values (v_cid, b.variant_id, v_out, 'receive', o.number, 'made in production', current_profile_id());
  update shop_variant set cost_fils = half_even(v_cost::numeric / v_out) where id = b.variant_id;
  update production_order set status = 'done', produced_qty = v_out, cost_fils = v_cost, completed_at = now(), version = version + 1, updated_at = now() where id = p_id;
end $$;
create or replace function bootstrap_manufacturing(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Production planner', '{"manufacturing":{"read":true,"create":true,"edit":true},"shop_catalog":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Production floor', '{"manufacturing":{"read":true,"complete":true},"shop_catalog":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_manufacturing_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_manufacturing(new.id); return new; end $$;
create trigger trg_company_manufacturing after insert on company for each row execute function company_manufacturing_bootstrap();
select bootstrap_manufacturing(id) from company;
revoke all on function bootstrap_manufacturing(uuid), company_manufacturing_bootstrap() from public, anon, authenticated;
revoke all on function bom_save(uuid, jsonb), production_save(uuid, jsonb), production_set_status(uuid, text, int), production_complete(uuid) from public, anon;
grant execute on function bom_save(uuid, jsonb), production_save(uuid, jsonb), production_set_status(uuid, text, int), production_complete(uuid) to authenticated;
