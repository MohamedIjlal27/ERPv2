-- business-suite, migration 1: shared foundation (companies, users, roles, permission sets, field security, custom fields, audit, consent, deletion).
set check_function_bodies = off; -- SQL helper functions may refer to tables defined further down this file
-- Own Supabase project and schema. Nothing here refers to any other app.
--
-- Security model (see replica/architecture.md section 3):
--  * every table has company_id; RLS or a masking view filters by current_company()
--  * object permissions are the UNION of the user's permission sets (is_admin overrides)
--  * a record is visible to its owner, to anyone above the owner in the role hierarchy, or to holders of view_all
--  * securable fields are hidden by the *_v views; business tables have RLS on and NO policy for API roles (clients read views, write through functions)
--  * the audit log is append-only for API roles

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function half_even(x numeric) returns bigint language sql immutable as $$
  select case when abs(x - trunc(x)) = 0.5 then (case when mod(trunc(x)::bigint, 2) = 0 then trunc(x) else trunc(x) + sign(x) end)::bigint else round(x)::bigint end
$$;

-- ---------------------------------------------------------------- tenants and users
create table company (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) >= 2),
  trn text check (trn is null or trn ~ '^[0-9]{15}$'),
  default_lang text not null default 'en' check (default_lang in ('en', 'ar')),
  settings jsonb not null default '{"ai_enabled":false,"email_logging":false,"commerce_crm_link":false}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create trigger trg_company_updated before update on company for each row execute function set_updated_at();

create table app_role (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) >= 1),
  parent_id uuid references app_role(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, name)
);
create index on app_role (company_id);
create index on app_role (parent_id);
create trigger trg_role_updated before update on app_role for each row execute function set_updated_at();

create table user_profile (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  auth_user_id uuid not null unique,
  name text not null check (length(btrim(name)) >= 1),
  email text not null,
  role_id uuid references app_role(id) on delete set null,
  is_admin boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on user_profile (company_id);
create index on user_profile (role_id);
create trigger trg_profile_updated before update on user_profile for each row execute function set_updated_at();

-- every role with every role below it (and itself): keeps "who is below me" a cheap lookup
create table role_closure (
  company_id uuid not null references company(id) on delete cascade,
  ancestor_id uuid not null references app_role(id) on delete cascade,
  descendant_id uuid not null references app_role(id) on delete cascade,
  primary key (ancestor_id, descendant_id)
);
create index on role_closure (descendant_id);
create index on role_closure (company_id);

create or replace function rebuild_role_closure(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from role_closure where company_id = p_company;
  insert into role_closure (company_id, ancestor_id, descendant_id)
  with recursive t(anc, des) as (
    select id, id from app_role where company_id = p_company
    union
    select t.anc, r.id from t join app_role r on r.parent_id = t.des where r.company_id = p_company
  ) select p_company, anc, des from t;
end $$;

create or replace function role_changed() returns trigger language plpgsql security definer set search_path = public as $$
declare cid uuid := coalesce(new.company_id, old.company_id); loops boolean;
begin
  if tg_op <> 'DELETE' and new.parent_id is not null then
    -- a role cannot sit below itself
    with recursive up(id) as (select new.parent_id union select r.parent_id from app_role r join up on r.id = up.id where r.parent_id is not null)
    select exists (select 1 from up where id = new.id) into loops;
    if loops or new.parent_id = new.id then raise exception 'ROLE_CYCLE'; end if;
    if (select company_id from app_role where id = new.parent_id) <> new.company_id then raise exception 'INVALID_INPUT' using detail = 'parent_id'; end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_role_check before insert or update on app_role for each row execute function role_changed();
create or replace function role_after() returns trigger language plpgsql security definer set search_path = public as $$
begin perform rebuild_role_closure(coalesce(new.company_id, old.company_id)); return null; end $$;
create trigger trg_role_closure after insert or update or delete on app_role for each row execute function role_after();

create table permission_set (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) >= 1),
  grants jsonb not null default '{}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, name)
);
create index on permission_set (company_id);
create trigger trg_pset_updated before update on permission_set for each row execute function set_updated_at();

create table permission_set_assignment (
  user_id uuid not null references user_profile(id) on delete cascade,
  set_id uuid not null references permission_set(id) on delete cascade,
  company_id uuid not null references company(id) on delete cascade,
  primary key (user_id, set_id)
);
create index on permission_set_assignment (set_id);

create table field_permission (
  set_id uuid not null references permission_set(id) on delete cascade,
  company_id uuid not null references company(id) on delete cascade,
  object text not null, field text not null,
  can_read boolean not null default false, can_edit boolean not null default false,
  primary key (set_id, object, field)
);
create index on field_permission (company_id);

-- the base list of hideable fields (custom fields flagged sensitive join it per company)
create table securable_field (object text not null, field text not null, primary key (object, field));
insert into securable_field values ('lead', 'annual_revenue'), ('lead', 'rating'), ('lead', 'score'), ('account', 'annual_revenue'), ('account', 'trn'),
  ('opportunity', 'amount'), ('opportunity', 'expected_revenue'), ('quote', 'grand_total'), ('quote', 'discount_bp'), ('product', 'cost');

-- ---------------------------------------------------------------- who is calling
create or replace function current_profile() returns user_profile language sql stable security definer set search_path = public as $$
  select * from user_profile where auth_user_id = auth.uid() and active limit 1
$$;
create or replace function current_company() returns uuid language sql stable security definer set search_path = public as $$
  select company_id from user_profile where auth_user_id = auth.uid() and active limit 1
$$;
create or replace function current_profile_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from user_profile where auth_user_id = auth.uid() and active limit 1
$$;
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from user_profile where auth_user_id = auth.uid() and active limit 1), false)
$$;

create or replace function has_perm(p_object text, p_action text) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from permission_set_assignment a join permission_set s on s.id = a.set_id
    where a.user_id = current_profile_id() and (s.grants -> p_object ->> p_action) = 'true')
$$;

-- own records, records of anyone strictly below me in the hierarchy (peers and bosses stay private), or view_all / modify_all
create or replace function can_see(p_object text, p_owner uuid) returns boolean language sql stable security definer set search_path = public as $$
  select has_perm(p_object, 'read') and (
    is_admin() or has_perm(p_object, 'view_all') or has_perm(p_object, 'modify_all')
    or (p_owner is not null and (
      p_owner = current_profile_id()
      or exists (
        select 1 from user_profile me join role_closure rc on rc.ancestor_id = me.role_id
        join user_profile o on o.role_id = rc.descendant_id
        where me.id = current_profile_id() and rc.descendant_id <> me.role_id and o.id = p_owner))))
$$;

create or replace function is_securable(p_object text, p_field text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from securable_field where object = p_object and field = p_field)
      or (p_field like 'custom.%' and exists (select 1 from custom_field_def d where d.company_id = current_company() and d.object = p_object and d.key = substr(p_field, 8) and d.sensitive))
$$;
create or replace function fls_can_read(p_object text, p_field text) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or not is_securable(p_object, p_field) or exists (
    select 1 from field_permission f join permission_set_assignment a on a.set_id = f.set_id
    where a.user_id = current_profile_id() and f.object = p_object and f.field = p_field and (f.can_read or f.can_edit))
$$;
create or replace function fls_can_edit(p_object text, p_field text) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or not is_securable(p_object, p_field) or exists (
    select 1 from field_permission f join permission_set_assignment a on a.set_id = f.set_id
    where a.user_id = current_profile_id() and f.object = p_object and f.field = p_field and f.can_edit)
$$;
-- custom values the caller may read
create or replace function mask_custom(p_object text, p_custom jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(coalesce(p_custom, '{}')) e(k, v) where fls_can_read(p_object, 'custom.' || k)
$$;

-- ---------------------------------------------------------------- custom fields
create table custom_field_def (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  object text not null check (object in ('lead', 'account', 'contact', 'opportunity', 'quote', 'product')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$' and key not in ('id', 'name', 'owner', 'owner_id', 'company_id', 'created_at', 'updated_at', 'custom', 'version', 'status', 'stage', 'amount')),
  label_en text not null, label_ar text not null,
  type text not null check (type in ('text', 'number', 'date', 'picklist', 'checkbox', 'currency', 'lookup')),
  required boolean not null default false,
  options jsonb,
  sensitive boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, object, key)
);
create index on custom_field_def (company_id, object);
create trigger trg_cfd_updated before update on custom_field_def for each row execute function set_updated_at();

-- same checks as packages/.../customFields.ts validateCustom()
create or replace function validate_custom(p_object text, p_values jsonb) returns void language plpgsql stable security definer set search_path = public as $$
declare d custom_field_def; v jsonb; errs text[] := '{}'; k text;
begin
  for k in select jsonb_object_keys(coalesce(p_values, '{}')) loop
    if not exists (select 1 from custom_field_def where company_id = current_company() and object = p_object and key = k) then errs := array_append(errs, k || ':UNKNOWN_FIELD'); end if;
  end loop;
  for d in select * from custom_field_def where company_id = current_company() and object = p_object loop
    v := p_values -> d.key;
    if v is null or v = 'null'::jsonb or v = '""'::jsonb then
      if d.required and d.type <> 'checkbox' then errs := array_append(errs, d.key || ':REQUIRED'); end if;
      continue;
    end if;
    case d.type
      when 'text' then if jsonb_typeof(v) <> 'string' then errs := array_append(errs, d.key || ':TYPE'); elsif length(v #>> '{}') > 255 then errs := array_append(errs, d.key || ':TOO_LONG'); end if;
      when 'number' then if jsonb_typeof(v) <> 'number' then errs := array_append(errs, d.key || ':TYPE'); end if;
      when 'currency' then if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]+$' then errs := array_append(errs, d.key || ':TYPE'); elsif (v #>> '{}')::bigint < 0 then errs := array_append(errs, d.key || ':NEGATIVE'); end if;
      when 'date' then
        if jsonb_typeof(v) <> 'string' then errs := array_append(errs, d.key || ':TYPE');
        else begin perform (v #>> '{}')::date; if (v #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' or to_char((v #>> '{}')::date, 'YYYY-MM-DD') <> (v #>> '{}') then errs := array_append(errs, d.key || ':BAD_DATE'); end if;
             exception when others then errs := array_append(errs, d.key || ':BAD_DATE'); end;
        end if;
      when 'picklist' then if jsonb_typeof(v) <> 'string' then errs := array_append(errs, d.key || ':TYPE'); elsif not (coalesce(d.options, '[]') ? (v #>> '{}')) then errs := array_append(errs, d.key || ':NOT_IN_OPTIONS'); end if;
      when 'checkbox' then if jsonb_typeof(v) <> 'boolean' then errs := array_append(errs, d.key || ':TYPE'); end if;
      when 'lookup' then if jsonb_typeof(v) <> 'string' then errs := array_append(errs, d.key || ':TYPE'); end if;
    end case;
  end loop;
  if array_length(errs, 1) is not null then raise exception 'INVALID_INPUT' using detail = array_to_string(errs, ','); end if;
end $$;

-- ---------------------------------------------------------------- audit log (append-only for API roles)
create table audit_log (
  id bigint generated always as identity primary key,
  company_id uuid not null references company(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null check (action in ('create', 'update', 'delete', 'read', 'convert', 'move_stage', 'import', 'export', 'login', 'permission_change', 'privacy')),
  object text not null, record_id uuid,
  before jsonb, after jsonb, note text
);
create index on audit_log (company_id, at desc);
create index on audit_log (object, record_id);
create index on audit_log (actor_id);

create or replace function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare b jsonb; a jsonb; rid uuid; cid uuid; act text; n jsonb; o jsonb;
begin
  if tg_op = 'INSERT' then n := to_jsonb(new); rid := new.id; cid := coalesce((n ->> 'company_id')::uuid, new.id); act := 'create'; a := n; b := null;
  elsif tg_op = 'DELETE' then o := to_jsonb(old); rid := old.id; cid := coalesce((o ->> 'company_id')::uuid, old.id); act := 'delete'; b := o; a := null;
  else
    n := to_jsonb(new); o := to_jsonb(old); rid := new.id; cid := coalesce((n ->> 'company_id')::uuid, new.id); act := 'update';
    select coalesce(jsonb_object_agg(key, value), '{}') into a from jsonb_each(n) where o -> key is distinct from value and key not in ('updated_at', 'version');
    select coalesce(jsonb_object_agg(key, value), '{}') into b from jsonb_each(o) where n -> key is distinct from value and key not in ('updated_at', 'version');
    if a = '{}'::jsonb and b = '{}'::jsonb then return new; end if;
  end if;
  insert into audit_log (company_id, actor_id, action, object, record_id, before, after) values (cid, current_profile_id(), act, tg_argv[0], rid, b, a);
  return coalesce(new, old);
end $$;

-- every read of a sensitive field goes through here and is logged first (used by HR later; available to every module)
create or replace function log_read(p_object text, p_record uuid, p_fields text[]) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'read', p_object, p_record, array_to_string(p_fields, ','));
end $$;

-- ---------------------------------------------------------------- privacy, notifications, imports
create table consent (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  subject_type text not null check (subject_type in ('lead', 'contact')),
  subject_id uuid not null,
  purpose text not null check (purpose in ('service', 'marketing', 'analytics')),
  granted boolean not null, proof text not null default '',
  at timestamptz not null default now(), withdrawn_at timestamptz
);
create index on consent (company_id, subject_type, subject_id);

create table deletion_request (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  subject_type text not null check (subject_type in ('lead', 'contact')),
  subject_id uuid not null,
  status text not null default 'requested' check (status in ('requested', 'done', 'refused')),
  requested_by uuid, requested_at timestamptz not null default now(), done_at timestamptz
);
create index on deletion_request (company_id);

create table notification (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  user_id uuid not null references user_profile(id) on delete cascade,
  kind text not null, payload jsonb not null default '{}', read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notification (user_id, created_at desc);

create table import_job (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  user_id uuid not null references user_profile(id) on delete cascade,
  object text not null, status text not null default 'validated' check (status in ('validated', 'committed', 'failed')),
  total int not null default 0, valid_rows int not null default 0, error_rows int not null default 0, error_report text,
  created_at timestamptz not null default now()
);
create index on import_job (company_id);

-- ---------------------------------------------------------------- row security on foundation tables
do $$ declare t text; begin
  foreach t in array array['company', 'app_role', 'user_profile', 'role_closure', 'permission_set', 'permission_set_assignment', 'field_permission', 'custom_field_def', 'audit_log', 'consent', 'deletion_request', 'notification', 'import_job', 'securable_field']
  loop execute format('alter table %I enable row level security', t); end loop;
end $$;

create policy company_read on company for select using (id = current_company());
create policy company_update on company for update using (id = current_company() and is_admin());
create policy role_read on app_role for select using (company_id = current_company());
create policy role_write on app_role for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy closure_read on role_closure for select using (company_id = current_company());
create policy profile_read on user_profile for select using (company_id = current_company());
create policy profile_write on user_profile for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy pset_read on permission_set for select using (company_id = current_company());
create policy pset_write on permission_set for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy psa_read on permission_set_assignment for select using (company_id = current_company());
create policy psa_write on permission_set_assignment for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy fp_read on field_permission for select using (company_id = current_company());
create policy fp_write on field_permission for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy cfd_read on custom_field_def for select using (company_id = current_company());
create policy cfd_write on custom_field_def for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy audit_read on audit_log for select using (company_id = current_company() and is_admin());
create policy consent_read on consent for select using (company_id = current_company() and (is_admin() or has_perm('contact', 'read') or has_perm('lead', 'read')));
create policy deletion_read on deletion_request for select using (company_id = current_company() and is_admin());
create policy notif_own on notification for all using (user_id = current_profile_id()) with check (user_id = current_profile_id());
create policy import_read on import_job for select using (company_id = current_company() and (user_id = current_profile_id() or is_admin()));
create policy securable_read on securable_field for select using (true);

-- permission, role and user changes are audited (admin tables have an id: the generic trigger works)
create trigger aud_pset after insert or update or delete on permission_set for each row execute function audit_row('permission_set');
create trigger aud_role after insert or update or delete on app_role for each row execute function audit_row('app_role');
create trigger aud_profile after insert or update or delete on user_profile for each row execute function audit_row('user_profile');
create trigger aud_cfd after insert or update or delete on custom_field_def for each row execute function audit_row('custom_field_def');
create trigger aud_company after update on company for each row execute function audit_row('company');
-- tables without an id column (assignments, field permissions) log a permission_change entry
create or replace function audit_perm_change() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; begin
  r := coalesce(new, old);
  insert into audit_log (company_id, actor_id, action, object, record_id, before, after, note)
  values (r.company_id, current_profile_id(), 'permission_change', tg_argv[0], null, case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end, tg_op);
  return r;
end $$;
create trigger aud_psa after insert or update or delete on permission_set_assignment for each row execute function audit_perm_change('permission_set_assignment');
create trigger aud_fp after insert or update or delete on field_permission for each row execute function audit_perm_change('field_permission');

-- the API roles can only read the log: no insert, update or delete (triggers insert as the function owner)
revoke insert, update, delete, truncate on audit_log from public, anon, authenticated;
