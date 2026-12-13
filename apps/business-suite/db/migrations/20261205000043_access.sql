-- Module switches (company-wide, web and mobile), per-person module access, and delegated access managers.
alter table user_profile add column can_manage_access boolean not null default false;
create table company_module (
  company_id uuid not null references company(id) on delete cascade,
  module text not null check (module in ('crm', 'hr', 'shop', 'desk', 'buy', 'make', 'projects', 'marketing', 'books')),
  web_on boolean not null default true, mobile_on boolean not null default true,
  primary key (company_id, module)
);
create table user_module (
  user_id uuid not null references user_profile(id) on delete cascade,
  company_id uuid not null references company(id) on delete cascade,
  module text not null check (module in ('crm', 'hr', 'shop', 'desk', 'buy', 'make', 'projects', 'marketing', 'books')),
  web_on boolean not null default true, mobile_on boolean not null default true,
  primary key (user_id, module)
);
create index on user_module (company_id);
alter table company_module enable row level security; alter table user_module enable row level security;
create or replace function can_manage_access() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin or can_manage_access from user_profile where auth_user_id = auth.uid() and active limit 1), false)
$$;
create policy cm_read on company_module for select using (company_id = current_company());
create policy um_read on user_module for select using (company_id = current_company() and (can_manage_access() or user_id = current_profile_id()));

-- what this person may open, on the web and on mobile: the company switch AND their own switch (no row means on)
create or replace function access_info() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('can_manage', can_manage_access(), 'modules', coalesce((
    select jsonb_object_agg(m, jsonb_build_object(
      'web', coalesce(c.web_on, true) and coalesce(u.web_on, true), 'mobile', coalesce(c.mobile_on, true) and coalesce(u.mobile_on, true)))
    from unnest(array['crm', 'hr', 'shop', 'desk', 'buy', 'make', 'projects', 'marketing', 'books']) m
    left join company_module c on c.company_id = current_company() and c.module = m
    left join user_module u on u.user_id = current_profile_id() and u.module = m), '{}'))
$$;

create or replace function admin_set_module(p_module text, p_web boolean, p_mobile boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  insert into company_module (company_id, module, web_on, mobile_on) values (current_company(), p_module, p_web, p_mobile)
    on conflict (company_id, module) do update set web_on = excluded.web_on, mobile_on = excluded.mobile_on;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'permission_change', 'company_module', null, p_module || ': web ' || p_web || ', mobile ' || p_mobile);
end $$;
-- p_web and p_mobile both null puts the person back to the default (everything the company allows)
create or replace function admin_set_user_module(p_user uuid, p_module text, p_web boolean, p_mobile boolean) returns void language plpgsql security definer set search_path = public as $$
declare t user_profile;
begin
  if current_company() is null or not can_manage_access() then raise exception 'FORBIDDEN'; end if;
  select * into t from user_profile where id = p_user and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not is_admin() and (t.is_admin or t.can_manage_access or t.id = current_profile_id()) then raise exception 'FORBIDDEN'; end if;
  if p_web is null and p_mobile is null then delete from user_module where user_id = p_user and module = p_module;
  else insert into user_module (user_id, company_id, module, web_on, mobile_on) values (p_user, current_company(), p_module, coalesce(p_web, true), coalesce(p_mobile, true))
    on conflict (user_id, module) do update set web_on = excluded.web_on, mobile_on = excluded.mobile_on; end if;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'permission_change', 'user_module', p_user, p_module || ': ' || coalesce(p_web::text, 'default') || '/' || coalesce(p_mobile::text, 'default'));
end $$;
create or replace function admin_set_manager(p_user uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from user_profile where id = p_user and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  update user_profile set can_manage_access = p_on where id = p_user;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'permission_change', 'user_profile', p_user, case when p_on then 'access manager granted' else 'access manager removed' end);
end $$;

-- the three existing admin actions now also work for a delegated manager, who may not touch administrators, other managers, or their own rights
create or replace function admin_set_grants(p_set uuid, p_grants jsonb, p_fields jsonb) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); k text; v jsonb; obj text; fld text;
begin
  if cid is null or not can_manage_access() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from permission_set where id = p_set and company_id = cid) then perform err('NOT_FOUND'); end if;
  if not is_admin() and exists (select 1 from permission_set_assignment where set_id = p_set and user_id = current_profile_id()) then raise exception 'FORBIDDEN'; end if;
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
declare cid uuid := current_company(); t user_profile;
begin
  if cid is null or not can_manage_access() then raise exception 'FORBIDDEN'; end if;
  select * into t from user_profile where id = p_user and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  if not is_admin() and (t.is_admin or t.can_manage_access or t.id = current_profile_id()) then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from unnest(p_sets) s where not exists (select 1 from permission_set where id = s and company_id = cid)) then perform err('NOT_FOUND', 'set'); end if;
  delete from permission_set_assignment where user_id = p_user and not (set_id = any(coalesce(p_sets, '{}')));
  insert into permission_set_assignment (user_id, set_id, company_id) select p_user, s, cid from unnest(coalesce(p_sets, '{}')) s on conflict do nothing;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'permission_change', 'user_profile', p_user, 'permission sets changed');
end $$;
create or replace function admin_set_user(p_user uuid, p_role uuid, p_set_role boolean, p_active boolean, p_set_active boolean) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); t user_profile;
begin
  if cid is null or not can_manage_access() then raise exception 'FORBIDDEN'; end if;
  select * into t from user_profile where id = p_user and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  if not is_admin() and (t.is_admin or t.can_manage_access or t.id = current_profile_id()) then raise exception 'FORBIDDEN'; end if;
  if p_set_role then
    if p_role is not null and not exists (select 1 from app_role where id = p_role and company_id = cid) then perform err('NOT_FOUND', 'role'); end if;
    update user_profile set role_id = p_role where id = p_user;
  end if;
  if p_set_active then
    if p_user = current_profile_id() and not p_active then perform err('INVALID_INPUT', 'self'); end if;
    update user_profile set active = p_active where id = p_user;
  end if;
end $$;
revoke all on function access_info(), can_manage_access(), admin_set_module(text, boolean, boolean), admin_set_user_module(uuid, text, boolean, boolean), admin_set_manager(uuid, boolean) from public, anon;
grant execute on function access_info(), can_manage_access(), admin_set_module(text, boolean, boolean), admin_set_user_module(uuid, text, boolean, boolean), admin_set_manager(uuid, boolean) to authenticated;
