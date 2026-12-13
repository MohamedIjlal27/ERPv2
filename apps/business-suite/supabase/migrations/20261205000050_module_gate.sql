-- A module switched off everywhere (web, mobile AND desktop, by the company switch or the person's own switch) is closed for data too:
-- every permission check, administrators included, answers "no" for that module's records, and HR self-service stops. A module that is off only on one
-- channel stays open, because the same person can still reach it from another channel. Settings pages (admin_set_module and friends) are not affected, so it can be switched back on.
create or replace function module_closed(p_module text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select not (coalesce(c.web_on, true) and coalesce(u.web_on, true)) and not (coalesce(c.mobile_on, true) and coalesce(u.mobile_on, true)) and not (coalesce(c.desktop_on, true) and coalesce(u.desktop_on, true))
    from (select 1) x left join company_module c on c.company_id = current_company() and c.module = p_module
    left join user_module u on u.user_id = current_profile_id() and u.module = p_module), false)
$$;
-- which module owns a permission object; an object not listed here belongs to no switchable module
create or replace function obj_module(p_object text) returns text language sql immutable as $$
  select case
    when p_object in ('lead', 'contact', 'account', 'opportunity', 'quote', 'product', 'activity', 'automation', 'collab', 'inbox', 'outreach', 'loyalty', 'booking', 'studio', 'esign') then 'crm'
    when p_object in ('employee', 'recruitment', 'payroll', 'hr_private') then 'hr'
    when p_object like 'shop\_%' then 'shop'
    when p_object in ('ticket', 'kb') then 'desk'
    when p_object = 'purchasing' then 'buy'
    when p_object = 'manufacturing' then 'make'
    when p_object = 'project' then 'projects'
    when p_object = 'campaign' then 'marketing'
    when p_object in ('accounting', 'invoice') then 'books'
  end
$$;
create or replace function has_perm(p_object text, p_action text) returns boolean language sql stable security definer set search_path = public as $$
  select not module_closed(obj_module(p_object)) and (is_admin() or exists (
    select 1 from permission_set_assignment a join permission_set s on s.id = a.set_id
    where a.user_id = current_profile_id() and (s.grants -> p_object ->> p_action) = 'true'))
$$;
create or replace function hr_me() returns uuid language sql stable security definer set search_path = public as $$
  select id from employee where user_id = current_profile_id() and company_id = current_company() and not module_closed('hr') limit 1
$$;
create or replace function hr_is(p_object text) returns boolean language sql stable security definer set search_path = public as $$
  select not module_closed('hr') and (is_admin() or has_perm(p_object, 'view_all'))
$$;
revoke all on function module_closed(text), obj_module(text) from public, anon, authenticated;
