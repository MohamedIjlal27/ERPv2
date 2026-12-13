-- Shared inbox on a channel adapter, message templates and a keyword chatbot that can capture a lead.
-- Permission object "inbox": read, create (reply, assign, close, receive), edit (templates and chatbot flows). Administrators can do everything.
-- The channel is a stand-in: inbox_receive is what a real WhatsApp, SMS or email provider webhook would call. Nothing here talks to a provider.
create table msg_template (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  body text not null check (length(btrim(body)) between 1 and 2000), active boolean not null default true, created_at timestamptz not null default now());
create unique index msg_template_name on msg_template (company_id, lower(btrim(name)));
create table bot_flow (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), keywords text[] not null default '{}' check (cardinality(keywords) <= 20),
  reply text not null check (length(btrim(reply)) between 1 and 1000), capture_lead boolean not null default false, active boolean not null default true, created_at timestamptz not null default now());
create unique index bot_flow_name on bot_flow (company_id, lower(btrim(name)));
create table msg_thread (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')), handle text not null check (length(btrim(handle)) between 1 and 120), display_name text not null default '' check (length(display_name) <= 120),
  contact_id uuid references contact(id) on delete set null, lead_id uuid references lead(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'closed')), assignee_id uuid references user_profile(id) on delete set null,
  unread int not null default 0 check (unread >= 0), last_at timestamptz not null default now(), last_text text not null default '', created_at timestamptz not null default now());
create unique index msg_thread_handle on msg_thread (company_id, channel, lower(btrim(handle)));
create index on msg_thread (company_id, status, last_at desc);
create table msg_message (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, thread_id uuid not null references msg_thread(id) on delete cascade,
  direction text not null check (direction in ('in', 'out', 'bot')), body text not null check (length(btrim(body)) between 1 and 2000), created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on msg_message (thread_id, created_at);
alter table msg_template enable row level security; alter table bot_flow enable row level security; alter table msg_thread enable row level security; alter table msg_message enable row level security;
revoke all on msg_template, bot_flow, msg_thread, msg_message from anon, authenticated;
create trigger aud_msg_template after insert or update or delete on msg_template for each row execute function audit_row('msg_template');
create trigger aud_bot_flow after insert or update or delete on bot_flow for each row execute function audit_row('bot_flow');
create view msg_template_v as select t.id, t.name, t.channel, t.body, t.active from msg_template t where t.company_id = current_company() and has_perm('inbox', 'read');
create view bot_flow_v as select f.id, f.name, f.keywords, f.reply, f.capture_lead, f.active from bot_flow f where f.company_id = current_company() and has_perm('inbox', 'read');
create view msg_thread_v as select t.id, t.channel, t.handle, t.display_name, t.contact_id, t.lead_id, t.status, t.assignee_id, t.unread, t.last_at, t.last_text from msg_thread t where t.company_id = current_company() and has_perm('inbox', 'read');
create view msg_message_v as select m.id, m.thread_id, m.direction, m.body, m.created_at from msg_message m where m.company_id = current_company() and has_perm('inbox', 'read');
grant select on msg_template_v, bot_flow_v, msg_thread_v, msg_message_v to authenticated;

create or replace function inbox_need(p_action text) returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not (has_perm('inbox', p_action) or is_admin()) then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
-- {{first_name}}, {{last_name}} and {{company}} are filled from the person; anything else is left as written
create or replace function msg_render(p_body text, p_first text, p_last text, p_company text) returns text language sql immutable as $$
  select replace(replace(replace(p_body, '{{first_name}}', coalesce(nullif(p_first, ''), 'there')), '{{last_name}}', coalesce(p_last, '')), '{{company}}', coalesce(p_company, ''))
$$;
create or replace function inbox_template_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('edit'); r uuid := p_id;
begin
  begin
    if p_id is null then insert into msg_template (company_id, name, channel, body, active) values (v, p ->> 'name', p ->> 'channel', p ->> 'body', coalesce((p ->> 'active')::boolean, true)) returning id into r;
    else update msg_template set name = p ->> 'name', channel = p ->> 'channel', body = p ->> 'body', active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function inbox_template_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('edit');
begin delete from msg_template where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function inbox_flow_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('edit'); r uuid := p_id; kw text[] := coalesce(array(select lower(btrim(x)) from jsonb_array_elements_text(coalesce(p -> 'keywords', '[]')) x where btrim(x) <> ''), '{}');
begin
  begin
    if p_id is null then insert into bot_flow (company_id, name, keywords, reply, capture_lead, active) values (v, p ->> 'name', kw, p ->> 'reply', coalesce((p ->> 'capture_lead')::boolean, false), coalesce((p ->> 'active')::boolean, true)) returning id into r;
    else update bot_flow set name = p ->> 'name', keywords = kw, reply = p ->> 'reply', capture_lead = coalesce((p ->> 'capture_lead')::boolean, false), active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function inbox_flow_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('edit');
begin delete from bot_flow where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end $$;

-- A message arrives on a channel: find or open the thread, link it to a known person by phone or email, store it, then let the first matching chatbot flow answer (and capture a lead if it says so).
create or replace function inbox_receive(p_channel text, p_handle text, p_name text, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('create'); t msg_thread; h text := btrim(coalesce(p_handle, '')); b text := btrim(coalesce(p_body, '')); d text := regexp_replace(h, '\D', '', 'g'); f bot_flow; lid uuid; ln text;
begin
  if p_channel not in ('whatsapp', 'sms', 'email') or h = '' or length(h) > 120 or b = '' or length(b) > 2000 then perform err('INVALID_INPUT', 'values'); end if;
  select * into t from msg_thread where company_id = v and channel = p_channel and (lower(btrim(handle)) = lower(h) or (p_channel <> 'email' and length(d) >= 7 and regexp_replace(handle, '\D', '', 'g') = d)) limit 1;
  if not found then
    insert into msg_thread (company_id, channel, handle, display_name) values (v, p_channel, h, left(btrim(coalesce(p_name, '')), 120)) returning * into t;
    update msg_thread set contact_id = (select c.id from contact c where c.company_id = v and c.anonymised_at is null and ((p_channel = 'email' and lower(c.email) = lower(h)) or (p_channel <> 'email' and length(d) >= 7 and (regexp_replace(c.mobile, '\D', '', 'g') = d or regexp_replace(c.phone, '\D', '', 'g') = d))) limit 1) where id = t.id;
    update msg_thread set lead_id = (select l.id from lead l where l.company_id = v and l.status <> 'converted' and ((p_channel = 'email' and lower(l.email) = lower(h)) or (p_channel <> 'email' and length(d) >= 7 and (regexp_replace(l.mobile, '\D', '', 'g') = d or regexp_replace(l.phone, '\D', '', 'g') = d))) limit 1) where id = t.id and contact_id is null;
  end if;
  insert into msg_message (company_id, thread_id, direction, body) values (v, t.id, 'in', b);
  update msg_thread set unread = unread + 1, status = 'open', last_at = now(), last_text = left(b, 200), display_name = case when display_name = '' then left(btrim(coalesce(p_name, '')), 120) else display_name end where id = t.id;
  select * into f from bot_flow where company_id = v and active and exists (select 1 from unnest(keywords) k where position(k in lower(b)) > 0) order by created_at limit 1;
  if found then
    insert into msg_message (company_id, thread_id, direction, body) values (v, t.id, 'bot', f.reply); update msg_thread set last_text = left(f.reply, 200) where id = t.id;
    if f.capture_lead and t.contact_id is null and t.lead_id is null then
      ln := coalesce(nullif(btrim(coalesce(p_name, '')), ''), h);
      insert into lead (company_id, owner_id, last_name, phone, email, source, description) values (v, current_profile_id(), left(ln, 120), case when p_channel = 'email' then '' else h end, case when p_channel = 'email' then h else '' end, 'chat', left(b, 500)) returning id into lid;
      update msg_thread set lead_id = lid where id = t.id;
    end if;
  end if;
  return t.id;
end $$;
create or replace function inbox_reply(p_thread uuid, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('create'); b text := btrim(coalesce(p_body, '')); m uuid;
begin
  if not exists (select 1 from msg_thread where id = p_thread and company_id = v) then perform err('NOT_FOUND'); end if;
  if b = '' or length(b) > 2000 then perform err('INVALID_INPUT', 'values'); end if;
  insert into msg_message (company_id, thread_id, direction, body, created_by) values (v, p_thread, 'out', b, current_profile_id()) returning id into m;
  update msg_thread set last_at = now(), last_text = left(b, 200), unread = 0, status = 'open', assignee_id = coalesce(assignee_id, current_profile_id()) where id = p_thread; return m;
end $$;
create or replace function inbox_read(p_thread uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('read');
begin update msg_thread set unread = 0 where id = p_thread and company_id = v; end $$;
create or replace function inbox_assign(p_thread uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('create');
begin
  if p_user is not null and not exists (select 1 from user_profile where id = p_user and company_id = v and active) then perform err('NOT_FOUND'); end if;
  update msg_thread set assignee_id = p_user where id = p_thread and company_id = v; if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function inbox_status(p_thread uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('create');
begin
  if p_status not in ('open', 'closed') then perform err('INVALID_INPUT', 'values'); end if;
  update msg_thread set status = p_status where id = p_thread and company_id = v; if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function inbox_link(p_thread uuid, p_contact uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := inbox_need('create'); o uuid;
begin
  if p_contact is not null then select owner_id into o from contact where id = p_contact and company_id = v; if not found or not can_see('contact', o) then perform err('NOT_FOUND'); end if; end if;
  update msg_thread set contact_id = p_contact where id = p_thread and company_id = v; if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function bootstrap_inbox(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Inbox agent', '{"inbox":{"read":true,"create":true},"contact":{"read":true}}') on conflict do nothing;
  insert into msg_template (company_id, name, channel, body) values (p_company, 'Thanks for getting in touch', 'whatsapp', 'Hi {{first_name}}, thanks for your message. We will get back to you shortly.') on conflict do nothing;
  insert into bot_flow (company_id, name, keywords, reply, capture_lead) values (p_company, 'Opening hours', '{hours,open,opening}', 'We are open Sunday to Thursday, 9am to 6pm. Leave your name and number and we will call you.', true) on conflict do nothing;
end $$;
create or replace function company_inbox_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_inbox(new.id); return new; end $$;
create trigger trg_company_inbox after insert on company for each row execute function company_inbox_bootstrap();
select bootstrap_inbox(id) from company;
revoke all on function bootstrap_inbox(uuid), company_inbox_bootstrap(), inbox_need(text) from public, anon, authenticated;
revoke all on function inbox_template_save(uuid, jsonb), inbox_template_delete(uuid), inbox_flow_save(uuid, jsonb), inbox_flow_delete(uuid), inbox_receive(text, text, text, text), inbox_reply(uuid, text), inbox_read(uuid), inbox_assign(uuid, uuid), inbox_status(uuid, text), inbox_link(uuid, uuid) from public, anon;
grant execute on function inbox_template_save(uuid, jsonb), inbox_template_delete(uuid), inbox_flow_save(uuid, jsonb), inbox_flow_delete(uuid), inbox_receive(text, text, text, text), inbox_reply(uuid, text), inbox_read(uuid), inbox_assign(uuid, uuid), inbox_status(uuid, text), inbox_link(uuid, uuid), msg_render(text, text, text, text) to authenticated;
