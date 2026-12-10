-- "Email me this report every week or month": a person subscribes to a saved report they may see. The server's schedule runs the report AS that person
-- (so field security and record visibility apply) and puts a plain-text summary in the email outbox, addressed only to them.
create table report_subscription (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade,
  report_id uuid not null references report(id) on delete cascade, frequency text not null check (frequency in ('weekly', 'monthly')), last_sent_on date, created_at timestamptz not null default now(),
  unique (user_id, report_id)
);
create index on report_subscription (company_id, frequency);
alter table report_subscription enable row level security;
revoke all on report_subscription from anon, authenticated;
create view report_subscription_v as select id, report_id, frequency, last_sent_on, created_at from report_subscription where user_id = current_profile_id() and company_id = current_company();
grant select on report_subscription_v to authenticated;

create or replace function report_subscribe(p_report uuid, p_frequency text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := current_profile_id(); v_id uuid;
begin
  if v_me is null or current_company() is null then raise exception 'FORBIDDEN'; end if;
  if p_frequency not in ('weekly', 'monthly') then perform err('INVALID_INPUT', 'frequency'); end if;
  if not exists (select 1 from report where id = p_report and company_id = current_company() and (owner_id = v_me or shared or is_admin())) then perform err('NOT_FOUND'); end if;
  if (select count(*) from report_subscription where user_id = v_me) >= 20 and not exists (select 1 from report_subscription where user_id = v_me and report_id = p_report) then perform err('TOO_MANY_SUBSCRIPTIONS'); end if;
  insert into report_subscription (company_id, user_id, report_id, frequency) values (current_company(), v_me, p_report, p_frequency)
    on conflict (user_id, report_id) do update set frequency = excluded.frequency returning id into v_id;
  return v_id;
end $$;
create or replace function report_unsubscribe(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_profile_id() is null then raise exception 'FORBIDDEN'; end if;
  delete from report_subscription where id = p_id and user_id = current_profile_id(); if not found then perform err('NOT_FOUND'); end if;
end $$;
revoke all on function report_subscribe(uuid, text), report_unsubscribe(uuid) from public, anon, authenticated;
grant execute on function report_subscribe(uuid, text), report_unsubscribe(uuid) to authenticated;
