-- Teams: people who share their CRM records. A record owned by someone is also visible (and, with the edit right, editable) to the other members of any sharing team that owner belongs to.
-- Applies only to leads, accounts, contacts, opportunities, quotes and activities; HR, accounting and other objects never use teams. The person's permission sets still decide which objects they can read at all.
create table team (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80), sharing boolean not null default true, created_at timestamptz not null default now());
create unique index team_name_ci on team (company_id, lower(btrim(name)));
create table team_member (id uuid not null default gen_random_uuid() unique, team_id uuid not null references team(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade, company_id uuid not null references company(id) on delete cascade, primary key (team_id, user_id));
create index on team_member (user_id);
alter table team enable row level security; alter table team_member enable row level security; revoke all on team, team_member from anon, authenticated;
create trigger aud_team after insert or update or delete on team for each row execute function audit_row('team');
create trigger aud_team_member after insert or delete on team_member for each row execute function audit_row('team_member');
create view team_v as select t.id, t.company_id, t.name, t.sharing, coalesce((select jsonb_agg(m.user_id order by m.user_id) from team_member m where m.team_id = t.id), '[]'::jsonb) as member_ids from team t where t.company_id = current_company() and is_admin();
grant select on team_v to authenticated;

create or replace function can_see(p_object text, p_owner uuid) returns boolean language sql stable security definer set search_path = public as $$
  select has_perm(p_object, 'read') and (
    is_admin() or has_perm(p_object, 'view_all') or has_perm(p_object, 'modify_all')
    or (p_owner is not null and (
      p_owner = current_profile_id()
      or exists (
        select 1 from user_profile me join role_closure rc on rc.ancestor_id = me.role_id
        join user_profile o on o.role_id = rc.descendant_id
        where me.id = current_profile_id() and rc.descendant_id <> me.role_id and o.id = p_owner)
      or (p_object in ('lead', 'account', 'contact', 'opportunity', 'quote', 'activity') and exists (
        select 1 from team_member a join team t on t.id = a.team_id and t.sharing join team_member b on b.team_id = a.team_id
        where a.user_id = current_profile_id() and b.user_id = p_owner)))))
$$;

create or replace function team_save(p_id uuid, p_name text, p_sharing boolean default true) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_name, '')) = '' or length(p_name) > 80 then perform err('INVALID_INPUT', 'name'); end if;
  begin
    if p_id is null then insert into team (company_id, name, sharing) values (v_cid, btrim(p_name), coalesce(p_sharing, true)) returning id into v_id;
    else update team set name = btrim(p_name), sharing = coalesce(p_sharing, sharing) where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  return v_id;
end $$;
create or replace function team_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from team where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function team_set_members(p_team uuid, p_users uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company();
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  perform 1 from team where id = p_team and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if exists (select 1 from unnest(coalesce(p_users, '{}')) u where not exists (select 1 from user_profile where id = u and company_id = v_cid and active)) then perform err('INVALID_INPUT', 'users'); end if;
  delete from team_member where team_id = p_team and not (user_id = any (coalesce(p_users, '{}')));
  insert into team_member (team_id, user_id, company_id) select p_team, u, v_cid from unnest(coalesce(p_users, '{}')) u on conflict do nothing;
end $$;
revoke all on function team_save(uuid, text, boolean), team_delete(uuid), team_set_members(uuid, uuid[]) from public, anon; grant execute on function team_save(uuid, text, boolean), team_delete(uuid), team_set_members(uuid, uuid[]) to authenticated;
