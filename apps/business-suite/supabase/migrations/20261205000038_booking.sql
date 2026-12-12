-- Booking and appointments: services, staff with weekly shifts and time off, optional rooms/equipment, a slot engine, bookings with cancel/reschedule/check-in/complete/no-show,
-- a public booking page with a private manage link, and a waitlist that offers freed slots (first to accept gets it). All times are Asia/Dubai; money in fils.
-- Permission object "booking": read, create (book, change a booking), edit (check in, complete, no-show, waitlist). Setup (services, staff, shifts, closures, page) is for administrators.
create table booking_setting (
  company_id uuid primary key references company(id) on delete cascade, slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'), enabled boolean not null default false,
  title_en text not null default '' check (length(title_en) <= 120), title_ar text not null default '' check (length(title_ar) <= 120),
  grid_min int not null default 15 check (grid_min in (5, 10, 15, 20, 30, 60)), cutoff_hours int not null default 4 check (cutoff_hours between 0 and 168), grace_min int not null default 15 check (grace_min between 0 and 240)
);
create table booking_resource (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80), capacity int not null default 1 check (capacity between 1 and 50), active boolean not null default true
);
create table booking_service (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name_en text not null check (length(btrim(name_en)) between 1 and 120), name_ar text not null default '' check (length(name_ar) <= 120),
  description_en text not null default '' check (length(description_en) <= 1000), duration_min int not null check (duration_min between 5 and 480 and duration_min % 5 = 0),
  buffer_before_min int not null default 0 check (buffer_before_min between 0 and 120 and buffer_before_min % 5 = 0), buffer_after_min int not null default 0 check (buffer_after_min between 0 and 120 and buffer_after_min % 5 = 0),
  price_fils bigint not null default 0 check (price_fils between 0 and 100000000), deposit_kind text not null default 'none' check (deposit_kind in ('none', 'fixed', 'percent')), deposit_value bigint not null default 0 check (deposit_value >= 0),
  min_notice_min int not null default 60 check (min_notice_min between 0 and 20160), max_advance_days int not null default 60 check (max_advance_days between 1 and 365), max_per_day int check (max_per_day between 1 and 1000),
  resource_id uuid references booking_resource(id) on delete set null, is_public boolean not null default true, active boolean not null default true, color text not null default '#2f6fb3' check (color ~ '^#[0-9a-fA-F]{6}$'),
  check (deposit_kind <> 'percent' or deposit_value <= 100), version int not null default 1
);
create table booking_staff (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80),
  user_id uuid references user_profile(id) on delete set null, active boolean not null default true
);
create table booking_staff_service (staff_id uuid not null references booking_staff(id) on delete cascade, service_id uuid not null references booking_service(id) on delete cascade, primary key (staff_id, service_id));
create table booking_shift (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, staff_id uuid not null references booking_staff(id) on delete cascade,
  weekday int not null check (weekday between 1 and 7), start_min int not null check (start_min between 0 and 1439), end_min int not null check (end_min between 1 and 1440), check (end_min > start_min)
);
create index on booking_shift (staff_id, weekday);
create table booking_time_off (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, staff_id uuid not null references booking_staff(id) on delete cascade,
  from_date date not null, to_date date not null, reason text not null default '' check (length(reason) <= 200), check (to_date >= from_date)
);
create table booking_closure (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, day date not null, reason text not null default '' check (length(reason) <= 200), unique (company_id, day));
create table booking_counter (company_id uuid not null references company(id) on delete cascade, year int not null, last int not null default 0, primary key (company_id, year));
create table booking (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null, service_id uuid not null references booking_service(id), staff_id uuid not null references booking_staff(id),
  resource_id uuid references booking_resource(id) on delete set null, contact_id uuid references contact(id) on delete set null,
  customer_name text not null check (length(btrim(customer_name)) between 1 and 120), customer_phone text not null default '' check (length(customer_phone) <= 40), customer_email text not null default '' check (length(customer_email) <= 254),
  starts_at timestamptz not null, ends_at timestamptz not null, block_start timestamptz not null, block_end timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')), channel text not null default 'staff' check (channel in ('staff', 'web', 'waitlist')),
  price_fils bigint not null default 0, deposit_fils bigint not null default 0, deposit_status text not null default 'none' check (deposit_status in ('none', 'due', 'paid')),
  notes text not null default '' check (length(notes) <= 1000), manage_token text not null unique check (manage_token ~ '^[0-9a-f]{32}$'), idempotency_key text, created_by uuid references user_profile(id) on delete set null,
  reminded_24_at timestamptz, reminded_1_at timestamptz, checked_in_at timestamptz, completed_at timestamptz, cancelled_at timestamptz, cancel_reason text not null default '' check (length(cancel_reason) <= 300), created_at timestamptz not null default now(),
  unique (company_id, number), unique (company_id, idempotency_key), check (ends_at > starts_at)
);
create index on booking (company_id, starts_at); create index on booking (staff_id, starts_at);
create table booking_waitlist (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, service_id uuid not null references booking_service(id) on delete cascade,
  customer_name text not null check (length(btrim(customer_name)) between 1 and 120), customer_phone text not null default '' check (length(customer_phone) <= 40), customer_email text not null default '' check (length(customer_email) <= 254),
  from_date date not null, to_date date not null, staff_id uuid references booking_staff(id) on delete set null, status text not null default 'waiting' check (status in ('waiting', 'booked', 'expired', 'removed')), created_at timestamptz not null default now(), check (to_date >= from_date)
);
create table booking_offer (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, waitlist_id uuid not null references booking_waitlist(id) on delete cascade, service_id uuid not null references booking_service(id) on delete cascade,
  staff_id uuid not null references booking_staff(id) on delete cascade, starts_at timestamptz not null, token text not null unique check (token ~ '^[0-9a-f]{32}$'), status text not null default 'offered' check (status in ('offered', 'accepted', 'gone', 'expired')),
  expires_at timestamptz not null, created_at timestamptz not null default now()
);
alter table booking_setting enable row level security; alter table booking_resource enable row level security; alter table booking_service enable row level security; alter table booking_staff enable row level security; alter table booking_staff_service enable row level security;
alter table booking_shift enable row level security; alter table booking_time_off enable row level security; alter table booking_closure enable row level security; alter table booking_counter enable row level security; alter table booking enable row level security; alter table booking_waitlist enable row level security; alter table booking_offer enable row level security;
revoke all on booking_setting, booking_resource, booking_service, booking_staff, booking_staff_service, booking_shift, booking_time_off, booking_closure, booking_counter, booking, booking_waitlist, booking_offer from anon, authenticated;
create trigger aud_booking_service after insert or update or delete on booking_service for each row execute function audit_row('booking_service');
create trigger aud_booking_staff after insert or update or delete on booking_staff for each row execute function audit_row('booking_staff');
create trigger aud_booking after insert or update on booking for each row execute function audit_row('booking');

alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed', 'campaign', 'ticket_received', 'ticket_reply', 'invoice_reminder', 'booking_confirmed', 'booking_reminder', 'booking_offer'));

-- views: staff with the booking right read everything (the manage token is part of a booking so staff can send the link)
create view booking_setting_v as select s.company_id, s.slug, s.enabled, s.title_en, s.title_ar, s.grid_min, s.cutoff_hours, s.grace_min from booking_setting s where s.company_id = current_company() and has_perm('booking', 'read');
create view booking_resource_v as select r.id, r.name, r.capacity, r.active from booking_resource r where r.company_id = current_company() and has_perm('booking', 'read');
create view booking_service_v as select s.id, s.name_en, s.name_ar, s.description_en, s.duration_min, s.buffer_before_min, s.buffer_after_min, s.price_fils, s.deposit_kind, s.deposit_value, s.min_notice_min, s.max_advance_days, s.max_per_day, s.resource_id, s.is_public, s.active, s.color, s.version,
  (select count(*) from booking b where b.service_id = s.id and b.starts_at > now() and b.status = 'confirmed')::int as upcoming from booking_service s where s.company_id = current_company() and has_perm('booking', 'read');
create view booking_staff_v as select t.id, t.name, t.user_id, t.active, coalesce((select jsonb_agg(x.service_id) from booking_staff_service x where x.staff_id = t.id), '[]'::jsonb) as service_ids,
  coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'start_min', h.start_min, 'end_min', h.end_min) order by h.weekday, h.start_min) from booking_shift h where h.staff_id = t.id), '[]'::jsonb) as shifts from booking_staff t where t.company_id = current_company() and has_perm('booking', 'read');
create view booking_time_off_v as select o.id, o.staff_id, o.from_date, o.to_date, o.reason from booking_time_off o where o.company_id = current_company() and has_perm('booking', 'read');
create view booking_closure_v as select c.id, c.day, c.reason from booking_closure c where c.company_id = current_company() and has_perm('booking', 'read');
create view booking_v as select b.id, b.number, b.service_id, b.staff_id, b.resource_id, b.contact_id, b.customer_name, b.customer_phone, b.customer_email, b.starts_at, b.ends_at, b.status, b.channel, b.price_fils, b.deposit_fils, b.deposit_status, b.notes, b.manage_token,
  b.checked_in_at, b.completed_at, b.cancelled_at, b.cancel_reason, b.created_at from booking b where b.company_id = current_company() and has_perm('booking', 'read');
create view booking_waitlist_v as select w.id, w.service_id, w.customer_name, w.customer_phone, w.customer_email, w.from_date, w.to_date, w.staff_id, w.status, w.created_at from booking_waitlist w where w.company_id = current_company() and has_perm('booking', 'read');
create view booking_offer_v as select o.id, o.waitlist_id, o.service_id, o.staff_id, o.starts_at, o.token, o.expires_at, case when o.status = 'offered' and o.expires_at < now() then 'expired' else o.status end as status, o.created_at from booking_offer o where o.company_id = current_company() and has_perm('booking', 'read');
grant select on booking_offer_v, booking_setting_v, booking_resource_v, booking_service_v, booking_staff_v, booking_time_off_v, booking_closure_v, booking_v, booking_waitlist_v to authenticated;

-- ---------------------------------------------------------------- setup (administrators)
create or replace function booking_need_admin() returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
create or replace function booking_setting_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin(); v_slug text := nullif(lower(btrim(coalesce(p ->> 'slug', ''))), '');
begin
  begin
    insert into booking_setting (company_id, slug, enabled, title_en, title_ar, grid_min, cutoff_hours, grace_min) values (v_cid, v_slug, coalesce((p ->> 'enabled')::boolean, false), coalesce(p ->> 'title_en', ''), coalesce(p ->> 'title_ar', ''), coalesce((p ->> 'grid_min')::int, 15), coalesce((p ->> 'cutoff_hours')::int, 4), coalesce((p ->> 'grace_min')::int, 15))
    on conflict (company_id) do update set slug = excluded.slug, enabled = excluded.enabled, title_en = excluded.title_en, title_ar = excluded.title_ar, grid_min = excluded.grid_min, cutoff_hours = excluded.cutoff_hours, grace_min = excluded.grace_min;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  if coalesce((p ->> 'enabled')::boolean, false) and v_slug is null then perform err('INVALID_INPUT', 'slug'); end if;
end $$;
create or replace function booking_resource_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin(); v_id uuid := p_id;
begin
  begin
    if p_id is null then insert into booking_resource (company_id, name, capacity, active) values (v_cid, btrim(coalesce(p ->> 'name', '')), coalesce((p ->> 'capacity')::int, 1), coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else update booking_resource set name = btrim(coalesce(p ->> 'name', '')), capacity = coalesce((p ->> 'capacity')::int, capacity), active = coalesce((p ->> 'active')::boolean, active) where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function booking_service_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin(); v_id uuid := p_id; v_res uuid := nullif(p ->> 'resource_id', '')::uuid;
begin
  if v_res is not null and not exists (select 1 from booking_resource where id = v_res and company_id = v_cid) then perform err('INVALID_INPUT', 'resource'); end if;
  begin
    if p_id is null then
      insert into booking_service (company_id, name_en, name_ar, description_en, duration_min, buffer_before_min, buffer_after_min, price_fils, deposit_kind, deposit_value, min_notice_min, max_advance_days, max_per_day, resource_id, is_public, active, color)
      values (v_cid, btrim(coalesce(p ->> 'name_en', '')), coalesce(p ->> 'name_ar', ''), coalesce(p ->> 'description_en', ''), (p ->> 'duration_min')::int, coalesce((p ->> 'buffer_before_min')::int, 0), coalesce((p ->> 'buffer_after_min')::int, 0), coalesce((p ->> 'price_fils')::bigint, 0), coalesce(p ->> 'deposit_kind', 'none'), coalesce((p ->> 'deposit_value')::bigint, 0),
        coalesce((p ->> 'min_notice_min')::int, 60), coalesce((p ->> 'max_advance_days')::int, 60), nullif(p ->> 'max_per_day', '')::int, v_res, coalesce((p ->> 'is_public')::boolean, true), coalesce((p ->> 'active')::boolean, true), coalesce(p ->> 'color', '#2f6fb3')) returning id into v_id;
    else
      update booking_service set name_en = btrim(coalesce(p ->> 'name_en', '')), name_ar = coalesce(p ->> 'name_ar', ''), description_en = coalesce(p ->> 'description_en', ''), duration_min = (p ->> 'duration_min')::int, buffer_before_min = coalesce((p ->> 'buffer_before_min')::int, 0), buffer_after_min = coalesce((p ->> 'buffer_after_min')::int, 0),
        price_fils = coalesce((p ->> 'price_fils')::bigint, 0), deposit_kind = coalesce(p ->> 'deposit_kind', 'none'), deposit_value = coalesce((p ->> 'deposit_value')::bigint, 0), min_notice_min = coalesce((p ->> 'min_notice_min')::int, 60), max_advance_days = coalesce((p ->> 'max_advance_days')::int, 60),
        max_per_day = nullif(p ->> 'max_per_day', '')::int, resource_id = v_res, is_public = coalesce((p ->> 'is_public')::boolean, true), active = coalesce((p ->> 'active')::boolean, true), color = coalesce(p ->> 'color', color), version = version + 1 where id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function booking_service_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin();
begin
  perform 1 from booking_service where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  if exists (select 1 from booking where service_id = p_id) then perform err('INVALID_STATE'); end if; -- a service with bookings can only be hidden
  delete from booking_service where id = p_id;
end $$;
create or replace function booking_staff_save(p_id uuid, p jsonb, p_services uuid[], p_shifts jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin(); v_id uuid := p_id; e jsonb; v_user uuid := nullif(p ->> 'user_id', '')::uuid;
begin
  if v_user is not null and not exists (select 1 from user_profile where id = v_user and company_id = v_cid) then perform err('INVALID_INPUT', 'user'); end if;
  if exists (select 1 from unnest(coalesce(p_services, '{}')) s where not exists (select 1 from booking_service where id = s and company_id = v_cid)) then perform err('INVALID_INPUT', 'services'); end if;
  if jsonb_typeof(coalesce(p_shifts, '[]')) <> 'array' or jsonb_array_length(coalesce(p_shifts, '[]')) > 70 then perform err('INVALID_INPUT', 'shifts'); end if;
  begin
    if p_id is null then insert into booking_staff (company_id, name, user_id, active) values (v_cid, btrim(coalesce(p ->> 'name', '')), v_user, coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else update booking_staff set name = btrim(coalesce(p ->> 'name', '')), user_id = v_user, active = coalesce((p ->> 'active')::boolean, active) where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
    delete from booking_staff_service where staff_id = v_id; insert into booking_staff_service (staff_id, service_id) select v_id, s from unnest(coalesce(p_services, '{}')) s on conflict do nothing;
    delete from booking_shift where staff_id = v_id;
    for e in select * from jsonb_array_elements(coalesce(p_shifts, '[]')) loop
      insert into booking_shift (company_id, staff_id, weekday, start_min, end_min) values (v_cid, v_id, (e ->> 'weekday')::int, (e ->> 'start_min')::int, (e ->> 'end_min')::int);
    end loop;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function booking_time_off_add(p_staff uuid, p_from date, p_to date, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin(); v_id uuid;
begin
  perform 1 from booking_staff where id = p_staff and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  begin insert into booking_time_off (company_id, staff_id, from_date, to_date, reason) values (v_cid, p_staff, p_from, p_to, coalesce(p_reason, '')) returning id into v_id; exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'dates'); end;
  return v_id;
end $$;
create or replace function booking_time_off_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from booking_time_off where id = p_id and company_id = booking_need_admin(); if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function booking_closure_set(p_day date, p_reason text, p_closed boolean) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := booking_need_admin();
begin
  if p_day is null then perform err('INVALID_INPUT', 'day'); end if;
  if p_closed then insert into booking_closure (company_id, day, reason) values (v_cid, p_day, coalesce(p_reason, '')) on conflict (company_id, day) do update set reason = excluded.reason; else delete from booking_closure where company_id = v_cid and day = p_day; end if;
end $$;

-- ---------------------------------------------------------------- the slot engine
create or replace function booking_slots_core(p_company uuid, p_service uuid, p_from date, p_to date, p_staff uuid, p_asof timestamptz default now()) returns table (slot_at timestamptz, slot_staff uuid, slot_end timestamptz) language plpgsql stable security definer set search_path = public as $$
declare s booking_service; st record; sh record; d date; t int; v_grid int := 15; v_start timestamptz; v_end timestamptz; v_bs timestamptz; v_be timestamptz; v_cap int;
begin
  select * into s from booking_service where id = p_service and company_id = p_company and active; if not found then return; end if;
  if p_to < p_from or p_to - p_from > 31 then perform err('INVALID_INPUT', 'range'); end if;
  select grid_min into v_grid from booking_setting where company_id = p_company; v_grid := coalesce(v_grid, 15);
  if s.resource_id is not null then select capacity into v_cap from booking_resource where id = s.resource_id and active; if v_cap is null then return; end if; end if;
  for d in select g::date from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g loop
    continue when exists (select 1 from booking_closure where company_id = p_company and day = d);
    continue when s.max_per_day is not null and (select count(*) from booking b where b.service_id = s.id and b.status in ('confirmed', 'checked_in', 'completed') and (b.starts_at at time zone 'Asia/Dubai')::date = d) >= s.max_per_day;
    for st in select bs.id from booking_staff bs join booking_staff_service ss on ss.staff_id = bs.id and ss.service_id = p_service where bs.company_id = p_company and bs.active and (p_staff is null or bs.id = p_staff) order by bs.name loop
      continue when exists (select 1 from booking_time_off o where o.staff_id = st.id and d between o.from_date and o.to_date);
      for sh in select start_min, end_min from booking_shift where staff_id = st.id and weekday = extract(isodow from d)::int order by start_min loop
        t := ceil(sh.start_min::numeric / v_grid)::int * v_grid;
        while t + s.duration_min <= sh.end_min loop
          v_start := (d::timestamp + make_interval(mins => t)) at time zone 'Asia/Dubai'; v_end := v_start + make_interval(mins => s.duration_min); v_bs := v_start - make_interval(mins => s.buffer_before_min); v_be := v_end + make_interval(mins => s.buffer_after_min);
          if v_start >= p_asof + make_interval(mins => s.min_notice_min) and v_start <= p_asof + make_interval(days => s.max_advance_days)
             and not exists (select 1 from booking b where b.staff_id = st.id and b.status in ('confirmed', 'checked_in', 'completed') and b.block_start < v_be and b.block_end > v_bs)
             and (v_cap is null or (select count(*) from booking b where b.resource_id = s.resource_id and b.status in ('confirmed', 'checked_in', 'completed') and b.block_start < v_be and b.block_end > v_bs) < v_cap) then
            slot_at := v_start; slot_staff := st.id; slot_end := v_end; return next;
          end if;
          t := t + v_grid;
        end loop;
      end loop;
    end loop;
  end loop;
end $$;
create or replace function booking_slots(p_service uuid, p_from date, p_to date, p_staff uuid) returns table (slot_at timestamptz, slot_staff uuid, slot_end timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('booking', 'read') then raise exception 'FORBIDDEN'; end if;
  return query select * from booking_slots_core(current_company(), p_service, p_from, p_to, p_staff) order by 1, 2;
end $$;

-- ---------------------------------------------------------------- bookings
create or replace function booking_book(p_company uuid, p_service uuid, p_staff uuid, p_start timestamptz, p_name text, p_phone text, p_email text, p_channel text, p_key text, p_by uuid, p_contact uuid) returns booking language plpgsql security definer set search_path = public as $$
declare s booking_service; b booking; v_staff uuid; v_day date := (p_start at time zone 'Asia/Dubai')::date; v_seq int; v_yr int := extract(year from (now() at time zone 'Asia/Dubai'))::int; v_dep bigint := 0; v_end timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_company::text || ':booking', 0));
  if p_key is not null then select * into b from booking where company_id = p_company and idempotency_key = p_key; if found then return b; end if; end if;
  if btrim(coalesce(p_name, '')) = '' or length(p_name) > 120 then perform err('INVALID_INPUT', 'name'); end if;
  if coalesce(p_email, '') <> '' and p_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' then perform err('INVALID_INPUT', 'email'); end if;
  select * into s from booking_service where id = p_service and company_id = p_company and active; if not found then perform err('NOT_FOUND'); end if;
  if p_contact is not null and not exists (select 1 from contact where id = p_contact and company_id = p_company) then perform err('INVALID_INPUT', 'contact'); end if;
  select q.slot_staff into v_staff from booking_slots_core(p_company, p_service, v_day, v_day, p_staff) q where q.slot_at = p_start
    order by (select count(*) from booking x where x.staff_id = q.slot_staff and x.status in ('confirmed', 'checked_in', 'completed') and (x.starts_at at time zone 'Asia/Dubai')::date = v_day), q.slot_staff limit 1;
  if v_staff is null then perform err('SLOT_UNAVAILABLE'); end if;
  v_end := p_start + make_interval(mins => s.duration_min);
  v_dep := case s.deposit_kind when 'fixed' then least(s.deposit_value, s.price_fils) when 'percent' then (s.price_fils * s.deposit_value + 50) / 100 else 0 end;
  insert into booking_counter (company_id, year, last) values (p_company, v_yr, 1) on conflict (company_id, year) do update set last = booking_counter.last + 1 returning last into v_seq;
  insert into booking (company_id, number, service_id, staff_id, resource_id, contact_id, customer_name, customer_phone, customer_email, starts_at, ends_at, block_start, block_end, channel, price_fils, deposit_fils, deposit_status, manage_token, idempotency_key, created_by)
  values (p_company, 'B-' || v_yr || '-' || lpad(v_seq::text, 6, '0'), s.id, v_staff, s.resource_id, p_contact, btrim(p_name), coalesce(btrim(p_phone), ''), lower(coalesce(btrim(p_email), '')), p_start, v_end, p_start - make_interval(mins => s.buffer_before_min), v_end + make_interval(mins => s.buffer_after_min),
    p_channel, s.price_fils, v_dep, case when v_dep > 0 then 'due' else 'none' end, replace(gen_random_uuid()::text, '-', ''), p_key, p_by) returning * into b;
  if b.customer_email <> '' then
    insert into email_event (company_id, kind, to_email, payload) values (p_company, 'booking_confirmed', b.customer_email, jsonb_build_object('number', b.number, 'customer', b.customer_name, 'service', s.name_en, 'starts_at', b.starts_at, 'deposit_fils', b.deposit_fils, 'token', b.manage_token, 'company', (select name from company where id = p_company)));
  end if;
  return b;
exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values');
end $$;
create or replace function booking_create(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); b booking;
begin
  if v_cid is null or not has_perm('booking', 'create') then raise exception 'FORBIDDEN'; end if;
  b := booking_book(v_cid, (p ->> 'service_id')::uuid, nullif(p ->> 'staff_id', '')::uuid, (p ->> 'starts_at')::timestamptz, p ->> 'customer_name', p ->> 'customer_phone', p ->> 'customer_email', 'staff', nullif(p ->> 'idempotency_key', ''), current_profile_id(), nullif(p ->> 'contact_id', '')::uuid);
  if coalesce(p ->> 'notes', '') <> '' then update booking set notes = left(p ->> 'notes', 1000) where id = b.id; end if;
  return b.id;
exception when invalid_text_representation or null_value_not_allowed then perform err('INVALID_INPUT', 'values');
end $$;
-- free a slot: offer it to the waitlist (up to 3 people, first to accept gets it; at most 3 offers per phone per week)
create or replace function booking_offer_slot(p_company uuid, p_service uuid, p_staff uuid, p_start timestamptz) returns int language plpgsql security definer set search_path = public as $$
declare w record; v_n int := 0; v_day date := (p_start at time zone 'Asia/Dubai')::date; s booking_service;
begin
  select * into s from booking_service where id = p_service; if p_start <= now() + make_interval(mins => s.min_notice_min) then return 0; end if;
  if not exists (select 1 from booking_slots_core(p_company, p_service, v_day, v_day, p_staff) q where q.slot_at = p_start) then return 0; end if;
  for w in select * from booking_waitlist where company_id = p_company and service_id = p_service and status = 'waiting' and v_day between from_date and to_date and (staff_id is null or staff_id = p_staff)
           and (select count(*) from booking_offer o join booking_waitlist w2 on w2.id = o.waitlist_id where w2.company_id = p_company and w2.customer_phone = booking_waitlist.customer_phone and o.created_at > now() - interval '7 days') < 3 order by created_at limit 3 loop
    insert into booking_offer (company_id, waitlist_id, service_id, staff_id, starts_at, token, expires_at) values (p_company, w.id, p_service, p_staff, p_start, replace(gen_random_uuid()::text, '-', ''), now() + interval '15 minutes');
    if w.customer_email <> '' then
      insert into email_event (company_id, kind, to_email, payload) select p_company, 'booking_offer', w.customer_email, jsonb_build_object('customer', w.customer_name, 'service', s.name_en, 'starts_at', p_start, 'token', o.token, 'company', (select name from company where id = p_company)) from booking_offer o where o.waitlist_id = w.id order by o.created_at desc limit 1;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
create or replace function booking_load(p_id uuid, p_edit boolean) returns booking language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  if current_company() is null or not has_perm('booking', case when p_edit then 'edit' else 'create' end) then raise exception 'FORBIDDEN'; end if;
  select * into b from booking where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if; return b;
end $$;
create or replace function booking_release(b booking) returns void language plpgsql security definer set search_path = public as $$
begin perform booking_offer_slot(b.company_id, b.service_id, b.staff_id, b.starts_at); end $$;
create or replace function booking_cancel(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  b := booking_load(p_id, false); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if;
  update booking set status = 'cancelled', cancelled_at = now(), cancel_reason = left(coalesce(p_reason, ''), 300) where id = b.id; perform booking_release(b);
end $$;
create or replace function booking_reschedule(p_id uuid, p_start timestamptz, p_staff uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking; s booking_service; v_day date := (p_start at time zone 'Asia/Dubai')::date; v_staff uuid; v_end timestamptz;
begin
  b := booking_load(p_id, false); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if;
  perform pg_advisory_xact_lock(hashtextextended(b.company_id::text || ':booking', 0)); select * into s from booking_service where id = b.service_id;
  update booking set status = 'cancelled' where id = b.id; -- the old time stops blocking while the new one is checked
  select q.slot_staff into v_staff from booking_slots_core(b.company_id, b.service_id, v_day, v_day, p_staff) q where q.slot_at = p_start order by (q.slot_staff = b.staff_id) desc, q.slot_staff limit 1;
  if v_staff is null then update booking set status = 'confirmed' where id = b.id; perform err('SLOT_UNAVAILABLE'); end if;
  v_end := p_start + make_interval(mins => s.duration_min);
  update booking set status = 'confirmed', staff_id = v_staff, starts_at = p_start, ends_at = v_end, block_start = p_start - make_interval(mins => s.buffer_before_min), block_end = v_end + make_interval(mins => s.buffer_after_min), reminded_24_at = null, reminded_1_at = null where id = b.id;
  perform booking_release(b);
end $$;
create or replace function booking_check_in(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin b := booking_load(p_id, true); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if; update booking set status = 'checked_in', checked_in_at = now() where id = b.id; end $$;
create or replace function booking_complete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin b := booking_load(p_id, true); if b.status not in ('confirmed', 'checked_in') then perform err('INVALID_STATE'); end if; update booking set status = 'completed', completed_at = now() where id = b.id; end $$;
create or replace function booking_no_show(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking; v_grace int;
begin
  b := booking_load(p_id, true); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if;
  select grace_min into v_grace from booking_setting where company_id = b.company_id; if b.starts_at + make_interval(mins => coalesce(v_grace, 15)) > now() then perform err('TOO_EARLY'); end if;
  update booking set status = 'no_show' where id = b.id;
end $$;
create or replace function booking_deposit_paid(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin b := booking_load(p_id, true); if b.deposit_status <> 'due' then perform err('INVALID_STATE'); end if; update booking set deposit_status = 'paid' where id = b.id; end $$;

-- ---------------------------------------------------------------- public booking page (no sign-in)
create or replace function booking_page_company(p_slug text) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  select company_id into v from booking_setting where slug = lower(coalesce(p_slug, '')) and enabled; if v is null then perform err('NOT_FOUND'); end if; return v;
end $$;
create or replace function booking_public_catalog(p_slug text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := booking_page_company(p_slug);
begin
  return jsonb_build_object('title_en', (select title_en from booking_setting where company_id = v), 'title_ar', (select title_ar from booking_setting where company_id = v), 'company', (select name from company where id = v),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name_en', s.name_en, 'name_ar', s.name_ar, 'description_en', s.description_en, 'duration_min', s.duration_min, 'price_fils', s.price_fils, 'deposit_kind', s.deposit_kind, 'deposit_value', s.deposit_value) order by s.name_en)
      from booking_service s where s.company_id = v and s.active and s.is_public and exists (select 1 from booking_staff_service x join booking_staff t on t.id = x.staff_id and t.active where x.service_id = s.id)), '[]'));
end $$;
-- times only, never staff details
create or replace function booking_public_slots(p_slug text, p_service uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := booking_page_company(p_slug);
begin
  if not exists (select 1 from booking_service where id = p_service and company_id = v and active and is_public) then perform err('NOT_FOUND'); end if;
  return coalesce((select jsonb_agg(t order by t) from (select distinct q.slot_at as t from booking_slots_core(v, p_service, p_from, p_to, null) q) x), '[]');
end $$;
create or replace function booking_public_view_json(b booking) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('number', b.number, 'service', (select name_en from booking_service where id = b.service_id), 'service_ar', (select name_ar from booking_service where id = b.service_id), 'starts_at', b.starts_at, 'ends_at', b.ends_at, 'status', b.status, 'customer_name', b.customer_name,
    'price_fils', b.price_fils, 'deposit_fils', b.deposit_fils, 'deposit_status', b.deposit_status, 'company', (select name from company where id = b.company_id),
    'can_change', b.status = 'confirmed' and b.starts_at > now() + make_interval(hours => coalesce((select cutoff_hours from booking_setting where company_id = b.company_id), 4)))
$$;
create or replace function booking_public_create(p_slug text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := booking_page_company(p_slug); b booking;
begin
  if not exists (select 1 from booking_service where id = (p ->> 'service_id')::uuid and company_id = v and active and is_public) then perform err('NOT_FOUND'); end if;
  if coalesce(p ->> 'customer_phone', '') = '' and coalesce(p ->> 'customer_email', '') = '' then perform err('INVALID_INPUT', 'contact'); end if;
  b := booking_book(v, (p ->> 'service_id')::uuid, null, (p ->> 'starts_at')::timestamptz, p ->> 'customer_name', p ->> 'customer_phone', p ->> 'customer_email', 'web', nullif(p ->> 'idempotency_key', ''), null, null);
  return booking_public_view_json(b) || jsonb_build_object('token', b.manage_token);
exception when invalid_text_representation or null_value_not_allowed then perform err('INVALID_INPUT', 'values');
end $$;
create or replace function booking_by_token(p_token text) returns booking language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into b from booking where manage_token = p_token for update; if not found then perform err('NOT_FOUND'); end if; return b;
end $$;
create or replace function booking_public_view(p_token text) returns jsonb language plpgsql security definer set search_path = public as $$
begin return booking_public_view_json(booking_by_token(p_token)); end $$;
create or replace function booking_manage_slots(p_token text, p_from date, p_to date) returns jsonb language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  b := booking_by_token(p_token);
  return coalesce((select jsonb_agg(t order by t) from (select distinct q.slot_at as t from booking_slots_core(b.company_id, b.service_id, p_from, p_to, null) q) x), '[]');
end $$;
create or replace function booking_public_cancel(p_token text) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  b := booking_by_token(p_token); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if;
  if b.starts_at <= now() + make_interval(hours => coalesce((select cutoff_hours from booking_setting where company_id = b.company_id), 4)) then perform err('CUTOFF_PASSED'); end if;
  update booking set status = 'cancelled', cancelled_at = now(), cancel_reason = 'cancelled by customer' where id = b.id; perform booking_release(b);
end $$;
create or replace function booking_public_reschedule(p_token text, p_start timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare b booking; s booking_service; v_day date := (p_start at time zone 'Asia/Dubai')::date; v_staff uuid; v_end timestamptz;
begin
  b := booking_by_token(p_token); if b.status <> 'confirmed' then perform err('INVALID_STATE'); end if;
  if b.starts_at <= now() + make_interval(hours => coalesce((select cutoff_hours from booking_setting where company_id = b.company_id), 4)) then perform err('CUTOFF_PASSED'); end if;
  perform pg_advisory_xact_lock(hashtextextended(b.company_id::text || ':booking', 0)); select * into s from booking_service where id = b.service_id;
  update booking set status = 'cancelled' where id = b.id;
  select q.slot_staff into v_staff from booking_slots_core(b.company_id, b.service_id, v_day, v_day, null) q where q.slot_at = p_start order by (q.slot_staff = b.staff_id) desc, q.slot_staff limit 1;
  if v_staff is null then update booking set status = 'confirmed' where id = b.id; perform err('SLOT_UNAVAILABLE'); end if;
  v_end := p_start + make_interval(mins => s.duration_min);
  update booking set status = 'confirmed', staff_id = v_staff, starts_at = p_start, ends_at = v_end, block_start = p_start - make_interval(mins => s.buffer_before_min), block_end = v_end + make_interval(mins => s.buffer_after_min), reminded_24_at = null, reminded_1_at = null where id = b.id;
  perform booking_release(b);
end $$;

-- ---------------------------------------------------------------- waitlist
create or replace function booking_waitlist_join(p_slug text, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := booking_page_company(p_slug); v_id uuid;
begin
  if not exists (select 1 from booking_service where id = (p ->> 'service_id')::uuid and company_id = v and active and is_public) then perform err('NOT_FOUND'); end if;
  if coalesce(p ->> 'customer_phone', '') = '' and coalesce(p ->> 'customer_email', '') = '' then perform err('INVALID_INPUT', 'contact'); end if;
  if (select count(*) from booking_waitlist where company_id = v and status = 'waiting' and customer_phone = coalesce(p ->> 'customer_phone', '') and customer_email = lower(coalesce(p ->> 'customer_email', ''))) >= 5 then perform err('TOO_MANY'); end if;
  begin
    insert into booking_waitlist (company_id, service_id, customer_name, customer_phone, customer_email, from_date, to_date) values (v, (p ->> 'service_id')::uuid, btrim(coalesce(p ->> 'customer_name', '')), coalesce(btrim(p ->> 'customer_phone'), ''), lower(coalesce(btrim(p ->> 'customer_email'), '')), (p ->> 'from_date')::date, (p ->> 'to_date')::date) returning id into v_id;
  exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function booking_waitlist_remove(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('booking', 'edit') then raise exception 'FORBIDDEN'; end if;
  update booking_waitlist set status = 'removed' where id = p_id and company_id = current_company() and status = 'waiting'; if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function booking_offer_view(p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o booking_offer;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if; select * into o from booking_offer where token = p_token; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('service', (select name_en from booking_service where id = o.service_id), 'starts_at', o.starts_at, 'status', case when o.status = 'offered' and o.expires_at < now() then 'expired' else o.status end, 'expires_at', o.expires_at, 'company', (select name from company where id = o.company_id));
end $$;
create or replace function booking_offer_accept(p_token text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o booking_offer; w booking_waitlist; b booking;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if; select * into o from booking_offer where token = p_token for update; if not found then perform err('NOT_FOUND'); end if;
  if o.status = 'accepted' then perform err('ALREADY_ACCEPTED'); end if; if o.status <> 'offered' or o.expires_at < now() then perform err('OFFER_GONE'); end if;
  select * into w from booking_waitlist where id = o.waitlist_id for update;
  begin b := booking_book(o.company_id, o.service_id, o.staff_id, o.starts_at, w.customer_name, w.customer_phone, w.customer_email, 'waitlist', 'offer-' || o.id, null, null);
  exception when others then if sqlerrm = 'SLOT_UNAVAILABLE' then update booking_offer set status = 'gone' where id = o.id; perform err('OFFER_GONE'); end if; raise; end;
  update booking_offer set status = 'accepted' where id = o.id; update booking_offer set status = 'gone' where status = 'offered' and staff_id = o.staff_id and starts_at = o.starts_at and id <> o.id; update booking_waitlist set status = 'booked' where id = w.id;
  return booking_public_view_json(b) || jsonb_build_object('token', b.manage_token);
end $$;

-- ---------------------------------------------------------------- scheduled jobs: reminders 24h and 1h before, offer and waitlist expiry
create or replace function booking_reminders(p_asof timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare b record; v_n int := 0;
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  for b in select x.*, s.name_en from booking x join booking_service s on s.id = x.service_id where x.company_id = current_company() and x.status = 'confirmed' and x.customer_email <> '' loop
    if b.reminded_24_at is null and b.starts_at > p_asof and b.starts_at <= p_asof + interval '24 hours' then
      insert into email_event (company_id, kind, to_email, payload) values (b.company_id, 'booking_reminder', b.customer_email, jsonb_build_object('number', b.number, 'customer', b.customer_name, 'service', b.name_en, 'starts_at', b.starts_at, 'when', '24h', 'token', b.manage_token, 'company', (select name from company where id = b.company_id)));
      update booking set reminded_24_at = p_asof, reminded_1_at = case when b.starts_at <= p_asof + interval '1 hour' then p_asof else reminded_1_at end where id = b.id; v_n := v_n + 1;
    elsif b.reminded_1_at is null and b.starts_at > p_asof and b.starts_at <= p_asof + interval '1 hour' then
      insert into email_event (company_id, kind, to_email, payload) values (b.company_id, 'booking_reminder', b.customer_email, jsonb_build_object('number', b.number, 'customer', b.customer_name, 'service', b.name_en, 'starts_at', b.starts_at, 'when', '1h', 'token', b.manage_token, 'company', (select name from company where id = b.company_id)));
      update booking set reminded_1_at = p_asof where id = b.id; v_n := v_n + 1;
    end if;
  end loop;
  update booking_offer set status = 'expired' where company_id = current_company() and status = 'offered' and expires_at < p_asof;
  update booking_waitlist set status = 'expired' where company_id = current_company() and status = 'waiting' and to_date < (p_asof at time zone 'Asia/Dubai')::date;
  return v_n;
end $$;

-- permission set and sample setup for new companies
create or replace function bootstrap_booking(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Front desk', '{"booking":{"read":true,"create":true,"edit":true},"contact":{"read":true,"create":true}}') on conflict do nothing;
  insert into booking_setting (company_id) values (p_company) on conflict do nothing;
end $$;
create or replace function company_booking_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_booking(new.id); return new; end $$;
create trigger trg_company_booking after insert on company for each row execute function company_booking_bootstrap();
select bootstrap_booking(id) from company;
revoke all on function bootstrap_booking(uuid), company_booking_bootstrap(), booking_need_admin(), booking_slots_core(uuid, uuid, date, date, uuid, timestamptz), booking_book(uuid, uuid, uuid, timestamptz, text, text, text, text, text, uuid, uuid), booking_offer_slot(uuid, uuid, uuid, timestamptz), booking_load(uuid, boolean), booking_release(booking), booking_page_company(text), booking_public_view_json(booking), booking_by_token(text) from public, anon, authenticated;
revoke all on function booking_setting_save(jsonb), booking_resource_save(uuid, jsonb), booking_service_save(uuid, jsonb), booking_service_delete(uuid), booking_staff_save(uuid, jsonb, uuid[], jsonb), booking_time_off_add(uuid, date, date, text), booking_time_off_delete(uuid), booking_closure_set(date, text, boolean), booking_slots(uuid, date, date, uuid), booking_create(jsonb), booking_cancel(uuid, text), booking_reschedule(uuid, timestamptz, uuid), booking_check_in(uuid), booking_complete(uuid), booking_no_show(uuid), booking_deposit_paid(uuid), booking_waitlist_remove(uuid), booking_reminders(timestamptz) from public, anon;
grant execute on function booking_setting_save(jsonb), booking_resource_save(uuid, jsonb), booking_service_save(uuid, jsonb), booking_service_delete(uuid), booking_staff_save(uuid, jsonb, uuid[], jsonb), booking_time_off_add(uuid, date, date, text), booking_time_off_delete(uuid), booking_closure_set(date, text, boolean), booking_slots(uuid, date, date, uuid), booking_create(jsonb), booking_cancel(uuid, text), booking_reschedule(uuid, timestamptz, uuid), booking_check_in(uuid), booking_complete(uuid), booking_no_show(uuid), booking_deposit_paid(uuid), booking_waitlist_remove(uuid), booking_reminders(timestamptz) to authenticated;
revoke all on function booking_public_catalog(text), booking_public_slots(text, uuid, date, date), booking_public_create(text, jsonb), booking_public_view(text), booking_manage_slots(text, date, date), booking_public_cancel(text), booking_public_reschedule(text, timestamptz), booking_waitlist_join(text, jsonb), booking_offer_view(text), booking_offer_accept(text) from public;
grant execute on function booking_public_catalog(text), booking_public_slots(text, uuid, date, date), booking_public_create(text, jsonb), booking_public_view(text), booking_manage_slots(text, date, date), booking_public_cancel(text), booking_public_reschedule(text, timestamptz), booking_waitlist_join(text, jsonb), booking_offer_view(text), booking_offer_accept(text) to anon, authenticated;
