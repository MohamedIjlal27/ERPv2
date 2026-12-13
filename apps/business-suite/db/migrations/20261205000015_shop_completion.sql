-- Shop completion, part 1: low-stock alerts (in-app and one email a day per person).

alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock'));

-- Tells the people who manage stock (administrators and anyone who can edit inventory or the catalogue) which active variants are at or under their low-stock level.
-- Once a day per person: running it again the same day tells nobody again. Items with the level 0 are not tracked.
create or replace function shop_low_stock_notify(p_today date default current_date) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); n int := 0; r record; items jsonb; v_mail text; v_key text := to_char(p_today, 'YYYY-MM-DD');
begin
  if cid is null or not (is_admin() or has_perm('shop_inventory', 'edit') or has_perm('shop_catalog', 'edit')) then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('sku', v.sku, 'name', p.name_en, 'left', i.on_hand - i.reserved, 'level', i.low_stock_at) order by v.sku), '[]') into items
    from inventory i join shop_variant v on v.id = i.variant_id join shop_product p on p.id = v.product_id
    where i.company_id = cid and i.low_stock_at > 0 and i.on_hand - i.reserved <= i.low_stock_at and p.status = 'active' and v.active;
  if jsonb_array_length(items) = 0 then return 0; end if;
  for r in select u.id, u.email from user_profile u where u.company_id = cid and u.active and (u.is_admin or exists (
      select 1 from permission_set_assignment a join permission_set s on s.id = a.set_id where a.user_id = u.id and ((s.grants -> 'shop_inventory' ->> 'edit') = 'true' or (s.grants -> 'shop_catalog' ->> 'edit') = 'true'))) loop
    if exists (select 1 from notification where user_id = r.id and kind = 'shop_low_stock' and payload ->> 'key' = v_key) then continue; end if;
    insert into notification (company_id, user_id, kind, payload) values (cid, r.id, 'shop_low_stock', jsonb_build_object('key', v_key, 'count', jsonb_array_length(items)));
    n := n + 1;
    if r.email is not null and r.email ~ '^[^[:space:]@]+@[^[:space:]@]+$' then insert into email_event (company_id, kind, to_email, payload) values (cid, 'low_stock', r.email, jsonb_build_object('items', items)); end if;
  end loop;
  return n;
end $$;
revoke all on function shop_low_stock_notify(date) from public, anon;
grant execute on function shop_low_stock_notify(date) to authenticated;


-- ---------------------------------------------------------------- shop completion, part 2: weight tiers, express, cash on delivery, stacking and buy-X-get-Y
alter table shop_variant add column weight_g int not null default 0 check (weight_g between 0 and 1000000);
alter table shipping_zone add column weight_tiers jsonb not null default '[]', add column express_extra_fils int check (express_extra_fils is null or express_extra_fils between 0 and 1000000),
  add column cod_fee_fils int check (cod_fee_fils is null or cod_fee_fils between 0 and 1000000), add column cod_max_fils bigint check (cod_max_fils is null or cod_max_fils > 0);
alter table promotion drop constraint promotion_kind_check;
alter table promotion add constraint promotion_kind_check check (kind in ('percent', 'fixed', 'free_shipping', 'bogo'));
alter table promotion add column stackable boolean not null default false, add column buy_qty int check (buy_qty is null or buy_qty between 1 and 99), add column get_qty int check (get_qty is null or get_qty between 1 and 99), add column variant_id uuid references shop_variant(id) on delete cascade,
  add constraint promotion_bogo_needs check (kind <> 'bogo' or (buy_qty is not null and get_qty is not null and variant_id is not null));
alter table shop_order drop constraint shop_order_payment_status_check;
alter table shop_order add constraint shop_order_payment_status_check check (payment_status in ('unpaid', 'paid', 'failed', 'refund_due', 'refunded', 'cod_pending'));
alter table shop_order add column delivery_method text not null default 'standard' check (delivery_method in ('standard', 'express')), add column payment_method text not null default 'online' check (payment_method in ('online', 'cod')), add column cod_fee_fils bigint not null default 0 check (cod_fee_fils >= 0);
create or replace view shop_variant_v as
select v.id, v.company_id, v.product_id, v.sku, v.options, v.price_fils, v.compare_at_fils, case when fls_can_read('shop_variant', 'cost_fils') then v.cost_fils end as cost_fils, v.active, v.created_at, v.weight_g
from shop_variant v where v.company_id = current_company() and has_perm('shop_catalog', 'read');

create or replace function shop_product_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_pr shop_product; v jsonb; v_vid uuid; v_keep uuid[] := '{}'; v_has_cost boolean; v_status text := p ->> 'status'; v_active_variants int;
begin
  if v_cid is null or not has_perm('shop_catalog', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p ->> 'name_en', '')) = '' then perform err('INVALID_INPUT', 'name_en'); end if;
  if p ? 'category_id' and nullif(p ->> 'category_id', '') is not null and not exists (select 1 from shop_category where id = (p ->> 'category_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'category_id'); end if;
  if v_status is not null and v_status not in ('draft', 'active', 'archived') then perform err('INVALID_INPUT', 'status'); end if;
  if p_id is null then insert into shop_product (company_id, name_en) values (v_cid, btrim(p ->> 'name_en')) returning shop_product.id into v_id;
  else
    select * into v_pr from shop_product where shop_product.id = p_id and company_id = v_cid for update;
    if not found then perform err('NOT_FOUND'); end if;
    if p_version is not null and v_pr.version <> p_version then perform err('STALE_VERSION'); end if;
  end if;
  update shop_product set name_en = btrim(p ->> 'name_en'), name_ar = coalesce(p ->> 'name_ar', name_ar), description_en = coalesce(p ->> 'description_en', description_en), description_ar = coalesce(p ->> 'description_ar', description_ar),
    category_id = case when p ? 'category_id' then nullif(p ->> 'category_id', '')::uuid else category_id end, image_url = coalesce(p ->> 'image_url', image_url),
    tags = case when p ? 'tags' then array(select jsonb_array_elements_text(p -> 'tags')) else tags end, tax_class = coalesce(p ->> 'tax_class', tax_class), status = coalesce(v_status, status), version = version + 1 where shop_product.id = v_id;
  if p ? 'variants' then
    v_has_cost := fls_can_edit('shop_variant', 'cost_fils');
    for v in select * from jsonb_array_elements(p -> 'variants') loop
      if coalesce((v ->> 'price_fils')::bigint, 0) <= 0 then perform err('INVALID_INPUT', 'price'); end if;
      if btrim(coalesce(v ->> 'sku', '')) = '' then perform err('INVALID_INPUT', 'sku'); end if;
      if v ? 'cost_fils' and not v_has_cost then perform err('FORBIDDEN_FIELD', 'cost_fils'); end if;
      if nullif(v ->> 'id', '') is null then
        begin
          insert into shop_variant (company_id, product_id, sku, price_fils) values (v_cid, v_id, btrim(v ->> 'sku'), (v ->> 'price_fils')::bigint) returning shop_variant.id into v_vid;
        exception when unique_violation then perform err('DUPLICATE_SKU', v ->> 'sku'); end;
        insert into inventory (variant_id, company_id) values (v_vid, v_cid);
      else
        v_vid := (v ->> 'id')::uuid;
        if not exists (select 1 from shop_variant where shop_variant.id = v_vid and product_id = v_id and company_id = v_cid) then perform err('NOT_FOUND', 'variant'); end if;
      end if;
      begin
        update shop_variant set sku = btrim(v ->> 'sku'), price_fils = (v ->> 'price_fils')::bigint, options = coalesce(v -> 'options', options),
          compare_at_fils = case when v ? 'compare_at_fils' then nullif(v ->> 'compare_at_fils', '')::bigint else compare_at_fils end,
          cost_fils = case when v ? 'cost_fils' then nullif(v ->> 'cost_fils', '')::bigint else cost_fils end, active = coalesce((v ->> 'active')::boolean, active),
          weight_g = case when v ? 'weight_g' then (v ->> 'weight_g')::int else weight_g end where shop_variant.id = v_vid;
      exception when unique_violation then perform err('DUPLICATE_SKU', v ->> 'sku'); when check_violation then perform err('INVALID_INPUT', 'price'); end;
      v_keep := v_keep || v_vid;
    end loop;
    delete from shop_variant where product_id = v_id and company_id = v_cid and not (id = any(v_keep)) and not exists (select 1 from shop_order_line l where l.variant_id = shop_variant.id);
    update shop_variant set active = false where product_id = v_id and company_id = v_cid and not (id = any(v_keep));
  end if;
  select count(*) into v_active_variants from shop_variant where product_id = v_id and active;
  if (select status from shop_product where shop_product.id = v_id) = 'active' and v_active_variants = 0 then perform err('NO_VARIANTS'); end if;
  return v_id;
exception when check_violation then perform err('INVALID_INPUT', 'values');
end $$;
create or replace function promotion_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('shop_promo', 'edit') then raise exception 'FORBIDDEN'; end if;
  if nullif(p ->> 'variant_id', '') is not null and not exists (select 1 from shop_variant where id = (p ->> 'variant_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'variant_id'); end if;
  begin
    if p_id is null then
      insert into promotion (company_id, code, kind, value, min_subtotal_fils, starts_at, ends_at, usage_limit, per_customer_limit, active, stackable, buy_qty, get_qty, variant_id) values (v_cid, nullif(btrim(p ->> 'code'), ''), p ->> 'kind', coalesce((p ->> 'value')::bigint, 0), coalesce((p ->> 'min_subtotal_fils')::bigint, 0),
        nullif(p ->> 'starts_at', '')::timestamptz, nullif(p ->> 'ends_at', '')::timestamptz, nullif(p ->> 'usage_limit', '')::int, nullif(p ->> 'per_customer_limit', '')::int, coalesce((p ->> 'active')::boolean, true), coalesce((p ->> 'stackable')::boolean, false), nullif(p ->> 'buy_qty', '')::int, nullif(p ->> 'get_qty', '')::int, nullif(p ->> 'variant_id', '')::uuid) returning promotion.id into v_id;
    else
      update promotion set code = case when p ? 'code' then nullif(btrim(p ->> 'code'), '') else code end, kind = coalesce(p ->> 'kind', kind), value = coalesce((p ->> 'value')::bigint, value), min_subtotal_fils = coalesce((p ->> 'min_subtotal_fils')::bigint, min_subtotal_fils),
        starts_at = case when p ? 'starts_at' then nullif(p ->> 'starts_at', '')::timestamptz else starts_at end, ends_at = case when p ? 'ends_at' then nullif(p ->> 'ends_at', '')::timestamptz else ends_at end,
        usage_limit = case when p ? 'usage_limit' then nullif(p ->> 'usage_limit', '')::int else usage_limit end, per_customer_limit = case when p ? 'per_customer_limit' then nullif(p ->> 'per_customer_limit', '')::int else per_customer_limit end, active = coalesce((p ->> 'active')::boolean, active), stackable = coalesce((p ->> 'stackable')::boolean, stackable),
        buy_qty = case when p ? 'buy_qty' then nullif(p ->> 'buy_qty', '')::int else buy_qty end, get_qty = case when p ? 'get_qty' then nullif(p ->> 'get_qty', '')::int else get_qty end, variant_id = case when p ? 'variant_id' then nullif(p ->> 'variant_id', '')::uuid else variant_id end where promotion.id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); when unique_violation then perform err('DUPLICATE_CODE'); end;
  return v_id;
end $$;
create or replace function shipping_zone_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('shop_settings', 'edit') then raise exception 'FORBIDDEN'; end if;
  if p ? 'weight_tiers' and (jsonb_typeof(p -> 'weight_tiers') <> 'array' or jsonb_array_length(p -> 'weight_tiers') > 10 or exists (select 1 from jsonb_array_elements(p -> 'weight_tiers') e where jsonb_typeof(e -> 'up_to_g') <> 'number' or jsonb_typeof(e -> 'rate_fils') <> 'number' or (e ->> 'up_to_g')::numeric <> floor((e ->> 'up_to_g')::numeric) or (e ->> 'up_to_g')::numeric not between 1 and 1000000 or (e ->> 'rate_fils')::numeric <> floor((e ->> 'rate_fils')::numeric) or (e ->> 'rate_fils')::numeric not between 0 and 1000000)) then perform err('INVALID_INPUT', 'weight_tiers'); end if;
  begin
    if p_id is null then
      insert into shipping_zone (company_id, name_en, name_ar, emirates, rate_fils, free_over_fils, eta_days_min, eta_days_max, active, weight_tiers, express_extra_fils, cod_fee_fils, cod_max_fils) values (v_cid, coalesce(p ->> 'name_en', ''), coalesce(p ->> 'name_ar', ''), array(select jsonb_array_elements_text(p -> 'emirates')),
        (p ->> 'rate_fils')::bigint, nullif(p ->> 'free_over_fils', '')::bigint, coalesce((p ->> 'eta_days_min')::int, 1), coalesce((p ->> 'eta_days_max')::int, 3), coalesce((p ->> 'active')::boolean, true), coalesce(p -> 'weight_tiers', '[]'), nullif(p ->> 'express_extra_fils', '')::int, nullif(p ->> 'cod_fee_fils', '')::int, nullif(p ->> 'cod_max_fils', '')::bigint) returning shipping_zone.id into v_id;
    else
      update shipping_zone set name_en = coalesce(p ->> 'name_en', name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), emirates = case when p ? 'emirates' then array(select jsonb_array_elements_text(p -> 'emirates')) else emirates end,
        rate_fils = coalesce((p ->> 'rate_fils')::bigint, rate_fils), free_over_fils = case when p ? 'free_over_fils' then nullif(p ->> 'free_over_fils', '')::bigint else free_over_fils end,
        eta_days_min = coalesce((p ->> 'eta_days_min')::int, eta_days_min), eta_days_max = coalesce((p ->> 'eta_days_max')::int, eta_days_max), active = coalesce((p ->> 'active')::boolean, active), weight_tiers = coalesce(p -> 'weight_tiers', weight_tiers),
        express_extra_fils = case when p ? 'express_extra_fils' then nullif(p ->> 'express_extra_fils', '')::int else express_extra_fils end, cod_fee_fils = case when p ? 'cod_fee_fils' then nullif(p ->> 'cod_fee_fils', '')::int else cod_fee_fils end,
        cod_max_fils = case when p ? 'cod_max_fils' then nullif(p ->> 'cod_max_fils', '')::bigint else cod_max_fils end where shipping_zone.id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function shop_catalog(p_shop text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop); v_name text;
begin
  select store_name into v_name from shop_setting where company_id = v_c;
  return jsonb_build_object('store_name', v_name,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name_en', c.name_en, 'name_ar', c.name_ar, 'position', c.position) order by c.position, c.name_en) from shop_category c where c.company_id = v_c and c.active), '[]'),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'category_id', p.category_id, 'name_en', p.name_en, 'name_ar', p.name_ar, 'description_en', p.description_en, 'description_ar', p.description_ar, 'image_url', coalesce((select '/shop-image/' || lower(p_shop) || '/' || p.id::text from attachment a where a.parent_type = 'shop_product' and a.parent_id = p.id and a.mime in ('image/png', 'image/jpeg', 'image/webp') order by a.created_at limit 1), p.image_url), 'tags', p.tags,
      'variants', (select jsonb_agg(jsonb_build_object('id', v.id, 'sku', v.sku, 'options', v.options, 'price_fils', customer_unit_price(v_c, v.id, v.price_fils), 'compare_at_fils', case when customer_unit_price(v_c, v.id, v.price_fils) < v.price_fils then v.price_fils else v.compare_at_fils end, 'available', greatest(i.on_hand - i.reserved, 0)) order by v.sku)
        from shop_variant v join inventory i on i.variant_id = v.id where v.product_id = p.id and v.active)) order by p.name_en) from shop_product p where p.company_id = v_c and p.status = 'active'
        and exists (select 1 from shop_variant v where v.product_id = p.id and v.active)), '[]'),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name_en', z.name_en, 'name_ar', z.name_ar, 'emirates', z.emirates, 'rate_fils', z.rate_fils, 'free_over_fils', z.free_over_fils, 'eta_min', z.eta_days_min, 'eta_max', z.eta_days_max, 'weight_tiers', z.weight_tiers, 'express_extra_fils', z.express_extra_fils, 'cod_fee_fils', z.cod_fee_fils, 'cod_max_fils', z.cod_max_fils)) from shipping_zone z where z.company_id = v_c and z.active), '[]'));
end $$;
drop function shop_price(uuid, jsonb, text, text, boolean);
drop function shop_quote(text, jsonb, text, text);
create or replace function shop_price(p_company uuid, p_lines jsonb, p_code text, p_emirate text, p_lock boolean default false, p_method text default 'standard', p_cod boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_codes text[]; v_c text; v_promos uuid[] := '{}'; v_weight bigint := 0; v_base bigint; v_cod_fee bigint := 0; v_room bigint; v_line_item jsonb; v_per int; v_item record; v_out jsonb := '[]'; v_sub bigint := 0; v_tax_sub bigint := 0; v_disc bigint := 0; v_disc_tax bigint; v_ship bigint := 0; v_free boolean := false; v_promo promotion; v_zone shipping_zone;
  v_net bigint; v_vat bigint; v_taxable_net bigint; v_avail int; v_line bigint; v_count int := 0;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 50 then perform err('INVALID_INPUT', 'lines'); end if;
  for v_item in select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'qty')::int) as qty from jsonb_array_elements(p_lines) e group by 1 order by 1 loop
    v_count := v_count + 1;
    if v_item.qty < 1 or v_item.qty > 99 then perform err('QTY_INVALID'); end if;
    declare v_v record;
    begin
      select v.id, v.sku, v.price_fils, v.weight_g, p.name_en, p.name_ar, p.tax_class, i.on_hand - i.reserved as available into v_v
        from shop_variant v join shop_product p on p.id = v.product_id join inventory i on i.variant_id = v.id
        where v.id = v_item.variant_id and v.company_id = p_company and v.active and p.status = 'active' for update of i;
      if not found then perform err('UNKNOWN_VARIANT'); end if;
      if v_item.qty > v_v.available then perform err('OUT_OF_STOCK', v_v.sku); end if;
      v_weight := v_weight + v_item.qty * v_v.weight_g; v_v.price_fils := customer_unit_price(p_company, v_v.id, v_v.price_fils); v_line := v_item.qty * v_v.price_fils; v_sub := v_sub + v_line; if v_v.tax_class = 'standard' then v_tax_sub := v_tax_sub + v_line; end if;
      v_out := v_out || jsonb_build_object('variant_id', v_v.id, 'sku', v_v.sku, 'name_en', v_v.name_en, 'name_ar', v_v.name_ar, 'qty', v_item.qty, 'unit_price_fils', v_v.price_fils, 'line_net_fils', v_line, 'taxable', v_v.tax_class = 'standard');
    end;
  end loop;
  select coalesce(array_agg(distinct lower(btrim(c))) filter (where btrim(c) <> ''), '{}') into v_codes from unnest(string_to_array(coalesce(p_code, ''), ',')) c;
  if array_length(v_codes, 1) > 3 then perform err('PROMO_INVALID'); end if;
  foreach v_c in array v_codes loop
    select * into v_promo from promotion where company_id = p_company and lower(code) = v_c and active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()) and (usage_limit is null or used_count < usage_limit);
    if not found then perform err('PROMO_INVALID'); end if;
    if array_length(v_codes, 1) > 1 and not v_promo.stackable then perform err('PROMO_NOT_STACKABLE', v_c); end if;
    if v_sub < v_promo.min_subtotal_fils then perform err('PROMO_MIN', v_promo.min_subtotal_fils::text); end if;
    v_room := v_sub - v_disc;
    if v_promo.kind = 'percent' then v_disc := v_disc + half_even(v_room::numeric * v_promo.value / 10000);
    elsif v_promo.kind = 'fixed' then v_disc := v_disc + least(v_promo.value, v_room);
    elsif v_promo.kind = 'bogo' then
      select e into v_line_item from jsonb_array_elements(v_out) e where (e ->> 'variant_id')::uuid = v_promo.variant_id;
      v_per := v_promo.buy_qty + v_promo.get_qty;
      if v_line_item is not null and v_per > 0 then v_disc := v_disc + least(((v_line_item ->> 'qty')::int / v_per) * v_promo.get_qty * (v_line_item ->> 'unit_price_fils')::bigint, v_room); end if;
    else v_free := true; end if;
    v_promos := v_promos || v_promo.id;
  end loop;
  select * into v_zone from shipping_zone where company_id = p_company and active and p_emirate = any(emirates) order by rate_fils limit 1;
  if not found then perform err('NO_SHIPPING', p_emirate); end if;
  if p_method not in ('standard', 'express') then perform err('INVALID_INPUT', 'method'); end if;
  if p_method = 'express' and v_zone.express_extra_fils is null then perform err('METHOD_UNAVAILABLE', 'express'); end if;
  if p_cod then if v_zone.cod_fee_fils is null then perform err('COD_UNAVAILABLE'); end if; v_cod_fee := v_zone.cod_fee_fils; end if;
  select coalesce((select (t ->> 'rate_fils')::bigint from jsonb_array_elements(v_zone.weight_tiers) t where v_weight <= (t ->> 'up_to_g')::bigint order by (t ->> 'up_to_g')::bigint limit 1),
    (select (t ->> 'rate_fils')::bigint from jsonb_array_elements(v_zone.weight_tiers) t order by (t ->> 'up_to_g')::bigint desc limit 1), v_zone.rate_fils) into v_base;
  if v_weight = 0 then v_base := v_zone.rate_fils; end if;
  v_ship := (case when v_free or (v_zone.free_over_fils is not null and v_sub - v_disc >= v_zone.free_over_fils) then 0 else v_base end) + (case when p_method = 'express' then v_zone.express_extra_fils else 0 end);
  v_disc_tax := case when v_sub = 0 then 0 else half_even(v_disc::numeric * v_tax_sub / v_sub) end;
  v_taxable_net := v_tax_sub - v_disc_tax + v_ship + v_cod_fee; v_vat := half_even(v_taxable_net::numeric * 5 / 100); v_net := v_sub - v_disc + v_ship + v_cod_fee;
  if p_cod and v_zone.cod_max_fils is not null and v_net + v_vat > v_zone.cod_max_fils then perform err('COD_LIMIT', v_zone.cod_max_fils::text); end if;
  return jsonb_build_object('lines', v_out, 'subtotal_fils', v_sub, 'discount_fils', v_disc, 'shipping_fils', v_ship, 'net_fils', v_net, 'vat_fils', v_vat, 'total_fils', v_net + v_vat, 'zone_id', v_zone.id, 'promo_id', v_promos[1], 'promo_ids', to_jsonb(v_promos), 'method', p_method, 'cod_fee_fils', v_cod_fee, 'weight_g', v_weight,
    'free_shipping', v_free or v_ship = 0, 'eta_min', case when p_method = 'express' then 1 else v_zone.eta_days_min end, 'eta_max', case when p_method = 'express' then 1 else v_zone.eta_days_max end);
end $$;
create or replace function shop_quote(p_shop text, p_lines jsonb, p_code text default '', p_emirate text default 'dubai', p_method text default 'standard', p_cod boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
begin return shop_price(shop_company(p_shop), p_lines, p_code, p_emirate, false, p_method, p_cod); end $$;
create or replace function checkout_create(p_shop text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop); v_key text := btrim(coalesce(p ->> 'idempotency_key', '')); v_cust jsonb := coalesce(p -> 'customer', '{}'); v_ship jsonb := coalesce(p -> 'ship_to', '{}'); v_email text := lower(btrim(coalesce(v_cust ->> 'email', '')));
  v_price jsonb; v_cid uuid; v_oid uuid; v_num text; v_n int; v_l jsonb; v_ex shop_order; v_ref text; v_year int := extract(year from now())::int; v_min int; v_method text := coalesce(nullif(p ->> 'method', ''), 'standard'); v_cod boolean := coalesce(p ->> 'payment_method', 'online') = 'cod'; v_pid text; v_l2 record;
begin
  if length(v_key) < 8 then perform err('INVALID_INPUT', 'idempotency_key'); end if;
  select * into v_ex from shop_order where company_id = v_c and idempotency_key = v_key;
  if found then return jsonb_build_object('order_id', v_ex.id, 'number', v_ex.number, 'total_fils', v_ex.total_fils, 'payment_ref', (select provider_ref from payment_attempt where order_id = v_ex.id order by created_at desc limit 1), 'repeat', true); end if;
  if btrim(coalesce(v_cust ->> 'name', '')) = '' then perform err('INVALID_INPUT', 'customer.name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform err('INVALID_INPUT', 'customer.email'); end if;
  if coalesce(v_cust ->> 'phone', '') <> '' and (v_cust ->> 'phone') !~ '^\+?[0-9 ()-]{7,20}$' then perform err('INVALID_INPUT', 'customer.phone'); end if;
  if btrim(coalesce(v_ship ->> 'line1', '')) = '' then perform err('INVALID_INPUT', 'ship_to.line1'); end if;
  if coalesce(p ->> 'payment_method', 'online') not in ('online', 'cod') then perform err('INVALID_INPUT', 'payment_method'); end if;
  v_price := shop_price(v_c, p -> 'lines', p ->> 'code', v_ship ->> 'emirate', true, v_method, v_cod);
  v_cid := customer_account_id(v_c);   -- a signed-in customer orders on their own account
  if v_cid is not null then update shop_customer set phone = case when coalesce(v_cust ->> 'phone', '') <> '' then v_cust ->> 'phone' else phone end where id = v_cid;
  else
  insert into shop_customer (company_id, name, email, phone, marketing_consent) values (v_c, btrim(v_cust ->> 'name'), v_email, coalesce(v_cust ->> 'phone', ''), coalesce((v_cust ->> 'marketing_consent')::boolean, false))
    on conflict (company_id, lower(email)) where anonymised_at is null do update set name = excluded.name, phone = case when excluded.phone <> '' then excluded.phone else shop_customer.phone end,
      marketing_consent = shop_customer.marketing_consent or excluded.marketing_consent returning shop_customer.id into v_cid;
  end if;
  if exists (select 1 from jsonb_array_elements_text(v_price -> 'promo_ids') pid join promotion pr on pr.id = pid::uuid where pr.per_customer_limit is not null
      and (select count(*) from promotion_redemption x where x.promotion_id = pr.id and x.customer_id = v_cid) >= pr.per_customer_limit) then perform err('PROMO_USED'); end if;
  insert into shop_counter (company_id, year, n) values (v_c, v_year, 1) on conflict (company_id, year) do update set n = shop_counter.n + 1 returning n into v_n;
  v_num := format('SO-%s-%s', v_year, lpad(v_n::text, 6, '0'));
  begin
    insert into shop_order (company_id, number, customer_id, subtotal_fils, discount_fils, shipping_fils, net_fils, vat_fils, total_fils, promo_id, zone_id, ship_to, idempotency_key, delivery_method, payment_method, cod_fee_fils, status, payment_status, stock_state)
      values (v_c, v_num, v_cid, (v_price ->> 'subtotal_fils')::bigint, (v_price ->> 'discount_fils')::bigint, (v_price ->> 'shipping_fils')::bigint, (v_price ->> 'net_fils')::bigint, (v_price ->> 'vat_fils')::bigint, (v_price ->> 'total_fils')::bigint,
        nullif(v_price ->> 'promo_id', '')::uuid, nullif(v_price ->> 'zone_id', '')::uuid, jsonb_build_object('emirate', v_ship ->> 'emirate', 'area', coalesce(v_ship ->> 'area', ''), 'line1', btrim(v_ship ->> 'line1'), 'phone', coalesce(v_ship ->> 'phone', v_cust ->> 'phone', '')), v_key,
        v_method, case when v_cod then 'cod' else 'online' end, (v_price ->> 'cod_fee_fils')::bigint, case when v_cod then 'paid' else 'pending_payment' end, case when v_cod then 'cod_pending' else 'unpaid' end, case when v_cod then 'sold' else 'reserved' end)
      returning shop_order.id into v_oid;
  exception when unique_violation then
    select * into v_ex from shop_order where company_id = v_c and idempotency_key = v_key;
    return jsonb_build_object('order_id', v_ex.id, 'number', v_ex.number, 'total_fils', v_ex.total_fils, 'payment_ref', (select provider_ref from payment_attempt where order_id = v_ex.id order by created_at desc limit 1), 'repeat', true);
  end;
  for v_l in select * from jsonb_array_elements(v_price -> 'lines') loop
    insert into shop_order_line (company_id, order_id, variant_id, sku, name_en, name_ar, qty, unit_price_fils, line_net_fils, taxable)
      values (v_c, v_oid, (v_l ->> 'variant_id')::uuid, v_l ->> 'sku', v_l ->> 'name_en', v_l ->> 'name_ar', (v_l ->> 'qty')::int, (v_l ->> 'unit_price_fils')::bigint, (v_l ->> 'line_net_fils')::bigint, (v_l ->> 'taxable')::boolean);
    if v_cod then   -- cash on delivery: the order is confirmed now, so the stock is taken now
      update inventory set on_hand = on_hand - (v_l ->> 'qty')::int where variant_id = (v_l ->> 'variant_id')::uuid;
      insert into inventory_move (company_id, variant_id, delta, kind, ref) values (v_c, (v_l ->> 'variant_id')::uuid, -(v_l ->> 'qty')::int, 'sale', v_num);
    else update inventory set reserved = reserved + (v_l ->> 'qty')::int where variant_id = (v_l ->> 'variant_id')::uuid; end if;
  end loop;
  for v_pid in select jsonb_array_elements_text(v_price -> 'promo_ids') loop
    update promotion set used_count = used_count + 1 where id = v_pid::uuid;
    insert into promotion_redemption (company_id, promotion_id, order_id, customer_id) values (v_c, v_pid::uuid, v_oid, v_cid);
  end loop;
  if v_cod then
    insert into order_event (company_id, order_id, kind, note) values (v_c, v_oid, 'placed', 'order placed, cash on delivery');
    insert into order_event (company_id, order_id, kind, note) values (v_c, v_oid, 'cod_confirmed', 'confirmed: the customer pays on delivery');
    return jsonb_build_object('order_id', v_oid, 'number', v_num, 'total_fils', (v_price ->> 'total_fils')::bigint, 'payment_ref', '', 'repeat', false, 'cod', true);
  end if;
  v_ref := 'pay_' || replace(gen_random_uuid()::text, '-', '');
  insert into payment_attempt (company_id, order_id, provider, provider_ref, amount_fils) values (v_c, v_oid, 'fake', v_ref, (v_price ->> 'total_fils')::bigint);
  insert into order_event (company_id, order_id, kind, note) values (v_c, v_oid, 'placed', 'order placed, waiting for payment');
  return jsonb_build_object('order_id', v_oid, 'number', v_num, 'total_fils', (v_price ->> 'total_fils')::bigint, 'payment_ref', v_ref, 'repeat', false);
end $$;
create or replace function shop_release_stock(p_order uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_l record; v_o shop_order;
begin
  select * into v_o from shop_order where id = p_order for update;
  if v_o.stock_state <> 'reserved' then return; end if;
  for v_l in select variant_id, qty from shop_order_line where order_id = p_order and variant_id is not null loop update inventory set reserved = greatest(reserved - v_l.qty, 0) where variant_id = v_l.variant_id; end loop;
  update promotion set used_count = greatest(used_count - 1, 0) where id in (select promotion_id from promotion_redemption where order_id = p_order); delete from promotion_redemption where order_id = p_order;
  update shop_order set stock_state = 'released' where id = p_order;
end $$;
create or replace function order_set_status(p_id uuid, p_to text, p_version int, p jsonb default '{}') returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_o shop_order; v_l record;
begin
  if v_cid is null or not has_perm('shop_order', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into v_o from shop_order where id = p_id and company_id = v_cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if v_o.version <> p_version then perform err('STALE_VERSION'); end if;
  if not ((v_o.status = 'paid' and p_to in ('packed', 'cancelled')) or (v_o.status = 'packed' and p_to in ('shipped', 'cancelled')) or (v_o.status = 'shipped' and p_to = 'delivered') or (v_o.status = 'pending_payment' and p_to = 'cancelled')) then
    perform err('INVALID_TRANSITION', v_o.status || '->' || p_to);
  end if;
  if p_to = 'shipped' and btrim(coalesce(p ->> 'tracking', '')) = '' then perform err('TRACKING_REQUIRED'); end if;
  if p_to = 'cancelled' then
    if v_o.status = 'pending_payment' then perform shop_release_stock(p_id);
    else  -- paid but not shipped: put the stock back and mark the money as owed
      for v_l in select variant_id, qty from shop_order_line where order_id = p_id and variant_id is not null loop
        update inventory set on_hand = on_hand + v_l.qty where variant_id = v_l.variant_id;
        insert into inventory_move (company_id, variant_id, delta, kind, ref, note) values (v_cid, v_l.variant_id, v_l.qty, 'return', v_o.number, 'order cancelled before shipping');
      end loop;
      update shop_order set payment_status = case when payment_status = 'cod_pending' then 'unpaid' else 'refund_due' end where id = p_id;
    end if;
  end if;
  if p_to = 'shipped' then insert into fulfilment (company_id, order_id, carrier, tracking, shipped_at) values (v_cid, p_id, coalesce(p ->> 'carrier', ''), btrim(p ->> 'tracking'), now()) on conflict (order_id) do update set carrier = excluded.carrier, tracking = excluded.tracking, shipped_at = now(); end if;
  if p_to = 'delivered' then
    update fulfilment set delivered_at = now() where order_id = p_id;
    if v_o.payment_status = 'cod_pending' then update shop_order set payment_status = 'paid', paid_at = now() where id = p_id; insert into order_event (company_id, order_id, actor_id, kind, note) values (v_cid, p_id, current_profile_id(), 'cod_collected', 'cash collected on delivery'); end if;
  end if;
  update shop_order set status = p_to, note = case when p ? 'note' then p ->> 'note' else note end, version = version + 1 where id = p_id;
  insert into order_event (company_id, order_id, actor_id, kind, note) values (v_cid, p_id, current_profile_id(), p_to, coalesce(p ->> 'note', ''));
end $$;

-- a cash-on-delivery order is confirmed straight away (status paid, payment cod_pending); the customer gets a "received" email, not a "payment received" one
alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed'));
create or replace function order_email_enqueue() returns trigger language plpgsql security definer set search_path = public as $$
declare v_email text; v_kind text;
begin
  v_kind := case new.kind when 'paid' then 'order_paid' when 'cod_confirmed' then 'order_confirmed' when 'shipped' then 'order_shipped' when 'delivered' then 'order_delivered' when 'cancelled' then 'order_cancelled'
    when 'refunded' then 'order_refunded' when 'partial_refund' then 'order_partial_refund' else null end;
  if v_kind is null then return new; end if;
  select c.email into v_email from shop_order o join shop_customer c on c.id = o.customer_id where o.id = new.order_id and c.anonymised_at is null;
  if v_email is null or v_email like '%@invalid.example' then return new; end if;
  insert into email_event (company_id, kind, to_email, payload) values (new.company_id, v_kind, v_email, jsonb_build_object('order_id', new.order_id, 'note', new.note));
  return new;
end $$;
revoke all on function shop_price(uuid, jsonb, text, text, boolean, text, boolean), shop_release_stock(uuid) from public, anon, authenticated;
grant execute on function shop_quote(text, jsonb, text, text, text, boolean) to anon, authenticated;

-- views written as "select x.*" keep the columns they had when they were made: refresh the ones that gained columns
create or replace view shop_order_v as select o.* from shop_order o where o.company_id = current_company() and has_perm('shop_order', 'read');
create or replace view promotion_v as select p.* from promotion p where p.company_id = current_company() and has_perm('shop_promo', 'edit');
create or replace view shipping_zone_v as select z.* from shipping_zone z where z.company_id = current_company() and (has_perm('shop_settings', 'edit') or has_perm('shop_order', 'read'));

-- ---------------------------------------------------------------- saved carts for signed-in shoppers
create table shop_cart (
  customer_id uuid primary key references shop_customer(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 50), code text not null default '' check (length(code) <= 100), updated_at timestamptz not null default now()
);
alter table shop_cart enable row level security; revoke all on shop_cart from anon, authenticated;
create or replace function customer_cart_get() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c shop_customer := customer_me(); r shop_cart;
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  select * into r from shop_cart where customer_id = c.id;
  return jsonb_build_object('lines', coalesce(r.lines, '[]'::jsonb), 'code', coalesce(r.code, ''));
end $$;
create or replace function customer_cart_save(p_lines jsonb, p_code text default '') returns void language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me(); e jsonb;
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 50 then perform err('INVALID_INPUT', 'lines'); end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(e -> 'qty') <> 'number' or (e ->> 'qty')::numeric <> floor((e ->> 'qty')::numeric) or (e ->> 'qty')::numeric not between 1 and 99 or (e ->> 'variant_id') !~ '^[0-9a-f-]{36}$' then perform err('INVALID_INPUT', 'lines'); end if;
  end loop;
  insert into shop_cart (customer_id, company_id, lines, code) values (c.id, c.company_id, p_lines, left(coalesce(p_code, ''), 100))
    on conflict (customer_id) do update set lines = excluded.lines, code = excluded.code, updated_at = now();
end $$;
-- an erased shopper keeps no cart
create or replace function shop_cart_cleanup() returns trigger language plpgsql security definer set search_path = public as $$ begin if new.anonymised_at is not null and old.anonymised_at is null then delete from shop_cart where customer_id = new.id; end if; return new; end $$;
create trigger shop_customer_cart_cleanup after update of anonymised_at on shop_customer for each row execute function shop_cart_cleanup();
revoke all on function customer_cart_get(), customer_cart_save(jsonb, text), shop_cart_cleanup() from public, anon, authenticated;
grant execute on function customer_cart_get(), customer_cart_save(jsonb, text) to authenticated;

-- ---------------------------------------------------------------- public product photos: the first image attached to an active product of an open shop
create or replace function shop_product_image(p_shop text, p_product uuid) returns table (storage_key text, mime text, size_bytes int) language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop);
begin
  return query select a.storage_key, a.mime, a.size_bytes from attachment a join shop_product p on p.id = a.parent_id
    where a.parent_type = 'shop_product' and a.parent_id = p_product and a.company_id = v_c and p.company_id = v_c and p.status = 'active' and a.mime in ('image/png', 'image/jpeg', 'image/webp') order by a.created_at limit 1;
end $$;
revoke all on function shop_product_image(text, uuid) from public;
grant execute on function shop_product_image(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- lead assignment rules (the table and the matching existed; this adds the editor's functions)
create or replace function assignment_rule_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_owners uuid[]; v_field text;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p ? 'owner_ids' then
    if jsonb_typeof(p -> 'owner_ids') <> 'array' or jsonb_array_length(p -> 'owner_ids') not between 1 and 50 then perform err('INVALID_INPUT', 'owner_ids'); end if;
    begin select array_agg(x::uuid) into v_owners from jsonb_array_elements_text(p -> 'owner_ids') x; exception when invalid_text_representation then perform err('INVALID_INPUT', 'owner_ids'); end;
    if exists (select 1 from unnest(v_owners) o where not exists (select 1 from user_profile u where u.id = o and u.company_id = v_cid and u.active)) then perform err('INVALID_INPUT', 'owner_ids'); end if;
  end if;
  v_field := p ->> 'field';
  begin
    if p_id is null then
      if v_owners is null then perform err('INVALID_INPUT', 'owner_ids'); end if;
      insert into assignment_rule (company_id, position, field, equals, owner_ids, active) values (v_cid, coalesce((select max(position) from assignment_rule where company_id = v_cid), 0) + 1, coalesce(v_field, '*'), btrim(coalesce(p ->> 'equals', '')), v_owners, coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else
      update assignment_rule set field = coalesce(v_field, field), equals = case when p ? 'equals' then btrim(coalesce(p ->> 'equals', '')) else equals end, owner_ids = coalesce(v_owners, owner_ids), active = coalesce((p ->> 'active')::boolean, active) where id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
    if exists (select 1 from assignment_rule where id = v_id and field <> '*' and equals = '') then perform err('INVALID_INPUT', 'equals'); end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function assignment_rule_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from assignment_rule where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function assignment_rule_move(p_id uuid, p_dir int) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); a assignment_rule; b assignment_rule;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into a from assignment_rule where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  select * into b from assignment_rule where company_id = v_cid and position = (select case when p_dir < 0 then max(position) else min(position) end from assignment_rule where company_id = v_cid and case when p_dir < 0 then position < a.position else position > a.position end);
  if not found then return; end if;
  update assignment_rule set position = -1 where id = a.id; update assignment_rule set position = a.position where id = b.id; update assignment_rule set position = b.position where id = a.id;
end $$;
revoke all on function assignment_rule_save(uuid, jsonb), assignment_rule_delete(uuid), assignment_rule_move(uuid, int) from public, anon;
grant execute on function assignment_rule_save(uuid, jsonb), assignment_rule_delete(uuid), assignment_rule_move(uuid, int) to authenticated;
