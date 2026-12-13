-- HR talent: interview scheduling and scorecards, offer letters, careers page with online application (public), talent pool, onboarding and offboarding checklists,
-- attendance rules (start time, grace, standard hours) with a lateness and overtime report, and expense reimbursement payout lists.
-- Offer wording is a draft and needs your own legal review. The careers page is public: an application needs explicit consent.
create table hr_interview (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, application_id uuid not null references application(id) on delete cascade,
  scheduled_at timestamptz not null, interviewer_id uuid references user_profile(id) on delete set null, mode text not null default 'in_person' check (mode in ('in_person', 'video', 'phone')),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')), skills int check (skills between 1 and 5), communication int check (communication between 1 and 5), culture int check (culture between 1 and 5),
  recommendation text check (recommendation in ('hire', 'hold', 'reject')), notes text not null default '' check (length(notes) <= 1000), created_at timestamptz not null default now());
create index on hr_interview (company_id, scheduled_at); create index on hr_interview (application_id);
create table hr_offer (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, application_id uuid not null unique references application(id) on delete cascade,
  salary_fils bigint not null check (salary_fils > 0), start_date date not null, probation_months int not null default 6 check (probation_months between 0 and 6),
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined')), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table hr_checklist_template (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('onboarding', 'offboarding')), items text[] not null check (cardinality(items) between 1 and 30), created_at timestamptz not null default now());
create table hr_checklist (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  template_id uuid references hr_checklist_template(id) on delete set null, name text not null, kind text not null, items jsonb not null, created_at timestamptz not null default now(), completed_at timestamptz);
create index on hr_checklist (employee_id);
create table hr_attendance_rule (company_id uuid primary key references company(id) on delete cascade, work_start time not null default '09:00', grace_minutes int not null default 10 check (grace_minutes between 0 and 120), std_minutes int not null default 480 check (std_minutes between 60 and 960));
create table hr_talent_pool (candidate_id uuid primary key references candidate(id) on delete cascade, company_id uuid not null references company(id) on delete cascade, note text not null default '' check (length(note) <= 300), added_at timestamptz not null default now());
create table hr_careers_setting (company_id uuid primary key references company(id) on delete cascade, slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'), enabled boolean not null default false, intro text not null default '' check (length(intro) <= 500));
alter table hr_interview enable row level security; alter table hr_offer enable row level security; alter table hr_checklist_template enable row level security; alter table hr_checklist enable row level security;
alter table hr_attendance_rule enable row level security; alter table hr_talent_pool enable row level security; alter table hr_careers_setting enable row level security;
revoke all on hr_interview, hr_offer, hr_checklist_template, hr_checklist, hr_attendance_rule, hr_talent_pool, hr_careers_setting from anon, authenticated;
create trigger aud_hr_offer after insert or update or delete on hr_offer for each row execute function audit_row('hr_offer');
create trigger aud_hr_checklist_template after insert or update or delete on hr_checklist_template for each row execute function audit_row('hr_checklist_template');
create view hr_interview_v as select i.* from hr_interview i where i.company_id = current_company() and has_perm('recruitment', 'read');
create view hr_offer_v as select o.* from hr_offer o where o.company_id = current_company() and has_perm('recruitment', 'edit');
create view hr_talent_pool_v as select p.* from hr_talent_pool p where p.company_id = current_company() and has_perm('recruitment', 'read');
create view hr_careers_setting_v as select s.* from hr_careers_setting s where s.company_id = current_company() and has_perm('recruitment', 'read');
create view hr_checklist_template_v as select t.* from hr_checklist_template t where t.company_id = current_company() and (hr_me() is not null or hr_is('employee'));
create view hr_checklist_v as select c.* from hr_checklist c where c.company_id = current_company() and hr_can_see(c.employee_id);
create view hr_attendance_rule_v as select r.* from hr_attendance_rule r where r.company_id = current_company() and (hr_me() is not null or hr_is('employee'));
grant select on hr_interview_v, hr_offer_v, hr_talent_pool_v, hr_careers_setting_v, hr_checklist_template_v, hr_checklist_v, hr_attendance_rule_v to authenticated;

create or replace function hr_talent_need(p_object text, p_action text) returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not has_perm(p_object, p_action) then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;

-- interviews and scorecards
create or replace function hr_interview_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('recruitment', 'edit'); r uuid := p_id; iv uuid := nullif(p ->> 'interviewer_id', '')::uuid;
begin
  if not exists (select 1 from application where id = (p ->> 'application_id')::uuid and company_id = v) then perform err('NOT_FOUND'); end if;
  if iv is not null and not exists (select 1 from user_profile where id = iv and company_id = v and active) then perform err('NOT_FOUND', 'interviewer'); end if;
  begin
    if p_id is null then insert into hr_interview (company_id, application_id, scheduled_at, interviewer_id, mode) values (v, (p ->> 'application_id')::uuid, (p ->> 'scheduled_at')::timestamptz, iv, coalesce(p ->> 'mode', 'in_person')) returning id into r;
    else update hr_interview set scheduled_at = (p ->> 'scheduled_at')::timestamptz, interviewer_id = iv, mode = coalesce(p ->> 'mode', mode) where id = p_id and company_id = v and status = 'scheduled'; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or invalid_text_representation or datetime_field_overflow then perform err('INVALID_INPUT', 'values'); end; return r;
end $$;
create or replace function hr_interview_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin update hr_interview set status = 'cancelled' where id = p_id and company_id = hr_talent_need('recruitment', 'edit') and status = 'scheduled'; if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function hr_interview_score(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  begin update hr_interview set status = 'done', skills = (p ->> 'skills')::int, communication = (p ->> 'communication')::int, culture = (p ->> 'culture')::int, recommendation = p ->> 'recommendation', notes = btrim(coalesce(p ->> 'notes', ''))
    where id = p_id and company_id = hr_talent_need('recruitment', 'edit') and status = 'scheduled';
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  if not found then perform err('NOT_FOUND'); end if;
end $$;
-- offers: one per application; a draft can be changed, then it moves draft > sent > accepted or declined
create or replace function hr_offer_save(p_application uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('recruitment', 'edit'); r uuid; o hr_offer;
begin
  if not exists (select 1 from application where id = p_application and company_id = v) then perform err('NOT_FOUND'); end if;
  select * into o from hr_offer where application_id = p_application; if found and o.status <> 'draft' then perform err('LOCKED'); end if;
  begin
    insert into hr_offer (company_id, application_id, salary_fils, start_date, probation_months) values (v, p_application, (p ->> 'salary_fils')::bigint, (p ->> 'start_date')::date, coalesce((p ->> 'probation_months')::int, 6))
      on conflict (application_id) do update set salary_fils = excluded.salary_fils, start_date = excluded.start_date, probation_months = excluded.probation_months, updated_at = now() returning id into r;
  exception when check_violation or invalid_text_representation or datetime_field_overflow then perform err('INVALID_INPUT', 'values'); end; return r;
end $$;
create or replace function hr_offer_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('recruitment', 'edit'); o hr_offer;
begin
  select * into o from hr_offer where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if;
  if not ((o.status = 'draft' and p_status = 'sent') or (o.status = 'sent' and p_status in ('accepted', 'declined'))) then perform err('INVALID_STATE', o.status); end if;
  update hr_offer set status = p_status, updated_at = now() where id = p_id;
end $$;
-- talent pool
create or replace function hr_pool_set(p_candidate uuid, p_on boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('recruitment', 'edit');
begin
  if not exists (select 1 from candidate where id = p_candidate and company_id = v and anonymised_at is null) then perform err('NOT_FOUND'); end if;
  if coalesce(p_on, false) then
    begin insert into hr_talent_pool (candidate_id, company_id, note) values (p_candidate, v, btrim(coalesce(p_note, ''))) on conflict (candidate_id) do update set note = excluded.note;
    exception when check_violation then perform err('INVALID_INPUT', 'note'); end;
  else delete from hr_talent_pool where candidate_id = p_candidate; end if;
end $$;
-- careers page: settings, then the two public calls
create or replace function hr_careers_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('recruitment', 'edit');
begin
  begin insert into hr_careers_setting (company_id, slug, enabled, intro) values (v, nullif(lower(btrim(coalesce(p ->> 'slug', ''))), ''), coalesce((p ->> 'enabled')::boolean, false), btrim(coalesce(p ->> 'intro', '')))
    on conflict (company_id) do update set slug = excluded.slug, enabled = excluded.enabled, intro = excluded.intro;
  exception when unique_violation then perform err('DUPLICATE_NAME', 'slug'); when check_violation then perform err('INVALID_INPUT', 'values'); end;
end $$;
create or replace function careers_company(p_slug text) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin select company_id into v from hr_careers_setting where slug = lower(coalesce(p_slug, '')) and enabled and not company_closed(company_id, 'hr'); if v is null then perform err('NOT_FOUND'); end if; return v; end $$;
create or replace function careers_view(p_slug text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := careers_company(p_slug);
begin
  return jsonb_build_object('company', (select name from company where id = v), 'intro', (select intro from hr_careers_setting where company_id = v),
    'openings', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'title_en', o.title_en, 'title_ar', o.title_ar, 'description', o.description) order by o.created_at desc) from job_opening o where o.company_id = v and o.status = 'open'), '[]'));
end $$;
create or replace function careers_apply(p_slug text, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := careers_company(p_slug); nm text := btrim(coalesce(p ->> 'name', '')); em text := lower(btrim(coalesce(p ->> 'email', ''))); cid uuid; st uuid;
begin
  if coalesce((p ->> 'consent')::boolean, false) is not true then perform err('CONSENT_REQUIRED'); end if;
  if length(nm) not between 1 and 100 or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(em) > 200 or length(coalesce(p ->> 'phone', '')) > 30 then perform err('INVALID_INPUT', 'values'); end if;
  if not exists (select 1 from job_opening where id = (p ->> 'opening_id')::uuid and company_id = v and status = 'open') then perform err('NOT_FOUND'); end if;
  select id into st from recruitment_stage where company_id = v and kind = 'open' order by position limit 1; if st is null then perform err('NOT_FOUND', 'stage'); end if;
  select id into cid from candidate where company_id = v and lower(email) = em and anonymised_at is null limit 1;
  if cid is null then insert into candidate (company_id, name, email, phone, source, consent_at) values (v, nm, em, btrim(coalesce(p ->> 'phone', '')), 'careers page', now()) returning id into cid; end if;
  begin insert into application (company_id, opening_id, candidate_id, stage_id) values (v, (p ->> 'opening_id')::uuid, cid, st);
  exception when unique_violation then perform err('ALREADY_APPLIED'); end;
end $$;
-- checklists
create or replace function hr_checklist_template_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('employee', 'edit'); r uuid := p_id; it text[] := array(select btrim(x) from jsonb_array_elements_text(coalesce(p -> 'items', '[]')) x where btrim(x) <> '');
begin
  begin
    if p_id is null then insert into hr_checklist_template (company_id, name, kind, items) values (v, btrim(coalesce(p ->> 'name', '')), coalesce(p ->> 'kind', ''), it) returning id into r;
    else update hr_checklist_template set name = btrim(coalesce(p ->> 'name', '')), kind = coalesce(p ->> 'kind', ''), items = it where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end; return r;
end $$;
create or replace function hr_checklist_template_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from hr_checklist_template where id = p_id and company_id = hr_talent_need('employee', 'edit'); if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function hr_checklist_start(p_employee uuid, p_template uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('employee', 'edit'); t hr_checklist_template; r uuid;
begin
  if not exists (select 1 from employee where id = p_employee and company_id = v) then perform err('NOT_FOUND', 'employee'); end if;
  select * into t from hr_checklist_template where id = p_template and company_id = v; if not found then perform err('NOT_FOUND', 'template'); end if;
  insert into hr_checklist (company_id, employee_id, template_id, name, kind, items) values (v, p_employee, t.id, t.name, t.kind, (select jsonb_agg(jsonb_build_object('t', x, 'done', false) order by o) from unnest(t.items) with ordinality u(x, o))) returning id into r; return r;
end $$;
create or replace function hr_checklist_tick(p_id uuid, p_index int, p_done boolean) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('employee', 'edit'); c hr_checklist;
begin
  select * into c from hr_checklist where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if;
  if p_index is null or p_index < 1 or p_index > jsonb_array_length(c.items) then perform err('INVALID_INPUT', 'index'); end if;
  c.items := jsonb_set(c.items, array[(p_index - 1)::text, 'done'], to_jsonb(coalesce(p_done, false)));
  update hr_checklist set items = c.items, completed_at = case when not exists (select 1 from jsonb_array_elements(c.items) e where (e ->> 'done') <> 'true') then now() end where id = p_id;
end $$;
-- attendance rules and the monthly lateness and overtime report
create or replace function hr_attendance_rule_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := hr_talent_need('employee', 'edit');
begin
  begin insert into hr_attendance_rule (company_id, work_start, grace_minutes, std_minutes) values (v, coalesce((p ->> 'work_start')::time, '09:00'), coalesce((p ->> 'grace_minutes')::int, 10), coalesce((p ->> 'std_minutes')::int, 480))
    on conflict (company_id) do update set work_start = excluded.work_start, grace_minutes = excluded.grace_minutes, std_minutes = excluded.std_minutes;
  exception when check_violation or invalid_text_representation or datetime_field_overflow then perform err('INVALID_INPUT', 'values'); end;
end $$;
create or replace function hr_attendance_report(p_month date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := current_company(); r hr_attendance_rule; a date := date_trunc('month', p_month)::date;
begin
  if v is null or not (hr_me() is not null or hr_is('employee')) then raise exception 'FORBIDDEN'; end if;
  select * into r from hr_attendance_rule where company_id = v; if not found then r.work_start := '09:00'; r.grace_minutes := 10; r.std_minutes := 480; end if;
  return coalesce((select jsonb_agg(x order by x ->> 'employee_id') from (
    select jsonb_build_object('employee_id', t.employee_id, 'days', count(*), 'late_days', count(*) filter (where t.late > 0), 'late_minutes', coalesce(sum(t.late), 0), 'overtime_minutes', coalesce(sum(t.over), 0)) as x from (
      select at.employee_id,
        case when floor(extract(epoch from ((at.check_in at time zone 'Asia/Dubai')::time - r.work_start)) / 60) > r.grace_minutes then floor(extract(epoch from ((at.check_in at time zone 'Asia/Dubai')::time - r.work_start)) / 60)::int else 0 end as late,
        case when at.check_out is null then 0 else greatest(0, floor(extract(epoch from (at.check_out - at.check_in)) / 60)::int - r.std_minutes) end as over
      from attendance at where at.company_id = v and (at.check_in at time zone 'Asia/Dubai')::date >= a and (at.check_in at time zone 'Asia/Dubai')::date < (a + interval '1 month')::date and hr_can_see(at.employee_id)) t group by t.employee_id) y), '[]');
end $$;
-- expense reimbursement: the approved, unpaid claims as a payout list; marking them paid records the payment
create or replace function hr_expense_payout_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not hr_is('employee') then raise exception 'FORBIDDEN'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('claim_id', c.id, 'employee_id', c.employee_id, 'title', c.title, 'total_fils', c.total_fils) order by c.created_at) from expense_claim c where c.company_id = current_company() and c.status = 'approved'), '[]');
end $$;
create or replace function hr_expense_payout_mark(p_ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if current_company() is null or not hr_is('employee') then raise exception 'FORBIDDEN'; end if;
  update expense_claim set status = 'paid', paid_at = now() where id = any(coalesce(p_ids, '{}')) and company_id = current_company() and status = 'approved'; get diagnostics n = row_count; return n;
end $$;
revoke all on function hr_talent_need(text, text), careers_company(text) from public, anon, authenticated;
revoke all on function hr_interview_save(uuid, jsonb), hr_interview_cancel(uuid), hr_interview_score(uuid, jsonb), hr_offer_save(uuid, jsonb), hr_offer_status(uuid, text), hr_pool_set(uuid, boolean, text), hr_careers_save(jsonb),
  hr_checklist_template_save(uuid, jsonb), hr_checklist_template_delete(uuid), hr_checklist_start(uuid, uuid), hr_checklist_tick(uuid, int, boolean), hr_attendance_rule_save(jsonb), hr_attendance_report(date), hr_expense_payout_list(), hr_expense_payout_mark(uuid[]) from public, anon;
grant execute on function hr_interview_save(uuid, jsonb), hr_interview_cancel(uuid), hr_interview_score(uuid, jsonb), hr_offer_save(uuid, jsonb), hr_offer_status(uuid, text), hr_pool_set(uuid, boolean, text), hr_careers_save(jsonb),
  hr_checklist_template_save(uuid, jsonb), hr_checklist_template_delete(uuid), hr_checklist_start(uuid, uuid), hr_checklist_tick(uuid, int, boolean), hr_attendance_rule_save(jsonb), hr_attendance_report(date), hr_expense_payout_list(), hr_expense_payout_mark(uuid[]) to authenticated;
revoke all on function careers_view(text), careers_apply(text, jsonb) from public; grant execute on function careers_view(text), careers_apply(text, jsonb) to anon, authenticated;
