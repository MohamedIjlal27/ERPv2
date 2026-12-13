-- Projects: projects (optionally for a CRM account), tasks, time tracking, and a billable-hours summary.
-- Permission object "project": read (see projects and tasks), log (record your own time), create, edit (manage projects, tasks and the hourly rate), view_all (see everyone's time).
-- Without view_all a person sees only their own time entries; the hourly rate is visible only to people who can edit.

create table project (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, code text not null, name text not null check (length(btrim(name)) between 1 and 120),
  account_id uuid references account(id) on delete set null, owner_id uuid references user_profile(id) on delete set null, status text not null default 'planned' check (status in ('planned', 'active', 'on_hold', 'done', 'cancelled')),
  start_on date, due_on date, budget_minutes int check (budget_minutes is null or budget_minutes between 1 and 10000000), hourly_rate_fils bigint check (hourly_rate_fils is null or hourly_rate_fils between 0 and 100000000),
  note text not null default '' check (length(note) <= 1000), version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, code), check (due_on is null or start_on is null or due_on >= start_on)
);
create table project_counter (company_id uuid primary key references company(id) on delete cascade, n int not null default 0);
create table project_task (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, project_id uuid not null references project(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200), assignee_id uuid references user_profile(id) on delete set null, status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  due_on date, estimate_minutes int check (estimate_minutes is null or estimate_minutes between 1 and 1000000), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on project_task (project_id); create index on project_task (assignee_id);
create table time_entry (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, project_id uuid not null references project(id) on delete cascade, task_id uuid references project_task(id) on delete set null,
  user_id uuid not null references user_profile(id) on delete cascade, work_date date not null, minutes int not null check (minutes between 1 and 1440), note text not null default '' check (length(note) <= 300), billable boolean not null default true,
  created_at timestamptz not null default now()
);
create index on time_entry (project_id, work_date); create index on time_entry (user_id, work_date);
alter table project enable row level security; alter table project_counter enable row level security; alter table project_task enable row level security; alter table time_entry enable row level security;
revoke all on project, project_counter, project_task, time_entry from anon, authenticated;
create trigger aud_project after insert or update on project for each row execute function audit_row('project');
create trigger aud_time_entry after insert or delete on time_entry for each row execute function audit_row('time_entry');
create view project_v as select p.id, p.company_id, p.code, p.name, p.account_id, p.owner_id, p.status, p.start_on, p.due_on, p.budget_minutes, case when has_perm('project', 'edit') then p.hourly_rate_fils end as hourly_rate_fils, p.note, p.version, p.created_at
  from project p where p.company_id = current_company() and has_perm('project', 'read');
create view project_task_v as select t.* from project_task t where t.company_id = current_company() and has_perm('project', 'read');
create view time_entry_v as select e.* from time_entry e where e.company_id = current_company() and has_perm('project', 'read') and (has_perm('project', 'view_all') or has_perm('project', 'edit') or e.user_id = current_profile_id());
grant select on project_v, project_task_v, time_entry_v to authenticated;

create or replace function project_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_n int;
begin
  if v_cid is null or not has_perm('project', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if nullif(p ->> 'account_id', '') is not null and not exists (select 1 from account where id = (p ->> 'account_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'account_id'); end if;
  if nullif(p ->> 'owner_id', '') is not null and not exists (select 1 from user_profile where id = (p ->> 'owner_id')::uuid and company_id = v_cid and active) then perform err('INVALID_INPUT', 'owner_id'); end if;
  if p_id is not null then
    perform 1 from project where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
    if (p ? 'version') and (p ->> 'version')::int <> (select version from project where id = p_id) then perform err('STALE_VERSION'); end if;
  end if;
  begin
    if p_id is null then
      insert into project_counter (company_id, n) values (v_cid, 1) on conflict (company_id) do update set n = project_counter.n + 1 returning n into v_n;
      insert into project (company_id, code, name, account_id, owner_id, status, start_on, due_on, budget_minutes, hourly_rate_fils, note) values (v_cid, 'PRJ-' || lpad(v_n::text, 4, '0'), coalesce(btrim(p ->> 'name'), ''), nullif(p ->> 'account_id', '')::uuid, coalesce(nullif(p ->> 'owner_id', '')::uuid, current_profile_id()),
        coalesce(p ->> 'status', 'planned'), nullif(p ->> 'start_on', '')::date, nullif(p ->> 'due_on', '')::date, nullif(p ->> 'budget_minutes', '')::int, nullif(p ->> 'hourly_rate_fils', '')::bigint, coalesce(p ->> 'note', '')) returning id into v_id;
    else
      update project set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), account_id = case when p ? 'account_id' then nullif(p ->> 'account_id', '')::uuid else account_id end, owner_id = case when p ? 'owner_id' then nullif(p ->> 'owner_id', '')::uuid else owner_id end,
        status = coalesce(p ->> 'status', status), start_on = case when p ? 'start_on' then nullif(p ->> 'start_on', '')::date else start_on end, due_on = case when p ? 'due_on' then nullif(p ->> 'due_on', '')::date else due_on end,
        budget_minutes = case when p ? 'budget_minutes' then nullif(p ->> 'budget_minutes', '')::int else budget_minutes end, hourly_rate_fils = case when p ? 'hourly_rate_fils' then nullif(p ->> 'hourly_rate_fils', '')::bigint else hourly_rate_fils end,
        note = coalesce(p ->> 'note', note), version = version + 1, updated_at = now() where id = p_id;
    end if;
  exception when check_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function task_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_proj uuid;
begin
  if v_cid is null or not has_perm('project', 'edit') then raise exception 'FORBIDDEN'; end if;
  v_proj := coalesce(nullif(p ->> 'project_id', '')::uuid, (select project_id from project_task where id = p_id));
  if v_proj is null or not exists (select 1 from project where id = v_proj and company_id = v_cid) then perform err('INVALID_INPUT', 'project_id'); end if;
  if nullif(p ->> 'assignee_id', '') is not null and not exists (select 1 from user_profile where id = (p ->> 'assignee_id')::uuid and company_id = v_cid and active) then perform err('INVALID_INPUT', 'assignee_id'); end if;
  begin
    if p_id is null then insert into project_task (company_id, project_id, title, assignee_id, status, due_on, estimate_minutes) values (v_cid, v_proj, coalesce(btrim(p ->> 'title'), ''), nullif(p ->> 'assignee_id', '')::uuid, coalesce(p ->> 'status', 'todo'), nullif(p ->> 'due_on', '')::date, nullif(p ->> 'estimate_minutes', '')::int) returning id into v_id;
    else update project_task set title = coalesce(nullif(btrim(p ->> 'title'), ''), title), assignee_id = case when p ? 'assignee_id' then nullif(p ->> 'assignee_id', '')::uuid else assignee_id end, status = coalesce(p ->> 'status', status), due_on = case when p ? 'due_on' then nullif(p ->> 'due_on', '')::date else due_on end,
        estimate_minutes = case when p ? 'estimate_minutes' then nullif(p ->> 'estimate_minutes', '')::int else estimate_minutes end, updated_at = now() where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or invalid_text_representation or invalid_datetime_format or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function task_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('project', 'edit') then raise exception 'FORBIDDEN'; end if;
  delete from project_task where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- the person doing a task (or a manager) moves it along
create or replace function task_set_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare t project_task;
begin
  if current_company() is null or not has_perm('project', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into t from project_task where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not (has_perm('project', 'edit') or coalesce(t.assignee_id = current_profile_id(), false)) then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('todo', 'doing', 'done') then perform err('INVALID_INPUT', 'status'); end if;
  update project_task set status = p_status, updated_at = now() where id = p_id;
end $$;
-- record your own time; not for projects that are done or cancelled, and not in the future
create or replace function time_log(p_project uuid, p_task uuid, p_date date, p_minutes int, p_note text default '', p_billable boolean default true) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); pr project; v_id uuid;
begin
  if v_cid is null or not has_perm('project', 'log') then raise exception 'FORBIDDEN'; end if;
  select * into pr from project where id = p_project and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  if pr.status in ('done', 'cancelled') then perform err('PROJECT_CLOSED'); end if;
  if p_task is not null and not exists (select 1 from project_task where id = p_task and project_id = p_project) then perform err('INVALID_INPUT', 'task_id'); end if;
  if p_date is null or p_date > current_date + 1 or p_date < current_date - 400 then perform err('INVALID_INPUT', 'date'); end if;
  begin insert into time_entry (company_id, project_id, task_id, user_id, work_date, minutes, note, billable) values (v_cid, p_project, p_task, current_profile_id(), p_date, p_minutes, coalesce(p_note, ''), coalesce(p_billable, true)) returning id into v_id;
  exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'minutes'); end;
  return v_id;
end $$;
create or replace function time_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare e time_entry;
begin
  if current_company() is null or not has_perm('project', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into e from time_entry where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not (has_perm('project', 'edit') or has_perm('project', 'view_all') or e.user_id = current_profile_id()) then perform err('NOT_FOUND'); end if;   -- nobody learns that a colleague's entry exists
  if not (has_perm('project', 'edit') or (e.user_id = current_profile_id() and e.work_date >= current_date - 14)) then raise exception 'FORBIDDEN'; end if;
  delete from time_entry where id = p_id;
end $$;
-- hours used against the budget and what can be billed (billable minutes at the hourly rate); the rate and value are only for people who can edit projects
create or replace function project_summary(p_project uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare pr project; v_min bigint; v_bill bigint; v_done int; v_tasks int; v_edit boolean := has_perm('project', 'edit');
begin
  if current_company() is null or not has_perm('project', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into pr from project where id = p_project and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  select coalesce(sum(minutes), 0), coalesce(sum(minutes) filter (where billable), 0) into v_min, v_bill from time_entry where project_id = p_project;
  select count(*) filter (where status = 'done'), count(*) into v_done, v_tasks from project_task where project_id = p_project;
  return jsonb_build_object('minutes', v_min, 'billable_minutes', v_bill, 'budget_minutes', pr.budget_minutes, 'tasks', v_tasks, 'tasks_done', v_done,
    'billable_fils', case when v_edit and pr.hourly_rate_fils is not null then half_even(v_bill::numeric * pr.hourly_rate_fils / 60) end,
    'by_person', case when v_edit or has_perm('project', 'view_all') then coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'minutes', m) order by m desc) from (select user_id, sum(minutes) m from time_entry where project_id = p_project group by 1) x), '[]') else '[]'::jsonb end);
end $$;
create or replace function bootstrap_projects(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Project member', '{"project":{"read":true,"log":true},"account":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Project manager', '{"project":{"read":true,"log":true,"create":true,"edit":true,"view_all":true},"account":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_projects_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_projects(new.id); return new; end $$;
create trigger trg_company_projects after insert on company for each row execute function company_projects_bootstrap();
select bootstrap_projects(id) from company;
revoke all on function bootstrap_projects(uuid), company_projects_bootstrap() from public, anon, authenticated;
revoke all on function project_save(uuid, jsonb), task_save(uuid, jsonb), task_delete(uuid), task_set_status(uuid, text), time_log(uuid, uuid, date, int, text, boolean), time_delete(uuid), project_summary(uuid) from public, anon;
grant execute on function project_save(uuid, jsonb), task_save(uuid, jsonb), task_delete(uuid), task_set_status(uuid, text), time_log(uuid, uuid, date, int, text, boolean), time_delete(uuid), project_summary(uuid) to authenticated;
