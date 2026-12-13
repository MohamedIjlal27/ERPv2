-- Collaboration: call log, meetings (attendees, agenda, notes, action items) and team chat.
-- Permission object "collab": read, create. Administrators can do everything. A call is a record of a call that happened (no telephony); a person is a lead or a contact.
create table call_log (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid references contact(id) on delete cascade, lead_id uuid references lead(id) on delete cascade,
  direction text not null check (direction in ('in', 'out')), duration_s int not null check (duration_s between 0 and 86400), outcome text not null check (outcome in ('answered', 'no_answer', 'voicemail', 'busy', 'wrong_number')),
  note text not null default '' check (length(note) <= 1000), called_at timestamptz not null default now(), created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(),
  check (num_nonnulls(contact_id, lead_id) = 1));
create index on call_log (company_id, called_at desc);
create table meeting (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, title text not null check (length(btrim(title)) between 1 and 120),
  starts_at timestamptz not null, ends_at timestamptz not null, location text not null default '' check (length(location) <= 200), contact_id uuid references contact(id) on delete set null, lead_id uuid references lead(id) on delete set null,
  agenda text not null default '' check (length(agenda) <= 2000), notes text not null default '' check (length(notes) <= 4000), status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours'), check (num_nonnulls(contact_id, lead_id) <= 1));
create index on meeting (company_id, starts_at);
create table meeting_attendee (meeting_id uuid not null references meeting(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade, primary key (meeting_id, user_id));
create index on meeting_attendee (user_id);
create table meeting_action (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, meeting_id uuid not null references meeting(id) on delete cascade,
  text text not null check (length(btrim(text)) between 1 and 300), assignee_id uuid references user_profile(id) on delete set null, done boolean not null default false, created_at timestamptz not null default now());
create index on meeting_action (meeting_id);
create table chat_channel (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null default '' check (length(name) <= 40), kind text not null check (kind in ('channel', 'dm')),
  created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), last_at timestamptz not null default now(), check ((kind = 'channel' and length(btrim(name)) >= 1) or kind = 'dm'));
create unique index chat_channel_name on chat_channel (company_id, lower(btrim(name))) where kind = 'channel';
create table chat_member (channel_id uuid not null references chat_channel(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade, last_read_at timestamptz not null default now(), primary key (channel_id, user_id));
create index on chat_member (user_id);
create table chat_message (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, channel_id uuid not null references chat_channel(id) on delete cascade, sender_id uuid references user_profile(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 2000), created_at timestamptz not null default now());
create index on chat_message (channel_id, created_at);
alter table call_log enable row level security; alter table meeting enable row level security; alter table meeting_attendee enable row level security; alter table meeting_action enable row level security;
alter table chat_channel enable row level security; alter table chat_member enable row level security; alter table chat_message enable row level security;
revoke all on call_log, meeting, meeting_attendee, meeting_action, chat_channel, chat_member, chat_message from anon, authenticated;
create trigger aud_call_log after insert on call_log for each row execute function audit_row('call_log');
create trigger aud_meeting after insert or update or delete on meeting for each row execute function audit_row('meeting');
create or replace function collab_need(p_action text) returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not (has_perm('collab', p_action) or is_admin()) then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
create or replace function collab_can_read() returns boolean language sql stable security definer set search_path = public as $$ select current_company() is not null and (has_perm('collab', 'read') or is_admin()) $$;
create view call_log_v as select c.id, c.contact_id, c.lead_id, c.direction, c.duration_s, c.outcome, c.note, c.called_at, c.created_by from call_log c where c.company_id = current_company() and collab_can_read()
  and ((c.contact_id is not null and can_see('contact', (select owner_id from contact k where k.id = c.contact_id))) or (c.lead_id is not null and can_see('lead', (select owner_id from lead l where l.id = c.lead_id))));
create view meeting_v as select m.id, m.title, m.starts_at, m.ends_at, m.location, m.contact_id, m.lead_id, m.agenda, m.notes, m.status, m.created_by,
  coalesce((select jsonb_agg(a.user_id) from meeting_attendee a where a.meeting_id = m.id), '[]') as attendees,
  coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'text', x.text, 'assignee_id', x.assignee_id, 'done', x.done) order by x.created_at) from meeting_action x where x.meeting_id = m.id), '[]') as actions
  from meeting m where m.company_id = current_company() and collab_can_read() and (is_admin() or m.created_by = current_profile_id() or exists (select 1 from meeting_attendee a where a.meeting_id = m.id and a.user_id = current_profile_id()));
create view chat_channel_v as select c.id, c.name, c.kind, c.last_at,
  coalesce((select jsonb_agg(m.user_id) from chat_member m where m.channel_id = c.id), '[]') as member_ids,
  (select count(*) from chat_message x where x.channel_id = c.id and x.sender_id is distinct from current_profile_id() and x.created_at > coalesce((select m.last_read_at from chat_member m where m.channel_id = c.id and m.user_id = current_profile_id()), '-infinity'))::int as unread
  from chat_channel c where c.company_id = current_company() and collab_can_read() and (c.kind = 'channel' or exists (select 1 from chat_member m where m.channel_id = c.id and m.user_id = current_profile_id()));
create view chat_message_v as select x.id, x.channel_id, x.sender_id, x.body, x.created_at from chat_message x where x.company_id = current_company() and collab_can_read() and exists (select 1 from chat_channel_v c where c.id = x.channel_id);
grant select on call_log_v, meeting_v, chat_channel_v, chat_message_v to authenticated;

create or replace function call_log_add(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); o uuid; r uuid; who text; kind_t text; rid uuid; oc text := p ->> 'outcome';
begin
  if (p ->> 'contact_id') is not null then kind_t := 'contact'; rid := (p ->> 'contact_id')::uuid; select owner_id, btrim(first_name || ' ' || last_name) into o, who from contact where id = rid and company_id = v;
  elsif (p ->> 'lead_id') is not null then kind_t := 'lead'; rid := (p ->> 'lead_id')::uuid; select owner_id, btrim(first_name || ' ' || last_name) into o, who from lead where id = rid and company_id = v;
  else perform err('INVALID_INPUT', 'person'); end if;
  if not found or not can_see(kind_t, o) then perform err('NOT_FOUND'); end if;
  begin
    insert into call_log (company_id, contact_id, lead_id, direction, duration_s, outcome, note, called_at, created_by) values (v, case when kind_t = 'contact' then rid end, case when kind_t = 'lead' then rid end, p ->> 'direction', coalesce((p ->> 'duration_s')::int, 0), oc, left(coalesce(p ->> 'note', ''), 1000), coalesce((p ->> 'called_at')::timestamptz, now()), current_profile_id()) returning id into r;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  insert into activity (company_id, owner_id, kind, subject, done_at, related_type, related_id, description) values (v, current_profile_id(), 'call', left('Call with ' || coalesce(nullif(who, ''), 'unnamed') || ' (' || replace(oc, '_', ' ') || ')', 200), now(), kind_t, rid, left(coalesce(p ->> 'note', ''), 1000));
  return r;
end $$;
create or replace function call_log_note(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create');
begin
  if length(coalesce(p_note, '')) > 1000 then perform err('INVALID_INPUT', 'note'); end if;
  update call_log set note = coalesce(p_note, '') where id = p_id and company_id = v and (created_by = current_profile_id() or is_admin()); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- meeting: p = {title, starts_at, ends_at, location, contact_id|lead_id, agenda, attendees[user ids]}. Nobody may be in two scheduled meetings at once.
create or replace function meeting_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); r uuid := p_id; a uuid; att uuid[] := coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'attendees', '[]'))::uuid), '{}'); s timestamptz; e timestamptz; o uuid;
begin
  begin s := (p ->> 'starts_at')::timestamptz; e := (p ->> 'ends_at')::timestamptz; exception when others then perform err('INVALID_INPUT', 'values'); end;
  if s is null or e is null or e <= s or e > s + interval '12 hours' or length(btrim(coalesce(p ->> 'title', ''))) not between 1 and 120 then perform err('INVALID_INPUT', 'values'); end if;
  if not (current_profile_id() = any(att)) then att := att || current_profile_id(); end if;
  if exists (select 1 from unnest(att) u where not exists (select 1 from user_profile where id = u and company_id = v and active)) then perform err('NOT_FOUND'); end if;
  if (p ->> 'contact_id') is not null then select owner_id into o from contact where id = (p ->> 'contact_id')::uuid and company_id = v; if not found or not can_see('contact', o) then perform err('NOT_FOUND'); end if; end if;
  if (p ->> 'lead_id') is not null then select owner_id into o from lead where id = (p ->> 'lead_id')::uuid and company_id = v; if not found or not can_see('lead', o) then perform err('NOT_FOUND'); end if; end if;
  if p_id is not null and not exists (select 1 from meeting where id = p_id and company_id = v and (created_by = current_profile_id() or is_admin()) and status = 'scheduled') then perform err('NOT_FOUND'); end if;
  if exists (select 1 from meeting_attendee a2 join meeting m on m.id = a2.meeting_id where a2.user_id = any(att) and m.company_id = v and m.status = 'scheduled' and m.id is distinct from p_id and m.starts_at < e and m.ends_at > s) then perform err('CONFLICT'); end if;
  begin
    if p_id is null then insert into meeting (company_id, title, starts_at, ends_at, location, contact_id, lead_id, agenda, created_by) values (v, btrim(p ->> 'title'), s, e, coalesce(p ->> 'location', ''), (p ->> 'contact_id')::uuid, (p ->> 'lead_id')::uuid, coalesce(p ->> 'agenda', ''), current_profile_id()) returning id into r;
    else update meeting set title = btrim(p ->> 'title'), starts_at = s, ends_at = e, location = coalesce(p ->> 'location', ''), contact_id = (p ->> 'contact_id')::uuid, lead_id = (p ->> 'lead_id')::uuid, agenda = coalesce(p ->> 'agenda', '') where id = p_id; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  delete from meeting_attendee where meeting_id = r; foreach a in array att loop insert into meeting_attendee (meeting_id, user_id) values (r, a) on conflict do nothing; end loop;
  return r;
end $$;
create or replace function meeting_load(p_id uuid) returns meeting language plpgsql stable security definer set search_path = public as $$
declare m meeting;
begin
  select * into m from meeting where id = p_id and company_id = current_company(); if not found or not (is_admin() or m.created_by = current_profile_id() or exists (select 1 from meeting_attendee where meeting_id = p_id and user_id = current_profile_id())) then perform err('NOT_FOUND'); end if; return m;
end $$;
create or replace function meeting_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare m meeting;
begin perform collab_need('create'); m := meeting_load(p_id); if p_status not in ('scheduled', 'done', 'cancelled') then perform err('INVALID_INPUT', 'values'); end if; update meeting set status = p_status where id = p_id; end $$;
create or replace function meeting_notes(p_id uuid, p_notes text) returns void language plpgsql security definer set search_path = public as $$
declare m meeting;
begin perform collab_need('create'); m := meeting_load(p_id); if length(coalesce(p_notes, '')) > 4000 then perform err('INVALID_INPUT', 'notes'); end if; update meeting set notes = coalesce(p_notes, '') where id = p_id; end $$;
-- an action item for someone; if the meeting is about a lead or contact it also becomes that person's task
create or replace function meeting_action_add(p_id uuid, p_text text, p_assignee uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); m meeting; r uuid;
begin
  m := meeting_load(p_id); if length(btrim(coalesce(p_text, ''))) not between 1 and 300 then perform err('INVALID_INPUT', 'text'); end if;
  if p_assignee is not null and not exists (select 1 from meeting_attendee where meeting_id = p_id and user_id = p_assignee) then perform err('INVALID_INPUT', 'assignee'); end if;
  insert into meeting_action (company_id, meeting_id, text, assignee_id) values (v, p_id, btrim(p_text), p_assignee) returning id into r;
  if p_assignee is not null and (m.contact_id is not null or m.lead_id is not null) then
    insert into activity (company_id, owner_id, kind, subject, due_date, related_type, related_id, description) values (v, p_assignee, 'task', left(btrim(p_text), 200), current_date + 3, case when m.contact_id is not null then 'contact' else 'lead' end, coalesce(m.contact_id, m.lead_id), 'From meeting: ' || m.title);
  end if;
  return r;
end $$;
create or replace function meeting_action_done(p_action uuid, p_done boolean) returns void language plpgsql security definer set search_path = public as $$
declare x meeting_action; m meeting;
begin perform collab_need('create'); select * into x from meeting_action where id = p_action and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; m := meeting_load(x.meeting_id); update meeting_action set done = coalesce(p_done, false) where id = p_action; end $$;
-- chat
create or replace function chat_channel_create(p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); r uuid; n text := btrim(coalesce(p_name, ''));
begin
  if length(n) not between 1 and 40 then perform err('INVALID_INPUT', 'name'); end if;
  begin insert into chat_channel (company_id, name, kind, created_by) values (v, n, 'channel', current_profile_id()) returning id into r; exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  insert into chat_member (channel_id, user_id) values (r, current_profile_id()); return r;
end $$;
create or replace function chat_dm(p_user uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); r uuid;
begin
  if p_user = current_profile_id() or not exists (select 1 from user_profile where id = p_user and company_id = v and active) then perform err('NOT_FOUND'); end if;
  select c.id into r from chat_channel c where c.company_id = v and c.kind = 'dm' and exists (select 1 from chat_member a where a.channel_id = c.id and a.user_id = current_profile_id()) and exists (select 1 from chat_member b where b.channel_id = c.id and b.user_id = p_user) limit 1;
  if r is null then insert into chat_channel (company_id, kind, created_by) values (v, 'dm', current_profile_id()) returning id into r; insert into chat_member (channel_id, user_id) values (r, current_profile_id()), (r, p_user); end if;
  return r;
end $$;
create or replace function chat_send(p_channel uuid, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('create'); c chat_channel; r uuid; b text := btrim(coalesce(p_body, ''));
begin
  select * into c from chat_channel where id = p_channel and company_id = v; if not found then perform err('NOT_FOUND'); end if;
  if c.kind = 'dm' and not exists (select 1 from chat_member where channel_id = p_channel and user_id = current_profile_id()) then perform err('NOT_FOUND'); end if;
  if length(b) not between 1 and 2000 then perform err('INVALID_INPUT', 'body'); end if;
  insert into chat_member (channel_id, user_id) values (p_channel, current_profile_id()) on conflict do nothing;
  insert into chat_message (company_id, channel_id, sender_id, body) values (v, p_channel, current_profile_id(), b) returning id into r; update chat_channel set last_at = now() where id = p_channel;
  update chat_member set last_read_at = now() where channel_id = p_channel and user_id = current_profile_id(); return r;
end $$;
create or replace function chat_read(p_channel uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := collab_need('read');
begin
  if not exists (select 1 from chat_channel_v where id = p_channel) then perform err('NOT_FOUND'); end if;
  insert into chat_member (channel_id, user_id) values (p_channel, current_profile_id()) on conflict (channel_id, user_id) do update set last_read_at = now();
end $$;
create or replace function bootstrap_collab(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Team collaboration', '{"collab":{"read":true,"create":true},"lead":{"read":true},"contact":{"read":true}}') on conflict do nothing;
  insert into chat_channel (company_id, name, kind) select p_company, 'general', 'channel' where not exists (select 1 from chat_channel where company_id = p_company and kind = 'channel' and lower(name) = 'general');
end $$;
create or replace function company_collab_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_collab(new.id); return new; end $$;
create trigger trg_company_collab after insert on company for each row execute function company_collab_bootstrap();
select bootstrap_collab(id) from company;
revoke all on function bootstrap_collab(uuid), company_collab_bootstrap(), collab_need(text), meeting_load(uuid) from public, anon, authenticated;
revoke all on function call_log_add(jsonb), call_log_note(uuid, text), meeting_save(uuid, jsonb), meeting_status(uuid, text), meeting_notes(uuid, text), meeting_action_add(uuid, text, uuid), meeting_action_done(uuid, boolean), chat_channel_create(text), chat_dm(uuid), chat_send(uuid, text), chat_read(uuid), collab_can_read() from public, anon;
grant execute on function call_log_add(jsonb), call_log_note(uuid, text), meeting_save(uuid, jsonb), meeting_status(uuid, text), meeting_notes(uuid, text), meeting_action_add(uuid, text, uuid), meeting_action_done(uuid, boolean), chat_channel_create(text), chat_dm(uuid), chat_send(uuid, text), chat_read(uuid), collab_can_read() to authenticated;
