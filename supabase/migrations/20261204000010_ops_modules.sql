-- Migration 0010: menu editor, time windows, venue look, tip pooling, device registry,
-- receipt deliveries, business credit notes, pickup counters.
-- Rules mirror packages/core (menu.ts, tips.ts, receipt.ts, einvoice.ts); the server never trusts the form.

-- ================================================================ time windows
-- A window is {"days":[0..6],"from":"HH:MM","to":"HH:MM"} in venue time (0 = Sunday).
-- from > to runs past midnight; the early-morning part belongs to the day the window started.
create or replace function window_open(w jsonb, at timestamptz, tz text) returns boolean
language plpgsql stable as $$
declare
  d int := extract(dow from at at time zone tz)::int;
  hm text := to_char(at at time zone tz, 'HH24:MI');
  days int[]; f text := w->>'from'; t text := w->>'to';
begin
  select array_agg(x::int) into days from jsonb_array_elements_text(w->'days') x;
  if f <= t then return d = any(days) and hm >= f and hm < t; end if;
  return (d = any(days) and hm >= f) or (((d + 6) % 7) = any(days) and hm < t);
end $$;

-- null or [] = always open
create or replace function schedule_open(s jsonb, at timestamptz, tz text) returns boolean
language sql stable as $$
  select case when s is null or jsonb_typeof(s) <> 'array' or jsonb_array_length(s) = 0 then true
    else exists (select 1 from jsonb_array_elements(s) w where window_open(w, at, tz)) end
$$;

create or replace function valid_schedule(s jsonb) returns boolean
language sql immutable as $$
  select case when s is null or s = 'null'::jsonb then true
    when jsonb_typeof(s) <> 'array' or jsonb_array_length(s) > 7 then false
    else not exists (
      select 1 from jsonb_array_elements(s) w
      where jsonb_typeof(w) <> 'object'
         or jsonb_typeof(w->'days') is distinct from 'array' or jsonb_array_length(w->'days') = 0
         or exists (select 1 from jsonb_array_elements(w->'days') d where jsonb_typeof(d) <> 'number' or (d#>>'{}') !~ '^[0-6]$')
         or coalesce(w->>'from', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         or coalesce(w->>'to', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         or w->>'from' = w->>'to') end
$$;

-- ================================================================ menu editor
alter table menu_items add column if not exists upsell_ids uuid[] not null default '{}';
alter table menu_items drop constraint if exists menu_items_schedule_valid;
alter table menu_items add constraint menu_items_schedule_valid check (valid_schedule(schedule));
alter table menu_categories drop constraint if exists menu_categories_schedule_valid;
alter table menu_categories add constraint menu_categories_schedule_valid check (valid_schedule(schedule));

-- removing an item removes it from other items' suggestions
create or replace function menu_item_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update menu_items set upsell_ids = array_remove(upsell_ids, old.id) where upsell_ids @> array[old.id];
  return old;
end $$;
drop trigger if exists trg_menu_item_deleted on menu_items;
create trigger trg_menu_item_deleted after delete on menu_items for each row execute function menu_item_deleted();

-- Option groups and options had row security on but no policy (the first migration only said "same pattern one level deeper"):
-- staff of the venue read them, owners and managers write them. Guests read menus through public_menu().
drop policy if exists mgroup_read on modifier_groups;
create policy mgroup_read on modifier_groups for select using (
  exists (select 1 from menu_items i join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id
          where i.id = item_id and has_venue_role(m.venue_id, '{owner,manager,cashier,waiter}')));
drop policy if exists mgroup_write on modifier_groups;
create policy mgroup_write on modifier_groups for all using (
  exists (select 1 from menu_items i join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id
          where i.id = item_id and has_venue_role(m.venue_id, '{owner,manager}')));
drop policy if exists modifier_read on modifiers;
create policy modifier_read on modifiers for select using (
  exists (select 1 from modifier_groups g join menu_items i on i.id = g.item_id join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id
          where g.id = group_id and has_venue_role(m.venue_id, '{owner,manager,cashier,waiter}')));
drop policy if exists modifier_write on modifiers;
create policy modifier_write on modifiers for all using (
  exists (select 1 from modifier_groups g join menu_items i on i.id = g.item_id join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id
          where g.id = group_id and has_venue_role(m.venue_id, '{owner,manager}')));

create or replace function menu_venue_of_category(p_category uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.venue_id from menu_categories c join menus m on m.id = c.menu_id where c.id = p_category
$$;
revoke all on function menu_venue_of_category(uuid) from public, anon, authenticated;

create or replace function menu_check_draft(p_draft jsonb, p_self uuid) returns text[]
language plpgsql immutable as $$
declare e text[] := '{}'; g jsonb; m jsonb; nm text; price numeric; ups jsonb := coalesce(p_draft->'upsellIds', '[]');
begin
  nm := btrim(coalesce(p_draft#>>'{name,en}', ''));
  if length(nm) < 2 then e := array_append(e, 'NAME'); end if;
  if length(nm) > 80 or length(coalesce(p_draft#>>'{name,ar}', '')) > 80 then e := array_append(e, 'NAME_TOO_LONG'); end if;
  begin price := (p_draft->>'priceMinor')::numeric; exception when others then price := null; end;
  if price is null or price <> trunc(price) or price < 0 or price > 100000000 then e := array_append(e, 'PRICE'); end if;
  if length(coalesce(p_draft#>>'{description,en}', '')) > 300 or length(coalesce(p_draft#>>'{description,ar}', '')) > 300 then e := array_append(e, 'DESCRIPTION_TOO_LONG'); end if;
  if coalesce(p_draft->>'photoUrl', '') <> '' and (p_draft->>'photoUrl') !~ '^https://[^[:space:]"''<>]+$' then e := array_append(e, 'PHOTO_URL'); end if;
  if not valid_schedule(p_draft->'schedule') then e := array_append(e, 'SCHEDULE'); end if;
  if jsonb_typeof(ups) <> 'array' or jsonb_array_length(ups) > 3 then e := array_append(e, 'TOO_MANY_UPSELLS'); end if;
  if p_self is not null and ups ? p_self::text then e := array_append(e, 'UPSELL_SELF'); end if;
  for g in select * from jsonb_array_elements(coalesce(p_draft->'groups', '[]')) loop
    if length(btrim(coalesce(g#>>'{name,en}', ''))) < 1 then e := array_append(e, 'GROUP_NAME'); end if;
    if jsonb_array_length(coalesce(g->'modifiers', '[]')) = 0 then e := array_append(e, 'GROUP_EMPTY'); end if;
    if (g->>'min') !~ '^[0-9]{1,3}$' or (g->>'max') !~ '^[0-9]{1,3}$' then
      e := array_append(e, 'GROUP_RANGE');
    elsif (g->>'min')::int > (g->>'max')::int or (g->>'max')::int < 1 or (g->>'max')::int > jsonb_array_length(coalesce(g->'modifiers', '[]')) then
      e := array_append(e, 'GROUP_RANGE');
    end if;
    for m in select * from jsonb_array_elements(coalesce(g->'modifiers', '[]')) loop
      if length(btrim(coalesce(m#>>'{name,en}', ''))) < 1 then e := array_append(e, 'MODIFIER_NAME'); end if;
      if (m->>'priceDeltaMinor') !~ '^[0-9]{1,8}$' then e := array_append(e, 'MODIFIER_PRICE'); end if;
    end loop;
  end loop;
  return (select coalesce(array_agg(distinct x), '{}') from unnest(e) x);
end $$;

-- Create (p_item null) or update an item with its option groups. Option and group ids stay stable by position
-- so carts, recipes and stock links keep working; "sold out" flags on kept options are preserved.
create or replace function menu_save_item(p_category uuid, p_item uuid, p_draft jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v uuid := menu_venue_of_category(p_category); cat menu_categories; it menu_items; errs text[]; iid uuid; org uuid;
  g jsonb; m jsonb; gi int := 0; mi int; gid uuid; old_groups uuid[]; old_mods uuid[]; ups uuid[];
begin
  if v is null or not has_venue_role(v, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  select * into cat from menu_categories where id = p_category;
  org := cat.org_id;
  errs := menu_check_draft(p_draft, p_item);
  if array_length(errs, 1) is not null then raise exception 'INVALID_INPUT' using detail = array_to_string(errs, ','); end if;
  if p_item is not null then
    select * into it from menu_items where id = p_item for update;
    if it.id is null or it.org_id <> org then raise exception 'NOT_FOUND'; end if;
    -- may move between categories of the same menu only
    if (select menu_id from menu_categories where id = it.category_id) <> cat.menu_id then raise exception 'NOT_FOUND'; end if;
  end if;
  -- suggestions must be items of this venue
  select coalesce(array_agg(u::uuid), '{}') into ups
  from jsonb_array_elements_text(coalesce(p_draft->'upsellIds', '[]')) u
  where exists (select 1 from menu_items i2 join menu_categories c2 on c2.id = i2.category_id join menus m2 on m2.id = c2.menu_id where i2.id = u::uuid and m2.venue_id = v);

  if p_item is null then
    insert into menu_items (org_id, category_id, name_i18n, desc_i18n, price_minor, image_path, schedule, upsell_ids, sort)
    values (org, p_category, jsonb_strip_nulls(jsonb_build_object('en', btrim(p_draft#>>'{name,en}'), 'ar', nullif(btrim(coalesce(p_draft#>>'{name,ar}', '')), ''))),
      jsonb_strip_nulls(jsonb_build_object('en', btrim(coalesce(p_draft#>>'{description,en}', '')), 'ar', nullif(btrim(coalesce(p_draft#>>'{description,ar}', '')), ''))),
      (p_draft->>'priceMinor')::bigint, nullif(p_draft->>'photoUrl', ''),
      case when jsonb_typeof(p_draft->'schedule') = 'array' and jsonb_array_length(p_draft->'schedule') > 0 then p_draft->'schedule' end, ups,
      coalesce((select max(sort) + 1 from menu_items where category_id = p_category), 0))
    returning menu_items.id into iid;
  else
    iid := p_item;
    update menu_items set category_id = p_category,
      name_i18n = jsonb_strip_nulls(jsonb_build_object('en', btrim(p_draft#>>'{name,en}'), 'ar', nullif(btrim(coalesce(p_draft#>>'{name,ar}', '')), ''))),
      desc_i18n = jsonb_strip_nulls(jsonb_build_object('en', btrim(coalesce(p_draft#>>'{description,en}', '')), 'ar', nullif(btrim(coalesce(p_draft#>>'{description,ar}', '')), ''))),
      price_minor = (p_draft->>'priceMinor')::bigint, image_path = nullif(p_draft->>'photoUrl', ''),
      schedule = case when jsonb_typeof(p_draft->'schedule') = 'array' and jsonb_array_length(p_draft->'schedule') > 0 then p_draft->'schedule' end,
      upsell_ids = ups, updated_at = now()
    where menu_items.id = iid;
  end if;

  select coalesce(array_agg(mg.id order by mg.sort), '{}') into old_groups from modifier_groups mg where mg.item_id = iid;
  for g in select * from jsonb_array_elements(coalesce(p_draft->'groups', '[]')) loop
    gi := gi + 1;
    gid := old_groups[gi];
    if gid is null then
      insert into modifier_groups (org_id, item_id, name_i18n, min_select, max_select, sort)
      values (org, iid, jsonb_strip_nulls(jsonb_build_object('en', btrim(g#>>'{name,en}'), 'ar', nullif(btrim(coalesce(g#>>'{name,ar}', '')), ''))), (g->>'min')::int, (g->>'max')::int, gi)
      returning modifier_groups.id into gid;
    else
      update modifier_groups set name_i18n = jsonb_strip_nulls(jsonb_build_object('en', btrim(g#>>'{name,en}'), 'ar', nullif(btrim(coalesce(g#>>'{name,ar}', '')), ''))),
        min_select = (g->>'min')::int, max_select = (g->>'max')::int, sort = gi where modifier_groups.id = gid;
    end if;
    select coalesce(array_agg(x.id order by x.sort), '{}') into old_mods from modifiers x where x.group_id = gid;
    mi := 0;
    for m in select * from jsonb_array_elements(g->'modifiers') loop
      mi := mi + 1;
      if old_mods[mi] is null then
        insert into modifiers (org_id, group_id, name_i18n, price_delta_minor, sort)
        values (org, gid, jsonb_strip_nulls(jsonb_build_object('en', btrim(m#>>'{name,en}'), 'ar', nullif(btrim(coalesce(m#>>'{name,ar}', '')), ''))), (m->>'priceDeltaMinor')::bigint, mi);
      else
        update modifiers set name_i18n = jsonb_strip_nulls(jsonb_build_object('en', btrim(m#>>'{name,en}'), 'ar', nullif(btrim(coalesce(m#>>'{name,ar}', '')), ''))),
          price_delta_minor = (m->>'priceDeltaMinor')::bigint, sort = mi where modifiers.id = old_mods[mi];
      end if;
    end loop;
    delete from modifiers where group_id = gid and sort > mi;
  end loop;
  delete from modifier_groups where item_id = iid and sort > gi;
  update menus set version = version + 1, updated_at = now() where id = cat.menu_id;
  return iid;
end $$;

create or replace function menu_delete_item(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid; mid uuid;
begin
  select m.venue_id, m.id into v, mid from menu_items i join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id where i.id = p_item;
  if v is null or not has_venue_role(v, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  delete from menu_items where id = p_item;
  update menus set version = version + 1, updated_at = now() where id = mid;
end $$;

-- Create or update a category on the venue's active menu (created on first use).
create or replace function menu_save_category(p_venue uuid, p_category uuid, p_name jsonb, p_schedule jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare mid uuid; org uuid; cid uuid; nm text := btrim(coalesce(p_name->>'en', ''));
begin
  if not has_venue_role(p_venue, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if length(nm) < 2 or length(nm) > 60 then raise exception 'INVALID_INPUT' using detail = 'NAME'; end if;
  if not valid_schedule(p_schedule) then raise exception 'INVALID_INPUT' using detail = 'SCHEDULE'; end if;
  select org_id into org from venues where id = p_venue;
  select m.id into mid from menus m where m.venue_id = p_venue and m.active order by created_at limit 1;
  if mid is null then insert into menus (org_id, venue_id, name_i18n) values (org, p_venue, '{"en":"Menu"}') returning menus.id into mid; end if;
  if p_category is null then
    insert into menu_categories (org_id, menu_id, name_i18n, schedule, sort)
    values (org, mid, jsonb_strip_nulls(jsonb_build_object('en', nm, 'ar', nullif(btrim(coalesce(p_name->>'ar', '')), ''))),
      case when jsonb_typeof(p_schedule) = 'array' and jsonb_array_length(p_schedule) > 0 then p_schedule end,
      coalesce((select max(sort) + 1 from menu_categories where menu_id = mid), 0)) returning menu_categories.id into cid;
  else
    update menu_categories set name_i18n = jsonb_strip_nulls(jsonb_build_object('en', nm, 'ar', nullif(btrim(coalesce(p_name->>'ar', '')), ''))),
      schedule = case when jsonb_typeof(p_schedule) = 'array' and jsonb_array_length(p_schedule) > 0 then p_schedule end, updated_at = now()
    where menu_categories.id = p_category and menu_id = mid returning menu_categories.id into cid;
    if cid is null then raise exception 'NOT_FOUND'; end if;
  end if;
  update menus set version = version + 1, updated_at = now() where id = mid;
  return cid;
end $$;

create or replace function menu_delete_category(p_category uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := menu_venue_of_category(p_category);
begin
  if v is null or not has_venue_role(v, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from menu_items where category_id = p_category) then raise exception 'INVALID_INPUT' using detail = 'CATEGORY_NOT_EMPTY'; end if;
  delete from menu_categories where id = p_category;
end $$;

-- Move an item or category one place up (-1) or down (1). Siblings are renumbered first so ties never block a move.
create or replace function menu_move(p_kind text, p_id uuid, p_dir int) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid; parent uuid; ids uuid[]; i int; j int; tmp uuid;
begin
  if p_dir not in (-1, 1) or p_kind not in ('item', 'category') then raise exception 'INVALID_INPUT'; end if;
  if p_kind = 'item' then
    select category_id into parent from menu_items where id = p_id;
    v := menu_venue_of_category(parent);
    if v is null or not has_venue_role(v, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
    select array_agg(id order by sort, created_at, id) into ids from menu_items where category_id = parent;
  else
    select menu_id into parent from menu_categories where id = p_id;
    select venue_id into v from menus where id = parent;
    if v is null or not has_venue_role(v, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
    select array_agg(id order by sort, created_at, id) into ids from menu_categories where menu_id = parent;
  end if;
  i := array_position(ids, p_id); j := i + p_dir;
  if i is null then raise exception 'NOT_FOUND'; end if;
  if j < 1 or j > array_length(ids, 1) then return; end if;
  tmp := ids[i]; ids[i] := ids[j]; ids[j] := tmp;
  for k in 1 .. array_length(ids, 1) loop
    if p_kind = 'item' then update menu_items set sort = k where id = ids[k]; else update menu_categories set sort = k where id = ids[k]; end if;
  end loop;
  update menus set version = version + 1, updated_at = now() where id = (select menu_id from menu_categories where id = case when p_kind = 'item' then parent else p_id end);
end $$;

-- An item outside its time window cannot be added to any bill: guest orders, the register and "more of this" all insert here.
create or replace function enforce_menu_window() returns trigger
language plpgsql security definer set search_path = public as $$
declare sched jsonb; tz text;
begin
  if new.menu_item_id is null or new.voided then return new; end if;
  select case when jsonb_typeof(i.schedule) = 'array' and jsonb_array_length(i.schedule) > 0 then i.schedule else c.schedule end, v.timezone
    into sched, tz
  from menu_items i join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id join venues v on v.id = m.venue_id
  where i.id = new.menu_item_id;
  if not schedule_open(sched, now(), coalesce(tz, 'Asia/Dubai')) then raise exception 'ITEM_UNAVAILABLE' using detail = 'OFF_SCHEDULE'; end if;
  return new;
end $$;
drop trigger if exists trg_enforce_menu_window on bill_items;
create trigger trg_enforce_menu_window before insert on bill_items for each row execute function enforce_menu_window();

-- ================================================================ venue look
create or replace function srgb_channel(hex text, pos int) returns numeric
language sql immutable as $$
  select case when v <= 0.03928 then v / 12.92 else power((v + 0.055) / 1.055, 2.4) end
  from (select (('x' || substr(hex, pos, 2))::bit(8)::int)::numeric / 255 as v) q
$$;
create or replace function contrast_ratio(a text, b text) returns numeric
language sql immutable as $$
  with l as (
    select 0.2126 * srgb_channel(a, 2) + 0.7152 * srgb_channel(a, 4) + 0.0722 * srgb_channel(a, 6) as la,
           0.2126 * srgb_channel(b, 2) + 0.7152 * srgb_channel(b, 4) + 0.0722 * srgb_channel(b, 6) as lb)
  select (greatest(la, lb) + 0.05) / (least(la, lb) + 0.05) from l
$$;

-- p_look: {"accent":"#047857","tagline":{"en":"..","ar":".."},"coverUrl":"https://..","logoUrl":"https://.."}; null resets to the default look.
-- The accent must carry white button text at WCAG AA (4.5:1). Stored under venues.branding.look.
create or replace function venue_set_branding(p_venue uuid, p_look jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare errs text[] := '{}'; accent text;
begin
  if not has_venue_role(p_venue, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if p_look is null or p_look = 'null'::jsonb then
    update venues set branding = branding - 'look', updated_at = now() where id = p_venue;
    return;
  end if;
  accent := lower(coalesce(p_look->>'accent', ''));
  if accent !~ '^#[0-9a-f]{6}$' or contrast_ratio(accent, '#ffffff') < 4.5 then errs := array_append(errs, 'ACCENT_CONTRAST'); end if;
  if coalesce(p_look->>'coverUrl', '') <> '' and (p_look->>'coverUrl') !~ '^https://[^[:space:]"''<>]+$' then errs := array_append(errs, 'COVER_URL'); end if;
  if coalesce(p_look->>'logoUrl', '') <> '' and (p_look->>'logoUrl') !~ '^https://[^[:space:]"''<>]+$' then errs := array_append(errs, 'LOGO_URL'); end if;
  if length(coalesce(p_look#>>'{tagline,en}', '')) > 80 or length(coalesce(p_look#>>'{tagline,ar}', '')) > 80 then errs := array_append(errs, 'TAGLINE'); end if;
  if array_length(errs, 1) is not null then raise exception 'INVALID_INPUT' using detail = array_to_string(errs, ','); end if;
  update venues set updated_at = now(), branding = jsonb_set(coalesce(branding, '{}'), '{look}', jsonb_strip_nulls(jsonb_build_object(
    'accent', accent,
    'tagline', case when btrim(coalesce(p_look#>>'{tagline,en}', '')) <> '' then jsonb_strip_nulls(jsonb_build_object('en', btrim(p_look#>>'{tagline,en}'), 'ar', nullif(btrim(coalesce(p_look#>>'{tagline,ar}', '')), ''))) end,
    'coverUrl', nullif(p_look->>'coverUrl', ''), 'logoUrl', nullif(p_look->>'logoUrl', '')))) where id = p_venue;
end $$;

-- ================================================================ pickup counters
alter table tables add column if not exists kind text not null default 'table' check (kind in ('table', 'counter'));
alter type order_status add value if not exists 'ready' after 'preparing';
alter table orders add column if not exists pickup_number int;
create unique index if not exists one_pickup_number_per_day on orders (venue_id, ((created_at at time zone 'Asia/Dubai')::date), pickup_number) where pickup_number is not null;

create or replace function set_pickup_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.table_id is not null and exists (select 1 from tables where id = new.table_id and kind = 'counter') then
    perform pg_advisory_xact_lock(hashtextextended('pickup:' || new.venue_id::text, 0));
    select coalesce(max(pickup_number), 0) + 1 into new.pickup_number from orders
    where venue_id = new.venue_id and (created_at at time zone 'Asia/Dubai')::date = (now() at time zone 'Asia/Dubai')::date;
  end if;
  return new;
end $$;
drop trigger if exists trg_set_pickup_number on orders;
create trigger trg_set_pickup_number before insert on orders for each row execute function set_pickup_number();

-- ================================================================ guest reads: look, photos, windows, suggestions, counter kind
create or replace function guest_context(p_table uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not guest_can_see_table(p_table) then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'venue', jsonb_build_object('id', v.id, 'slug', v.slug, 'name', jsonb_build_object('en', v.name_en, 'ar', v.name_ar),
      'legalName', o.name, 'trn', coalesce(o.trn, ''), 'currency', v.currency, 'vatRateBp', v.vat_rate_bp, 'pricesIncludeVat', v.prices_include_vat,
      'tipPresetsBp', to_jsonb(v.tip_presets_bp), 'tipMode', coalesce(v.branding->>'tip_mode', 'individual'), 'minPaymentMinor', v.min_payment_minor,
      'reviewUrl', v.review_url, 'reviewThreshold', v.review_threshold, 'acceptingPayments', v.status = 'active', 'charges', v.charges,
      'branding', v.branding->'look'),
    'table', jsonb_build_object('id', t.id, 'label', t.label, 'kind', t.kind, 'serverFirstName', split_part(s.display_name, ' ', 1)))
  into r
  from tables t join venues v on v.id = t.venue_id join organizations o on o.id = v.org_id
  left join staff_members s on s.id = t.assigned_staff_id
  where t.id = p_table;
  return r;
end $$;

create or replace function public_menu(p_venue uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('venueId', p_venue, 'version', coalesce(max(m.version), 0), 'categories', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.id, 'name', c.name_i18n, 'schedule', c.schedule, 'items', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', i.id, 'name', i.name_i18n, 'description', i.desc_i18n, 'priceMinor', i.price_minor,
        'allergens', to_jsonb(i.allergens), 'tags', to_jsonb(i.tags), 'available', i.available, 'photoUrl', i.image_path,
        -- an item's own window wins over its category's
        'schedule', case when jsonb_typeof(i.schedule) = 'array' and jsonb_array_length(i.schedule) > 0 then i.schedule else c.schedule end,
        'upsellIds', to_jsonb(i.upsell_ids), 'groups', coalesce((
          select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name_i18n, 'min', g.min_select, 'max', g.max_select, 'modifiers', coalesce((
            select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name_i18n, 'priceDeltaMinor', x.price_delta_minor, 'available', x.available) order by x.sort)
            from modifiers x where x.group_id = g.id), '[]'::jsonb)) order by g.sort)
          from modifier_groups g where g.item_id = i.id), '[]'::jsonb))) order by i.sort)
      from menu_items i where i.category_id = c.id), '[]'::jsonb))) order by c.sort)
    from menu_categories c join menus m2 on m2.id = c.menu_id
    where m2.venue_id = p_venue and m2.active and c.visible), '[]'::jsonb))
  from menus m join venues v on v.id = m.venue_id
  where m.venue_id = p_venue and m.active and v.status = 'active'
$$;

-- ================================================================ tip pooling
-- Split `total` over `weights` so the parts add up exactly; ties go to the earlier entry (largest remainder).
create or replace function split_exact(p_total bigint, p_weights numeric[]) returns bigint[]
language plpgsql immutable as $$
declare n int := coalesce(array_length(p_weights, 1), 0); s numeric := 0; out bigint[]; rem numeric[]; left_ bigint; best int; i int;
begin
  if n = 0 then return '{}'; end if;
  for i in 1 .. n loop s := s + p_weights[i]; out[i] := 0; rem[i] := 0; end loop;
  if s <= 0 or p_total <= 0 then return out; end if;
  left_ := p_total;
  for i in 1 .. n loop
    out[i] := floor(p_total * p_weights[i] / s);
    rem[i] := (p_total * p_weights[i] / s) - out[i];
    left_ := left_ - out[i];
  end loop;
  while left_ > 0 loop
    best := 1;
    for i in 2 .. n loop if rem[i] > rem[best] then best := i; end if; end loop;
    out[best] := out[best] + 1; rem[best] := -1; left_ := left_ - 1;
  end loop;
  return out;
end $$;

create or replace function tip_rules_save(p_venue uuid, p_mode text, p_weights jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare org uuid; r text; w numeric; any_in boolean := false;
begin
  if not has_venue_role(p_venue, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if p_mode not in ('individual', 'pooled_equal', 'pooled_weighted') then raise exception 'INVALID_INPUT' using detail = 'MODE'; end if;
  foreach r in array array['owner', 'manager', 'cashier', 'waiter'] loop
    begin w := coalesce((p_weights->>r)::numeric, 0); exception when others then raise exception 'INVALID_INPUT' using detail = 'WEIGHT'; end;
    if w < 0 or w > 10 then raise exception 'INVALID_INPUT' using detail = 'WEIGHT'; end if;
    if w > 0 then any_in := true; end if;
  end loop;
  if p_mode <> 'individual' and not any_in then raise exception 'INVALID_INPUT' using detail = 'NO_ONE_IN_POOL'; end if;
  select org_id into org from venues where id = p_venue;
  insert into tip_pool_rules (org_id, venue_id, mode, weights, updated_at) values (org, p_venue, p_mode, coalesce(p_weights, '{}'), now())
  on conflict (venue_id) do update set mode = excluded.mode, weights = excluded.weights, updated_at = now();
  -- the guest tip screen says "goes to {name}" or "shared by the team"
  update venues set branding = jsonb_set(coalesce(branding, '{}'), '{tip_mode}', to_jsonb(case when p_mode = 'individual' then 'individual' else 'pooled' end::text)) where id = p_venue;
end $$;

-- Who gets what for a period. Individual keeps each server's own tables; pooled adds every tip up and splits it exactly
-- between active staff whose role has a share above 0 (equal: same share each). Money in = money out.
create or replace function tips_report(p_venue uuid, p_from timestamptz, p_to timestamptz)
returns table (staff_id uuid, name text, payments bigint, tips_minor bigint, own_tips_minor bigint, base_minor bigint)
language plpgsql stable security definer set search_path = public as $$
declare rules tip_pool_rules; total bigint; ids uuid[]; ws numeric[]; parts bigint[]; me uuid[]; seeall boolean;
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier,waiter}') then raise exception 'FORBIDDEN'; end if;
  seeall := has_venue_role(p_venue, '{owner,manager,cashier}');
  select array_agg(x) into me from my_staff_ids() x;
  select * into rules from tip_pool_rules r where r.venue_id = p_venue;
  select coalesce(sum(a.amount_minor), 0) into total from tip_allocations a where a.venue_id = p_venue and a.created_at >= p_from and a.created_at < p_to;
  if rules.id is null or rules.mode = 'individual' then
    return query
      select a.staff_id, coalesce(max(s.display_name), 'Team pool')::text, (count(distinct a.attempt_id) filter (where a.amount_minor > 0))::bigint,
             sum(a.amount_minor)::bigint, sum(a.amount_minor)::bigint, coalesce(sum(pa.share_minor) filter (where a.amount_minor > 0), 0)::bigint
      from tip_allocations a left join staff_members s on s.id = a.staff_id left join payment_attempts pa on pa.id = a.attempt_id
      where a.venue_id = p_venue and a.created_at >= p_from and a.created_at < p_to and (seeall or a.staff_id = any(me))
      group by a.staff_id order by 4 desc;
    return;
  end if;
  select array_agg(m.id order by m.id), array_agg(case when rules.mode = 'pooled_equal' then 1 else (rules.weights->>m.role)::numeric end order by m.id)
    into ids, ws
  from (
    select s.id, (select r.role::text from staff_roles r where r.staff_id = s.id and (r.venue_id = p_venue or r.venue_id is null)
                  order by coalesce((rules.weights->>r.role::text)::numeric, 0) desc limit 1) as role
    from staff_members s where s.active and s.org_id = (select v.org_id from venues v where v.id = p_venue)
      and exists (select 1 from staff_roles r where r.staff_id = s.id and (r.venue_id = p_venue or r.venue_id is null))
  ) m where coalesce((rules.weights->>m.role)::numeric, 0) > 0;
  if ids is null then
    -- nobody is in the pool: the money stays visible as unallocated
    return query select null::uuid, 'Team pool'::text, 0::bigint, total, total, 0::bigint where total <> 0 and seeall;
    return;
  end if;
  parts := split_exact(total, ws);
  return query
    select ids[k], s.display_name::text, coalesce(o.n, 0)::bigint, parts[k], coalesce(o.tips, 0)::bigint, coalesce(o.base, 0)::bigint
    from generate_subscripts(ids, 1) k
    join staff_members s on s.id = ids[k]
    left join (select a.staff_id as sid, sum(a.amount_minor) as tips, count(distinct a.attempt_id) filter (where a.amount_minor > 0) as n,
                      coalesce(sum(pa.share_minor) filter (where a.amount_minor > 0), 0) as base
               from tip_allocations a left join payment_attempts pa on pa.id = a.attempt_id where a.venue_id = p_venue and a.created_at >= p_from and a.created_at < p_to group by a.staff_id) o on o.sid = ids[k]
    where seeall or ids[k] = any(me) order by parts[k] desc;
end $$;

-- ================================================================ device registry
alter table terminal_devices add column if not exists name text;
alter table terminal_devices add column if not exists kind text not null default 'softpos_phone' check (kind in ('softpos_phone', 'card_reader', 'printer', 'kitchen_screen'));
alter table terminal_devices add column if not exists pairing_code text;
alter table terminal_devices add column if not exists pairing_expires_at timestamptz;
alter table terminal_devices alter column platform drop not null;
alter table terminal_devices drop constraint if exists terminal_devices_platform_check;
alter table terminal_devices add constraint terminal_devices_platform_check check (platform is null or platform in ('ios', 'android', 'web', 'reader'));
alter table terminal_devices drop constraint if exists terminal_devices_status_check;
alter table terminal_devices add constraint terminal_devices_status_check check (status in ('pairing', 'active', 'disabled'));
create unique index if not exists one_live_pairing_code on terminal_devices (pairing_code) where status = 'pairing';

create or replace function device_register(p_venue uuid, p_name text, p_kind text) returns table (id uuid, pairing_code text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare org uuid; code text; new_id uuid; exp timestamptz := now() + interval '15 minutes'; tries int := 0;
begin
  if not has_venue_role(p_venue, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'INVALID_INPUT' using detail = 'NAME'; end if;
  if p_kind not in ('softpos_phone', 'card_reader', 'printer', 'kitchen_screen') then raise exception 'INVALID_INPUT' using detail = 'KIND'; end if;
  select org_id into org from venues where venues.id = p_venue;
  loop
    code := (100000 + (('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 900000))::text;
    begin
      insert into terminal_devices (org_id, venue_id, name, kind, status, pairing_code, pairing_expires_at, adapter)
      values (org, p_venue, btrim(p_name), p_kind, 'pairing', code, exp, case p_kind when 'card_reader' then 'stripe_terminal' when 'printer' then 'escpos' else 'fake' end)
      returning terminal_devices.id into new_id;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 5 then raise; end if;
    end;
  end loop;
  return query select new_id, code, exp;
end $$;

-- The device (a signed-in staff phone) types the code. Returns the device id, or null for a wrong/expired code.
-- Attempts are counted per person (8 per 10 minutes) and a code works once, for 15 minutes.
create or replace function device_pair(p_code text, p_platform text) returns uuid
language plpgsql security definer set search_path = public as $$
declare d terminal_devices; me uuid;
begin
  if auth.uid() is null then raise exception 'FORBIDDEN'; end if;
  if not hit_rate_limit('pair:' || auth.uid()::text, 8, 600) then raise exception 'RATE_LIMITED'; end if;
  if p_code !~ '^[0-9]{6}$' or p_platform not in ('ios', 'android', 'web') then raise exception 'INVALID_INPUT'; end if;
  select * into d from terminal_devices where status = 'pairing' and pairing_code = p_code for update;
  -- a wrong or expired code returns null instead of raising: an error would roll back the attempt counter and make guessing free
  if d.id is null or d.pairing_expires_at < now() then return null; end if;
  if not has_venue_role(d.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'FORBIDDEN'; end if;
  select id into me from my_staff_ids() id limit 1;
  update terminal_devices set status = 'active', platform = p_platform, staff_id = me, pairing_code = null, pairing_expires_at = null, last_seen_at = now() where id = d.id;
  return d.id;
end $$;

create or replace function device_set_status(p_device uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare d terminal_devices;
begin
  select * into d from terminal_devices where id = p_device for update;
  if d.id is null or not has_venue_role(d.venue_id, '{owner,manager}') then raise exception 'NOT_FOUND'; end if;
  if p_status not in ('active', 'disabled') or d.status = 'pairing' then raise exception 'INVALID_INPUT'; end if;
  update terminal_devices set status = p_status where id = p_device;
end $$;

create or replace function device_remove(p_device uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d terminal_devices;
begin
  select * into d from terminal_devices where id = p_device;
  if d.id is null or not has_venue_role(d.venue_id, '{owner,manager}') then raise exception 'NOT_FOUND'; end if;
  delete from terminal_devices where id = p_device;
end $$;

-- ================================================================ receipt deliveries
create table if not exists receipt_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null references payment_attempts(id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  to_masked text not null,
  by_staff uuid references staff_members(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  created_at timestamptz not null default now()
);
create index if not exists receipt_deliveries_attempt on receipt_deliveries (attempt_id, created_at desc);
alter table receipt_deliveries enable row level security;
create policy receipt_deliveries_read on receipt_deliveries for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
-- the full address lives apart, readable only by the server (RLS on, no policies): staff see it masked
create table if not exists receipt_targets (delivery_id uuid primary key references receipt_deliveries(id) on delete cascade, target text not null);
alter table receipt_targets enable row level security;

create or replace function normalize_receipt_target(p_channel text, p_raw text) returns text
language plpgsql immutable as $$
declare v text := btrim(coalesce(p_raw, '')); d text;
begin
  if p_channel = 'email' then
    return case when length(v) <= 254 and v ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then lower(v) end;
  end if;
  d := regexp_replace(v, '[[:space:]().-]', '', 'g');
  if d like '00%' then d := '+' || substr(d, 3); end if;
  if d ~ '^05[0-9]{8}$' then d := '+971' || substr(d, 2);
  elsif d ~ '^5[0-9]{8}$' then d := '+971' || d; end if;
  return case when d ~ '^\+[1-9][0-9]{7,14}$' then d end;
end $$;

create or replace function mask_receipt_target(p_channel text, p_target text) returns text
language sql immutable as $$
  select case when p_channel = 'email' then left(split_part(p_target, '@', 1), 1) || '•••@' || split_part(p_target, '@', 2)
              else left(p_target, 4) || ' ••• ••• ' || right(p_target, 3) end
$$;

-- Queue a receipt for a captured payment. The same receipt to the same place within a minute is a double click, not a second message.
create or replace function receipt_queue(p_attempt uuid, p_channel text, p_target text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a payment_attempts; t text; masked text; existing uuid; new_id uuid; me uuid;
begin
  select * into a from payment_attempts where id = p_attempt;
  if a.id is null or a.status <> 'captured' or not has_venue_role(a.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if p_channel not in ('email', 'sms') then raise exception 'INVALID_INPUT' using detail = 'CHANNEL'; end if;
  t := normalize_receipt_target(p_channel, p_target);
  if t is null then raise exception 'INVALID_INPUT' using detail = case when p_channel = 'email' then 'email' else 'phone' end; end if;
  if not hit_rate_limit('receipt:' || auth.uid()::text, 30, 600) then raise exception 'RATE_LIMITED'; end if;
  masked := mask_receipt_target(p_channel, t);
  select id into existing from receipt_deliveries where attempt_id = p_attempt and channel = p_channel and to_masked = masked and created_at > now() - interval '1 minute' limit 1;
  if existing is not null then return existing; end if;
  select id into me from my_staff_ids() id limit 1;
  insert into receipt_deliveries (org_id, venue_id, attempt_id, channel, to_masked, by_staff) values (a.org_id, a.venue_id, a.id, p_channel, masked, me) returning id into new_id;
  insert into receipt_targets (delivery_id, target) values (new_id, t);
  return new_id;
end $$;

-- ================================================================ credit notes (UAE e-invoice type 381)
create table if not exists credit_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  invoice_id uuid not null references e_invoices(id) on delete restrict,
  attempt_id uuid not null references payment_attempts(id) on delete restrict,
  number text not null,
  total_minor bigint not null check (total_minor > 0),
  currency char(3) not null,
  reason text not null check (length(btrim(reason)) >= 3),
  xml text not null,
  asp text not null,
  asp_status text not null check (asp_status in ('accepted', 'submitted', 'rejected')),
  asp_ref text,
  asp_message text,
  issued_at timestamptz not null default now(),
  unique (org_id, number)
);
alter table credit_notes enable row level security;
create policy credit_notes_read on credit_notes for select using (has_venue_role(venue_id, '{owner,manager}'));

create table if not exists credit_note_counters (org_id uuid not null references organizations(id) on delete cascade, year int not null, last bigint not null default 0, primary key (org_id, year));
alter table credit_note_counters enable row level security;
create or replace function next_credit_note_number(p_org uuid) returns text
language plpgsql security definer set search_path = public as $$
declare n bigint; y int := extract(year from now() at time zone 'Asia/Dubai');
begin
  insert into credit_note_counters(org_id, year, last) values (p_org, y, 1)
    on conflict (org_id, year) do update set last = credit_note_counters.last + 1 returning last into n;
  return 'CN-' || y || '-' || lpad(n::text, 6, '0');
end $$;
revoke all on function next_credit_note_number(uuid) from public, anon, authenticated;

-- What can still be credited on an invoice: money actually refunded on its payment, minus credit notes already issued.
create or replace function credit_note_creditable(p_invoice uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(r.amount_minor) from refunds r join e_invoices i on i.attempt_id = r.attempt_id
                   where i.id = p_invoice and r.status in ('pending', 'succeeded')), 0)
       - coalesce((select sum(total_minor) from credit_notes where invoice_id = p_invoice and asp_status <> 'rejected'), 0)
$$;
revoke all on function credit_note_creditable(uuid) from public, anon, authenticated;

-- The database refuses a credit note for more than was refunded, whoever inserts it.
create or replace function check_credit_note() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.asp_status <> 'rejected' and new.total_minor > credit_note_creditable(new.invoice_id) then raise exception 'EXCEEDS_REMAINING'; end if;
  return new;
end $$;
drop trigger if exists trg_check_credit_note on credit_notes;
create trigger trg_check_credit_note before insert on credit_notes for each row execute function check_credit_note();

-- ================================================================ who may call what
-- Signed-in staff call these; each one checks the caller's role itself. Guests (anon) get none of them.
revoke all on function menu_save_item(uuid, uuid, jsonb), menu_delete_item(uuid), menu_save_category(uuid, uuid, jsonb, jsonb), menu_delete_category(uuid),
  menu_move(text, uuid, int), venue_set_branding(uuid, jsonb), tip_rules_save(uuid, text, jsonb), tips_report(uuid, timestamptz, timestamptz),
  device_register(uuid, text, text), device_pair(text, text), device_set_status(uuid, text), device_remove(uuid), receipt_queue(uuid, text, text) from public, anon;
grant execute on function menu_save_item(uuid, uuid, jsonb), menu_delete_item(uuid), menu_save_category(uuid, uuid, jsonb, jsonb), menu_delete_category(uuid),
  menu_move(text, uuid, int), venue_set_branding(uuid, jsonb), tip_rules_save(uuid, text, jsonb), tips_report(uuid, timestamptz, timestamptz),
  device_register(uuid, text, text), device_pair(text, text), device_set_status(uuid, text), device_remove(uuid), receipt_queue(uuid, text, text) to authenticated, service_role;
-- internal helpers: only the server and other functions
revoke all on function menu_check_draft(jsonb, uuid), normalize_receipt_target(text, text), mask_receipt_target(text, text) from public, anon;
grant execute on function menu_check_draft(jsonb, uuid), normalize_receipt_target(text, text), mask_receipt_target(text, text), split_exact(bigint, numeric[]),
  window_open(jsonb, timestamptz, text), schedule_open(jsonb, timestamptz, text), valid_schedule(jsonb), contrast_ratio(text, text) to authenticated, service_role;
