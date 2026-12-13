-- Monthly allowances (housing, transport and so on) as one more encrypted, restricted, read-logged field next to the salary. It pre-fills the pay sheet.
alter table employee_private add column allowances_enc text;

create or replace function employee_private_save(p_emp uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); k text; enc text[] := array['emirates_id_enc', 'passport_enc', 'visa_enc', 'iban_enc', 'salary_enc', 'labour_card_enc', 'allowances_enc'];
  dts text[] := array['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry']; touched text[] := '{}';
begin
  if cid is null or not (is_admin() or has_perm('hr_private', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) then perform err('NOT_FOUND'); end if;
  for k in select jsonb_object_keys(p) loop
    if k = any(enc) then if not hr_enc_ok(p ->> k) then perform err('NOT_ENCRYPTED', k); end if;
    elsif not (k = any(dts)) then perform err('INVALID_INPUT', k); end if;
    touched := touched || k;
  end loop;
  insert into employee_private (employee_id, company_id) values (p_emp, cid) on conflict do nothing;
  update employee_private set
    emirates_id_enc = case when p ? 'emirates_id_enc' then nullif(p ->> 'emirates_id_enc', '') else emirates_id_enc end, passport_enc = case when p ? 'passport_enc' then nullif(p ->> 'passport_enc', '') else passport_enc end,
    visa_enc = case when p ? 'visa_enc' then nullif(p ->> 'visa_enc', '') else visa_enc end, iban_enc = case when p ? 'iban_enc' then nullif(p ->> 'iban_enc', '') else iban_enc end,
    salary_enc = case when p ? 'salary_enc' then nullif(p ->> 'salary_enc', '') else salary_enc end, labour_card_enc = case when p ? 'labour_card_enc' then nullif(p ->> 'labour_card_enc', '') else labour_card_enc end, allowances_enc = case when p ? 'allowances_enc' then nullif(p ->> 'allowances_enc', '') else allowances_enc end,
    emirates_id_expiry = case when p ? 'emirates_id_expiry' then hr_json_date(p, 'emirates_id_expiry') else emirates_id_expiry end, passport_expiry = case when p ? 'passport_expiry' then hr_json_date(p, 'passport_expiry') else passport_expiry end,
    visa_expiry = case when p ? 'visa_expiry' then hr_json_date(p, 'visa_expiry') else visa_expiry end, labour_card_expiry = case when p ? 'labour_card_expiry' then hr_json_date(p, 'labour_card_expiry') else labour_card_expiry end,
    updated_by = current_profile_id(), updated_at = now()
  where employee_id = p_emp;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'update', 'employee_private', p_emp, 'fields: ' || array_to_string(touched, ','));
end $$;
create or replace function employee_private_read(p_emp uuid, p_fields text[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); r employee_private; out jsonb := '{}'; f text;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if not (is_admin() or has_perm('hr_private', 'read') or p_emp = hr_me()) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) then perform err('NOT_FOUND'); end if;
  perform log_read('employee_private', p_emp, p_fields);
  select * into r from employee_private where employee_id = p_emp;
  if not found then return '{}'::jsonb; end if;
  foreach f in array p_fields loop
    if f not in ('emirates_id_enc', 'passport_enc', 'visa_enc', 'iban_enc', 'salary_enc', 'labour_card_enc', 'allowances_enc', 'emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry') then perform err('INVALID_INPUT', f); end if;
    out := out || jsonb_build_object(f, to_jsonb(r) -> f);
  end loop;
  return out;
end $$;
revoke all on function employee_private_save(uuid, jsonb), employee_private_read(uuid, text[]) from public, anon;
grant execute on function employee_private_save(uuid, jsonb), employee_private_read(uuid, text[]) to authenticated;
