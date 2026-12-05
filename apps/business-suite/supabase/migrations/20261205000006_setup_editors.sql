-- Editors for the things a company configures itself: company profile, roles, pipeline stages, accounts' parent, and (HR) departments, positions, public holidays,
-- leave types, job openings and HR settings, plus the year-end leave carry-over.
set check_function_bodies = off;

-- ---------------------------------------------------------------- accounts: a parent account may not loop
create or replace function account_parent_check() returns trigger language plpgsql security definer set search_path = public as $$
declare v_up uuid := new.parent_id; v_n int := 0;
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then raise exception 'ACCOUNT_CYCLE'; end if;
  if not exists (select 1 from account where id = new.parent_id and company_id = new.company_id) then raise exception 'INVALID_INPUT' using detail = 'parent_id'; end if;
  while v_up is not null and v_n < 50 loop
    if v_up = new.id then raise exception 'ACCOUNT_CYCLE'; end if;
    select a.parent_id into v_up from account a where a.id = v_up; v_n := v_n + 1;
  end loop;
  return new;
end $$;
create trigger trg_account_parent before insert or update of parent_id on account for each row execute function account_parent_check();

-- ---------------------------------------------------------------- company profile
create or replace function company_profile_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin
    update company set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), trn = case when p ? 'trn' then nullif(btrim(p ->> 'trn'), '') else trn end, default_lang = coalesce(p ->> 'default_lang', default_lang) where id = current_company();
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
end $$;

-- ---------------------------------------------------------------- roles
create or replace function role_save(p_id uuid, p_name text, p_parent uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_name, '')) = '' then perform err('INVALID_INPUT', 'name'); end if;
  begin
    if p_id is null then insert into app_role (company_id, name, parent_id) values (v_cid, btrim(p_name), p_parent) returning app_role.id into v_id;
    else update app_role set name = btrim(p_name), parent_id = p_parent where app_role.id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  return v_id;
end $$;
create or replace function role_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from app_role where id = p_id and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from user_profile where role_id = p_id) then perform err('ROLE_IN_USE'); end if;
  if exists (select 1 from app_role where parent_id = p_id) then perform err('ROLE_HAS_CHILDREN'); end if;
  delete from app_role where id = p_id;
end $$;

-- ---------------------------------------------------------------- pipeline stages
create or replace function stage_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_id is null and (btrim(coalesce(p ->> 'name_en', '')) = '' or btrim(coalesce(p ->> 'name_ar', '')) = '') then perform err('INVALID_INPUT', 'name'); end if;
  begin
    if p_id is null then
      insert into stage_def (company_id, name_en, name_ar, position, probability, category, is_closed, is_won)
        values (v_cid, btrim(p ->> 'name_en'), btrim(p ->> 'name_ar'), coalesce((select max(position) from stage_def where company_id = v_cid), 0) + 1, coalesce((p ->> 'probability')::int, 10), coalesce(p ->> 'category', 'pipeline'),
          coalesce((p ->> 'is_closed')::boolean, false), coalesce((p ->> 'is_won')::boolean, false)) returning stage_def.id into v_id;
    else
      update stage_def set name_en = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en), name_ar = coalesce(nullif(btrim(p ->> 'name_ar'), ''), name_ar), probability = coalesce((p ->> 'probability')::int, probability),
        category = coalesce(p ->> 'category', category), is_closed = coalesce((p ->> 'is_closed')::boolean, is_closed), is_won = coalesce((p ->> 'is_won')::boolean, is_won) where stage_def.id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  if not exists (select 1 from stage_def where company_id = v_cid and is_won) or not exists (select 1 from stage_def where company_id = v_cid and is_closed and not is_won) or not exists (select 1 from stage_def where company_id = v_cid and not is_closed) then perform err('STAGE_REQUIRED'); end if;
  return v_id;
end $$;
create or replace function stage_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company();
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from stage_def where id = p_id and company_id = v_cid) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from opportunity where stage_id = p_id) then perform err('STAGE_IN_USE'); end if;
  delete from stage_def where id = p_id;
  if not exists (select 1 from stage_def where company_id = v_cid and is_won) or not exists (select 1 from stage_def where company_id = v_cid and is_closed and not is_won) or not exists (select 1 from stage_def where company_id = v_cid and not is_closed) then perform err('STAGE_REQUIRED'); end if;
end $$;
-- swaps a stage with its neighbour above (-1) or below (1)
create or replace function stage_move(p_id uuid, p_dir int) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_a stage_def; v_b stage_def;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into v_a from stage_def where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  select * into v_b from stage_def where company_id = v_cid and position = (select case when p_dir < 0 then max(position) else min(position) end from stage_def where company_id = v_cid and case when p_dir < 0 then position < v_a.position else position > v_a.position end);
  if not found then return; end if;
  update stage_def set position = -1 where id = v_a.id; update stage_def set position = v_a.position where id = v_b.id; update stage_def set position = v_b.position where id = v_a.id;
end $$;

-- ---------------------------------------------------------------- HR configuration
create or replace function hr_config_ok() returns boolean language sql stable security definer set search_path = public as $$ select current_company() is not null and (is_admin() or has_perm('employee', 'edit')) $$;

create or replace function department_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p_id is null and btrim(coalesce(p ->> 'name_en', '')) = '' then perform err('INVALID_INPUT', 'name_en'); end if;
  if nullif(p ->> 'parent_id', '') is not null and (nullif(p ->> 'parent_id', '')::uuid = p_id or not exists (select 1 from department where id = (p ->> 'parent_id')::uuid and company_id = v_cid)) then perform err('INVALID_INPUT', 'parent_id'); end if;
  begin
    if p_id is null then insert into department (company_id, name_en, name_ar, parent_id, headcount_target) values (v_cid, btrim(p ->> 'name_en'), coalesce(p ->> 'name_ar', ''), nullif(p ->> 'parent_id', '')::uuid, nullif(p ->> 'headcount_target', '')::int) returning department.id into v_id;
    else update department set name_en = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), parent_id = case when p ? 'parent_id' then nullif(p ->> 'parent_id', '')::uuid else parent_id end,
      headcount_target = case when p ? 'headcount_target' then nullif(p ->> 'headcount_target', '')::int else headcount_target end where department.id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function department_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from department where id = p_id and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from employee where department_id = p_id) or exists (select 1 from department where parent_id = p_id) then perform err('IN_USE'); end if;
  delete from department where id = p_id;
end $$;
create or replace function position_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p_id is null and btrim(coalesce(p ->> 'title_en', '')) = '' then perform err('INVALID_INPUT', 'title_en'); end if;
  if nullif(p ->> 'department_id', '') is not null and not exists (select 1 from department where id = (p ->> 'department_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'department_id'); end if;
  begin
    if p_id is null then insert into job_position (company_id, department_id, title_en, title_ar, headcount_target) values (v_cid, nullif(p ->> 'department_id', '')::uuid, btrim(p ->> 'title_en'), coalesce(p ->> 'title_ar', ''), nullif(p ->> 'headcount_target', '')::int) returning job_position.id into v_id;
    else update job_position set title_en = coalesce(nullif(btrim(p ->> 'title_en'), ''), title_en), title_ar = coalesce(p ->> 'title_ar', title_ar), department_id = case when p ? 'department_id' then nullif(p ->> 'department_id', '')::uuid else department_id end,
      headcount_target = case when p ? 'headcount_target' then nullif(p ->> 'headcount_target', '')::int else headcount_target end where job_position.id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function position_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from job_position where id = p_id and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from employee where position_id = p_id) then perform err('IN_USE'); end if;
  delete from job_position where id = p_id;
end $$;

create or replace function holiday_set(p_day date, p_name_en text, p_name_ar text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p_day is null or btrim(coalesce(p_name_en, '')) = '' then perform err('INVALID_INPUT', 'holiday'); end if;
  insert into public_holiday (company_id, day, name_en, name_ar) values (current_company(), p_day, btrim(p_name_en), coalesce(p_name_ar, '')) on conflict (company_id, day) do update set name_en = excluded.name_en, name_ar = excluded.name_ar;
end $$;
create or replace function holiday_delete(p_day date) returns void language plpgsql security definer set search_path = public as $$
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  delete from public_holiday where company_id = current_company() and day = p_day;
end $$;

create or replace function leave_type_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p_id is null and (coalesce(p ->> 'code', '') !~ '^[a-z][a-z0-9_]{1,29}$' or btrim(coalesce(p ->> 'name_en', '')) = '') then perform err('INVALID_INPUT', 'code'); end if;
  begin
    if p_id is null then insert into leave_type (company_id, code, name_en, name_ar, annual_days, paid, carry_cap, allow_half, requires_doc, active)
      values (v_cid, p ->> 'code', btrim(p ->> 'name_en'), coalesce(p ->> 'name_ar', ''), coalesce((p ->> 'annual_days')::numeric, 0), coalesce((p ->> 'paid')::boolean, true), coalesce((p ->> 'carry_cap')::numeric, 0), coalesce((p ->> 'allow_half')::boolean, true),
        coalesce((p ->> 'requires_doc')::boolean, false), coalesce((p ->> 'active')::boolean, true)) returning leave_type.id into v_id;
    else update leave_type set name_en = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en), name_ar = coalesce(p ->> 'name_ar', name_ar), annual_days = coalesce((p ->> 'annual_days')::numeric, annual_days), paid = coalesce((p ->> 'paid')::boolean, paid),
      carry_cap = coalesce((p ->> 'carry_cap')::numeric, carry_cap), allow_half = coalesce((p ->> 'allow_half')::boolean, allow_half), requires_doc = coalesce((p ->> 'requires_doc')::boolean, requires_doc), active = coalesce((p ->> 'active')::boolean, active)
      where leave_type.id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_CODE'); when check_violation or invalid_text_representation or numeric_value_out_of_range then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

-- at the end of a year, balances above the carry-over cap lapse (the rest carries into the new year because the ledger simply continues). Safe to run twice. Which leave may carry over, and for how long, is a legal question: needs legal review.
create or replace function leave_carry_forward(p_year int) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_n int := 0; r record; c int;
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p_year < 2000 or p_year > 2100 then perform err('INVALID_INPUT', 'year'); end if;
  for r in select e.id emp, t.id typ, t.carry_cap, coalesce(sum(l.days) filter (where l.at <= make_date(p_year, 12, 31)), 0) bal
    from employee e cross join leave_type t left join leave_ledger l on l.employee_id = e.id and l.leave_type_id = t.id
    where e.company_id = v_cid and t.company_id = v_cid and t.active and t.paid and t.annual_days > 0 and e.status <> 'left' group by e.id, t.id, t.carry_cap loop
    if r.bal > r.carry_cap then
      insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, ref, at, created_by, note) values (v_cid, r.emp, r.typ, -(r.bal - r.carry_cap), 'expiry', 'exp:' || p_year, make_date(p_year, 12, 31), current_profile_id(), 'above the carry-over cap') on conflict do nothing;
      get diagnostics c = row_count; v_n := v_n + c;
    end if;
  end loop;
  return v_n;
end $$;

create or replace function opening_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('recruitment', 'edit') then raise exception 'FORBIDDEN'; end if;
  if p_id is null and btrim(coalesce(p ->> 'title_en', '')) = '' then perform err('INVALID_INPUT', 'title_en'); end if;
  if nullif(p ->> 'department_id', '') is not null and not exists (select 1 from department where id = (p ->> 'department_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'department_id'); end if;
  begin
    if p_id is null then insert into job_opening (company_id, title_en, title_ar, department_id, headcount, status, description) values (v_cid, btrim(p ->> 'title_en'), coalesce(p ->> 'title_ar', ''), nullif(p ->> 'department_id', '')::uuid, coalesce((p ->> 'headcount')::int, 1), coalesce(p ->> 'status', 'open'), coalesce(p ->> 'description', '')) returning job_opening.id into v_id;
    else update job_opening set title_en = coalesce(nullif(btrim(p ->> 'title_en'), ''), title_en), title_ar = coalesce(p ->> 'title_ar', title_ar), department_id = case when p ? 'department_id' then nullif(p ->> 'department_id', '')::uuid else department_id end,
      headcount = coalesce((p ->> 'headcount')::int, headcount), status = coalesce(p ->> 'status', status), description = coalesce(p ->> 'description', description) where job_opening.id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

create view hr_setting_v as select s.* from hr_setting s where s.company_id = current_company() and (is_admin() or has_perm('employee', 'edit') or has_perm('payroll', 'read'));
create or replace function hr_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_we int[];
begin
  if not hr_config_ok() then raise exception 'FORBIDDEN'; end if;
  if p ? 'weekend_days' then v_we := array(select jsonb_array_elements_text(p -> 'weekend_days')::int); if array_length(v_we, 1) is null or exists (select 1 from unnest(v_we) d where d not between 0 and 6) then perform err('INVALID_INPUT', 'weekend_days'); end if; end if;
  if p ? 'establishment_id' and (p ->> 'establishment_id') !~ '^\d{0,13}$' then perform err('INVALID_INPUT', 'establishment_id'); end if;
  if p ? 'bank_routing' and (p ->> 'bank_routing') !~ '^(\d{9})?$' then perform err('INVALID_INPUT', 'bank_routing'); end if;
  begin
    update hr_setting set establishment_id = coalesce(p ->> 'establishment_id', establishment_id), bank_routing = coalesce(p ->> 'bank_routing', bank_routing), retention_months = coalesce((p ->> 'retention_months')::int, retention_months),
      weekend_days = coalesce(v_we, weekend_days), geo_logging = coalesce((p ->> 'geo_logging')::boolean, geo_logging) where company_id = current_company();
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'update', 'hr_setting', current_company(), 'HR settings changed');
end $$;

-- ---------------------------------------------------------------- grants
grant select on hr_setting_v to authenticated;
revoke all on function account_parent_check(), hr_config_ok() from public, anon, authenticated;
revoke all on function company_profile_save(jsonb), role_save(uuid, text, uuid), role_delete(uuid), stage_save(uuid, jsonb), stage_delete(uuid), stage_move(uuid, int), department_save(uuid, jsonb), department_delete(uuid), position_save(uuid, jsonb), position_delete(uuid),
  holiday_set(date, text, text), holiday_delete(date), leave_type_save(uuid, jsonb), leave_carry_forward(int), opening_save(uuid, jsonb), hr_settings_save(jsonb) from public, anon;
grant execute on function company_profile_save(jsonb), role_save(uuid, text, uuid), role_delete(uuid), stage_save(uuid, jsonb), stage_delete(uuid), stage_move(uuid, int), department_save(uuid, jsonb), department_delete(uuid), position_save(uuid, jsonb), position_delete(uuid),
  holiday_set(date, text, text), holiday_delete(date), leave_type_save(uuid, jsonb), leave_carry_forward(int), opening_save(uuid, jsonb), hr_settings_save(jsonb) to authenticated;

-- names are unique ignoring case ("Sales" and "sales" are the same role or department)
alter table app_role drop constraint app_role_company_id_name_key;
create unique index app_role_name_ci on app_role (company_id, lower(btrim(name)));
alter table department drop constraint department_company_id_name_en_key;
create unique index department_name_ci on department (company_id, lower(btrim(name_en)));
