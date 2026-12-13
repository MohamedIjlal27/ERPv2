-- Third place a module can be switched on or off: the installed desktop app (web = browser, mobile = phone app, desktop = installed desktop app).
alter table company_module add column desktop_on boolean not null default true;
alter table user_module add column desktop_on boolean not null default true;

create or replace function access_info() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('can_manage', can_manage_access(), 'modules', coalesce((
    select jsonb_object_agg(m, jsonb_build_object(
      'web', coalesce(c.web_on, true) and coalesce(u.web_on, true), 'mobile', coalesce(c.mobile_on, true) and coalesce(u.mobile_on, true),
      'desktop', coalesce(c.desktop_on, true) and coalesce(u.desktop_on, true)))
    from unnest(array['crm', 'hr', 'shop', 'desk', 'buy', 'make', 'projects', 'marketing', 'books']) m
    left join company_module c on c.company_id = current_company() and c.module = m
    left join user_module u on u.user_id = current_profile_id() and u.module = m), '{}'))
$$;

drop function admin_set_module(text, boolean, boolean);
create or replace function admin_set_module(p_module text, p_web boolean, p_mobile boolean, p_desktop boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  insert into company_module (company_id, module, web_on, mobile_on, desktop_on) values (current_company(), p_module, p_web, p_mobile, p_desktop)
    on conflict (company_id, module) do update set web_on = excluded.web_on, mobile_on = excluded.mobile_on, desktop_on = excluded.desktop_on;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'permission_change', 'company_module', null, p_module || ': web ' || p_web || ', mobile ' || p_mobile || ', desktop ' || p_desktop);
end $$;

drop function admin_set_user_module(uuid, text, boolean, boolean);
-- all of p_web, p_mobile and p_desktop null puts the person back to the default (everything the company allows)
create or replace function admin_set_user_module(p_user uuid, p_module text, p_web boolean, p_mobile boolean, p_desktop boolean default null) returns void language plpgsql security definer set search_path = public as $$
declare t user_profile;
begin
  if current_company() is null or not can_manage_access() then raise exception 'FORBIDDEN'; end if;
  select * into t from user_profile where id = p_user and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not is_admin() and (t.is_admin or t.can_manage_access or t.id = current_profile_id()) then raise exception 'FORBIDDEN'; end if;
  if p_web is null and p_mobile is null and p_desktop is null then delete from user_module where user_id = p_user and module = p_module;
  else insert into user_module (user_id, company_id, module, web_on, mobile_on, desktop_on) values (p_user, current_company(), p_module, coalesce(p_web, true), coalesce(p_mobile, true), coalesce(p_desktop, true))
    on conflict (user_id, module) do update set web_on = excluded.web_on, mobile_on = excluded.mobile_on, desktop_on = excluded.desktop_on; end if;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'permission_change', 'user_module', p_user, p_module || ': ' || coalesce(p_web::text, 'default') || '/' || coalesce(p_mobile::text, 'default') || '/' || coalesce(p_desktop::text, 'default'));
end $$;
