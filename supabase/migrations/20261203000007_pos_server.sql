-- Halabill POS on the server: pricing, ring-in, kitchen routing, voids/discounts with manager PIN,
-- cash payments, currency per venue, stock with recipes, printers. Every function checks the caller's
-- role at the venue; clients never write money columns directly.

-- ---------------------------------------------------------------- money helpers (match @app/core)
create or replace function half_even(x numeric) returns bigint language sql immutable as $$
  select case when x - floor(x) > 0.5 then floor(x) + 1
              when x - floor(x) < 0.5 then floor(x)
              else floor(x) + (floor(x)::bigint % 2) end::bigint
$$;
create or replace function mul_bp(m bigint, bp int) returns bigint language sql immutable as $$ select half_even(m::numeric * bp / 10000) $$;

-- ---------------------------------------------------------------- currency
alter table venues add constraint venue_currency_known check (currency in ('AED','SAR','QAR','KWD','BHD','OMR','USD','EUR','GBP'));
create or replace function currency_decimals(c text) returns int language sql immutable as $$ select case when c in ('KWD','BHD','OMR') then 3 else 2 end $$;

/** Owner only; refused while any bill is open. Prices keep their face value (no exchange rate). */
create or replace function venue_set_currency(p_venue uuid, p_currency text, p_vat_bp int) returns int
language plpgsql security definer set search_path = public as $$
declare v venues; d int; n int := 0;
begin
  if not has_venue_role(p_venue, '{owner}') then raise exception 'FORBIDDEN'; end if;
  if p_vat_bp not between 0 and 3000 then raise exception 'INVALID_INPUT'; end if;
  select * into v from venues where id = p_venue for update;
  if p_currency <> v.currency then
    if exists (select 1 from bills where venue_id = p_venue and status in ('open','part_paid','needs_attention')) then raise exception 'CURRENCY_LOCKED'; end if;
    d := currency_decimals(p_currency) - currency_decimals(v.currency);
    if d <> 0 then
      update menu_items i set price_minor = case when d > 0 then price_minor * power(10::numeric, d) else half_even(price_minor / power(10::numeric, -d)) end
        from menu_categories c join menus m on m.id = c.menu_id where i.category_id = c.id and m.venue_id = p_venue;
      get diagnostics n = row_count;
      update modifiers x set price_delta_minor = case when d > 0 then price_delta_minor * power(10::numeric, d) else half_even(price_delta_minor / power(10::numeric, -d)) end
        from modifier_groups g join menu_items i on i.id = g.item_id join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id
        where x.group_id = g.id and m.venue_id = p_venue;
      update venues set min_payment_minor = case when d > 0 then min_payment_minor * power(10::numeric, d) else half_even(min_payment_minor / power(10::numeric, -d)) end where id = p_venue;
    end if;
  end if;
  update venues set currency = p_currency, vat_rate_bp = p_vat_bp where id = p_venue;
  return n;
end $$;

-- ---------------------------------------------------------------- printers
create table if not exists pos_printers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  role text not null check (role in ('receipt','kitchen','bar')),
  connection text not null check (connection in ('virtual','browser','usb','serial','epos')),
  address text check (address is null or address ~ '^[A-Za-z0-9.-]{3,253}(:[0-9]{2,5})?$'),
  width smallint not null default 42 check (width in (32,42,48)),
  drawer boolean not null default false,
  auto_print boolean not null default true
);
alter table pos_printers enable row level security;
create policy printers_read on pos_printers for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy printers_write on pos_printers for all using (has_venue_role(venue_id, '{owner,manager}')) with check (has_venue_role(venue_id, '{owner,manager}'));

-- ---------------------------------------------------------------- stock
alter table menu_categories add column if not exists station text not null default 'kitchen' check (station in ('kitchen','bar','none'));
alter table menu_items add column if not exists auto_sold_out boolean not null default false;

create table if not exists stock_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  name text not null check (length(name) between 2 and 60),
  unit text not null check (unit in ('g','ml','pcs','portion')),
  on_hand bigint not null default 0 check (on_hand >= 0),
  par bigint not null default 0 check (par >= 0)
);
create table if not exists recipes (
  menu_item_id uuid not null references menu_items(id) on delete cascade,
  stock_item_id uuid not null references stock_items(id) on delete cascade,
  qty bigint not null check (qty > 0),
  primary key (menu_item_id, stock_item_id)
);
create table if not exists stock_movements (
  id bigint generated always as identity primary key,
  venue_id uuid not null references venues(id) on delete cascade,
  stock_item_id uuid not null references stock_items(id) on delete cascade,
  kind text not null check (kind in ('sale','receive','waste','count','return')),
  delta bigint not null,
  reason text,
  by_staff uuid references staff_members(id),
  at timestamptz not null default now()
);
alter table stock_items enable row level security;
alter table recipes enable row level security;
alter table stock_movements enable row level security;
create policy stock_read on stock_items for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy stock_write on stock_items for insert with check (has_venue_role(venue_id, '{owner,manager}'));
create policy stock_update_meta on stock_items for update using (has_venue_role(venue_id, '{owner,manager}'));
create policy recipes_read on recipes for select using (exists (select 1 from stock_items s where s.id = stock_item_id and has_venue_role(s.venue_id, '{owner,manager,cashier,waiter}')));
create policy recipes_write on recipes for all using (exists (select 1 from stock_items s where s.id = stock_item_id and has_venue_role(s.venue_id, '{owner,manager}')))
  with check (exists (select 1 from stock_items s where s.id = stock_item_id and has_venue_role(s.venue_id, '{owner,manager}')));
create policy moves_read on stock_movements for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));

/** Dishes that can't be made go off; dishes we switched off come back. Manual 86s are left alone. */
create or replace function stock_refresh(p_venue uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  with can as (
    select r.menu_item_id, bool_and(s.on_hand >= r.qty) as ok
    from recipes r join stock_items s on s.id = r.stock_item_id where s.venue_id = p_venue group by r.menu_item_id
  )
  update menu_items i set
    available = case when not can.ok then false when i.auto_sold_out then true else i.available end,
    auto_sold_out = case when not can.ok and i.available then true when not can.ok then i.auto_sold_out else false end
  from can where i.id = can.menu_item_id and (not can.ok or i.auto_sold_out);
end $$;

create or replace function stock_consume(p_venue uuid, p_item uuid, p_qty int, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select rc.stock_item_id, rc.qty * p_qty as use from recipes rc join stock_items s on s.id = rc.stock_item_id where rc.menu_item_id = p_item and s.venue_id = p_venue loop
    update stock_items set on_hand = greatest(0, on_hand - r.use) where id = r.stock_item_id;
    insert into stock_movements(venue_id, stock_item_id, kind, delta, reason, by_staff) values (p_venue, r.stock_item_id, 'sale', -r.use, p_ref, my_staff_id(p_venue));
  end loop;
  perform stock_refresh(p_venue);
end $$;

create or replace function stock_adjust(p_item uuid, p_kind text, p_qty bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = public as $$
declare s stock_items; delta bigint;
begin
  select * into s from stock_items where id = p_item for update;
  if s.id is null or not has_venue_role(s.venue_id, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if p_kind not in ('receive','waste','count') or p_qty < 0 or (p_kind <> 'count' and p_qty = 0) then raise exception 'INVALID_INPUT'; end if;
  if p_kind in ('waste','count') and length(coalesce(trim(p_reason), '')) < 3 then raise exception 'INVALID_INPUT'; end if;
  delta := case p_kind when 'receive' then p_qty when 'waste' then -least(p_qty, s.on_hand) else p_qty - s.on_hand end;
  update stock_items set on_hand = on_hand + delta where id = p_item;
  insert into stock_movements(venue_id, stock_item_id, kind, delta, reason, by_staff) values (s.venue_id, p_item, p_kind, delta, nullif(trim(p_reason), ''), my_staff_id(s.venue_id));
  perform stock_refresh(s.venue_id);
  return s.on_hand + delta;
end $$;

-- ---------------------------------------------------------------- register
/** Recomputes a ticket's totals from its lines, the venue's charges and VAT, and its order discount. */
create or replace function pos_recompute(p_bill uuid) returns bills
language plpgsql security definer set search_path = public as $$
declare b bills; v venues; sub bigint; disc bigint := 0; od jsonb; base bigint; ch bigint := 0; vat_base bigint; r jsonb; amt bigint; vat bigint; total bigint;
begin
  select * into b from bills where id = p_bill;
  select * into v from venues where id = b.venue_id;
  select coalesce(sum(line_total_minor), 0) into sub from bill_items where bill_id = p_bill and not voided;
  select order_discount into od from pos_tickets where bill_id = p_bill;
  if od is not null then
    disc := case od->>'kind' when 'comp' then sub when 'pct' then least(sub, mul_bp(sub, (od->>'value')::int)) else least(sub, (od->>'value')::bigint) end;
  end if;
  base := greatest(0, sub - disc);
  vat_base := base;
  for r in select * from jsonb_array_elements(v.charges) loop
    amt := mul_bp(base, (r->>'rate_bp')::int);
    ch := ch + amt;
    if coalesce((r->>'vatable')::boolean, true) then vat_base := vat_base + amt; end if;
  end loop;
  if v.prices_include_vat then
    total := base + ch;
    vat := half_even(vat_base::numeric * v.vat_rate_bp / (10000 + v.vat_rate_bp));
  else
    vat := mul_bp(vat_base, v.vat_rate_bp);
    total := base + ch + vat;
  end if;
  return apply_bill_totals(p_bill, sub, ch, disc, vat, total);
end $$;

create or replace function pos_open_ticket(p_venue uuid, p_kind text, p_table uuid, p_guests int, p_label text) returns uuid
language plpgsql security definer set search_path = public as $$
declare bid uuid; t tables; v venues;
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier,waiter}') then raise exception 'FORBIDDEN'; end if;
  select * into v from venues where id = p_venue;
  if p_kind = 'dine_in' then
    select * into t from tables where id = p_table and venue_id = p_venue;
    if t.id is null then raise exception 'NOT_FOUND'; end if;
    select id into bid from bills where table_id = p_table and status in ('open','part_paid','needs_attention');
    if bid is null then
      insert into bills(org_id, venue_id, table_id, currency) values (v.org_id, p_venue, p_table, v.currency) returning id into bid;
    end if;
    insert into pos_tickets(bill_id, org_id, venue_id, kind, label, guests, opened_by)
    values (bid, v.org_id, p_venue, 'dine_in', 'Table ' || t.label, greatest(1, least(30, coalesce(p_guests, 1))), my_staff_id(p_venue))
    on conflict (bill_id) do nothing;
  elsif p_kind in ('takeaway','quick') then
    insert into bills(org_id, venue_id, table_id, currency) values (v.org_id, p_venue, null, v.currency) returning id into bid;
    insert into pos_tickets(bill_id, org_id, venue_id, kind, label, opened_by)
    values (bid, v.org_id, p_venue, p_kind, left(coalesce(nullif(trim(p_label), ''), initcap(p_kind)), 60), my_staff_id(p_venue));
  else raise exception 'INVALID_INPUT';
  end if;
  return bid;
end $$;

/** Prices the line from the live menu (client prices are never trusted), validates modifiers. */
create or replace function pos_add_line(p_bill uuid, p_item uuid, p_modifiers uuid[], p_qty int, p_note text, p_seat int, p_course int) returns uuid
language plpgsql security definer set search_path = public as $$
declare b bills; it menu_items; cat menu_categories; unit bigint; g record; lid uuid; mods jsonb;
begin
  select * into b from bills where id = p_bill for update;
  if b.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if b.status not in ('open','part_paid','needs_attention') then raise exception 'BILL_NOT_PAYABLE'; end if;
  if p_qty not between 1 and 20 then raise exception 'INVALID_INPUT'; end if;
  select i.* into it from menu_items i join menu_categories c on c.id = i.category_id join menus m on m.id = c.menu_id where i.id = p_item and m.venue_id = b.venue_id;
  if it.id is null or not it.available then raise exception 'ITEM_UNAVAILABLE'; end if;
  select * into cat from menu_categories where id = it.category_id;
  if exists (select 1 from unnest(coalesce(p_modifiers, '{}')) mid where not exists (
      select 1 from modifiers x join modifier_groups mg on mg.id = x.group_id where x.id = mid and mg.item_id = p_item and x.available))
  then raise exception 'ITEM_UNAVAILABLE'; end if;
  for g in select mg.id, mg.min_select, mg.max_select, (select count(*) from modifiers x where x.group_id = mg.id and x.id = any(coalesce(p_modifiers, '{}'))) as picked
           from modifier_groups mg where mg.item_id = p_item loop
    if g.picked < g.min_select or g.picked > g.max_select then raise exception 'ITEM_UNAVAILABLE'; end if;
  end loop;
  select it.price_minor + coalesce(sum(x.price_delta_minor), 0), coalesce(jsonb_agg(jsonb_build_object('name', x.name_i18n->>'en', 'price_delta_minor', x.price_delta_minor)) filter (where x.id is not null), '[]')
    into unit, mods from modifiers x where x.id = any(coalesce(p_modifiers, '{}'));
  insert into bill_items(org_id, bill_id, name, name_ar, qty, unit_price_minor, line_total_minor, modifiers, menu_item_id, seat, course, station, line_state)
  values (b.org_id, p_bill, it.name_i18n->>'en', it.name_i18n->>'ar', p_qty, unit, unit * p_qty, mods || case when nullif(trim(p_note), '') is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('name', 'Note: ' || left(trim(p_note), 140), 'price_delta_minor', 0)) end,
          p_item, p_seat, greatest(1, least(5, coalesce(p_course, 1))), cat.station, 'new')
  returning id into lid;
  perform pos_recompute(p_bill);
  return lid;
end $$;

/** PIN check for approvals inside other functions (same hashing as pos_check_pin). */
create or replace function pos_approver_role(p_venue uuid, p_pin text) returns staff_role
language plpgsql security definer set search_path = public, extensions as $$
declare r staff_role;
begin
  if p_pin is null then return null; end if;
  select (select ro.role from staff_roles ro where ro.staff_id = s.id and (ro.venue_id = p_venue or ro.venue_id is null)
          order by array_position(array['owner','manager','cashier','waiter']::staff_role[], ro.role) limit 1) into r
  from staff_pins sp join staff_members s on s.id = sp.staff_id and s.active join venues v on v.id = p_venue and v.org_id = s.org_id
  where (sp.locked_until is null or sp.locked_until < now()) and sp.pin_hash = crypt(p_pin, sp.pin_hash) limit 1;
  return r;
end $$;

create or replace function pos_void_line(p_line uuid, p_reason text, p_approver_pin text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l bill_items; b bills; ap staff_role;
begin
  select * into l from bill_items where id = p_line for update;
  select * into b from bills where id = l.bill_id;
  if l.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if l.voided then return; end if;
  if l.claimed_qty > 0 then raise exception 'ITEM_UNAVAILABLE'; end if;
  if length(coalesce(trim(p_reason), '')) < 3 then raise exception 'INVALID_INPUT'; end if;
  if l.line_state <> 'new' and not has_venue_role(b.venue_id, '{owner,manager}') then
    ap := pos_approver_role(b.venue_id, p_approver_pin);
    if ap is null or ap not in ('owner','manager') then raise exception 'FORBIDDEN'; end if;
  end if;
  update bill_items set voided = true, line_state = 'void' where id = p_line;
  update kitchen_tickets set items = (select jsonb_agg(case when e->>'name' = l.name then e || jsonb_build_object('note', 'VOID: ' || trim(p_reason)) else e end) from jsonb_array_elements(items) e)
    where bill_id = l.bill_id and bumped_at is null;
  perform pos_recompute(l.bill_id);
end $$;

create or replace function pos_discount_line(p_line uuid, p_discount jsonb, p_approver_pin text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l bill_items; b bills; ap staff_role; small boolean; disc bigint; gross bigint;
begin
  select * into l from bill_items where id = p_line for update;
  select * into b from bills where id = l.bill_id;
  if l.id is null or l.voided or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if l.claimed_qty > 0 then raise exception 'ITEM_UNAVAILABLE'; end if;
  gross := l.unit_price_minor * l.qty;
  if p_discount is not null then
    if length(coalesce(p_discount->>'reason', '')) < 3 or p_discount->>'kind' not in ('pct','amount','comp') then raise exception 'INVALID_INPUT'; end if;
    small := p_discount->>'kind' = 'pct' and (p_discount->>'value')::int <= 1000;
    if not has_venue_role(b.venue_id, case when small then '{owner,manager,cashier}'::staff_role[] else '{owner,manager}'::staff_role[] end) then
      ap := pos_approver_role(b.venue_id, p_approver_pin);
      if ap is null or (small and ap not in ('owner','manager','cashier')) or (not small and ap not in ('owner','manager')) then raise exception 'FORBIDDEN'; end if;
    end if;
    disc := case p_discount->>'kind' when 'comp' then gross when 'pct' then least(gross, mul_bp(gross, (p_discount->>'value')::int)) else least(gross, (p_discount->>'value')::bigint) end;
  else disc := 0;
  end if;
  update bill_items set discount = p_discount, line_total_minor = gross - disc where id = p_line;
  perform pos_recompute(l.bill_id);
end $$;

/** Send: new lines go to their station as kitchen tickets (course 2+ waits until fired); stock is used. */
create or replace function pos_send(p_bill uuid) returns setof kitchen_tickets
language plpgsql security definer set search_path = public as $$
declare b bills; t pos_tickets; g record; k kitchen_tickets; l record;
begin
  select * into b from bills where id = p_bill for update;
  if b.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  select * into t from pos_tickets where bill_id = p_bill;
  for g in
    select station, course, jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'modifiers', (select coalesce(jsonb_agg(m->>'name'), '[]') from jsonb_array_elements(modifiers) m where (m->>'price_delta_minor')::bigint >= 0), 'note', null, 'seat', seat) order by created_at) as items,
           array_agg(id) as ids
    from bill_items where bill_id = p_bill and not voided and line_state in ('new','held') and station in ('kitchen','bar')
      and (course = 1 or course = any(coalesce(t.fired_courses, '{1}')))
    group by station, course
  loop
    insert into kitchen_tickets(org_id, venue_id, bill_id, station, course, label, items)
    values (b.org_id, b.venue_id, p_bill, g.station, g.course, coalesce(t.label, 'Ticket'), g.items) returning * into k;
    update bill_items set line_state = 'sent', sent_at = now() where id = any(g.ids);
    for l in select menu_item_id, qty from bill_items where id = any(g.ids) and menu_item_id is not null loop
      perform stock_consume(b.venue_id, l.menu_item_id, l.qty::int, k.label);
    end loop;
    return next k;
  end loop;
  update bill_items set line_state = case when station = 'none' then 'sent' else 'held' end
    where bill_id = p_bill and not voided and line_state = 'new';
end $$;

create or replace function pos_fire_course(p_bill uuid, p_course int) returns setof kitchen_tickets
language plpgsql security definer set search_path = public as $$
begin
  update pos_tickets set fired_courses = array(select distinct unnest(fired_courses || p_course::smallint)) where bill_id = p_bill;
  update bill_items set line_state = 'new' where bill_id = p_bill and line_state = 'held' and course = p_course;
  return query select * from pos_send(p_bill);
end $$;

/** Cash on the register: needs an open shift; one payment per idempotency key; amount never above what is left. */
create or replace function pos_pay_cash(p_bill uuid, p_amount bigint, p_idem text) returns payment_attempts
language plpgsql security definer set search_path = public as $$
declare b bills; a payment_attempts; left_ bigint;
begin
  select * into b from bills where id = p_bill for update;
  if b.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  select * into a from payment_attempts where venue_id = b.venue_id and idempotency_key = p_idem;
  if a.id is not null then return a; end if;
  if not exists (select 1 from pos_shifts where venue_id = b.venue_id and closed_at is null) then raise exception 'NO_OPEN_SHIFT'; end if;
  if b.status not in ('open','part_paid') then raise exception 'BILL_NOT_PAYABLE'; end if;
  left_ := b.total_minor - b.paid_minor - b.reserved_minor;
  if p_amount <= 0 or p_amount > left_ then raise exception 'EXCEEDS_REMAINING'; end if;
  insert into payment_attempts(org_id, venue_id, bill_id, channel, split_mode, idempotency_key, payer_user_id, bill_version, currency, share_minor, status, psp)
  values (b.org_id, b.venue_id, b.id, 'pos', (case when p_amount = left_ then 'full' else 'custom' end)::split_mode, p_idem, auth.uid(), b.version, b.currency, p_amount, 'reserved', 'cash')
  returning * into a;
  update bills set reserved_minor = reserved_minor + p_amount where id = b.id;
  perform capture_attempt(a.id, null, 'cash', null, null);
  select * into a from payment_attempts where id = a.id;
  return a;
end $$;

create or replace function pos_discount_ticket(p_bill uuid, p_discount jsonb, p_approver_pin text default null) returns void
language plpgsql security definer set search_path = public as $$
declare b bills; ap staff_role; small boolean;
begin
  select * into b from bills where id = p_bill;
  if b.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if p_discount is not null then
    if length(coalesce(p_discount->>'reason', '')) < 3 or p_discount->>'kind' not in ('pct','amount','comp') then raise exception 'INVALID_INPUT'; end if;
    small := p_discount->>'kind' = 'pct' and (p_discount->>'value')::int <= 1000;
    if not has_venue_role(b.venue_id, case when small then '{owner,manager,cashier}'::staff_role[] else '{owner,manager}'::staff_role[] end) then
      ap := pos_approver_role(b.venue_id, p_approver_pin);
      if ap is null or (small and ap not in ('owner','manager','cashier')) or (not small and ap not in ('owner','manager')) then raise exception 'FORBIDDEN'; end if;
    end if;
  end if;
  update pos_tickets set order_discount = p_discount where bill_id = p_bill;
  perform pos_recompute(p_bill);
end $$;

revoke all on function half_even(numeric), mul_bp(bigint,int) from public;
grant execute on function half_even(numeric), mul_bp(bigint,int) to authenticated, service_role;
revoke all on function venue_set_currency(uuid,text,int), stock_refresh(uuid), stock_consume(uuid,uuid,int,text), stock_adjust(uuid,text,bigint,text),
  pos_recompute(uuid), pos_open_ticket(uuid,text,uuid,int,text), pos_add_line(uuid,uuid,uuid[],int,text,int,int), pos_approver_role(uuid,text),
  pos_void_line(uuid,text,text), pos_discount_line(uuid,jsonb,text), pos_send(uuid), pos_fire_course(uuid,int), pos_pay_cash(uuid,bigint,text),
  pos_discount_ticket(uuid,jsonb,text) from public;
grant execute on function venue_set_currency(uuid,text,int), stock_adjust(uuid,text,bigint,text), pos_open_ticket(uuid,text,uuid,int,text),
  pos_add_line(uuid,uuid,uuid[],int,text,int,int), pos_void_line(uuid,text,text), pos_discount_line(uuid,jsonb,text), pos_send(uuid),
  pos_fire_course(uuid,int), pos_pay_cash(uuid,bigint,text), pos_discount_ticket(uuid,jsonb,text) to authenticated;
