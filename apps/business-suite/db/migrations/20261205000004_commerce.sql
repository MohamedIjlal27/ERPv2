-- Commerce: catalogue with variants, categories, inventory with reservations, UAE shipping zones, promotions, a public storefront API,
-- checkout that ends on a hosted payment page (no card data here), orders and fulfilment, refunds, customers, reports, and an optional explicit link to CRM contacts.
-- Prices are stored in fils and EXCLUDE the 5% VAT. Payments are confirmed only by a server-side webhook function.
set check_function_bodies = off;

-- ---------------------------------------------------------------- tables
create table shop_setting (company_id uuid primary key references company(id) on delete cascade, slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  store_name text not null check (length(btrim(store_name)) > 0), enabled boolean not null default false, reservation_minutes int not null default 30 check (reservation_minutes between 5 and 1440));

create table shop_category (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, parent_id uuid references shop_category(id) on delete set null,
  name_en text not null check (length(btrim(name_en)) > 0), name_ar text not null default '', position int not null default 0, active boolean not null default true, created_at timestamptz not null default now());
create table shop_product (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, category_id uuid references shop_category(id) on delete set null,
  name_en text not null check (length(btrim(name_en)) > 0), name_ar text not null default '', description_en text not null default '', description_ar text not null default '', image_url text not null default '',
  tags text[] not null default '{}', tax_class text not null default 'standard' check (tax_class in ('standard', 'zero')), status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table shop_variant (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, product_id uuid not null references shop_product(id) on delete cascade,
  sku text not null check (length(btrim(sku)) > 0), options jsonb not null default '{}', price_fils bigint not null check (price_fils > 0), compare_at_fils bigint check (compare_at_fils is null or compare_at_fils > price_fils),
  cost_fils bigint check (cost_fils is null or cost_fils >= 0), active boolean not null default true, created_at timestamptz not null default now(), unique (company_id, sku));
create table inventory (variant_id uuid primary key references shop_variant(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  on_hand int not null default 0 check (on_hand >= 0), reserved int not null default 0 check (reserved >= 0), low_stock_at int not null default 3 check (low_stock_at >= 0), check (reserved <= on_hand));
create table inventory_move (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, variant_id uuid not null references shop_variant(id) on delete cascade,
  delta int not null check (delta <> 0), kind text not null check (kind in ('receive', 'sale', 'return', 'adjust')), ref text not null default '', note text not null default '', by_user uuid, at timestamptz not null default now());
create index on shop_category (company_id); create index on shop_product (company_id, status); create index on shop_product (category_id); create index on shop_variant (product_id); create index on inventory (company_id); create index on inventory_move (variant_id, at desc);

create table promotion (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, code text check (code is null or code ~ '^[A-Za-z0-9_-]{3,30}$'),
  kind text not null check (kind in ('percent', 'fixed', 'free_shipping')), value bigint not null default 0 check (value >= 0), min_subtotal_fils bigint not null default 0 check (min_subtotal_fils >= 0),
  starts_at timestamptz, ends_at timestamptz, usage_limit int check (usage_limit is null or usage_limit > 0), per_customer_limit int check (per_customer_limit is null or per_customer_limit > 0), used_count int not null default 0 check (used_count >= 0), active boolean not null default true,
  created_at timestamptz not null default now(), check (kind <> 'percent' or value between 1 and 10000), check (kind <> 'fixed' or value > 0), check (starts_at is null or ends_at is null or ends_at > starts_at));
create unique index on promotion (company_id, lower(code)) where code is not null;
create table shipping_zone (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name_en text not null, name_ar text not null default '',
  emirates text[] not null check (coalesce(array_length(emirates, 1), 0) >= 1 and emirates <@ array['abu_dhabi', 'dubai', 'sharjah', 'ajman', 'umm_al_quwain', 'ras_al_khaimah', 'fujairah']), rate_fils bigint not null check (rate_fils >= 0),
  free_over_fils bigint check (free_over_fils is null or free_over_fils > 0), eta_days_min int not null default 1 check (eta_days_min >= 0), eta_days_max int not null default 3, active boolean not null default true, check (eta_days_max >= eta_days_min));
create index on promotion (company_id); create index on shipping_zone (company_id);
-- who used which code on which order (rows go when an unpaid order is cancelled or expires)
create table promotion_redemption (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, promotion_id uuid not null references promotion(id) on delete cascade,
  order_id uuid not null, customer_id uuid not null, at timestamptz not null default now(), unique (promotion_id, order_id));
create index on promotion_redemption (promotion_id, customer_id);

create table shop_customer (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null, email text not null, phone text not null default '',
  marketing_consent boolean not null default false, crm_contact_id uuid references contact(id) on delete set null, anonymised_at timestamptz, created_at timestamptz not null default now());
create unique index on shop_customer (company_id, lower(email)) where anonymised_at is null;
create table shop_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table shop_order (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null, customer_id uuid not null references shop_customer(id) on delete restrict,
  status text not null default 'pending_payment' check (status in ('pending_payment', 'paid', 'packed', 'shipped', 'delivered', 'cancelled', 'refunded')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'failed', 'refund_due', 'refunded')),
  subtotal_fils bigint not null, discount_fils bigint not null default 0, shipping_fils bigint not null default 0, net_fils bigint not null, vat_fils bigint not null, total_fils bigint not null check (total_fils > 0),
  promo_id uuid references promotion(id) on delete set null, zone_id uuid references shipping_zone(id) on delete set null, ship_to jsonb not null default '{}', idempotency_key text not null,
  stock_state text not null default 'reserved' check (stock_state in ('reserved', 'sold', 'released')), refunded_fils bigint not null default 0 check (refunded_fils >= 0 and refunded_fils <= total_fils), note text not null default '', placed_at timestamptz not null default now(), paid_at timestamptz,
  version int not null default 1, updated_at timestamptz not null default now(), unique (company_id, number), unique (company_id, idempotency_key));
create table shop_order_line (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null references shop_order(id) on delete cascade,
  variant_id uuid references shop_variant(id) on delete set null, sku text not null, name_en text not null, name_ar text not null default '', qty int not null check (qty > 0), unit_price_fils bigint not null,
  line_net_fils bigint not null, taxable boolean not null default true, restocked int not null default 0 check (restocked >= 0 and restocked <= qty));
create table payment_attempt (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null references shop_order(id) on delete cascade,
  provider text not null, provider_ref text not null, status text not null default 'created' check (status in ('created', 'succeeded', 'failed', 'mismatch')), amount_fils bigint not null, created_at timestamptz not null default now(), unique (provider, provider_ref));
create table payment_event (provider text not null, event_id text not null, company_id uuid, order_id uuid, kind text not null, received_at timestamptz not null default now(), primary key (provider, event_id));
create table fulfilment (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null unique references shop_order(id) on delete cascade,
  carrier text not null default '', tracking text not null default '', shipped_at timestamptz, delivered_at timestamptz);
create table order_event (id bigint generated always as identity primary key, company_id uuid not null references company(id) on delete cascade, order_id uuid not null references shop_order(id) on delete cascade,
  at timestamptz not null default now(), actor_id uuid, kind text not null, note text not null default '');
create index on shop_customer (company_id); create index on shop_order (company_id, placed_at desc); create index on shop_order (customer_id); create index on shop_order_line (order_id); create index on payment_attempt (order_id);
create index on order_event (order_id);

insert into securable_field values ('shop_variant', 'cost_fils');

do $$ declare t text; begin
  foreach t in array array['shop_product', 'shop_order'] loop
    execute format('create trigger trg_%1$s_updated before update on %1$I for each row execute function set_updated_at()', t);
  end loop;
  foreach t in array array['shop_setting_x', 'shop_category', 'shop_product', 'shop_variant', 'promotion', 'shipping_zone', 'shop_customer', 'shop_order', 'fulfilment'] loop
    if t <> 'shop_setting_x' then execute format('create trigger aud_%1$s after insert or update or delete on %1$I for each row execute function audit_row(%1$L)', t); end if;
  end loop;
  foreach t in array array['shop_setting', 'shop_category', 'shop_product', 'shop_variant', 'inventory', 'inventory_move', 'promotion', 'shipping_zone', 'shop_customer', 'shop_counter', 'shop_order', 'shop_order_line',
    'payment_attempt', 'payment_event', 'fulfilment', 'order_event', 'promotion_redemption'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- back-office views (company + permission)
create view shop_category_v as select c.* from shop_category c where c.company_id = current_company() and has_perm('shop_catalog', 'read');
create view shop_product_v as select p.* from shop_product p where p.company_id = current_company() and has_perm('shop_catalog', 'read');
create view shop_variant_v as
select v.id, v.company_id, v.product_id, v.sku, v.options, v.price_fils, v.compare_at_fils, case when fls_can_read('shop_variant', 'cost_fils') then v.cost_fils end as cost_fils, v.active, v.created_at
from shop_variant v where v.company_id = current_company() and has_perm('shop_catalog', 'read');
create view inventory_v as select i.* from inventory i where i.company_id = current_company() and (has_perm('shop_catalog', 'read') or has_perm('shop_inventory', 'edit'));
create view inventory_move_v as select m.* from inventory_move m where m.company_id = current_company() and (has_perm('shop_catalog', 'read') or has_perm('shop_inventory', 'edit'));
create view promotion_v as select p.* from promotion p where p.company_id = current_company() and has_perm('shop_promo', 'edit');
create view promotion_redemption_v as select r.* from promotion_redemption r where r.company_id = current_company() and has_perm('shop_promo', 'edit');
create view shipping_zone_v as select z.* from shipping_zone z where z.company_id = current_company() and (has_perm('shop_settings', 'edit') or has_perm('shop_order', 'read'));
create view shop_setting_v as select s.* from shop_setting s where s.company_id = current_company() and (has_perm('shop_settings', 'edit') or has_perm('shop_order', 'read') or has_perm('shop_catalog', 'read'));
create view shop_customer_v as select c.* from shop_customer c where c.company_id = current_company() and has_perm('shop_customer', 'read');
create view shop_order_v as select o.* from shop_order o where o.company_id = current_company() and has_perm('shop_order', 'read');
create view shop_order_line_v as select l.* from shop_order_line l where l.company_id = current_company() and has_perm('shop_order', 'read');
create view fulfilment_v as select f.* from fulfilment f where f.company_id = current_company() and has_perm('shop_order', 'read');
create view order_event_v as select e.* from order_event e where e.company_id = current_company() and has_perm('shop_order', 'read');
create view payment_attempt_v as select a.id, a.company_id, a.order_id, a.provider, a.status, a.amount_fils, a.created_at from payment_attempt a where a.company_id = current_company() and has_perm('shop_order', 'read');

-- ---------------------------------------------------------------- catalogue writes
create or replace function shop_category_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_parent uuid := nullif(p ->> 'parent_id', '')::uuid; v_up uuid; v_n int := 0;
begin
  if v_cid is null or not has_perm('shop_catalog', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p ->> 'name_en', '')) = '' then perform err('INVALID_INPUT', 'name_en'); end if;
  if v_parent is not null then
    if not exists (select 1 from shop_category where id = v_parent and company_id = v_cid) then perform err('INVALID_INPUT', 'parent_id'); end if;
    if p_id is not null then v_up := v_parent; while v_up is not null and v_n < 50 loop if v_up = p_id then perform err('CATEGORY_CYCLE'); end if; select c.parent_id into v_up from shop_category c where c.id = v_up; v_n := v_n + 1; end loop; end if;
  end if;
  if p_id is null then insert into shop_category (company_id, name_en) values (v_cid, btrim(p ->> 'name_en')) returning shop_category.id into v_id;
  elsif not exists (select 1 from shop_category where shop_category.id = p_id and company_id = v_cid) then perform err('NOT_FOUND'); end if;
  update shop_category set name_en = btrim(p ->> 'name_en'), name_ar = coalesce(p ->> 'name_ar', name_ar), parent_id = v_parent, position = coalesce((p ->> 'position')::int, position), active = coalesce((p ->> 'active')::boolean, active) where shop_category.id = v_id;
  return v_id;
end $$;

-- product and its variants in one call: variants without an id are added, with an id updated, and ones left out are archived if they have sales or deleted if not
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
          cost_fils = case when v ? 'cost_fils' then nullif(v ->> 'cost_fils', '')::bigint else cost_fils end, active = coalesce((v ->> 'active')::boolean, active) where shop_variant.id = v_vid;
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

create or replace function stock_adjust(p_variant uuid, p_delta int, p_kind text, p_note text default '') returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_inv inventory;
begin
  if v_cid is null or not (has_perm('shop_inventory', 'edit') or has_perm('shop_catalog', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if p_kind not in ('receive', 'adjust') or p_delta = 0 then perform err('INVALID_INPUT', 'adjustment'); end if;
  if p_kind = 'adjust' and btrim(coalesce(p_note, '')) = '' then perform err('REASON_REQUIRED'); end if;
  if p_kind = 'receive' and p_delta < 0 then perform err('INVALID_INPUT', 'delta'); end if;
  select * into v_inv from inventory where variant_id = p_variant and company_id = v_cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if v_inv.on_hand + p_delta < v_inv.reserved then perform err('BELOW_RESERVED', v_inv.reserved::text); end if;
  update inventory set on_hand = on_hand + p_delta where variant_id = p_variant;
  insert into inventory_move (company_id, variant_id, delta, kind, note, by_user) values (v_cid, p_variant, p_delta, p_kind, coalesce(p_note, ''), current_profile_id());
  return v_inv.on_hand + p_delta;
end $$;

create or replace function promotion_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('shop_promo', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then
      insert into promotion (company_id, code, kind, value, min_subtotal_fils, starts_at, ends_at, usage_limit, per_customer_limit, active) values (v_cid, nullif(btrim(p ->> 'code'), ''), p ->> 'kind', coalesce((p ->> 'value')::bigint, 0), coalesce((p ->> 'min_subtotal_fils')::bigint, 0),
        nullif(p ->> 'starts_at', '')::timestamptz, nullif(p ->> 'ends_at', '')::timestamptz, nullif(p ->> 'usage_limit', '')::int, nullif(p ->> 'per_customer_limit', '')::int, coalesce((p ->> 'active')::boolean, true)) returning promotion.id into v_id;
    else
      update promotion set code = case when p ? 'code' then nullif(btrim(p ->> 'code'), '') else code end, kind = coalesce(p ->> 'kind', kind), value = coalesce((p ->> 'value')::bigint, value), min_subtotal_fils = coalesce((p ->> 'min_subtotal_fils')::bigint, min_subtotal_fils),
        starts_at = case when p ? 'starts_at' then nullif(p ->> 'starts_at', '')::timestamptz else starts_at end, ends_at = case when p ? 'ends_at' then nullif(p ->> 'ends_at', '')::timestamptz else ends_at end,
        usage_limit = case when p ? 'usage_limit' then nullif(p ->> 'usage_limit', '')::int else usage_limit end, per_customer_limit = case when p ? 'per_customer_limit' then nullif(p ->> 'per_customer_limit', '')::int else per_customer_limit end, active = coalesce((p ->> 'active')::boolean, active) where promotion.id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); when unique_violation then perform err('DUPLICATE_CODE'); end;
  return v_id;
end $$;

create or replace function shipping_zone_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('shop_settings', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then
      insert into shipping_zone (company_id, name_en, name_ar, emirates, rate_fils, free_over_fils, eta_days_min, eta_days_max, active) values (v_cid, coalesce(p ->> 'name_en', ''), coalesce(p ->> 'name_ar', ''), array(select jsonb_array_elements_text(p -> 'emirates')),
        (p ->> 'rate_fils')::bigint, nullif(p ->> 'free_over_fils', '')::bigint, coalesce((p ->> 'eta_days_min')::int, 1), coalesce((p ->> 'eta_days_max')::int, 3), coalesce((p ->> 'active')::boolean, true)) returning shipping_zone.id into v_id;
    else
      update shipping_zone set name_en = coalesce(p ->> 'name_en', name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), emirates = case when p ? 'emirates' then array(select jsonb_array_elements_text(p -> 'emirates')) else emirates end,
        rate_fils = coalesce((p ->> 'rate_fils')::bigint, rate_fils), free_over_fils = case when p ? 'free_over_fils' then nullif(p ->> 'free_over_fils', '')::bigint else free_over_fils end,
        eta_days_min = coalesce((p ->> 'eta_days_min')::int, eta_days_min), eta_days_max = coalesce((p ->> 'eta_days_max')::int, eta_days_max), active = coalesce((p ->> 'active')::boolean, active) where shipping_zone.id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

create or replace function shop_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('shop_settings', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin
    update shop_setting set store_name = coalesce(nullif(btrim(p ->> 'store_name'), ''), store_name), slug = coalesce(p ->> 'slug', slug), enabled = coalesce((p ->> 'enabled')::boolean, enabled),
      reservation_minutes = coalesce((p ->> 'reservation_minutes')::int, reservation_minutes) where company_id = current_company();
  exception when check_violation then perform err('INVALID_INPUT', 'values'); when unique_violation then perform err('DUPLICATE_SLUG'); end;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'update', 'shop_setting', current_company(), 'shop settings changed');
end $$;

-- ---------------------------------------------------------------- pricing (internal) and the public storefront API
-- one place computes totals: the quote the shopper sees and the order that is created use this same function
create or replace function shop_price(p_company uuid, p_lines jsonb, p_code text, p_emirate text, p_lock boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_item record; v_out jsonb := '[]'; v_sub bigint := 0; v_tax_sub bigint := 0; v_disc bigint := 0; v_disc_tax bigint; v_ship bigint := 0; v_free boolean := false; v_promo promotion; v_zone shipping_zone;
  v_net bigint; v_vat bigint; v_taxable_net bigint; v_avail int; v_line bigint; v_count int := 0;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 50 then perform err('INVALID_INPUT', 'lines'); end if;
  for v_item in select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'qty')::int) as qty from jsonb_array_elements(p_lines) e group by 1 order by 1 loop
    v_count := v_count + 1;
    if v_item.qty < 1 or v_item.qty > 99 then perform err('QTY_INVALID'); end if;
    declare v_v record;
    begin
      select v.id, v.sku, v.price_fils, p.name_en, p.name_ar, p.tax_class, i.on_hand - i.reserved as available into v_v
        from shop_variant v join shop_product p on p.id = v.product_id join inventory i on i.variant_id = v.id
        where v.id = v_item.variant_id and v.company_id = p_company and v.active and p.status = 'active' for update of i;
      if not found then perform err('UNKNOWN_VARIANT'); end if;
      if v_item.qty > v_v.available then perform err('OUT_OF_STOCK', v_v.sku); end if;
      v_v.price_fils := customer_unit_price(p_company, v_v.id, v_v.price_fils); v_line := v_item.qty * v_v.price_fils; v_sub := v_sub + v_line; if v_v.tax_class = 'standard' then v_tax_sub := v_tax_sub + v_line; end if;
      v_out := v_out || jsonb_build_object('variant_id', v_v.id, 'sku', v_v.sku, 'name_en', v_v.name_en, 'name_ar', v_v.name_ar, 'qty', v_item.qty, 'unit_price_fils', v_v.price_fils, 'line_net_fils', v_line, 'taxable', v_v.tax_class = 'standard');
    end;
  end loop;
  if btrim(coalesce(p_code, '')) <> '' then
    select * into v_promo from promotion where company_id = p_company and lower(code) = lower(btrim(p_code)) and active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()) and (usage_limit is null or used_count < usage_limit);
    if not found then perform err('PROMO_INVALID'); end if;
    if v_sub < v_promo.min_subtotal_fils then perform err('PROMO_MIN', v_promo.min_subtotal_fils::text); end if;
    if v_promo.kind = 'percent' then v_disc := half_even(v_sub::numeric * v_promo.value / 10000); elsif v_promo.kind = 'fixed' then v_disc := least(v_promo.value, v_sub); else v_free := true; end if;
  end if;
  select * into v_zone from shipping_zone where company_id = p_company and active and p_emirate = any(emirates) order by rate_fils limit 1;
  if not found then perform err('NO_SHIPPING', p_emirate); end if;
  v_ship := case when v_free or (v_zone.free_over_fils is not null and v_sub - v_disc >= v_zone.free_over_fils) then 0 else v_zone.rate_fils end;
  v_disc_tax := case when v_sub = 0 then 0 else half_even(v_disc::numeric * v_tax_sub / v_sub) end;
  v_taxable_net := v_tax_sub - v_disc_tax + v_ship; v_vat := half_even(v_taxable_net::numeric * 5 / 100); v_net := v_sub - v_disc + v_ship;
  return jsonb_build_object('lines', v_out, 'subtotal_fils', v_sub, 'discount_fils', v_disc, 'shipping_fils', v_ship, 'net_fils', v_net, 'vat_fils', v_vat, 'total_fils', v_net + v_vat, 'zone_id', v_zone.id, 'promo_id', v_promo.id,
    'free_shipping', v_free or v_ship = 0, 'eta_min', v_zone.eta_days_min, 'eta_max', v_zone.eta_days_max);
end $$;

create or replace function shop_company(p_shop text) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_c uuid;
begin
  select company_id into v_c from shop_setting where slug = lower(coalesce(p_shop, '')) and enabled;
  if v_c is null then perform err('SHOP_CLOSED'); end if;
  return v_c;
end $$;

create or replace function shop_catalog(p_shop text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop); v_name text;
begin
  select store_name into v_name from shop_setting where company_id = v_c;
  return jsonb_build_object('store_name', v_name,
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent_id', c.parent_id, 'name_en', c.name_en, 'name_ar', c.name_ar, 'position', c.position) order by c.position, c.name_en) from shop_category c where c.company_id = v_c and c.active), '[]'),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'category_id', p.category_id, 'name_en', p.name_en, 'name_ar', p.name_ar, 'description_en', p.description_en, 'description_ar', p.description_ar, 'image_url', p.image_url, 'tags', p.tags,
      'variants', (select jsonb_agg(jsonb_build_object('id', v.id, 'sku', v.sku, 'options', v.options, 'price_fils', customer_unit_price(v_c, v.id, v.price_fils), 'compare_at_fils', case when customer_unit_price(v_c, v.id, v.price_fils) < v.price_fils then v.price_fils else v.compare_at_fils end, 'available', greatest(i.on_hand - i.reserved, 0)) order by v.sku)
        from shop_variant v join inventory i on i.variant_id = v.id where v.product_id = p.id and v.active)) order by p.name_en) from shop_product p where p.company_id = v_c and p.status = 'active'
        and exists (select 1 from shop_variant v where v.product_id = p.id and v.active)), '[]'),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'name_en', z.name_en, 'name_ar', z.name_ar, 'emirates', z.emirates, 'rate_fils', z.rate_fils, 'free_over_fils', z.free_over_fils, 'eta_min', z.eta_days_min, 'eta_max', z.eta_days_max)) from shipping_zone z where z.company_id = v_c and z.active), '[]'));
end $$;

create or replace function shop_quote(p_shop text, p_lines jsonb, p_code text default '', p_emirate text default 'dubai') returns jsonb language plpgsql security definer set search_path = public as $$
begin return shop_price(shop_company(p_shop), p_lines, p_code, p_emirate); end $$;

-- creates the order, reserves the stock and opens a payment attempt. No card data touches this code: the app sends the shopper to the payment provider's own page.
create or replace function checkout_create(p_shop text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop); v_key text := btrim(coalesce(p ->> 'idempotency_key', '')); v_cust jsonb := coalesce(p -> 'customer', '{}'); v_ship jsonb := coalesce(p -> 'ship_to', '{}'); v_email text := lower(btrim(coalesce(v_cust ->> 'email', '')));
  v_price jsonb; v_cid uuid; v_oid uuid; v_num text; v_n int; v_l jsonb; v_ex shop_order; v_ref text; v_year int := extract(year from now())::int; v_min int;
begin
  if length(v_key) < 8 then perform err('INVALID_INPUT', 'idempotency_key'); end if;
  select * into v_ex from shop_order where company_id = v_c and idempotency_key = v_key;
  if found then return jsonb_build_object('order_id', v_ex.id, 'number', v_ex.number, 'total_fils', v_ex.total_fils, 'payment_ref', (select provider_ref from payment_attempt where order_id = v_ex.id order by created_at desc limit 1), 'repeat', true); end if;
  if btrim(coalesce(v_cust ->> 'name', '')) = '' then perform err('INVALID_INPUT', 'customer.name'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform err('INVALID_INPUT', 'customer.email'); end if;
  if coalesce(v_cust ->> 'phone', '') <> '' and (v_cust ->> 'phone') !~ '^\+?[0-9 ()-]{7,20}$' then perform err('INVALID_INPUT', 'customer.phone'); end if;
  if btrim(coalesce(v_ship ->> 'line1', '')) = '' then perform err('INVALID_INPUT', 'ship_to.line1'); end if;
  v_price := shop_price(v_c, p -> 'lines', p ->> 'code', v_ship ->> 'emirate', true);
  v_cid := customer_account_id(v_c);   -- a signed-in customer orders on their own account
  if v_cid is not null then update shop_customer set phone = case when coalesce(v_cust ->> 'phone', '') <> '' then v_cust ->> 'phone' else phone end where id = v_cid;
  else
  insert into shop_customer (company_id, name, email, phone, marketing_consent) values (v_c, btrim(v_cust ->> 'name'), v_email, coalesce(v_cust ->> 'phone', ''), coalesce((v_cust ->> 'marketing_consent')::boolean, false))
    on conflict (company_id, lower(email)) where anonymised_at is null do update set name = excluded.name, phone = case when excluded.phone <> '' then excluded.phone else shop_customer.phone end,
      marketing_consent = shop_customer.marketing_consent or excluded.marketing_consent returning shop_customer.id into v_cid;
  end if;
  if nullif(v_price ->> 'promo_id', '') is not null and exists (select 1 from promotion pr where pr.id = (v_price ->> 'promo_id')::uuid and pr.per_customer_limit is not null
      and (select count(*) from promotion_redemption x where x.promotion_id = pr.id and x.customer_id = v_cid) >= pr.per_customer_limit) then perform err('PROMO_USED'); end if;
  insert into shop_counter (company_id, year, n) values (v_c, v_year, 1) on conflict (company_id, year) do update set n = shop_counter.n + 1 returning n into v_n;
  v_num := format('SO-%s-%s', v_year, lpad(v_n::text, 6, '0'));
  begin
    insert into shop_order (company_id, number, customer_id, subtotal_fils, discount_fils, shipping_fils, net_fils, vat_fils, total_fils, promo_id, zone_id, ship_to, idempotency_key)
      values (v_c, v_num, v_cid, (v_price ->> 'subtotal_fils')::bigint, (v_price ->> 'discount_fils')::bigint, (v_price ->> 'shipping_fils')::bigint, (v_price ->> 'net_fils')::bigint, (v_price ->> 'vat_fils')::bigint, (v_price ->> 'total_fils')::bigint,
        nullif(v_price ->> 'promo_id', '')::uuid, nullif(v_price ->> 'zone_id', '')::uuid, jsonb_build_object('emirate', v_ship ->> 'emirate', 'area', coalesce(v_ship ->> 'area', ''), 'line1', btrim(v_ship ->> 'line1'), 'phone', coalesce(v_ship ->> 'phone', v_cust ->> 'phone', '')), v_key)
      returning shop_order.id into v_oid;
  exception when unique_violation then
    select * into v_ex from shop_order where company_id = v_c and idempotency_key = v_key;
    return jsonb_build_object('order_id', v_ex.id, 'number', v_ex.number, 'total_fils', v_ex.total_fils, 'payment_ref', (select provider_ref from payment_attempt where order_id = v_ex.id order by created_at desc limit 1), 'repeat', true);
  end;
  for v_l in select * from jsonb_array_elements(v_price -> 'lines') loop
    insert into shop_order_line (company_id, order_id, variant_id, sku, name_en, name_ar, qty, unit_price_fils, line_net_fils, taxable)
      values (v_c, v_oid, (v_l ->> 'variant_id')::uuid, v_l ->> 'sku', v_l ->> 'name_en', v_l ->> 'name_ar', (v_l ->> 'qty')::int, (v_l ->> 'unit_price_fils')::bigint, (v_l ->> 'line_net_fils')::bigint, (v_l ->> 'taxable')::boolean);
    update inventory set reserved = reserved + (v_l ->> 'qty')::int where variant_id = (v_l ->> 'variant_id')::uuid;
  end loop;
  if v_price ->> 'promo_id' is not null then
    update promotion set used_count = used_count + 1 where id = (v_price ->> 'promo_id')::uuid;
    insert into promotion_redemption (company_id, promotion_id, order_id, customer_id) values (v_c, (v_price ->> 'promo_id')::uuid, v_oid, v_cid);
  end if;
  v_ref := 'pay_' || replace(gen_random_uuid()::text, '-', '');
  insert into payment_attempt (company_id, order_id, provider, provider_ref, amount_fils) values (v_c, v_oid, 'fake', v_ref, (v_price ->> 'total_fils')::bigint);
  insert into order_event (company_id, order_id, kind, note) values (v_c, v_oid, 'placed', 'order placed, waiting for payment');
  return jsonb_build_object('order_id', v_oid, 'number', v_num, 'total_fils', (v_price ->> 'total_fils')::bigint, 'payment_ref', v_ref, 'repeat', false);
end $$;

-- the shopper looks up their order with the number and the email used (no sign-in needed)
create or replace function order_lookup(p_shop text, p_number text, p_email text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := shop_company(p_shop); v_o shop_order;
begin
  select o.* into v_o from shop_order o join shop_customer c on c.id = o.customer_id where o.company_id = v_c and o.number = p_number and lower(c.email) = lower(btrim(coalesce(p_email, '')));
  if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('number', v_o.number, 'status', v_o.status, 'payment_status', v_o.payment_status, 'subtotal_fils', v_o.subtotal_fils, 'discount_fils', v_o.discount_fils, 'shipping_fils', v_o.shipping_fils, 'vat_fils', v_o.vat_fils, 'total_fils', v_o.total_fils,
    'lines', (select jsonb_agg(jsonb_build_object('name_en', l.name_en, 'name_ar', l.name_ar, 'qty', l.qty, 'line_net_fils', l.line_net_fils)) from shop_order_line l where l.order_id = v_o.id),
    'tracking', (select jsonb_build_object('carrier', f.carrier, 'tracking', f.tracking) from fulfilment f where f.order_id = v_o.id));
end $$;

-- ---------------------------------------------------------------- payment confirmation (server only: the provider's webhook, verified by the server function that calls this)
create or replace function payment_confirm(p_provider text, p_event_id text, p_provider_ref text, p_result text, p_amount_fils bigint) returns text language plpgsql security definer set search_path = public as $$
declare v_a payment_attempt; v_o shop_order; v_l record; n int;
begin
  if p_result not in ('succeeded', 'failed') then perform err('INVALID_INPUT', 'result'); end if;
  insert into payment_event (provider, event_id, kind) values (p_provider, p_event_id, p_result) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return 'duplicate'; end if;
  select * into v_a from payment_attempt where provider = p_provider and provider_ref = p_provider_ref for update;
  if not found then return 'unknown_payment'; end if;
  select * into v_o from shop_order where id = v_a.order_id for update;
  update payment_event set company_id = v_o.company_id, order_id = v_o.id where provider = p_provider and event_id = p_event_id;
  if p_result = 'failed' then
    update payment_attempt set status = 'failed' where id = v_a.id;
    if v_o.payment_status = 'unpaid' then update shop_order set payment_status = 'failed' where id = v_o.id; end if;
    insert into order_event (company_id, order_id, kind, note) values (v_o.company_id, v_o.id, 'payment_failed', 'the payment page reported a failure');
    return 'failed';
  end if;
  if p_amount_fils <> v_a.amount_fils then
    update payment_attempt set status = 'mismatch' where id = v_a.id;
    insert into order_event (company_id, order_id, kind, note) values (v_o.company_id, v_o.id, 'payment_mismatch', format('provider reported %s, expected %s', p_amount_fils, v_a.amount_fils));
    return 'amount_mismatch';
  end if;
  update payment_attempt set status = 'succeeded' where id = v_a.id;
  if v_o.status = 'pending_payment' then
    update shop_order set status = 'paid', payment_status = 'paid', paid_at = now(), stock_state = 'sold', version = version + 1 where id = v_o.id;
    for v_l in select variant_id, qty from shop_order_line where order_id = v_o.id and variant_id is not null loop
      update inventory set on_hand = on_hand - v_l.qty, reserved = reserved - v_l.qty where variant_id = v_l.variant_id;
      insert into inventory_move (company_id, variant_id, delta, kind, ref) values (v_o.company_id, v_l.variant_id, -v_l.qty, 'sale', v_o.number);
    end loop;
    insert into order_event (company_id, order_id, kind, note) values (v_o.company_id, v_o.id, 'paid', 'payment confirmed');
    return 'paid';
  end if;
  if v_o.status = 'cancelled' and v_o.payment_status <> 'refunded' then   -- paid after the reservation lapsed: stock is not taken, money must go back
    update shop_order set payment_status = 'refund_due', version = version + 1 where id = v_o.id;
    insert into order_event (company_id, order_id, kind, note) values (v_o.company_id, v_o.id, 'late_payment', 'paid after the order was cancelled: refund due');
    return 'refund_due';
  end if;
  return 'already_paid';
end $$;

-- returns reserved stock for an order that will not be paid (cancelled or expired)
create or replace function shop_release_stock(p_order uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_l record; v_o shop_order;
begin
  select * into v_o from shop_order where id = p_order for update;
  if v_o.stock_state <> 'reserved' then return; end if;
  for v_l in select variant_id, qty from shop_order_line where order_id = p_order and variant_id is not null loop update inventory set reserved = greatest(reserved - v_l.qty, 0) where variant_id = v_l.variant_id; end loop;
  if v_o.promo_id is not null then update promotion set used_count = greatest(used_count - 1, 0) where id = v_o.promo_id; delete from promotion_redemption where order_id = p_order; end if;
  update shop_order set stock_state = 'released' where id = p_order;
end $$;

create or replace function release_stale_reservations() returns int language plpgsql security definer set search_path = public as $$
declare v_o record; n int := 0;
begin
  for v_o in select o.id, o.company_id from shop_order o join shop_setting s on s.company_id = o.company_id where o.status = 'pending_payment' and o.placed_at < now() - make_interval(mins => s.reservation_minutes) loop
    perform shop_release_stock(v_o.id);
    update shop_order set status = 'cancelled', payment_status = case when payment_status = 'failed' then 'failed' else 'unpaid' end, version = version + 1 where id = v_o.id;
    insert into order_event (company_id, order_id, kind, note) values (v_o.company_id, v_o.id, 'expired', 'payment not completed in time: stock released');
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- order handling by staff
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
      update shop_order set payment_status = 'refund_due' where id = p_id;
    end if;
  end if;
  if p_to = 'shipped' then insert into fulfilment (company_id, order_id, carrier, tracking, shipped_at) values (v_cid, p_id, coalesce(p ->> 'carrier', ''), btrim(p ->> 'tracking'), now()) on conflict (order_id) do update set carrier = excluded.carrier, tracking = excluded.tracking, shipped_at = now(); end if;
  if p_to = 'delivered' then update fulfilment set delivered_at = now() where order_id = p_id; end if;
  update shop_order set status = p_to, note = case when p ? 'note' then p ->> 'note' else note end, version = version + 1 where id = p_id;
  insert into order_event (company_id, order_id, actor_id, kind, note) values (v_cid, p_id, current_profile_id(), p_to, coalesce(p ->> 'note', ''));
end $$;

-- records that the money went back (the provider refund itself is made through the payment adapter); optionally puts items back on the shelf
create or replace function order_refund(p_id uuid, p_restock boolean, p_note text default '') returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_o shop_order; v_l record;
begin
  if v_cid is null or not has_perm('shop_order', 'refund') then raise exception 'FORBIDDEN'; end if;
  select * into v_o from shop_order where id = p_id and company_id = v_cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if v_o.payment_status not in ('paid', 'refund_due') then perform err('INVALID_STATE', v_o.payment_status); end if;
  if btrim(coalesce(p_note, '')) = '' then perform err('REASON_REQUIRED'); end if;
  if p_restock and v_o.status in ('paid', 'packed', 'shipped', 'delivered') and v_o.stock_state = 'sold' then
    for v_l in select variant_id, qty from shop_order_line where order_id = p_id and variant_id is not null loop
      update inventory set on_hand = on_hand + v_l.qty where variant_id = v_l.variant_id;
      insert into inventory_move (company_id, variant_id, delta, kind, ref, note) values (v_cid, v_l.variant_id, v_l.qty, 'return', v_o.number, 'refund with restock');
    end loop;
  end if;
  update shop_order set payment_status = 'refunded', refunded_fils = total_fils, status = case when status = 'cancelled' then 'cancelled' else 'refunded' end, version = version + 1 where id = p_id;
  insert into order_event (company_id, order_id, actor_id, kind, note) values (v_cid, p_id, current_profile_id(), 'refunded', p_note);
end $$;

-- a refund of part of an order: an amount (incl. VAT) and, optionally, items to put back on the shelf. The order stays as it is until the whole total has been refunded.
create or replace function order_refund_partial(p_id uuid, p_amount_fils bigint, p_restock jsonb, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_o shop_order; v_r jsonb; v_l shop_order_line; v_q int;
begin
  if v_cid is null or not has_perm('shop_order', 'refund') then raise exception 'FORBIDDEN'; end if;
  select * into v_o from shop_order where id = p_id and company_id = v_cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if v_o.payment_status <> 'paid' then perform err('INVALID_STATE', v_o.payment_status); end if;
  if btrim(coalesce(p_note, '')) = '' then perform err('REASON_REQUIRED'); end if;
  if p_amount_fils is null or p_amount_fils < 1 or p_amount_fils > v_o.total_fils - v_o.refunded_fils then perform err('INVALID_AMOUNT', (v_o.total_fils - v_o.refunded_fils)::text); end if;
  for v_r in select * from jsonb_array_elements(coalesce(p_restock, '[]')) loop
    select * into v_l from shop_order_line where id = (v_r ->> 'line_id')::uuid and order_id = p_id for update;
    v_q := (v_r ->> 'qty')::int;
    if not found or v_q is null or v_q < 1 or v_q > v_l.qty - v_l.restocked then perform err('INVALID_INPUT', 'restock'); end if;
    if v_o.stock_state <> 'sold' or v_o.status not in ('paid', 'packed', 'shipped', 'delivered') then perform err('INVALID_STATE', 'stock'); end if;
    if v_l.variant_id is not null then
      update inventory set on_hand = on_hand + v_q where variant_id = v_l.variant_id;
      insert into inventory_move (company_id, variant_id, delta, kind, ref, note) values (v_cid, v_l.variant_id, v_q, 'return', v_o.number, 'partial refund with restock');
    end if;
    update shop_order_line set restocked = restocked + v_q where id = v_l.id;
  end loop;
  update shop_order set refunded_fils = refunded_fils + p_amount_fils,
    payment_status = case when refunded_fils + p_amount_fils = total_fils then 'refunded' else payment_status end,
    status = case when refunded_fils + p_amount_fils = total_fils and status <> 'cancelled' then 'refunded' else status end, version = version + 1 where id = p_id;
  insert into order_event (company_id, order_id, actor_id, kind, note) values (v_cid, p_id, current_profile_id(), 'partial_refund', format('%s fils: %s', p_amount_fils, p_note));
end $$;

-- ---------------------------------------------------------------- customers, privacy, the optional CRM link, reports
create or replace function shop_customer_export(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_out jsonb;
begin
  if current_company() is null or not has_perm('shop_customer', 'read') then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_customer where id = p_id and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  select jsonb_build_object('customer', (select to_jsonb(c) - 'company_id' from shop_customer c where c.id = p_id),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('number', o.number, 'status', o.status, 'total_fils', o.total_fils, 'placed_at', o.placed_at, 'ship_to', o.ship_to)) from shop_order o where o.customer_id = p_id), '[]')) into v_out;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'export', 'shop_customer', p_id, 'subject access export');
  return v_out;
end $$;

-- orders and totals stay (the shop may have to keep them); the person's details go
create or replace function shop_customer_anonymise(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_pii text[] := array['name', 'email', 'phone', 'ship_to', 'crm_contact_id'];
begin
  if v_cid is null or not (is_admin() or has_perm('shop_customer', 'delete')) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_customer where id = p_id and company_id = v_cid) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from shop_order where customer_id = p_id and status in ('pending_payment', 'paid', 'packed', 'shipped')) then perform err('OPEN_ORDERS'); end if;
  update shop_customer set name = 'Deleted customer', email = 'deleted-' || substr(id::text, 1, 8) || '@invalid.example', phone = '', marketing_consent = false, crm_contact_id = null, anonymised_at = now() where id = p_id;
  update shop_order set ship_to = '{}', note = '' where customer_id = p_id;
  update audit_log set before = before - v_pii, after = after - v_pii where company_id = v_cid and ((object = 'shop_customer' and record_id = p_id) or (object = 'shop_order' and record_id in (select id from shop_order where customer_id = p_id)));
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (v_cid, current_profile_id(), 'privacy', 'shop_customer', p_id, 'erasure completed');
end $$;

-- the link is off unless the company switched it on; it is explicit (a person picks the contact) and never automatic
create or replace function shop_link_contact(p_customer uuid, p_contact uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company();
begin
  if v_cid is null or not (has_perm('shop_customer', 'edit') and has_perm('contact', 'read')) then raise exception 'FORBIDDEN'; end if;
  if coalesce((select (settings ->> 'commerce_crm_link')::boolean from company where id = v_cid), false) is not true then perform err('LINK_DISABLED'); end if;
  if not exists (select 1 from shop_customer where id = p_customer and company_id = v_cid and anonymised_at is null) then perform err('NOT_FOUND'); end if;
  if p_contact is not null and not exists (select 1 from contact c where c.id = p_contact and c.company_id = v_cid and can_see('contact', c.owner_id)) then perform err('NOT_FOUND', 'contact'); end if;
  update shop_customer set crm_contact_id = p_contact where id = p_customer;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (v_cid, current_profile_id(), 'update', 'shop_customer', p_customer, case when p_contact is null then 'CRM link removed' else 'linked to a CRM contact' end);
end $$;

create or replace function crm_contact_orders(p_contact uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cid uuid := current_company();
begin
  if v_cid is null or not (has_perm('shop_order', 'read') and has_perm('contact', 'read')) then raise exception 'FORBIDDEN'; end if;
  if coalesce((select (settings ->> 'commerce_crm_link')::boolean from company where id = v_cid), false) is not true then return '[]'; end if;
  if not exists (select 1 from contact c where c.id = p_contact and c.company_id = v_cid and can_see('contact', c.owner_id)) then perform err('NOT_FOUND'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'number', o.number, 'status', o.status, 'total_fils', o.total_fils, 'placed_at', o.placed_at) order by o.placed_at desc)
    from shop_order o join shop_customer c on c.id = o.customer_id where c.crm_contact_id = p_contact and o.company_id = v_cid), '[]');
end $$;

create or replace function shop_report(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_to timestamptz := (p_to + 1)::timestamptz;
begin
  if v_cid is null or not has_perm('shop_report', 'read') then raise exception 'FORBIDDEN'; end if;
  if p_to < p_from or p_to - p_from > 400 then perform err('INVALID_INPUT', 'dates'); end if;
  return jsonb_build_object(
    'orders', (select count(*) from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to),
    'revenue_net_fils', coalesce((select sum(net_fils - half_even(refunded_fils::numeric * net_fils / total_fils)) from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to and payment_status = 'paid'), 0),
    'vat_fils', coalesce((select sum(vat_fils - half_even(refunded_fils::numeric * vat_fils / total_fils)) from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to and payment_status = 'paid'), 0),
    'refunded_fils', coalesce((select sum(refunded_fils) from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to), 0),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'orders', n, 'net_fils', s) order by d) from (select (paid_at at time zone 'Asia/Dubai')::date d, count(*) n, sum(net_fils) s from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to and payment_status = 'paid' group by 1) x), '[]'),
    'by_product', coalesce((select jsonb_agg(jsonb_build_object('sku', sku, 'name_en', name_en, 'qty', q, 'net_fils', s) order by s desc) from (select l.sku, min(l.name_en) name_en, sum(l.qty) q, sum(l.line_net_fils) s from shop_order_line l join shop_order o on o.id = l.order_id where o.company_id = v_cid and o.paid_at >= p_from and o.paid_at < v_to and o.payment_status = 'paid' group by l.sku) x), '[]'),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', cat, 'qty', q, 'net_fils', s) order by s desc) from (select coalesce(c.name_en, 'Uncategorised') cat, sum(l.qty) q, sum(l.line_net_fils) s from shop_order_line l join shop_order o on o.id = l.order_id left join shop_variant v on v.id = l.variant_id left join shop_product p on p.id = v.product_id left join shop_category c on c.id = p.category_id where o.company_id = v_cid and o.paid_at >= p_from and o.paid_at < v_to and o.payment_status = 'paid' group by 1) x), '[]'),
    'by_emirate', coalesce((select jsonb_agg(jsonb_build_object('emirate', e, 'orders', n, 'net_fils', s) order by s desc) from (select ship_to ->> 'emirate' e, count(*) n, sum(net_fils) s from shop_order where company_id = v_cid and paid_at >= p_from and paid_at < v_to and payment_status = 'paid' group by 1) x), '[]'),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('sku', v.sku, 'available', i.on_hand - i.reserved) order by i.on_hand - i.reserved) from inventory i join shop_variant v on v.id = i.variant_id where i.company_id = v_cid and v.active and i.on_hand - i.reserved <= i.low_stock_at), '[]'),
    'stock_value_cost_fils', case when fls_can_read('shop_variant', 'cost_fils') then (select coalesce(sum(i.on_hand::bigint * coalesce(v.cost_fils, 0)), 0) from inventory i join shop_variant v on v.id = i.variant_id where i.company_id = v_cid) end);
end $$;

-- ---------------------------------------------------------------- defaults for every company
create or replace function bootstrap_shop(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select name into v_name from company where id = p_company;
  insert into shop_setting (company_id, slug, store_name) values (p_company, 'shop-' || substr(replace(p_company::text, '-', ''), 1, 8), coalesce(v_name, 'Shop')) on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Shop manager', '{"shop_catalog":{"read":true,"create":true,"edit":true,"delete":true},"shop_inventory":{"edit":true},"shop_order":{"read":true,"edit":true,"refund":true},"shop_customer":{"read":true,"edit":true,"delete":true},"shop_promo":{"edit":true},"shop_report":{"read":true},"shop_settings":{"edit":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Shop staff', '{"shop_catalog":{"read":true},"shop_inventory":{"edit":true},"shop_order":{"read":true,"edit":true},"shop_customer":{"read":true}}') on conflict do nothing;
  insert into field_permission (set_id, company_id, object, field, can_read, can_edit) select id, p_company, 'shop_variant', 'cost_fils', true, true from permission_set where company_id = p_company and name = 'Shop manager' on conflict do nothing;
  if not exists (select 1 from shipping_zone where company_id = p_company) then
    insert into shipping_zone (company_id, name_en, name_ar, emirates, rate_fils, free_over_fils, eta_days_min, eta_days_max) values
      (p_company, 'Dubai and Sharjah', 'دبي والشارقة', array['dubai', 'sharjah'], 1500, 20000, 1, 2), (p_company, 'Abu Dhabi and Ajman', 'أبوظبي وعجمان', array['abu_dhabi', 'ajman'], 2000, 25000, 1, 3),
      (p_company, 'Northern emirates', 'الإمارات الشمالية', array['umm_al_quwain', 'ras_al_khaimah', 'fujairah'], 3000, 30000, 2, 4);
  end if;
  if not exists (select 1 from shop_category where company_id = p_company) then insert into shop_category (company_id, name_en, name_ar) values (p_company, 'General', 'عام'); end if;
end $$;
create or replace function company_shop_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_shop(new.id); return new; end $$;
create trigger trg_company_shop after insert on company for each row execute function company_shop_bootstrap();
select bootstrap_shop(id) from company;

-- ---------------------------------------------------------------- grants
grant select on promotion_redemption_v to authenticated;
grant select on shop_category_v, shop_product_v, shop_variant_v, inventory_v, inventory_move_v, promotion_v, shipping_zone_v, shop_setting_v, shop_customer_v, shop_order_v, shop_order_line_v, fulfilment_v, order_event_v, payment_attempt_v to authenticated;
revoke all on function bootstrap_shop(uuid), company_shop_bootstrap(), shop_price(uuid, jsonb, text, text, boolean), shop_company(text), shop_release_stock(uuid), payment_confirm(text, text, text, text, bigint), release_stale_reservations() from public, anon, authenticated;
revoke all on function shop_category_save(uuid, jsonb), shop_product_save(uuid, jsonb, int), stock_adjust(uuid, int, text, text), promotion_save(uuid, jsonb), shipping_zone_save(uuid, jsonb), shop_settings_save(jsonb), order_set_status(uuid, text, int, jsonb),
  order_refund(uuid, boolean, text), order_refund_partial(uuid, bigint, jsonb, text), shop_customer_export(uuid), shop_customer_anonymise(uuid), shop_link_contact(uuid, uuid), crm_contact_orders(uuid), shop_report(date, date) from public, anon;
grant execute on function shop_category_save(uuid, jsonb), shop_product_save(uuid, jsonb, int), stock_adjust(uuid, int, text, text), promotion_save(uuid, jsonb), shipping_zone_save(uuid, jsonb), shop_settings_save(jsonb), order_set_status(uuid, text, int, jsonb),
  order_refund(uuid, boolean, text), order_refund_partial(uuid, bigint, jsonb, text), shop_customer_export(uuid), shop_customer_anonymise(uuid), shop_link_contact(uuid, uuid), crm_contact_orders(uuid), shop_report(date, date) to authenticated;
-- the public storefront API: callable without signing in
revoke all on function shop_catalog(text), shop_quote(text, jsonb, text, text), checkout_create(text, jsonb), order_lookup(text, text, text) from public;
grant execute on function shop_catalog(text), shop_quote(text, jsonb, text, text), checkout_create(text, jsonb), order_lookup(text, text, text) to anon, authenticated;
grant execute on function payment_confirm(text, text, text, text, bigint), release_stale_reservations() to service_role;
