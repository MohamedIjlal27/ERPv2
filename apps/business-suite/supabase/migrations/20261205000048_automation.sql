-- Automation: API keys (hashed, scoped, shown once), webhooks with a delivery log, smart alerts (signals) and territory rules.
-- Keys and webhooks are administrator-only. Signals and territories use permission object "automation" (read, create); administrators can do everything.
-- Webhook delivery is simulated inside the database (nothing leaves the system) until a real sender is connected.
create table api_key (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 60),
  prefix text not null, key_hash text not null unique, scopes text[] not null check (scopes <> '{}' and scopes <@ array['read_leads', 'read_contacts']),
  created_by uuid references user_profile(id) on delete set null, last_used_at timestamptz, revoked_at timestamptz, created_at timestamptz not null default now());
create table webhook (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, url text not null check (url ~ '^https://[^\s/]+(/\S*)?$' and length(url) <= 300),
  events text[] not null check (events <> '{}' and events <@ array['lead.created', 'opportunity.won', 'activity.created']), secret text not null, active boolean not null default true,
  created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create table webhook_delivery (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, webhook_id uuid not null references webhook(id) on delete cascade,
  event text not null, payload jsonb not null, signature text not null, status text not null default 'pending' check (status in ('pending', 'sent', 'failed')), attempts int not null default 0,
  response_code int, created_at timestamptz not null default now(), last_attempt_at timestamptz);
create index on webhook_delivery (webhook_id, created_at desc);
create table signal_rule (company_id uuid not null references company(id) on delete cascade, kind text not null check (kind in ('stale_deal', 'hot_lead_untouched', 'overdue_task', 'quote_unanswered')),
  days int not null check (days between 1 and 365), active boolean not null default true, primary key (company_id, kind));
create table signal (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, kind text not null, subject_type text not null, subject_id uuid not null,
  message text not null, owner_id uuid references user_profile(id) on delete set null, status text not null default 'open' check (status in ('open', 'acked', 'snoozed', 'resolved')), snooze_until date, created_at timestamptz not null default now());
create unique index on signal (company_id, kind, subject_id) where status in ('open', 'acked', 'snoozed');
create table territory (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 60),
  city text not null default '' check (length(city) <= 60), industry text not null default '' check (length(industry) <= 60), owner_id uuid not null references user_profile(id) on delete cascade,
  priority int not null default 100 check (priority between 1 and 1000), active boolean not null default true, created_at timestamptz not null default now(), check (city <> '' or industry <> ''));
alter table api_key enable row level security; alter table webhook enable row level security; alter table webhook_delivery enable row level security; alter table signal_rule enable row level security; alter table signal enable row level security; alter table territory enable row level security;
revoke all on api_key, webhook, webhook_delivery, signal_rule, signal, territory from anon, authenticated;
create trigger aud_api_key after insert or update on api_key for each row execute function audit_row('api_key');
create trigger aud_webhook after insert or update or delete on webhook for each row execute function audit_row('webhook');
create trigger aud_territory after insert or update or delete on territory for each row execute function audit_row('territory');
create or replace function auto_need(p_action text) returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not (has_perm('automation', p_action) or is_admin()) then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
create or replace function auto_admin() returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
create or replace function auto_can_read() returns boolean language sql stable security definer set search_path = public as $$ select current_company() is not null and (has_perm('automation', 'read') or is_admin()) $$;
create view api_key_v as select id, name, prefix, scopes, last_used_at, revoked_at, created_at from api_key where company_id = current_company() and is_admin();
create view webhook_v as select id, url, events, secret, active, created_at, (select count(*) from webhook_delivery d where d.webhook_id = webhook.id and d.status = 'failed')::int as failed from webhook where company_id = current_company() and is_admin();
create view webhook_delivery_v as select id, webhook_id, event, payload, signature, status, attempts, response_code, created_at, last_attempt_at from webhook_delivery where company_id = current_company() and is_admin();
create view signal_rule_v as select kind, days, active from signal_rule where company_id = current_company() and auto_can_read();
create view signal_v as select id, kind, subject_type, subject_id, message, owner_id, status, snooze_until, created_at from signal where company_id = current_company() and auto_can_read() and (is_admin() or owner_id = current_profile_id());
create view territory_v as select id, name, city, industry, owner_id, priority, active from territory where company_id = current_company() and auto_can_read();
grant select on api_key_v, webhook_v, webhook_delivery_v, signal_rule_v, signal_v, territory_v to authenticated;

-- API keys: the plain key exists only in the return value of api_key_create
create or replace function api_key_create(p_name text, p_scopes text[]) returns text language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); k text := 'sk_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  begin insert into api_key (company_id, name, prefix, key_hash, scopes, created_by) values (v, btrim(coalesce(p_name, '')), left(k, 7), encode(sha256(convert_to(k, 'UTF8')), 'hex'), coalesce(p_scopes, '{}'), current_profile_id());
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end; return k;
end $$;
create or replace function api_key_revoke(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin update api_key set revoked_at = now() where id = p_id and company_id = auto_admin() and revoked_at is null; if not found then perform err('NOT_FOUND'); end if; end $$;
-- the public read endpoint: a valid, unrevoked key with the scope returns that company's leads (newest 100). Callable without signing in.
create or replace function api_leads(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key;
begin
  select * into k from api_key where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null and 'read_leads' = any(scopes);
  if not found then perform err('FORBIDDEN'); end if; update api_key set last_used_at = now() where id = k.id;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'first_name', l.first_name, 'last_name', l.last_name, 'company_name', l.company_name, 'status', l.status, 'created_at', l.created_at) order by l.created_at desc)
    from (select * from lead where company_id = k.company_id order by created_at desc limit 100) l), '[]');
end $$;
-- webhooks
create or replace function webhook_save(p_id uuid, p_url text, p_events text[], p_active boolean) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); r uuid := p_id;
begin
  begin
    if p_id is null then insert into webhook (company_id, url, events, secret, created_by) values (v, btrim(coalesce(p_url, '')), coalesce(p_events, '{}'), 'whsec_' || replace(gen_random_uuid()::text, '-', ''), current_profile_id()) returning id into r;
    else update webhook set url = btrim(coalesce(p_url, '')), events = coalesce(p_events, '{}'), active = coalesce(p_active, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end; return r;
end $$;
create or replace function webhook_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from webhook where id = p_id and company_id = auto_admin(); if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function webhook_queue(p_company uuid, p_event text, p_payload jsonb) returns void language sql security definer set search_path = public as $$
  insert into webhook_delivery (company_id, webhook_id, event, payload, signature) select w.company_id, w.id, p_event, p_payload, encode(sha256(convert_to(w.secret || p_payload::text, 'UTF8')), 'hex') from webhook w where w.company_id = p_company and w.active and p_event = any(w.events) $$;
create or replace function webhook_test(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); w webhook;
begin select * into w from webhook where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if;
  insert into webhook_delivery (company_id, webhook_id, event, payload, signature) values (v, w.id, 'ping', '{"ping":true}', encode(sha256(convert_to(w.secret || '{"ping": true}', 'UTF8')), 'hex')); end $$;
-- simulated send: an address whose host contains "fail" counts as unreachable. A real sender replaces this and calls the same bookkeeping.
create or replace function webhook_send(p_delivery uuid) returns text language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); d webhook_delivery; w webhook; ok boolean;
begin
  select * into d from webhook_delivery where id = p_delivery and company_id = v; if not found then perform err('NOT_FOUND'); end if; if d.status = 'sent' then return 'sent'; end if;
  select * into w from webhook where id = d.webhook_id; ok := w.url !~* '^https://[^/]*fail';
  update webhook_delivery set attempts = attempts + 1, last_attempt_at = now(), status = case when ok then 'sent' else 'failed' end, response_code = case when ok then 200 else 503 end where id = p_delivery;
  return case when ok then 'sent' else 'failed' end;
end $$;
create or replace function webhook_send_pending() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; d uuid;
begin perform auto_admin(); for d in select id from webhook_delivery where company_id = current_company() and status in ('pending', 'failed') and attempts < 5 order by created_at limit 50 loop perform webhook_send(d); n := n + 1; end loop; return n; end $$;
create or replace function trg_wh_lead() returns trigger language plpgsql security definer set search_path = public as $$
begin perform webhook_queue(new.company_id, 'lead.created', jsonb_build_object('id', new.id, 'first_name', new.first_name, 'last_name', new.last_name, 'company_name', new.company_name, 'status', new.status)); return new; end $$;
create trigger wh_lead after insert on lead for each row execute function trg_wh_lead();
create or replace function trg_wh_won() returns trigger language plpgsql security definer set search_path = public as $$
begin if new.is_won and not old.is_won then perform webhook_queue(new.company_id, 'opportunity.won', jsonb_build_object('id', new.id, 'name', new.name, 'amount', new.amount)); end if; return new; end $$;
create trigger wh_won after update on opportunity for each row execute function trg_wh_won();
-- signals
create or replace function bootstrap_automation(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Automation desk', '{"automation":{"read":true,"create":true},"lead":{"read":true},"opportunity":{"read":true}}') on conflict do nothing;
  insert into signal_rule (company_id, kind, days) values (p_company, 'stale_deal', 14), (p_company, 'hot_lead_untouched', 3), (p_company, 'overdue_task', 1), (p_company, 'quote_unanswered', 7) on conflict do nothing;
end $$;
create or replace function company_automation_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_automation(new.id); return new; end $$;
create trigger trg_company_automation after insert on company for each row execute function company_automation_bootstrap();
select bootstrap_automation(id) from company;
create or replace function signal_rule_set(p_kind text, p_days int, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create');
begin if p_days is null or p_days not between 1 and 365 then perform err('INVALID_INPUT', 'days'); end if;
  update signal_rule set days = p_days, active = coalesce(p_active, true) where company_id = v and kind = p_kind; if not found then perform err('NOT_FOUND'); end if; end $$;
-- scan: opens one alert per subject per rule; closes alerts whose cause is gone; wakes snoozed alerts. Returns the number newly opened.
create or replace function signal_scan() returns int language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create'); n int := 0; r record; d int;
begin
  update signal set status = 'open', snooze_until = null where company_id = v and status = 'snoozed' and snooze_until <= current_date;
  select days into d from signal_rule where company_id = v and kind = 'stale_deal' and active;
  if found then
    for r in select o.id, o.owner_id, o.name from opportunity o where o.company_id = v and not o.is_closed and o.updated_at < now() - make_interval(days => d) loop
      insert into signal (company_id, kind, subject_type, subject_id, message, owner_id) values (v, 'stale_deal', 'opportunity', r.id, 'No movement for ' || d || '+ days: ' || r.name, r.owner_id) on conflict do nothing; if found then n := n + 1; end if; end loop;
  end if;
  update signal s set status = 'resolved' where s.company_id = v and s.kind = 'stale_deal' and s.status <> 'resolved' and not exists (select 1 from opportunity o where o.id = s.subject_id and not o.is_closed and o.updated_at < now() - make_interval(days => coalesce((select days from signal_rule where company_id = v and kind = 'stale_deal'), 14))) ;
  select days into d from signal_rule where company_id = v and kind = 'hot_lead_untouched' and active;
  if found then
    for r in select l.id, l.owner_id, btrim(l.first_name || ' ' || l.last_name) as nm from lead l where l.company_id = v and l.rating = 'hot' and l.status not in ('converted', 'unqualified') and l.created_at < now() - make_interval(days => d)
      and not exists (select 1 from activity a where a.related_type = 'lead' and a.related_id = l.id and a.created_at > now() - make_interval(days => d)) loop
      insert into signal (company_id, kind, subject_type, subject_id, message, owner_id) values (v, 'hot_lead_untouched', 'lead', r.id, 'Hot lead not contacted for ' || d || '+ days: ' || coalesce(nullif(r.nm, ''), 'unnamed'), r.owner_id) on conflict do nothing; if found then n := n + 1; end if; end loop;
  end if;
  update signal s set status = 'resolved' where s.company_id = v and s.kind = 'hot_lead_untouched' and s.status <> 'resolved' and exists (select 1 from lead l where l.id = s.subject_id and (l.status in ('converted', 'unqualified') or l.rating is distinct from 'hot'));
  select days into d from signal_rule where company_id = v and kind = 'overdue_task' and active;
  if found then
    for r in select a.id, a.owner_id, a.subject from activity a where a.company_id = v and a.kind = 'task' and a.done_at is null and a.due_date < current_date - (d - 1) loop
      insert into signal (company_id, kind, subject_type, subject_id, message, owner_id) values (v, 'overdue_task', 'activity', r.id, 'Overdue task: ' || r.subject, r.owner_id) on conflict do nothing; if found then n := n + 1; end if; end loop;
  end if;
  update signal s set status = 'resolved' where s.company_id = v and s.kind = 'overdue_task' and s.status <> 'resolved' and exists (select 1 from activity a where a.id = s.subject_id and a.done_at is not null);
  select days into d from signal_rule where company_id = v and kind = 'quote_unanswered' and active;
  if found then
    for r in select q.id, q.owner_id, q.number from quote q where q.company_id = v and q.status = 'sent' and q.updated_at < now() - make_interval(days => d) loop
      insert into signal (company_id, kind, subject_type, subject_id, message, owner_id) values (v, 'quote_unanswered', 'quote', r.id, 'Quote ' || r.number || ' sent ' || d || '+ days ago, no answer', r.owner_id) on conflict do nothing; if found then n := n + 1; end if; end loop;
  end if;
  update signal s set status = 'resolved' where s.company_id = v and s.kind = 'quote_unanswered' and s.status <> 'resolved' and exists (select 1 from quote q where q.id = s.subject_id and q.status <> 'sent');
  return n;
end $$;
create or replace function signal_set(p_id uuid, p_status text, p_days int) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create');
begin
  if p_status not in ('acked', 'snoozed', 'resolved', 'open') or (p_status = 'snoozed' and (p_days is null or p_days not between 1 and 90)) then perform err('INVALID_INPUT', 'values'); end if;
  update signal set status = p_status, snooze_until = case when p_status = 'snoozed' then current_date + p_days end where id = p_id and company_id = v and (is_admin() or owner_id = current_profile_id()); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- territories: first matching rule (lowest priority number) decides the owner; a rule needs a city or an industry or both
create or replace function territory_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create'); r uuid := p_id;
begin
  if not is_admin() and not has_perm('automation', 'create') then perform err('FORBIDDEN'); end if;
  if not exists (select 1 from user_profile where id = (p ->> 'owner_id')::uuid and company_id = v and active) then perform err('NOT_FOUND'); end if;
  begin
    if p_id is null then insert into territory (company_id, name, city, industry, owner_id, priority) values (v, btrim(coalesce(p ->> 'name', '')), btrim(coalesce(p ->> 'city', '')), btrim(coalesce(p ->> 'industry', '')), (p ->> 'owner_id')::uuid, coalesce((p ->> 'priority')::int, 100)) returning id into r;
    else update territory set name = btrim(coalesce(p ->> 'name', '')), city = btrim(coalesce(p ->> 'city', '')), industry = btrim(coalesce(p ->> 'industry', '')), owner_id = (p ->> 'owner_id')::uuid, priority = coalesce((p ->> 'priority')::int, 100), active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end; return r;
end $$;
create or replace function territory_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from territory where id = p_id and company_id = auto_need('create'); if not found then perform err('NOT_FOUND'); end if; end $$;
-- which territory owns this lead
create or replace function territory_match(p_company uuid, p_city text, p_industry text) returns uuid language sql stable security definer set search_path = public as $$
  select owner_id from territory where company_id = p_company and active and (city = '' or lower(city) = lower(btrim(p_city))) and (industry = '' or lower(industry) = lower(btrim(p_industry))) order by priority, created_at limit 1 $$;
-- hand every open lead that matches a rule to the rule's owner; returns how many changed hands
create or replace function territory_apply() returns int language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create'); n int;
begin
  perform auto_admin();
  with m as (select l.id, territory_match(v, l.city, l.industry) as o from lead l where l.company_id = v and l.status not in ('converted', 'unqualified'))
  update lead l set owner_id = m.o from m where l.id = m.id and m.o is not null and l.owner_id is distinct from m.o;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function bootstrap_automation(uuid), company_automation_bootstrap(), auto_need(text), auto_admin(), webhook_queue(uuid, text, jsonb), trg_wh_lead(), trg_wh_won(), territory_match(uuid, text, text) from public, anon, authenticated;
revoke all on function api_key_create(text, text[]), api_key_revoke(uuid), webhook_save(uuid, text, text[], boolean), webhook_delete(uuid), webhook_test(uuid), webhook_send(uuid), webhook_send_pending(), signal_rule_set(text, int, boolean), signal_scan(), signal_set(uuid, text, int), territory_save(uuid, jsonb), territory_delete(uuid), territory_apply(), auto_can_read() from public, anon;
grant execute on function api_key_create(text, text[]), api_key_revoke(uuid), webhook_save(uuid, text, text[], boolean), webhook_delete(uuid), webhook_test(uuid), webhook_send(uuid), webhook_send_pending(), signal_rule_set(text, int, boolean), signal_scan(), signal_set(uuid, text, int), territory_save(uuid, jsonb), territory_delete(uuid), territory_apply(), auto_can_read() to authenticated;
grant execute on function api_leads(text) to anon, authenticated;
