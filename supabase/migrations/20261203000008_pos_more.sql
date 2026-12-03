-- Receipt numbers (tax invoices) for every captured payment, plus the remaining register functions.

-- ---------------------------------------------------------------- receipt numbering
-- Gap-free per-venue sequence: a counter row locked per venue (sequences can skip numbers on rollback).
create table if not exists receipt_counters (venue_id uuid primary key references venues(id) on delete cascade, last bigint not null default 0);
alter table receipt_counters enable row level security;  -- functions only

create or replace function issue_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare n bigint; prefix text;
begin
  if new.status = 'captured' and old.status is distinct from 'captured' then
    insert into receipt_counters(venue_id, last) values (new.venue_id, 1)
      on conflict (venue_id) do update set last = receipt_counters.last + 1 returning last into n;
    select upper(left(regexp_replace(slug::text, '[^A-Za-z0-9]', '', 'g'), 3)) into prefix from venues where id = new.venue_id;
    insert into receipts(org_id, venue_id, attempt_id, number) values (new.org_id, new.venue_id, new.id, coalesce(nullif(prefix, ''), 'RCP') || '-' || lpad(n::text, 6, '0'))
      on conflict (attempt_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_issue_receipt on payment_attempts;
create trigger trg_issue_receipt after update of status on payment_attempts for each row execute function issue_receipt();

-- ---------------------------------------------------------------- register: qty, meta, move
create or replace function pos_set_qty(p_line uuid, p_qty int) returns void
language plpgsql security definer set search_path = public as $$
declare l bill_items; b bills;
begin
  select * into l from bill_items where id = p_line for update;
  select * into b from bills where id = l.bill_id;
  if l.id is null or l.voided or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if p_qty not between 1 and 20 then raise exception 'INVALID_INPUT'; end if;
  if p_qty < l.claimed_qty then raise exception 'ITEM_UNAVAILABLE'; end if;
  if l.line_state = 'sent' then
    if p_qty < l.qty then raise exception 'FORBIDDEN'; end if; -- already cooking: void with a reason instead
    if p_qty > l.qty then -- more of it: a new line so the kitchen gets a ticket for the extra
      insert into bill_items(org_id, bill_id, name, name_ar, qty, unit_price_minor, line_total_minor, modifiers, menu_item_id, seat, course, station, line_state)
      values (l.org_id, l.bill_id, l.name, l.name_ar, p_qty - l.qty, l.unit_price_minor, l.unit_price_minor * (p_qty - l.qty), l.modifiers, l.menu_item_id, l.seat, l.course, l.station, 'new');
    end if;
  else
    update bill_items set qty = p_qty, line_total_minor = unit_price_minor * p_qty - case
      when discount is null then 0 when discount->>'kind' = 'comp' then unit_price_minor * p_qty
      when discount->>'kind' = 'pct' then least(unit_price_minor * p_qty, mul_bp(unit_price_minor * p_qty, (discount->>'value')::int))
      else least(unit_price_minor * p_qty, (discount->>'value')::bigint) end
    where id = p_line;
  end if;
  perform pos_recompute(l.bill_id);
end $$;

create or replace function pos_set_line_meta(p_line uuid, p_seat int, p_course int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare l bill_items; b bills;
begin
  select * into l from bill_items where id = p_line for update;
  select * into b from bills where id = l.bill_id;
  if l.id is null or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if l.line_state = 'sent' and p_course is not null and p_course <> l.course then raise exception 'FORBIDDEN'; end if;
  update bill_items set seat = case when p_seat is null then seat when p_seat = 0 then null else greatest(1, least(30, p_seat)) end,
    course = coalesce(greatest(1, least(5, p_course)), course),
    modifiers = case when p_note is null then modifiers else
      (select coalesce(jsonb_agg(m), '[]') from jsonb_array_elements(modifiers) m where not (m->>'name' like 'Note: %'))
      || case when trim(p_note) = '' then '[]'::jsonb else jsonb_build_array(jsonb_build_object('name', 'Note: ' || left(trim(p_note), 140), 'price_delta_minor', 0)) end end
  where id = p_line;
end $$;

create or replace function pos_move_ticket(p_bill uuid, p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b bills; t tables;
begin
  select * into b from bills where id = p_bill for update;
  select * into t from tables where id = p_table;
  if b.id is null or t.venue_id is distinct from b.venue_id or not has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  if b.reserved_minor > 0 then raise exception 'BILL_NOT_PAYABLE'; end if;
  if exists (select 1 from bills where table_id = p_table and status in ('open','part_paid','needs_attention')) then raise exception 'INVALID_INPUT'; end if;
  update bills set table_id = p_table, version = version + 1 where id = p_bill;
  update pos_tickets set kind = 'dine_in', label = 'Table ' || t.label where bill_id = p_bill;
  update kitchen_tickets set label = 'Table ' || t.label where bill_id = p_bill;
end $$;

revoke all on function issue_receipt(), pos_set_qty(uuid,int), pos_set_line_meta(uuid,int,int,text), pos_move_ticket(uuid,uuid) from public;
grant execute on function pos_set_qty(uuid,int), pos_set_line_meta(uuid,int,int,text), pos_move_ticket(uuid,uuid) to authenticated;

-- countertop / handheld readers from the payment partner (Stripe Terminal, etc.) next to phone SoftPOS
alter table terminal_devices drop constraint if exists terminal_devices_platform_check;
alter table terminal_devices add constraint terminal_devices_platform_check check (platform in ('ios','android','reader'));
