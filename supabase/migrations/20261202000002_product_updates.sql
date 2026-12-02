-- =====================================================================
-- 0002: everything added after the first schema
--   * Order-and-Pay source, staff bill builder
--   * Rewards: member discount + points redemption on payments, points expiry,
--     subscription charge/refund tracking (48 h refund rule), offer windows
--   * Entrepreneur fixes: support cases, card-machine requests (notification types)
--   * Leads: city
--   * Realtime Authorization for private bill/venue topics
-- =====================================================================

-- ---------- notifications: new types ----------------------------------
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('payment','order','review_low','refund','announcement','link_paid','assist','case'));

-- ---------- orders: who entered it -------------------------------------
alter table orders add column if not exists source text not null default 'guest' check (source in ('guest','staff'));
alter table orders add column if not exists created_by_staff uuid references staff_members(id) on delete set null;
alter table orders add column if not exists refund_needed boolean not null default false;

-- ---------- payments: diner, points ------------------------------------
alter table payment_attempts add column if not exists points_redeemed int not null default 0 check (points_redeemed >= 0);
alter table payment_attempts add constraint pa_diner_fk foreign key (diner_id) references diners(id) on delete set null;
create index if not exists payment_attempts_diner_idx on payment_attempts (diner_id);

-- ---------- subscriptions: charge / refund tracking --------------------
alter table subscriptions add column if not exists last_charge_at timestamptz;
alter table subscriptions add column if not exists last_refund_at timestamptz;

-- ---------- leads -------------------------------------------------------
alter table leads add column if not exists city text;

-- ---------- support cases (F6) -----------------------------------------
create table support_cases (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null references payment_attempts(id) on delete cascade,
  reason text not null check (reason in ('charged_wrong','charged_twice','discount_missing','other')),
  text text not null default '' check (length(text) <= 1000),
  status text not null default 'open' check (status in ('open','resolved')),
  resolution text,
  resolved_by uuid references staff_members(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index on support_cases (venue_id, status, created_at desc);
create unique index one_open_case_per_attempt on support_cases (attempt_id) where status = 'open';
create sequence if not exists support_case_seq start 1001;
alter table support_cases enable row level security;
create policy cases_read on support_cases for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy cases_resolve on support_cases for update using (has_venue_role(venue_id, '{owner,manager}'))
  with check (has_venue_role(venue_id, '{owner,manager}'));
create trigger trg_support_cases_audit after insert or update on support_cases for each row execute function audit_row();

-- ---------- points: balance with 12-month expiry (F4) ------------------
create or replace function points_balance(p_diner uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, coalesce(sum(delta), 0))::int from points_ledger
   where diner_id = p_diner and (delta < 0 or created_at >= now() - interval '365 days')
$$;

-- ---------- reserve v2: member discount + points -----------------------
-- The edge function computes the member discount (offers + schedule) with the service role
-- and passes it in; points are re-checked here against the real balance.
drop function if exists reserve_bill_share(uuid, int, split_mode, bigint, bigint, text, jsonb, interval);
create or replace function reserve_bill_share(
  p_bill uuid, p_bill_version int, p_mode split_mode, p_share bigint, p_tip bigint,
  p_idem text, p_items jsonb default '[]', p_ttl interval default interval '10 minutes',
  p_member_discount bigint default 0, p_diner uuid default null, p_points int default 0
) returns payment_attempts
language plpgsql security definer set search_path = public as $$
declare b bills; a payment_attempts; it jsonb; bi bill_items; v venues; pts int := 0; disc bigint := 0;
begin
  select pa.* into a from payment_attempts pa join bills bb on bb.id = p_bill
   where pa.venue_id = bb.venue_id and pa.idempotency_key = p_idem;
  if found then return a; end if;

  select * into b from bills where id = p_bill for update;
  if not found then raise exception 'BILL_NOT_FOUND'; end if;
  if not (guest_can_see_table(b.table_id) or has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') or auth.role() = 'service_role')
    then raise exception 'FORBIDDEN'; end if;
  if b.status not in ('open','part_paid') then raise exception 'BILL_NOT_PAYABLE:%', b.status; end if;
  if b.version <> p_bill_version then raise exception 'BILL_CHANGED:%', b.version; end if;
  select * into v from venues where id = b.venue_id;
  if p_share < least(v.min_payment_minor, b.total_minor - b.paid_minor - b.reserved_minor) then raise exception 'BELOW_MINIMUM'; end if;
  if b.paid_minor + b.reserved_minor + p_share > b.total_minor then
    raise exception 'EXCEEDS_REMAINING:%', b.total_minor - b.paid_minor - b.reserved_minor; end if;

  -- discounts never make the share unpayable (keep at least AED 1)
  disc := greatest(0, least(coalesce(p_member_discount, 0), p_share - 100));
  if p_diner is not null and coalesce(p_points, 0) > 0 then
    pts := greatest(0, least(p_points, points_balance(p_diner), (p_share - disc - 100)::int));
  end if;

  insert into payment_attempts (org_id, venue_id, bill_id, channel, split_mode, idempotency_key, payer_user_id, diner_id,
    bill_version, currency, share_minor, tip_minor, discount_minor, points_redeemed, tip_staff_id, status, reserved_until)
  values (b.org_id, b.venue_id, b.id, 'qr', p_mode, p_idem, auth.uid(), case when disc > 0 or pts > 0 then p_diner end,
    b.version, b.currency, p_share, p_tip, disc + pts, pts, (select assigned_staff_id from tables where id = b.table_id),
    'reserved', now() + p_ttl)
  returning * into a;

  if p_mode = 'items' then
    for it in select * from jsonb_array_elements(p_items) loop
      update bill_items set claimed_qty = claimed_qty + (it->>'qty')::numeric
       where id = (it->>'bill_item_id')::uuid and bill_id = b.id and not voided returning * into bi;
      if not found then raise exception 'ITEM_UNAVAILABLE'; end if;
      insert into payment_item_claims (attempt_id, bill_item_id, qty, amount_minor)
      values (a.id, bi.id, (it->>'qty')::numeric, (it->>'amount_minor')::bigint);
    end loop;
  end if;

  update bills set reserved_minor = reserved_minor + p_share where id = b.id;
  return a;
end $$;
grant execute on function reserve_bill_share(uuid,int,split_mode,bigint,bigint,text,jsonb,interval,bigint,uuid,int) to authenticated;

-- ---------- capture v2: points earn/redeem (idempotent) ----------------
create or replace function capture_attempt(p_attempt uuid, p_psp_ref text, p_method text, p_brand text, p_last4 text) returns void
language plpgsql security definer set search_path = public as $$
declare a payment_attempts; b bills;
begin
  select * into a from payment_attempts where id = p_attempt for update;
  if a.status = 'captured' then return; end if;
  if a.bill_id is not null then
    select * into b from bills where id = a.bill_id for update;
    update bills set
      reserved_minor = case when a.status in ('reserved','pending','authorized','unknown') then reserved_minor - a.share_minor else reserved_minor end,
      paid_minor = paid_minor + a.share_minor,
      status = case when paid_minor + a.share_minor > total_minor then 'needs_attention'
                    when paid_minor + a.share_minor = total_minor then 'paid' else 'part_paid' end::bill_status
    where id = b.id;
  end if;
  if a.link_id is not null then
    update payment_links set paid_minor = paid_minor + a.share_minor,
      status = case when amount_minor is not null and paid_minor + a.share_minor >= amount_minor then 'paid'::link_status else status end
    where id = a.link_id;
  end if;
  update payment_attempts set status = 'captured', psp_payment_ref = p_psp_ref, method = p_method,
    card_brand = p_brand, card_last4 = p_last4, captured_at = now() where id = a.id;
  if a.tip_minor > 0 then
    insert into tip_allocations (org_id, venue_id, attempt_id, staff_id, amount_minor) values (a.org_id, a.venue_id, a.id, a.tip_staff_id, a.tip_minor);
  end if;
  if a.diner_id is not null then
    if a.points_redeemed > 0 then
      insert into points_ledger (diner_id, venue_id, delta, reason, attempt_id, idempotency_key)
      values (a.diner_id, a.venue_id, -a.points_redeemed, 'redeem', a.id, 'redeem:' || a.id) on conflict (idempotency_key) do nothing;
    end if;
    -- placeholder earn rule: 1 point per AED 1 of the bill share
    if a.share_minor >= 100 then
      insert into points_ledger (diner_id, venue_id, delta, reason, attempt_id, idempotency_key)
      values (a.diner_id, a.venue_id, (a.share_minor / 100)::int, 'earn_payment', a.id, 'earn:' || a.id) on conflict (idempotency_key) do nothing;
    end if;
  end if;
end $$;
revoke execute on function capture_attempt(uuid,text,text,text,text) from public, anon, authenticated;

-- ---------- subscription cancel with the 48 h refund rule (F3) ---------
-- Returns whether a refund must be issued; the edge function calls the PSP refund.
create or replace function cancel_subscription(p_diner uuid) returns table (refund_due boolean, period_end timestamptz)
language plpgsql security definer set search_path = public as $$
declare s subscriptions;
begin
  select * into s from subscriptions where diner_id = p_diner and status in ('trialing','active','past_due') for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if s.last_charge_at is not null and now() - s.last_charge_at < interval '48 hours' then
    update subscriptions set status = 'cancelled', cancel_at_period_end = true, last_refund_at = now(), current_period_end = now() where id = s.id;
    return query select true, now();
  else
    update subscriptions set cancel_at_period_end = true where id = s.id;
    return query select false, s.current_period_end;
  end if;
end $$;
revoke execute on function cancel_subscription(uuid) from public, anon, authenticated;

-- ---------- account deletion (PDPL / App Store) ------------------------
create or replace function delete_diner(p_diner uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update subscriptions set cancel_at_period_end = true where diner_id = p_diner and status in ('trialing','active','past_due');
  update payment_attempts set diner_id = null where diner_id = p_diner;      -- venues keep tax records, unlinked
  delete from voucher_claims where diner_id = p_diner;
  delete from points_ledger where diner_id = p_diner;
  delete from consents where diner_id = p_diner;
  update diners set name = 'Deleted member', phone = null, email = null, deleted_at = now() where id = p_diner;
end $$;
revoke execute on function delete_diner(uuid) from public, anon, authenticated;

-- ---------- Realtime Authorization (private broadcast topics) ----------
-- Requires Realtime "private channels" enabled in the project settings.
alter table if exists realtime.messages enable row level security;
create policy "bill and venue topics" on realtime.messages for select to authenticated using (
  (realtime.topic() like 'bill:%' and exists (
     select 1 from bills b where 'bill:' || b.id::text = realtime.topic()
       and (guest_can_see_table(b.table_id) or has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}'))))
  or (realtime.topic() like 'venue:%' and has_venue_role(substring(realtime.topic() from 7)::uuid, '{owner,manager,cashier,waiter}'))
);

-- ---------- jobs ---------------------------------------------------------
-- link expiry, reservation expiry and guest-session purge are in 0001.
-- Edge-function jobs (psp-poll every 2 min, events-retry every 5 min, recon-daily 00:00 UTC = 04:00 Dubai,
-- trial-reminder daily) are scheduled with pg_cron + pg_net after deploy, because they need the project URL
-- and a service key that only the owner can set: see replica/backend.md "Jobs".
