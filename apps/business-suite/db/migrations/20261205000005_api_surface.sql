-- What the app's SQL adapter needs on top of migrations 001 to 004: the signed-in person's context, atomic admin changes, CSV import and export logging,
-- AI score storage (the model call itself happens in the app or an server function, never in the database), HR documents and pay sheet listing, and the server-only
-- store for each company's wrapped data key (used by the server function that encrypts and decrypts HR fields).
set check_function_bodies = off;

-- ---------------------------------------------------------------- who am I (one call at sign-in)
-- Returns null when the signed-in user has no active profile. The app merges the set grants itself (an administrator can do everything).
create or replace function session_info() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p user_profile; v_role text; v_co company;
begin
  select * into p from user_profile where auth_user_id = auth.uid() and active limit 1;
  if not found then return null; end if;
  select name into v_role from app_role where id = p.role_id;
  select * into v_co from company where id = p.company_id;
  return jsonb_build_object(
    'user', jsonb_build_object('id', p.id, 'name', p.name, 'email', p.email, 'role_id', p.role_id, 'is_admin', p.is_admin, 'active', p.active,
      'set_ids', coalesce((select jsonb_agg(a.set_id) from permission_set_assignment a where a.user_id = p.id), '[]')),
    'role_name', coalesce(v_role, ''),
    'company', jsonb_build_object('id', v_co.id, 'name', v_co.name, 'trn', coalesce(v_co.trn, ''), 'default_lang', v_co.default_lang, 'settings', v_co.settings),
    'set_grants', coalesce((select jsonb_agg(s.grants) from permission_set_assignment a join permission_set s on s.id = a.set_id where a.user_id = p.id), '[]'),
    'field_grants', coalesce((select jsonb_agg(jsonb_build_object('object', f.object, 'field', f.field, 'can_read', f.can_read, 'can_edit', f.can_edit))
      from field_permission f join permission_set_assignment a on a.set_id = f.set_id where a.user_id = p.id), '[]'),
    'employee_id', hr_me());
end $$;

-- ---------------------------------------------------------------- administration, atomically
create or replace function admin_set_grants(p_set uuid, p_grants jsonb, p_fields jsonb) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); k text; v jsonb; obj text; fld text;
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from permission_set where id = p_set and company_id = cid) then perform err('NOT_FOUND'); end if;
  if jsonb_typeof(p_grants) <> 'object' or jsonb_typeof(p_fields) <> 'object' then perform err('INVALID_INPUT', 'grants'); end if;
  update permission_set set grants = p_grants where id = p_set;
  delete from field_permission where set_id = p_set;
  for k, v in select * from jsonb_each(p_fields) loop
    obj := split_part(k, '.', 1); fld := substr(k, length(obj) + 2);
    if obj = '' or fld = '' or not is_securable(obj, fld) then perform err('INVALID_INPUT', k); end if;
    insert into field_permission (set_id, company_id, object, field, can_read, can_edit) values (p_set, cid, obj, fld, coalesce((v ->> 'read')::boolean, false) or coalesce((v ->> 'edit')::boolean, false), coalesce((v ->> 'edit')::boolean, false));
  end loop;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'permission_change', 'permission_set', p_set, 'grants and field permissions replaced');
end $$;

create or replace function admin_assign_sets(p_user uuid, p_sets uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company();
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from user_profile where id = p_user and company_id = cid) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from unnest(p_sets) s where not exists (select 1 from permission_set where id = s and company_id = cid)) then perform err('NOT_FOUND', 'set'); end if;
  delete from permission_set_assignment where user_id = p_user and not (set_id = any(coalesce(p_sets, '{}')));
  insert into permission_set_assignment (user_id, set_id, company_id) select p_user, s, cid from unnest(coalesce(p_sets, '{}')) s on conflict do nothing;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'permission_change', 'user_profile', p_user, 'permission sets changed');
end $$;

create or replace function admin_set_user(p_user uuid, p_role uuid, p_set_role boolean, p_active boolean, p_set_active boolean) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company();
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from user_profile where id = p_user and company_id = cid) then perform err('NOT_FOUND'); end if;
  if p_set_role then
    if p_role is not null and not exists (select 1 from app_role where id = p_role and company_id = cid) then perform err('NOT_FOUND', 'role'); end if;
    update user_profile set role_id = p_role where id = p_user;
  end if;
  if p_set_active then
    if p_user = current_profile_id() and not p_active then perform err('INVALID_INPUT', 'self'); end if;
    update user_profile set active = p_active where id = p_user;
  end if;
end $$;

-- ---------------------------------------------------------------- CSV import and export (the file is parsed and checked in the app; each row still goes through record_create)
create or replace function import_rows(p_object text, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; created int := 0; skipped int := 0; errs jsonb := '[]'; i int := 0;
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  if p_object not in ('lead', 'contact', 'account') then perform err('INVALID_INPUT', 'object'); end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then perform err('INVALID_INPUT', 'rows'); end if;
  if not has_perm(p_object, 'create') then raise exception 'FORBIDDEN'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin perform record_create(p_object, r); created := created + 1;
    exception when others then skipped := skipped + 1; errs := errs || jsonb_build_object('index', i, 'code', sqlerrm);
    end;
  end loop;
  insert into audit_log (company_id, actor_id, action, object, note) values (current_company(), current_profile_id(), 'import', p_object, format('%s created, %s skipped', created, skipped));
  return jsonb_build_object('created', created, 'skipped', skipped, 'errors', errs);
end $$;

create or replace function export_log(p_object text, p_count int) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm(p_object, 'read') then raise exception 'FORBIDDEN'; end if;
  insert into audit_log (company_id, actor_id, action, object, note) values (current_company(), current_profile_id(), 'export', p_object, format('%s rows', p_count));
end $$;

-- ---------------------------------------------------------------- AI results: stored here, produced by the app or an server function (off unless the company switches it on)
create or replace function lead_score_save(p_lead uuid, p_score int, p_reasons jsonb, p_confidence numeric, p_provider text) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); l lead;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if coalesce((select (settings ->> 'ai_enabled')::boolean from company where id = cid), false) is not true then perform err('AI_DISABLED'); end if;
  select * into l from lead where id = p_lead and company_id = cid;
  if not found or not can_see('lead', l.owner_id) then perform err('NOT_FOUND'); end if;
  if not fls_can_edit('lead', 'score') then perform err('FORBIDDEN_FIELD', 'score'); end if;
  insert into lead_score (company_id, lead_id, score, reasons, confidence, provider) values (cid, p_lead, p_score, coalesce(p_reasons, '[]'), coalesce(p_confidence, 0), p_provider);
  update lead set score = p_score where id = p_lead;
  insert into ai_call_log (company_id, kind, related_type, related_id, provider, ok) values (cid, 'score_lead', 'lead', p_lead, p_provider, true);
end $$;

create or replace function ai_log(p_kind text, p_type text, p_id uuid, p_provider text) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  if coalesce((select (settings ->> 'ai_enabled')::boolean from company where id = current_company()), false) is not true then perform err('AI_DISABLED'); end if;
  insert into ai_call_log (company_id, kind, related_type, related_id, provider, ok) values (current_company(), p_kind, p_type, p_id, p_provider, true);
end $$;

-- ---------------------------------------------------------------- HR
create or replace function hr_document_add(p_employee uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); v_id uuid;
begin
  if cid is null or not has_perm('employee', 'edit') then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_employee and company_id = cid) then perform err('NOT_FOUND'); end if;
  if btrim(coalesce(p ->> 'name', '')) = '' then perform err('INVALID_INPUT', 'name'); end if;
  begin
    insert into hr_document (company_id, employee_id, type, name, storage_path, expires_on, restricted, uploaded_by)
      values (cid, p_employee, p ->> 'type', btrim(p ->> 'name'), coalesce(p ->> 'storage_path', ''), nullif(p ->> 'expires_on', '')::date, coalesce((p ->> 'restricted')::boolean, true), current_profile_id()) returning hr_document.id into v_id;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

create or replace function pay_sheet_list() returns table (id uuid, month date, status text) language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('payroll', 'read')) then raise exception 'FORBIDDEN'; end if;
  return query select s.id, s.month, s.status from pay_sheet s where s.company_id = current_company() order by s.month desc;
end $$;

-- ---------------------------------------------------------------- the wrapped data key per company: readable only by the server role (the server function), never by an API user
create table company_key (company_id uuid primary key references company(id) on delete cascade, wrapped_key text not null, created_at timestamptz not null default now());
alter table company_key enable row level security;
revoke all on company_key from anon, authenticated;
create or replace function company_key_get(p_company uuid) returns text language sql stable security definer set search_path = public as $$ select wrapped_key from company_key where company_id = p_company $$;
create or replace function company_key_store(p_company uuid, p_wrapped text) returns void language sql security definer set search_path = public as $$
  insert into company_key (company_id, wrapped_key) values (p_company, p_wrapped) on conflict do nothing $$;

-- ---------------------------------------------------------------- grants
revoke all on function session_info(), admin_set_grants(uuid, jsonb, jsonb), admin_assign_sets(uuid, uuid[]), admin_set_user(uuid, uuid, boolean, boolean, boolean), import_rows(text, jsonb), export_log(text, int),
  lead_score_save(uuid, int, jsonb, numeric, text), ai_log(text, text, uuid, text), hr_document_add(uuid, jsonb), pay_sheet_list(), company_key_get(uuid), company_key_store(uuid, text) from public, anon;
grant execute on function session_info(), admin_set_grants(uuid, jsonb, jsonb), admin_assign_sets(uuid, uuid[]), admin_set_user(uuid, uuid, boolean, boolean, boolean), import_rows(text, jsonb), export_log(text, int),
  lead_score_save(uuid, int, jsonb, numeric, text), ai_log(text, text, uuid, text), hr_document_add(uuid, jsonb), pay_sheet_list() to authenticated;
revoke all on function company_key_get(uuid), company_key_store(uuid, text) from authenticated;
grant execute on function company_key_get(uuid), company_key_store(uuid, text) to service_role;
