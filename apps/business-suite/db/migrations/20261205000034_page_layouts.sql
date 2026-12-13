-- Page layouts: per CRM object, an administrator sets the order of the standard fields, hides some, makes some required, and starts sections with a heading.
-- One default layout per object, and optionally one per role (a person gets their role's layout, else the default, else the built-in order). Layouts are presentation: to keep data from a person use field-level security, not "hidden".
create table page_layout (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, object text not null check (object in ('lead', 'account', 'contact', 'opportunity', 'quote', 'product', 'activity')),
  role_id uuid references app_role(id) on delete cascade, fields jsonb not null check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) between 1 and 80), version int not null default 1, updated_at timestamptz not null default now()
);
create unique index page_layout_one on page_layout (company_id, object, coalesce(role_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table page_layout enable row level security; revoke all on page_layout from anon, authenticated;
create trigger aud_page_layout after insert or update or delete on page_layout for each row execute function audit_row('page_layout');
create view page_layout_v as select l.id, l.company_id, l.object, l.role_id, l.fields, l.version from page_layout l where l.company_id = current_company();
grant select on page_layout_v to authenticated;

create or replace function page_layout_save(p_object text, p_role uuid, p_fields jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid; e jsonb; v_seen text[] := '{}';
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_role is not null and not exists (select 1 from app_role where id = p_role and company_id = v_cid) then perform err('INVALID_INPUT', 'role_id'); end if;
  if jsonb_typeof(p_fields) is distinct from 'array' then perform err('INVALID_INPUT', 'fields'); end if;
  for e in select * from jsonb_array_elements(p_fields) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e ->> 'key', '') !~ '^[a-z][a-z0-9_]{0,59}$' or (e ->> 'key') = any (v_seen) or length(coalesce(e ->> 'heading_en', '')) > 80 or length(coalesce(e ->> 'heading_ar', '')) > 80
       or (e ? 'hidden' and jsonb_typeof(e -> 'hidden') <> 'boolean') or (e ? 'required' and jsonb_typeof(e -> 'required') <> 'boolean') then perform err('INVALID_INPUT', 'fields'); end if;
    v_seen := v_seen || (e ->> 'key');
  end loop;
  begin
    insert into page_layout (company_id, object, role_id, fields) values (v_cid, p_object, p_role, p_fields)
      on conflict (company_id, object, coalesce(role_id, '00000000-0000-0000-0000-000000000000'::uuid)) do update set fields = excluded.fields, version = page_layout.version + 1, updated_at = now() returning id into v_id;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function page_layout_delete(p_object text, p_role uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from page_layout where company_id = current_company() and object = p_object and role_id is not distinct from p_role; if not found then perform err('NOT_FOUND'); end if;
end $$;
revoke all on function page_layout_save(text, uuid, jsonb), page_layout_delete(text, uuid) from public, anon; grant execute on function page_layout_save(text, uuid, jsonb), page_layout_delete(text, uuid) to authenticated;
