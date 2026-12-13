-- Marketing: email campaigns to leads and contacts who have given marketing consent, with a working unsubscribe link in every email.
-- Permission object "campaign": read, create, edit, send. Sending goes through the email outbox (one row per recipient, with retries). Nobody without active marketing consent is ever emailed;
-- unsubscribing withdraws that consent (and marks the contact as opted out of email), so later campaigns skip them too.

alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed', 'campaign'));

create table campaign (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 120),
  subject text not null default '' check (length(subject) <= 200), body text not null default '' check (length(body) <= 5000), audience text not null default 'both' check (audience in ('contacts', 'leads', 'both')),
  status text not null default 'draft' check (status in ('draft', 'sent', 'cancelled')), recipients int not null default 0, skipped int not null default 0, sent_at timestamptz,
  created_by uuid references user_profile(id) on delete set null, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table campaign_send (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, campaign_id uuid not null references campaign(id) on delete cascade,
  subject_type text not null check (subject_type in ('lead', 'contact')), subject_id uuid not null, email text not null, token text not null unique check (token ~ '^[0-9a-f]{32}$'), unsubscribed_at timestamptz
);
create index on campaign_send (campaign_id);
alter table campaign enable row level security; alter table campaign_send enable row level security;
revoke all on campaign, campaign_send from anon, authenticated;
create trigger aud_campaign after insert or update on campaign for each row execute function audit_row('campaign');
create view campaign_v as select c.id, c.company_id, c.name, c.subject, c.body, c.audience, c.status, c.recipients, c.skipped, c.sent_at, c.version, c.created_at,
  (select count(*) from campaign_send s where s.campaign_id = c.id and s.unsubscribed_at is not null)::int as unsubscribed from campaign c where c.company_id = current_company() and has_perm('campaign', 'read');
grant select on campaign_v to authenticated;

create or replace function campaign_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; c campaign;
begin
  if v_cid is null or not has_perm('campaign', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then select * into c from campaign where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if c.status <> 'draft' then perform err('LOCKED'); end if; end if;
  begin
    if p_id is null then insert into campaign (company_id, name, subject, body, audience, created_by) values (v_cid, coalesce(btrim(p ->> 'name'), ''), coalesce(p ->> 'subject', ''), coalesce(p ->> 'body', ''), coalesce(p ->> 'audience', 'both'), current_profile_id()) returning id into v_id;
    else update campaign set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), subject = coalesce(p ->> 'subject', subject), body = coalesce(p ->> 'body', body), audience = coalesce(p ->> 'audience', audience), version = version + 1, updated_at = now() where id = p_id; end if;
  exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

-- who would be emailed: the people with an email, not erased, not opted out, and with active marketing consent (one per email address)
create or replace function marketing_recipients(p_company uuid, p_audience text) returns table (subject_type text, subject_id uuid, email text) language sql stable security definer set search_path = public as $$
  select distinct on (lower(x.email)) x.subject_type, x.subject_id, lower(btrim(x.email)) from (
    select 'contact'::text as subject_type, c.id as subject_id, c.email from contact c where c.company_id = p_company and p_audience in ('contacts', 'both') and c.anonymised_at is null and not c.email_opt_out
    union all select 'lead', l.id, l.email from lead l where l.company_id = p_company and p_audience in ('leads', 'both') and not l.email_opt_out) x
  where x.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and exists (select 1 from consent k where k.company_id = p_company and k.subject_type = x.subject_type and k.subject_id = x.subject_id and k.purpose = 'marketing' and k.granted and k.withdrawn_at is null)
  order by lower(x.email), x.subject_type
$$;
create or replace function campaign_audience(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c campaign; v_all int; v_ok int;
begin
  if current_company() is null or not has_perm('campaign', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into c from campaign where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  select count(*) into v_ok from marketing_recipients(c.company_id, c.audience);
  select (select count(*) from contact where company_id = c.company_id and c.audience in ('contacts', 'both') and anonymised_at is null) + (select count(*) from lead where company_id = c.company_id and c.audience in ('leads', 'both')) into v_all;
  return jsonb_build_object('eligible', v_ok, 'not_eligible', greatest(v_all - v_ok, 0));
end $$;
create or replace function campaign_launch(p_id uuid) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); c campaign; r record; n int := 0; v_tok text; v_all int;
begin
  if v_cid is null or not has_perm('campaign', 'send') then raise exception 'FORBIDDEN'; end if;
  select * into c from campaign where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if c.status <> 'draft' then perform err('INVALID_STATE', c.status); end if;
  if btrim(c.subject) = '' or btrim(c.body) = '' then perform err('NOT_READY'); end if;
  select count(*) into n from marketing_recipients(v_cid, c.audience); if n = 0 then perform err('NO_RECIPIENTS'); end if; if n > 5000 then perform err('TOO_MANY', n::text); end if; n := 0;
  for r in select * from marketing_recipients(v_cid, c.audience) loop
    v_tok := replace(gen_random_uuid()::text, '-', '');
    insert into campaign_send (company_id, campaign_id, subject_type, subject_id, email, token) values (v_cid, p_id, r.subject_type, r.subject_id, r.email, v_tok);
    insert into email_event (company_id, kind, to_email, payload) values (v_cid, 'campaign', r.email, jsonb_build_object('campaign_id', p_id, 'subject', c.subject, 'body', c.body, 'token', v_tok));
    n := n + 1;
  end loop;
  select (select count(*) from contact where company_id = v_cid and c.audience in ('contacts', 'both') and anonymised_at is null) + (select count(*) from lead where company_id = v_cid and c.audience in ('leads', 'both')) into v_all;
  update campaign set status = 'sent', recipients = n, skipped = greatest(v_all - n, 0), sent_at = now(), version = version + 1, updated_at = now() where id = p_id;
  return n;
end $$;
create or replace function campaign_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('campaign', 'edit') then raise exception 'FORBIDDEN'; end if;
  update campaign set status = 'cancelled', version = version + 1, updated_at = now() where id = p_id and company_id = current_company() and status = 'draft';
  if not found then perform err('NOT_FOUND'); end if;
end $$;
-- the link in the email: no sign-in, one token per recipient, safe to open twice
create or replace function marketing_unsubscribe(p_token text) returns jsonb language plpgsql security definer set search_path = public as $$
declare s campaign_send;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into s from campaign_send where token = p_token; if not found then perform err('NOT_FOUND'); end if;
  if s.unsubscribed_at is null then
    update campaign_send set unsubscribed_at = now() where id = s.id;
    update consent set withdrawn_at = now() where company_id = s.company_id and subject_type = s.subject_type and subject_id = s.subject_id and purpose = 'marketing' and withdrawn_at is null;
    insert into consent (company_id, subject_type, subject_id, purpose, granted, proof, withdrawn_at) values (s.company_id, s.subject_type, s.subject_id, 'marketing', false, 'unsubscribe link', now());
    if s.subject_type = 'contact' then update contact set email_opt_out = true where id = s.subject_id; else update lead set email_opt_out = true where id = s.subject_id; end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;
create or replace function bootstrap_marketing(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Marketer', '{"campaign":{"read":true,"create":true,"edit":true},"contact":{"read":true},"lead":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Marketing manager', '{"campaign":{"read":true,"create":true,"edit":true,"send":true},"contact":{"read":true},"lead":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_marketing_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_marketing(new.id); return new; end $$;
create trigger trg_company_marketing after insert on company for each row execute function company_marketing_bootstrap();
select bootstrap_marketing(id) from company;
revoke all on function bootstrap_marketing(uuid), company_marketing_bootstrap(), marketing_recipients(uuid, text) from public, anon, authenticated;
revoke all on function campaign_save(uuid, jsonb), campaign_audience(uuid), campaign_launch(uuid), campaign_cancel(uuid), marketing_unsubscribe(text) from public;
grant execute on function campaign_save(uuid, jsonb), campaign_audience(uuid), campaign_launch(uuid), campaign_cancel(uuid) to authenticated;
grant execute on function marketing_unsubscribe(text) to anon, authenticated;
