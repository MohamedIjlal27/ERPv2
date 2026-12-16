-- Selling from a chosen warehouse. A company picks which warehouse online sales draw from (default: the main one).
-- What a shopper can buy is that warehouse's stock minus what is already reserved; a sale takes the stock out of that warehouse;
-- stock in the other warehouses stays untouched until it is moved. inventory.on_hand remains the company total.
alter table shop_setting add column sell_warehouse_id uuid references warehouse(id) on delete set null;

-- the warehouse online sales draw from, or null for the main warehouse
create or replace function sell_warehouse(p_company uuid) returns uuid language sql stable security definer set search_path = public as $$
  select w.id from shop_setting s join warehouse w on w.id = s.sell_warehouse_id and w.active and not w.is_main where s.company_id = p_company
$$;
-- what can still be promised to a shopper for one variant
create or replace function variant_sellable(p_variant uuid) returns int language sql stable security definer set search_path = public as $$
  select (case when sw.id is null then i.on_hand - coalesce((select sum(s.qty)::int from stock_location s where s.variant_id = i.variant_id), 0)
               else coalesce((select s.qty from stock_location s where s.warehouse_id = sw.id and s.variant_id = i.variant_id), 0) end) - i.reserved
  from inventory i cross join lateral (select sell_warehouse(i.company_id) as id) sw where i.variant_id = p_variant
$$;

-- a decrease of the company total (a sale) is taken from the selling warehouse first, then from the main one; never from another warehouse
create or replace function inventory_guard_locations() returns trigger language plpgsql security definer set search_path = public as $$
declare sw uuid;
begin
  if new.on_hand < old.on_hand and coalesce(current_setting('app.take_from_main', true), '') <> '1' then
    sw := sell_warehouse(new.company_id);
    if sw is not null then update stock_location set qty = qty - least(old.on_hand - new.on_hand, qty) where warehouse_id = sw and variant_id = new.variant_id; end if;
  end if;
  if new.on_hand < coalesce((select sum(qty) from stock_location where variant_id = new.variant_id), 0) then raise exception 'STOCK_IN_OTHER_WAREHOUSE'; end if;
  return new;
end $$;

-- moving stock out of the selling warehouse may never leave less than is reserved
do $$
declare d text;
begin
  select pg_get_functiondef('stock_transfer_create(jsonb)'::regprocedure) into d;
  if d not like '%delete from stock_location where qty = 0;%' then raise exception 'stock_transfer_create has changed shape'; end if;
  execute replace(d, 'delete from stock_location where qty = 0;', 'delete from stock_location where qty = 0; if coalesce(variant_sellable(v_var), 0) < 0 then perform err(''BELOW_RESERVED'', v_var::text); end if;');
end $$;

create or replace function shop_sell_warehouse() returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not can_see_stock() then raise exception 'FORBIDDEN'; end if;
  return sell_warehouse(current_company());
end $$;
create or replace function shop_set_sell_warehouse(p_warehouse uuid) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company();
begin
  if cid is null or not has_perm('shop_inventory', 'edit') then raise exception 'FORBIDDEN'; end if;
  if p_warehouse is not null and not exists (select 1 from warehouse where id = p_warehouse and company_id = cid and active) then perform err('INVALID_INPUT', 'warehouse'); end if;
  update shop_setting set sell_warehouse_id = case when exists (select 1 from warehouse where id = p_warehouse and is_main) then null else p_warehouse end where company_id = cid;
  if not found then perform err('NOT_FOUND'); end if;
  if exists (select 1 from inventory where company_id = cid and variant_sellable(variant_id) < 0) then perform err('BELOW_RESERVED'); end if;   -- open orders still hold stock the new warehouse does not have
end $$;

-- every place that counted "on hand minus reserved" as what can be sold now counts the selling warehouse instead
do $$
declare r record; d text; n int := 0;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname not in ('variant_sellable', 'sell_warehouse') and pg_get_functiondef(p.oid) like '%i.on_hand - i.reserved%' loop
    d := replace(pg_get_functiondef(r.oid), 'i.on_hand - i.reserved', 'variant_sellable(i.variant_id)'); execute d; n := n + 1;
  end loop;
  if n < 3 then raise exception 'sell warehouse: expected to rewrite at least 3 functions, rewrote %', n; end if;
  -- production takes its components from the main warehouse only
  select p.oid into r from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'production_complete' ;
  if r.oid is null then raise exception 'production_complete not found'; end if;
  d := pg_get_functiondef(r.oid);
  if d not like '%select on_hand - reserved into v_free from inventory where variant_id = l.variant_id for update;%' or d not like '%update inventory set on_hand = on_hand - v_need where variant_id = l.variant_id;%' then raise exception 'production_complete has changed shape'; end if;
  d := replace(d, 'select on_hand - reserved into v_free from inventory where variant_id = l.variant_id for update;',
    'select on_hand - coalesce((select sum(s.qty)::int from stock_location s where s.variant_id = inventory.variant_id), 0) - case when sell_warehouse(inventory.company_id) is null then reserved else 0 end into v_free from inventory where variant_id = l.variant_id for update;');
  d := replace(d, 'update inventory set on_hand = on_hand - v_need where variant_id = l.variant_id;', E'perform set_config(''app.take_from_main'', ''1'', true); update inventory set on_hand = on_hand - v_need where variant_id = l.variant_id; perform set_config(''app.take_from_main'', '''', true);');
  execute d;
end $$;

-- the pick list: online sales are taken from the selling warehouse
create or replace function order_pick_list(p_order uuid) returns table (sku text, name text, warehouse text, qty int) language plpgsql stable security definer set search_path = public as $$
declare cid uuid := current_company(); l record; wname text;
begin
  if cid is null or not has_perm('shop_order', 'read') or not can_see_stock() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_order where id = p_order and company_id = cid) then perform err('NOT_FOUND'); end if;
  select coalesce((select name_en from warehouse where id = sell_warehouse(cid)), (select name_en from warehouse where company_id = cid and is_main limit 1), 'Main') into wname;
  for l in select ol.sku, ol.name_en, ol.qty from shop_order_line ol where ol.order_id = p_order and ol.company_id = cid order by ol.id loop
    sku := l.sku; name := l.name_en; warehouse := wname; qty := l.qty; return next;
  end loop;
end $$;
revoke all on function sell_warehouse(uuid), variant_sellable(uuid) from public, anon, authenticated;
revoke all on function shop_sell_warehouse(), shop_set_sell_warehouse(uuid) from public, anon; grant execute on function shop_sell_warehouse(), shop_set_sell_warehouse(uuid) to authenticated;
