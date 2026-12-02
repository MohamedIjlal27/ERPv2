-- 0003: helpers used by Edge Functions (service role only)

-- Fixed-window rate limiter. Returns true when the call is allowed.
create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
alter table rate_limits enable row level security; -- no policies: service role only
create or replace function hit_rate_limit(p_key text, p_limit int, p_window_sec int) returns boolean
language plpgsql security definer set search_path = public as $$
declare w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_sec) * p_window_sec); n int;
begin
  insert into rate_limits (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = rate_limits.hits + 1 returning hits into n;
  return n <= p_limit;
end $$;
revoke execute on function hit_rate_limit(text,int,int) from public, anon, authenticated;
select cron.schedule('purge-rate-limits', '7 * * * *', $$ delete from rate_limits where window_start < now() - interval '1 day' $$);

-- Support case with a human reference (CASE-1001...). One open case per payment.
create or replace function open_support_case(p_attempt uuid, p_reason text, p_text text) returns text
language plpgsql security definer set search_path = public as $$
declare a payment_attempts; ref text;
begin
  select * into a from payment_attempts where id = p_attempt;
  if not found then raise exception 'NOT_FOUND'; end if;
  select s.ref into ref from support_cases s where s.attempt_id = p_attempt and s.status = 'open';
  if found then return ref; end if;
  ref := 'CASE-' || nextval('support_case_seq');
  insert into support_cases (ref, org_id, venue_id, attempt_id, reason, text) values (ref, a.org_id, a.venue_id, p_attempt, p_reason, coalesce(p_text, ''));
  insert into notifications (org_id, venue_id, recipient_staff_id, type, payload)
    select a.org_id, a.venue_id, r.staff_id, 'case', jsonb_build_object('ref', ref, 'attempt', p_attempt, 'reason', p_reason)
      from staff_roles r where r.org_id = a.org_id and (r.venue_id = a.venue_id or r.venue_id is null) and r.role in ('owner','manager');
  return ref;
end $$;
revoke execute on function open_support_case(uuid,text,text) from public, anon, authenticated;
