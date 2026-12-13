-- Loyalty: points (append-only ledger), tiers, prepaid packages, membership plans and a wallet, all per contact. Permission object "loyalty": read, create (front desk: earn, redeem, sell and use packages, wallet),
-- administrators set the rules and make manual adjustments. A ledger row is never edited: a mistake is reversed by another row.
create table loyalty_setting (company_id uuid primary key references company(id) on delete cascade, enabled boolean not null default false, points_per_aed numeric not null default 1 check (points_per_aed between 0 and 1000),
  points_per_visit int not null default 0 check (points_per_visit between 0 and 100000), fils_per_100_points int not null default 500 check (fils_per_100_points between 0 and 1000000), expiry_months int not null default 12 check (expiry_months between 1 and 120));
create table loyalty_tier (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 40), min_points int not null check (min_points >= 0), multiplier_bp int not null default 10000 check (multiplier_bp between 10000 and 50000));
create unique index loyalty_tier_name on loyalty_tier (company_id, lower(btrim(name)));
create table loyalty_ledger (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid not null references contact(id) on delete cascade,
  kind text not null check (kind in ('earn', 'visit', 'redeem', 'adjust', 'expire', 'reverse')), points int not null check (points <> 0), ref text not null default '' check (length(ref) <= 120), note text not null default '' check (length(note) <= 300),
  reverses uuid references loyalty_ledger(id), created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on loyalty_ledger (contact_id, created_at); create unique index loyalty_ledger_reverses on loyalty_ledger (reverses) where reverses is not null; create unique index loyalty_ledger_ref on loyalty_ledger (company_id, contact_id, kind, ref) where ref <> '' and kind in ('earn', 'visit');
create table loyalty_package (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80), sessions int not null check (sessions between 1 and 1000), price_fils bigint not null check (price_fils >= 0), valid_days int not null default 365 check (valid_days between 1 and 3650), active boolean not null default true);
create table customer_package (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid not null references contact(id) on delete cascade, package_id uuid not null references loyalty_package(id), sessions_left int not null check (sessions_left >= 0), expires_on date not null, sold_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create table membership_plan (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80), monthly_fils bigint not null check (monthly_fils >= 0), discount_bp int not null default 0 check (discount_bp between 0 and 10000), bonus_points int not null default 0 check (bonus_points between 0 and 100000), active boolean not null default true);
create table customer_membership (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid not null references contact(id) on delete cascade, plan_id uuid not null references membership_plan(id), status text not null default 'active' check (status in ('active', 'cancelled')), started_on date not null default current_date, cancelled_on date);
create unique index customer_membership_one on customer_membership (contact_id) where status = 'active';
create table wallet_tx (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid not null references contact(id) on delete cascade, amount_fils bigint not null check (amount_fils <> 0), kind text not null check (kind in ('topup', 'refund', 'spend', 'adjust')), note text not null default '' check (length(note) <= 300), created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on wallet_tx (contact_id, created_at);
alter table loyalty_setting enable row level security; alter table loyalty_tier enable row level security; alter table loyalty_ledger enable row level security; alter table loyalty_package enable row level security; alter table customer_package enable row level security; alter table membership_plan enable row level security; alter table customer_membership enable row level security; alter table wallet_tx enable row level security;
revoke all on loyalty_setting, loyalty_tier, loyalty_ledger, loyalty_package, customer_package, membership_plan, customer_membership, wallet_tx from anon, authenticated;
create trigger aud_loyalty_ledger after insert on loyalty_ledger for each row execute function audit_row('loyalty_ledger');
create trigger aud_wallet_tx after insert on wallet_tx for each row execute function audit_row('wallet_tx');
create or replace function loyalty_balance(p_contact uuid) returns int language sql stable security definer set search_path = public as $$ select coalesce(sum(points), 0)::int from loyalty_ledger where contact_id = p_contact $$;
create or replace function loyalty_tier_of(p_contact uuid) returns loyalty_tier language sql stable security definer set search_path = public as $$
  select t.* from loyalty_tier t where t.company_id = (select company_id from contact where id = p_contact)
    and t.min_points <= (select coalesce(sum(points), 0) from loyalty_ledger where contact_id = p_contact and kind in ('earn', 'visit') and created_at > now() - interval '12 months') order by t.min_points desc limit 1 $$;
create view loyalty_setting_v as select s.enabled, s.points_per_aed, s.points_per_visit, s.fils_per_100_points, s.expiry_months from loyalty_setting s where s.company_id = current_company() and has_perm('loyalty', 'read');
create view loyalty_tier_v as select t.id, t.name, t.min_points, t.multiplier_bp from loyalty_tier t where t.company_id = current_company() and has_perm('loyalty', 'read');
create view loyalty_ledger_v as select l.id, l.contact_id, l.kind, l.points, l.ref, l.note, l.reverses, l.created_at from loyalty_ledger l where l.company_id = current_company() and has_perm('loyalty', 'read') and can_see('contact', (select owner_id from contact c where c.id = l.contact_id));
create view loyalty_package_v as select p.id, p.name, p.sessions, p.price_fils, p.valid_days, p.active from loyalty_package p where p.company_id = current_company() and has_perm('loyalty', 'read');
create view customer_package_v as select c.id, c.contact_id, c.package_id, c.sessions_left, c.expires_on from customer_package c where c.company_id = current_company() and has_perm('loyalty', 'read') and can_see('contact', (select owner_id from contact k where k.id = c.contact_id));
create view membership_plan_v as select p.id, p.name, p.monthly_fils, p.discount_bp, p.bonus_points, p.active from membership_plan p where p.company_id = current_company() and has_perm('loyalty', 'read');
create view customer_membership_v as select m.id, m.contact_id, m.plan_id, m.status, m.started_on, m.cancelled_on from customer_membership m where m.company_id = current_company() and has_perm('loyalty', 'read') and can_see('contact', (select owner_id from contact k where k.id = m.contact_id));
create view wallet_tx_v as select w.id, w.contact_id, w.amount_fils, w.kind, w.note, w.created_at from wallet_tx w where w.company_id = current_company() and has_perm('loyalty', 'read') and can_see('contact', (select owner_id from contact k where k.id = w.contact_id));
grant select on loyalty_setting_v, loyalty_tier_v, loyalty_ledger_v, loyalty_package_v, customer_package_v, membership_plan_v, customer_membership_v, wallet_tx_v to authenticated;

create or replace function loyalty_need(p_contact uuid, p_admin boolean) returns uuid language plpgsql stable security definer set search_path = public as $$
declare o uuid;
begin
  if current_company() is null or not has_perm('loyalty', 'create') or (p_admin and not is_admin()) then raise exception 'FORBIDDEN'; end if;
  select owner_id into o from contact where id = p_contact and company_id = current_company(); if not found or not can_see('contact', o) then perform err('NOT_FOUND'); end if; return current_company();
end $$;
create or replace function loyalty_on(p_company uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin if not coalesce((select enabled from loyalty_setting where company_id = p_company), false) then perform err('LOYALTY_OFF'); end if; end $$;
create or replace function loyalty_setting_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := current_company();
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin insert into loyalty_setting (company_id, enabled, points_per_aed, points_per_visit, fils_per_100_points, expiry_months) values (v, coalesce((p ->> 'enabled')::boolean, false), coalesce((p ->> 'points_per_aed')::numeric, 1), coalesce((p ->> 'points_per_visit')::int, 0), coalesce((p ->> 'fils_per_100_points')::int, 500), coalesce((p ->> 'expiry_months')::int, 12))
    on conflict (company_id) do update set enabled = excluded.enabled, points_per_aed = excluded.points_per_aed, points_per_visit = excluded.points_per_visit, fils_per_100_points = excluded.fils_per_100_points, expiry_months = excluded.expiry_months;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
end $$;
create or replace function loyalty_tier_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := current_company(); v_id uuid := p_id;
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then insert into loyalty_tier (company_id, name, min_points, multiplier_bp) values (v, btrim(coalesce(p ->> 'name', '')), (p ->> 'min_points')::int, coalesce((p ->> 'multiplier_bp')::int, 10000)) returning id into v_id;
    else update loyalty_tier set name = btrim(coalesce(p ->> 'name', '')), min_points = (p ->> 'min_points')::int, multiplier_bp = coalesce((p ->> 'multiplier_bp')::int, 10000) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function loyalty_tier_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if; delete from loyalty_tier where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; end $$;
-- earn: points for money spent (tier multiplier applies) or a visit; the same reference never earns twice
create or replace function loyalty_earn(p_contact uuid, p_amount_fils bigint, p_visit boolean, p_ref text) returns int language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, false); s loyalty_setting; t loyalty_tier; v_pts int; v_mult int := 10000;
begin
  perform loyalty_on(v); select * into s from loyalty_setting where company_id = v; t := loyalty_tier_of(p_contact); if t.id is not null then v_mult := t.multiplier_bp; end if;
  if p_visit then v_pts := s.points_per_visit; else
    if coalesce(p_amount_fils, 0) <= 0 then perform err('INVALID_INPUT', 'amount'); end if;
    v_pts := floor(p_amount_fils / 100.0 * s.points_per_aed * v_mult / 10000.0)::int;
  end if;
  if v_pts <= 0 then return 0; end if;
  begin insert into loyalty_ledger (company_id, contact_id, kind, points, ref, created_by) values (v, p_contact, case when p_visit then 'visit' else 'earn' end, v_pts, coalesce(btrim(p_ref), ''), current_profile_id());
  exception when unique_violation then perform err('ALREADY_EARNED'); end;
  return v_pts;
end $$;
create or replace function loyalty_redeem(p_contact uuid, p_points int) returns bigint language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, false); s loyalty_setting;
begin
  perform loyalty_on(v); select * into s from loyalty_setting where company_id = v; if p_points is null or p_points <= 0 or p_points % 100 <> 0 then perform err('INVALID_INPUT', 'points'); end if;
  perform 1 from contact where id = p_contact for update; if loyalty_balance(p_contact) < p_points then perform err('INSUFFICIENT_POINTS'); end if;
  insert into loyalty_ledger (company_id, contact_id, kind, points, created_by) values (v, p_contact, 'redeem', -p_points, current_profile_id()); return (p_points / 100) * s.fils_per_100_points;
end $$;
create or replace function loyalty_adjust(p_contact uuid, p_points int, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, true);
begin
  if p_points is null or p_points = 0 or btrim(coalesce(p_note, '')) = '' then perform err('INVALID_INPUT', 'adjustment'); end if; perform 1 from contact where id = p_contact for update; if loyalty_balance(p_contact) + p_points < 0 then perform err('INSUFFICIENT_POINTS'); end if;
  insert into loyalty_ledger (company_id, contact_id, kind, points, note, created_by) values (v, p_contact, 'adjust', p_points, left(btrim(p_note), 300), current_profile_id());
end $$;
create or replace function loyalty_reverse(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare l loyalty_ledger; v uuid;
begin
  select * into l from loyalty_ledger where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; v := loyalty_need(l.contact_id, true);
  if l.kind in ('reverse', 'expire') then perform err('INVALID_STATE'); end if; if exists (select 1 from loyalty_ledger where reverses = p_id) then perform err('ALREADY_REVERSED'); end if;
  if loyalty_balance(l.contact_id) - l.points < 0 then perform err('INSUFFICIENT_POINTS'); end if;
  insert into loyalty_ledger (company_id, contact_id, kind, points, reverses, note, created_by) values (v, l.contact_id, 'reverse', -l.points, l.id, left(coalesce(p_note, ''), 300), current_profile_id());
end $$;
-- points older than the expiry window that were not used up (oldest points are used first)
create or replace function loyalty_expire(p_asof timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare v uuid := current_company(); s loyalty_setting; r record; v_old int; v_used int; v_exp int; v_n int := 0;
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if; select * into s from loyalty_setting where company_id = v; if not found then return 0; end if;
  for r in select distinct contact_id from loyalty_ledger where company_id = v loop
    select coalesce(sum(points), 0) into v_old from loyalty_ledger where contact_id = r.contact_id and points > 0 and kind <> 'reverse' and created_at < p_asof - make_interval(months => s.expiry_months);
    select coalesce(-sum(points), 0) into v_used from loyalty_ledger where contact_id = r.contact_id and points < 0 and kind <> 'expire';
    select coalesce(-sum(points), 0) into v_exp from loyalty_ledger where contact_id = r.contact_id and kind = 'expire';
    v_old := least(greatest(0, v_old - v_used - v_exp), loyalty_balance(r.contact_id));
    if v_old > 0 then insert into loyalty_ledger (company_id, contact_id, kind, points, note) values (v, r.contact_id, 'expire', -v_old, 'expired'); v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
create or replace function loyalty_package_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := current_company(); v_id uuid := p_id;
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then insert into loyalty_package (company_id, name, sessions, price_fils, valid_days, active) values (v, btrim(coalesce(p ->> 'name', '')), (p ->> 'sessions')::int, (p ->> 'price_fils')::bigint, coalesce((p ->> 'valid_days')::int, 365), coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else update loyalty_package set name = btrim(coalesce(p ->> 'name', '')), sessions = (p ->> 'sessions')::int, price_fils = (p ->> 'price_fils')::bigint, valid_days = coalesce((p ->> 'valid_days')::int, 365), active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function package_sell(p_contact uuid, p_package uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, false); k loyalty_package; v_id uuid;
begin
  select * into k from loyalty_package where id = p_package and company_id = v and active; if not found then perform err('NOT_FOUND'); end if;
  insert into customer_package (company_id, contact_id, package_id, sessions_left, expires_on, sold_by) values (v, p_contact, k.id, k.sessions, current_date + k.valid_days, current_profile_id()) returning id into v_id; return v_id;
end $$;
create or replace function package_use(p_id uuid) returns int language plpgsql security definer set search_path = public as $$
declare c customer_package; n int;
begin
  select * into c from customer_package where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if; perform loyalty_need(c.contact_id, false);
  if c.expires_on < current_date then perform err('PACKAGE_EXPIRED'); end if; if c.sessions_left <= 0 then perform err('NO_SESSIONS_LEFT'); end if;
  update customer_package set sessions_left = sessions_left - 1 where id = p_id returning sessions_left into n; return n;
end $$;
create or replace function membership_plan_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := current_company(); v_id uuid := p_id;
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then insert into membership_plan (company_id, name, monthly_fils, discount_bp, bonus_points, active) values (v, btrim(coalesce(p ->> 'name', '')), (p ->> 'monthly_fils')::bigint, coalesce((p ->> 'discount_bp')::int, 0), coalesce((p ->> 'bonus_points')::int, 0), coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else update membership_plan set name = btrim(coalesce(p ->> 'name', '')), monthly_fils = (p ->> 'monthly_fils')::bigint, discount_bp = coalesce((p ->> 'discount_bp')::int, 0), bonus_points = coalesce((p ->> 'bonus_points')::int, 0), active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function membership_join(p_contact uuid, p_plan uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, false); pl membership_plan; v_id uuid;
begin
  select * into pl from membership_plan where id = p_plan and company_id = v and active; if not found then perform err('NOT_FOUND'); end if;
  begin insert into customer_membership (company_id, contact_id, plan_id) values (v, p_contact, p_plan) returning id into v_id; exception when unique_violation then perform err('ALREADY_MEMBER'); end;
  if pl.bonus_points > 0 then insert into loyalty_ledger (company_id, contact_id, kind, points, note, created_by) values (v, p_contact, 'adjust', pl.bonus_points, 'membership welcome bonus', current_profile_id()); end if; return v_id;
end $$;
create or replace function membership_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare m customer_membership;
begin
  select * into m from customer_membership where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; perform loyalty_need(m.contact_id, false);
  if m.status <> 'active' then perform err('INVALID_STATE'); end if; update customer_membership set status = 'cancelled', cancelled_on = current_date where id = p_id;
end $$;
create or replace function wallet_balance(p_contact uuid) returns bigint language sql stable security definer set search_path = public as $$ select coalesce(sum(amount_fils), 0)::bigint from wallet_tx where contact_id = p_contact $$;
create or replace function wallet_add(p_contact uuid, p_amount bigint, p_kind text, p_note text) returns bigint language plpgsql security definer set search_path = public as $$
declare v uuid := loyalty_need(p_contact, p_kind = 'adjust'); v_amt bigint;
begin
  if p_kind not in ('topup', 'refund', 'spend', 'adjust') or p_amount is null or p_amount = 0 then perform err('INVALID_INPUT', 'amount'); end if;
  v_amt := case when p_kind = 'spend' then -abs(p_amount) when p_kind in ('topup', 'refund') then abs(p_amount) else p_amount end;
  perform 1 from contact where id = p_contact for update; if wallet_balance(p_contact) + v_amt < 0 then perform err('INSUFFICIENT_CREDIT'); end if;
  insert into wallet_tx (company_id, contact_id, amount_fils, kind, note, created_by) values (v, p_contact, v_amt, p_kind, left(coalesce(p_note, ''), 300), current_profile_id()); return wallet_balance(p_contact);
end $$;
create or replace function loyalty_summary(p_contact uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o uuid; t loyalty_tier;
begin
  if current_company() is null or not has_perm('loyalty', 'read') then raise exception 'FORBIDDEN'; end if;
  select owner_id into o from contact where id = p_contact and company_id = current_company(); if not found or not can_see('contact', o) then perform err('NOT_FOUND'); end if; t := loyalty_tier_of(p_contact);
  return jsonb_build_object('points', loyalty_balance(p_contact), 'wallet_fils', wallet_balance(p_contact), 'tier', t.name, 'multiplier_bp', coalesce(t.multiplier_bp, 10000));
end $$;
-- completing a booking for a known contact earns visit points (once per booking)
create or replace function booking_complete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare b booking;
begin
  b := booking_load(p_id, true); if b.status not in ('confirmed', 'checked_in') then perform err('INVALID_STATE'); end if; update booking set status = 'completed', completed_at = now() where id = b.id;
  if b.contact_id is not null and coalesce((select enabled from loyalty_setting where company_id = b.company_id), false) and (select points_per_visit from loyalty_setting where company_id = b.company_id) > 0 then
    insert into loyalty_ledger (company_id, contact_id, kind, points, ref, created_by) select b.company_id, b.contact_id, 'visit', points_per_visit, b.number, current_profile_id() from loyalty_setting where company_id = b.company_id on conflict do nothing;
  end if;
end $$;
create or replace function bootstrap_loyalty(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin insert into permission_set (company_id, name, grants) values (p_company, 'Loyalty desk', '{"loyalty":{"read":true,"create":true},"contact":{"read":true}}') on conflict do nothing; insert into loyalty_setting (company_id) values (p_company) on conflict do nothing; end $$;
create or replace function company_loyalty_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_loyalty(new.id); return new; end $$;
create trigger trg_company_loyalty after insert on company for each row execute function company_loyalty_bootstrap();
select bootstrap_loyalty(id) from company;
revoke all on function bootstrap_loyalty(uuid), company_loyalty_bootstrap(), loyalty_need(uuid, boolean), loyalty_on(uuid), loyalty_balance(uuid), loyalty_tier_of(uuid), wallet_balance(uuid) from public, anon, authenticated;
revoke all on function loyalty_setting_save(jsonb), loyalty_tier_save(uuid, jsonb), loyalty_tier_delete(uuid), loyalty_earn(uuid, bigint, boolean, text), loyalty_redeem(uuid, int), loyalty_adjust(uuid, int, text), loyalty_reverse(uuid, text), loyalty_expire(timestamptz), loyalty_package_save(uuid, jsonb), package_sell(uuid, uuid), package_use(uuid), membership_plan_save(uuid, jsonb), membership_join(uuid, uuid), membership_cancel(uuid), wallet_add(uuid, bigint, text, text), loyalty_summary(uuid) from public, anon;
grant execute on function loyalty_setting_save(jsonb), loyalty_tier_save(uuid, jsonb), loyalty_tier_delete(uuid), loyalty_earn(uuid, bigint, boolean, text), loyalty_redeem(uuid, int), loyalty_adjust(uuid, int, text), loyalty_reverse(uuid, text), loyalty_expire(timestamptz), loyalty_package_save(uuid, jsonb), package_sell(uuid, uuid), package_use(uuid), membership_plan_save(uuid, jsonb), membership_join(uuid, uuid), membership_cancel(uuid), wallet_add(uuid, bigint, text, text), loyalty_summary(uuid) to authenticated;
