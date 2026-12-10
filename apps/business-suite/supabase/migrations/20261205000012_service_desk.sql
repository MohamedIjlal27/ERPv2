-- Service desk: support tickets linked to CRM accounts and contacts, a reply thread (public replies and internal notes), and a reply-by time from the priority.
-- Permission object "ticket": read, create, edit, view_all. Tickets with an owner follow the same hierarchy rule as other records (owner, people above them, view_all);
-- tickets with no owner are the shared queue every person with "read" can see. Staff only: customers do not log in to a help portal in this version.

create table desk_setting (
  company_id uuid primary key references company(id) on delete cascade,
  sla_hours jsonb not null default '{"urgent": 4, "high": 8, "normal": 24, "low": 72}',
  next_number int not null default 1
);
create table ticket (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number int not null,
  subject text not null check (length(btrim(subject)) between 1 and 200), description text not null default '' check (length(description) <= 5000),
  status text not null default 'open' check (status in ('open', 'pending', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  category text not null default '' check (length(category) <= 60),
  account_id uuid references account(id) on delete set null, contact_id uuid references contact(id) on delete set null, owner_id uuid references user_profile(id) on delete set null,
  due_at timestamptz not null, first_response_at timestamptz, resolved_at timestamptz,
  version int not null default 1, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, number)
);
create index on ticket (company_id, status, due_at); create index on ticket (owner_id); create index on ticket (account_id); create index on ticket (contact_id);
create table ticket_comment (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references ticket(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  author_id uuid references user_profile(id) on delete set null, body text not null check (length(btrim(body)) between 1 and 5000), internal boolean not null default false, created_at timestamptz not null default now()
);
create index on ticket_comment (ticket_id, created_at);
alter table desk_setting enable row level security; alter table ticket enable row level security; alter table ticket_comment enable row level security;
revoke all on desk_setting, ticket, ticket_comment from anon, authenticated;
create trigger aud_ticket after insert or update or delete on ticket for each row execute function audit_row('ticket');

create or replace function ticket_can_see(p_owner uuid) returns boolean language sql stable security definer set search_path = public as $$
  select has_perm('ticket', 'read') and (p_owner is null or can_see('ticket', p_owner))
$$;
create view ticket_v as select t.id, t.company_id, t.number, t.subject, t.description, t.status, t.priority, t.category, t.account_id, t.contact_id, t.owner_id, t.due_at, t.first_response_at, t.resolved_at, t.version, t.created_by, t.created_at, t.updated_at
  from ticket t where t.company_id = current_company() and ticket_can_see(t.owner_id);
create view ticket_comment_v as select c.id, c.ticket_id, c.author_id, c.body, c.internal, c.created_at
  from ticket_comment c join ticket t on t.id = c.ticket_id where c.company_id = current_company() and ticket_can_see(t.owner_id);
grant select on ticket_v, ticket_comment_v to authenticated;

create or replace function desk_sla(p_company uuid, p_priority text) returns interval language sql stable security definer set search_path = public as $$
  select make_interval(hours => coalesce((select (sla_hours ->> p_priority)::int from desk_setting where company_id = p_company), (array[4, 8, 24, 72])[array_position(array['urgent', 'high', 'normal', 'low'], p_priority)]))
$$;
create or replace function desk_settings() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('ticket', 'read') then raise exception 'FORBIDDEN'; end if;
  return coalesce((select sla_hours from desk_setting where company_id = current_company()), '{"urgent": 4, "high": 8, "normal": 24, "low": 72}'::jsonb);
end $$;
create or replace function desk_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  for k in select unnest(array['urgent', 'high', 'normal', 'low']) loop
    if jsonb_typeof(p -> k) is distinct from 'number' or (p ->> k)::numeric <> floor((p ->> k)::numeric) or (p ->> k)::int not between 1 and 720 then perform err('INVALID_INPUT', k); end if;
  end loop;
  insert into desk_setting (company_id, sla_hours) values (current_company(), jsonb_build_object('urgent', (p ->> 'urgent')::int, 'high', (p ->> 'high')::int, 'normal', (p ->> 'normal')::int, 'low', (p ->> 'low')::int))
  on conflict (company_id) do update set sla_hours = excluded.sla_hours;
end $$;

-- create or change a ticket. Changing the priority moves the reply-by time (counted from creation); resolving stamps resolved_at; assigning someone else tells them.
create or replace function ticket_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); k text; t ticket; v_id uuid := p_id; v_num int; v_owner uuid; v_status text; v_prio text;
  allowed text[] := array['subject', 'description', 'status', 'priority', 'category', 'account_id', 'contact_id', 'owner_id'];
begin
  if cid is null or not has_perm('ticket', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  for k in select jsonb_object_keys(p) loop if not (k = any(allowed)) then perform err('INVALID_INPUT', k); end if; end loop;
  if nullif(p ->> 'account_id', '') is not null and not exists (select 1 from account where id = (p ->> 'account_id')::uuid and company_id = cid) then perform err('INVALID_INPUT', 'account_id'); end if;
  if nullif(p ->> 'contact_id', '') is not null and not exists (select 1 from contact where id = (p ->> 'contact_id')::uuid and company_id = cid) then perform err('INVALID_INPUT', 'contact_id'); end if;
  if nullif(p ->> 'owner_id', '') is not null and not exists (select 1 from user_profile where id = (p ->> 'owner_id')::uuid and company_id = cid and active) then perform err('INVALID_INPUT', 'owner_id'); end if;
  begin
    if p_id is null then
      if p ? 'status' then perform err('INVALID_INPUT', 'status'); end if;
      insert into desk_setting (company_id, next_number) values (cid, 2) on conflict (company_id) do update set next_number = desk_setting.next_number + 1 returning next_number - 1 into v_num;
      v_prio := coalesce(p ->> 'priority', 'normal'); v_owner := nullif(p ->> 'owner_id', '')::uuid;
      insert into ticket (company_id, number, subject, description, status, priority, category, account_id, contact_id, owner_id, due_at, created_by)
        values (cid, v_num, coalesce(btrim(p ->> 'subject'), ''), coalesce(p ->> 'description', ''), 'open', v_prio, coalesce(p ->> 'category', ''), nullif(p ->> 'account_id', '')::uuid, nullif(p ->> 'contact_id', '')::uuid, v_owner, now() + desk_sla(cid, v_prio), me)
        returning id into v_id;
      if v_owner is not null and v_owner <> me then insert into notification (company_id, user_id, kind, payload) values (cid, v_owner, 'ticket_assigned', jsonb_build_object('ticket_id', v_id, 'number', v_num)); end if;
    else
      select * into t from ticket where id = p_id and company_id = cid for update;
      if not found or not ticket_can_see(t.owner_id) then perform err('NOT_FOUND'); end if;
      if p_version is not null and t.version <> p_version then perform err('STALE_VERSION'); end if;
      v_status := coalesce(p ->> 'status', t.status); v_prio := coalesce(p ->> 'priority', t.priority);
      v_owner := case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid else t.owner_id end;
      update ticket set subject = coalesce(nullif(btrim(p ->> 'subject'), ''), subject), description = coalesce(p ->> 'description', description), status = v_status, priority = v_prio, category = coalesce(p ->> 'category', category),
        account_id = case when p ? 'account_id' then nullif(p ->> 'account_id', '')::uuid else account_id end, contact_id = case when p ? 'contact_id' then nullif(p ->> 'contact_id', '')::uuid else contact_id end, owner_id = v_owner,
        due_at = case when v_prio <> t.priority then t.created_at + desk_sla(cid, v_prio) else due_at end,
        resolved_at = case when v_status in ('resolved', 'closed') then coalesce(resolved_at, now()) else null end, version = version + 1, updated_at = now() where id = p_id;
      if v_owner is distinct from t.owner_id and v_owner is not null and v_owner <> me then insert into notification (company_id, user_id, kind, payload) values (cid, v_owner, 'ticket_assigned', jsonb_build_object('ticket_id', p_id, 'number', t.number)); end if;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

create or replace function ticket_comment_add(p_ticket uuid, p_body text, p_internal boolean default false) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); t ticket; v_id uuid;
begin
  if cid is null or not has_perm('ticket', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into t from ticket where id = p_ticket and company_id = cid for update;
  if not found or not ticket_can_see(t.owner_id) then perform err('NOT_FOUND'); end if;
  if t.status = 'closed' then perform err('TICKET_CLOSED'); end if;
  begin insert into ticket_comment (ticket_id, company_id, author_id, body, internal) values (p_ticket, cid, current_profile_id(), coalesce(p_body, ''), coalesce(p_internal, false)) returning id into v_id;
  exception when check_violation then perform err('INVALID_INPUT', 'body'); end;
  if not coalesce(p_internal, false) and t.first_response_at is null then update ticket set first_response_at = now() where id = p_ticket; end if;
  update ticket set updated_at = now() where id = p_ticket;
  return v_id;
end $$;
revoke all on function ticket_can_see(uuid), desk_sla(uuid, text), desk_settings(), desk_settings_save(jsonb), ticket_save(uuid, jsonb, int), ticket_comment_add(uuid, text, boolean) from public, anon, authenticated;
grant execute on function ticket_can_see(uuid), desk_settings(), desk_settings_save(jsonb), ticket_save(uuid, jsonb, int), ticket_comment_add(uuid, text, boolean) to authenticated;

-- default permission sets for every company (existing ones too): agents work tickets, leads also see everyone's tickets
create or replace function bootstrap_desk(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Support agent', '{"ticket":{"read":true,"create":true,"edit":true},"account":{"read":true},"contact":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Support lead', '{"ticket":{"read":true,"create":true,"edit":true,"view_all":true},"account":{"read":true},"contact":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_desk_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_desk(new.id); return new; end $$;
create trigger trg_company_desk after insert on company for each row execute function company_desk_bootstrap();
select bootstrap_desk(id) from company;
revoke all on function bootstrap_desk(uuid), company_desk_bootstrap() from public, anon, authenticated;
