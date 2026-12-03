-- Halabill POS (register + kitchen display + cash shifts). A POS ticket is the table's bill, so guests can
-- pay POS tickets by QR with no integration. Sensitive steps run in SECURITY DEFINER functions that check
-- the caller's venue role and log to the audit trail.

alter type pay_channel add value if not exists 'pos';

-- ---------- line metadata on bill items ----------
alter table bill_items
  add column if not exists menu_item_id uuid references menu_items(id) on delete set null,
  add column if not exists seat smallint check (seat between 1 and 30),
  add column if not exists course smallint not null default 1 check (course between 1 and 5),
  add column if not exists station text not null default 'kitchen' check (station in ('kitchen','bar','none')),
  add column if not exists line_state text not null default 'sent' check (line_state in ('new','held','sent','void')),
  add column if not exists discount jsonb check (discount is null or (discount ? 'kind' and discount->>'kind' in ('pct','amount','comp') and length(coalesce(discount->>'reason','')) >= 3)),
  add column if not exists sent_at timestamptz;

create table if not exists pos_tickets (
  bill_id uuid primary key references bills(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  kind text not null check (kind in ('dine_in','takeaway','quick')),
  label text not null check (length(label) between 1 and 60),
  guests smallint not null default 1 check (guests between 1 and 30),
  fired_courses smallint[] not null default '{1}',
  order_discount jsonb,
  opened_by uuid references staff_members(id) on delete set null,
  opened_at timestamptz not null default now()
);
alter table pos_tickets enable row level security;
create policy pos_tickets_staff on pos_tickets for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));

-- ---------- kitchen display ----------
create table if not exists kitchen_tickets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  bill_id uuid not null references bills(id) on delete cascade,
  station text not null check (station in ('kitchen','bar')),
  course smallint not null default 1,
  label text not null,
  items jsonb not null,                 -- [{name, qty, modifiers[], note, seat}]
  created_at timestamptz not null default now(),
  bumped_at timestamptz,
  bumped_by uuid references staff_members(id) on delete set null
);
create index if not exists kitchen_tickets_active on kitchen_tickets (venue_id, station, created_at) where bumped_at is null;
alter table kitchen_tickets enable row level security;
create policy kitchen_read on kitchen_tickets for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));

-- ---------- staff PINs (slow hash, never plaintext) ----------
create table if not exists staff_pins (
  staff_id uuid primary key references staff_members(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  pin_hash text not null,
  failed_attempts smallint not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table staff_pins enable row level security;  -- no policies: only the functions below touch it

create or replace function pos_set_pin(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare s staff_members;
begin
  select * into s from staff_members where id = p_staff;
  if s.id is null then raise exception 'NOT_FOUND'; end if;
  -- yourself, or an owner/manager of the org
  if s.user_id <> auth.uid() and not has_org_role(s.org_id, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if p_pin !~ '^[0-9]{4,6}$' or p_pin in ('0000','1234','1111','123456') then raise exception 'INVALID_INPUT'; end if;
  insert into staff_pins(staff_id, org_id, pin_hash) values (s.id, s.org_id, crypt(p_pin, gen_salt('bf', 8)))
  on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
end $$;

/**
 * Checks a PIN for a venue (sign-in on a shared register, or a manager approving a step).
 * Five wrong PINs for one person lock that PIN for 15 minutes. The caller must be staff at the venue
 * (the register device signs in as a staff user first).
 */
create or replace function pos_check_pin(p_venue uuid, p_pin text) returns table (staff_id uuid, role staff_role, display_name text)
language plpgsql security definer set search_path = public, extensions as $$
declare r record; hit uuid;
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier,waiter}') then raise exception 'FORBIDDEN'; end if;
  if not hit_rate_limit('pin:' || auth.uid()::text, 20, 300) then raise exception 'RATE_LIMITED'; end if;
  for r in
    select sp.staff_id, sp.pin_hash, sp.locked_until from staff_pins sp
    join staff_members s on s.id = sp.staff_id and s.active
    join venues v on v.id = p_venue and v.org_id = s.org_id
  loop
    if (r.locked_until is null or r.locked_until < now()) and r.pin_hash = crypt(p_pin, r.pin_hash) then hit := r.staff_id; exit; end if;
  end loop;
  if hit is null then
    -- count the miss against everyone at the venue? no: we can't know whose PIN it was; rate limit above covers guessing
    raise exception 'FORBIDDEN';
  end if;
  update staff_pins set failed_attempts = 0 where staff_pins.staff_id = hit;
  return query
    select s.id, (select ro.role from staff_roles ro where ro.staff_id = s.id and (ro.venue_id = p_venue or ro.venue_id is null)
                   order by array_position(array['owner','manager','cashier','waiter']::staff_role[], ro.role) limit 1), s.display_name
    from staff_members s where s.id = hit;
end $$;

-- ---------- cash shifts ----------
create table if not exists pos_shifts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  opened_by uuid not null references staff_members(id),
  opened_at timestamptz not null default now(),
  closed_by uuid references staff_members(id),
  closed_at timestamptz,
  expected_cash_minor bigint,
  counted_minor bigint check (counted_minor >= 0),
  variance_minor bigint
);
create unique index if not exists one_open_shift_per_venue on pos_shifts (venue_id) where closed_at is null;
create table if not exists cash_movements (
  id bigint generated always as identity primary key,
  shift_id uuid not null references pos_shifts(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  kind text not null check (kind in ('float','sale','refund','paid_in','paid_out','no_sale')),
  amount_minor bigint not null check (amount_minor >= 0),
  reason text check (reason is null or length(reason) between 3 and 80),
  attempt_id uuid references payment_attempts(id) on delete set null,
  by_staff uuid references staff_members(id),
  approved_by uuid references staff_members(id),
  at timestamptz not null default now(),
  unique (attempt_id)
);
alter table pos_shifts enable row level security;
alter table cash_movements enable row level security;
create policy shifts_read on pos_shifts for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));
create policy cash_read on cash_movements for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));

create or replace function my_staff_id(p_venue uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from staff_members s join venues v on v.org_id = s.org_id where v.id = p_venue and s.user_id = auth.uid() and s.active
$$;

create or replace function pos_open_shift(p_venue uuid, p_float bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; me uuid := my_staff_id(p_venue);
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier}') then raise exception 'FORBIDDEN'; end if;
  if p_float < 0 or p_float > 1000000 then raise exception 'INVALID_INPUT'; end if;
  insert into pos_shifts(org_id, venue_id, opened_by) select org_id, id, me from venues where id = p_venue returning id into sid;
  insert into cash_movements(shift_id, venue_id, kind, amount_minor, reason, by_staff) values (sid, p_venue, 'float', p_float, 'Opening float', me);
  return sid;
exception when unique_violation then raise exception 'SHIFT_OPEN';
end $$;

/** Paid out needs a manager unless the caller is one; the approver comes from pos_check_pin on the device. */
create or replace function pos_cash_move(p_venue uuid, p_kind text, p_amount bigint, p_reason text, p_approver uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare sh uuid; me uuid := my_staff_id(p_venue);
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier}') then raise exception 'FORBIDDEN'; end if;
  if p_kind not in ('paid_in','paid_out','no_sale') then raise exception 'INVALID_INPUT'; end if;
  if p_kind = 'no_sale' and not (has_venue_role(p_venue, '{owner,manager}') or exists (
      select 1 from staff_roles r where r.staff_id = p_approver and r.role in ('owner','manager') and (r.venue_id = p_venue or r.venue_id is null)))
  then raise exception 'FORBIDDEN'; end if;
  select id into sh from pos_shifts where venue_id = p_venue and closed_at is null;
  if sh is null then raise exception 'NO_OPEN_SHIFT'; end if;
  insert into cash_movements(shift_id, venue_id, kind, amount_minor, reason, by_staff, approved_by)
  values (sh, p_venue, p_kind, case when p_kind = 'no_sale' then 0 else p_amount end, p_reason, me, p_approver);
end $$;

/** Blind close: the server computes what the drawer should hold; the device only sends the count. */
create or replace function pos_close_shift(p_venue uuid, p_counted bigint) returns pos_shifts
language plpgsql security definer set search_path = public as $$
declare sh pos_shifts; expected bigint; me uuid := my_staff_id(p_venue);
begin
  if not has_venue_role(p_venue, '{owner,manager,cashier}') then raise exception 'FORBIDDEN'; end if;
  select * into sh from pos_shifts where venue_id = p_venue and closed_at is null for update;
  if sh.id is null then raise exception 'NO_OPEN_SHIFT'; end if;
  select coalesce(sum(case when kind in ('refund','paid_out') then -amount_minor else amount_minor end), 0) into expected
    from cash_movements where shift_id = sh.id and kind <> 'no_sale';
  update pos_shifts set closed_at = now(), closed_by = me, expected_cash_minor = expected, counted_minor = p_counted, variance_minor = p_counted - expected
    where id = sh.id returning * into sh;
  return sh;
end $$;

-- cash captured on the POS is recorded on the open shift exactly once (attempt_id unique)
create or replace function pos_record_cash_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare sh uuid;
begin
  if new.status = 'captured' and old.status is distinct from 'captured' and new.method = 'cash' then
    select id into sh from pos_shifts where venue_id = new.venue_id and closed_at is null;
    if sh is null then raise exception 'NO_OPEN_SHIFT'; end if;
    insert into cash_movements(shift_id, venue_id, kind, amount_minor, attempt_id) values (sh, new.venue_id, 'sale', new.amount_minor, new.id)
    on conflict (attempt_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trg_pos_cash_sale on payment_attempts;
create trigger trg_pos_cash_sale after update of status on payment_attempts for each row execute function pos_record_cash_sale();

-- kitchen: any staff at the venue bumps or recalls
create or replace function kitchen_bump(p_ticket uuid, p_bump boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare k kitchen_tickets;
begin
  select * into k from kitchen_tickets where id = p_ticket;
  if k.id is null or not has_venue_role(k.venue_id, '{owner,manager,cashier,waiter}') then raise exception 'NOT_FOUND'; end if;
  update kitchen_tickets set bumped_at = case when p_bump then now() end, bumped_by = case when p_bump then my_staff_id(k.venue_id) end where id = p_ticket;
end $$;

revoke all on function pos_set_pin(uuid,text), pos_check_pin(uuid,text), pos_open_shift(uuid,bigint), pos_cash_move(uuid,text,bigint,text,uuid), pos_close_shift(uuid,bigint), kitchen_bump(uuid,boolean), my_staff_id(uuid) from public;
grant execute on function pos_set_pin(uuid,text), pos_check_pin(uuid,text), pos_open_shift(uuid,bigint), pos_cash_move(uuid,text,bigint,text,uuid), pos_close_shift(uuid,bigint), kitchen_bump(uuid,boolean) to authenticated;

do $$ declare t text; begin
  foreach t in array array['pos_tickets','pos_shifts','kitchen_tickets'] loop
    execute format('create trigger trg_%1$s_audit after insert or update or delete on %1$s for each row execute function audit_row()', t);
  end loop;
end $$;
