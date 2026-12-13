-- Design studio: brand kits and designs (posters, social posts, flyers, menus...) stored as one scene JSON per design, with named versions, master templates that lock some elements, and brand-only mode.
-- The scene format is the one in src/core/studio.ts. Permission object "studio": read (see designs), create (make and change own designs), edit (not used separately). Kits and templates: administrators.
create table brand_kit (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80),
  colors jsonb not null default '[]' check (jsonb_typeof(colors) = 'array' and jsonb_array_length(colors) <= 24), fonts jsonb not null default '[]' check (jsonb_typeof(fonts) = 'array' and jsonb_array_length(fonts) <= 8),
  tone text not null default '' check (length(tone) <= 500), disclaimer text not null default '' check (length(disclaimer) <= 300), brand_only boolean not null default false, created_at timestamptz not null default now()
);
create unique index brand_kit_name on brand_kit (company_id, lower(btrim(name)));
create table design (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 120),
  w int not null check (w between 100 and 4000), h int not null check (h between 100 and 4000), pages jsonb not null check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) between 1 and 20),
  kit_id uuid references brand_kit(id) on delete set null, template_id uuid references design(id) on delete set null, is_template boolean not null default false,
  owner_id uuid references user_profile(id) on delete set null, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on design (company_id, updated_at desc);
create table design_version (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, design_id uuid not null references design(id) on delete cascade, n int not null,
  name text not null default '' check (length(name) <= 80), pages jsonb not null, w int not null, h int not null, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now()
);
create index on design_version (design_id, n desc);
alter table brand_kit enable row level security; alter table design enable row level security; alter table design_version enable row level security;
revoke all on brand_kit, design, design_version from anon, authenticated;
create trigger aud_brand_kit after insert or update or delete on brand_kit for each row execute function audit_row('brand_kit');
create view brand_kit_v as select k.id, k.name, k.colors, k.fonts, k.tone, k.disclaimer, k.brand_only from brand_kit k where k.company_id = current_company() and has_perm('studio', 'read');
create view design_v as select d.id, d.name, d.w, d.h, d.pages, d.kit_id, d.template_id, d.is_template, d.owner_id, d.version, d.created_at, d.updated_at from design d where d.company_id = current_company() and has_perm('studio', 'read');
create view design_version_v as select v.id, v.design_id, v.n, v.name, v.pages, v.w, v.h, v.created_at from design_version v where v.company_id = current_company() and has_perm('studio', 'read');
grant select on brand_kit_v, design_v, design_version_v to authenticated;

create or replace function brand_kit_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; c jsonb;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  for c in select * from jsonb_array_elements(coalesce(p -> 'colors', '[]')) loop if coalesce(c ->> 'hex', '') !~ '^#[0-9a-fA-F]{6}$' or length(coalesce(c ->> 'name', '')) > 40 then perform err('INVALID_INPUT', 'colors'); end if; end loop;
  begin
    if p_id is null then insert into brand_kit (company_id, name, colors, fonts, tone, disclaimer, brand_only) values (v_cid, btrim(coalesce(p ->> 'name', '')), coalesce(p -> 'colors', '[]'), coalesce(p -> 'fonts', '[]'), coalesce(p ->> 'tone', ''), coalesce(p ->> 'disclaimer', ''), coalesce((p ->> 'brand_only')::boolean, false)) returning id into v_id;
    else update brand_kit set name = btrim(coalesce(p ->> 'name', '')), colors = coalesce(p -> 'colors', '[]'), fonts = coalesce(p -> 'fonts', '[]'), tone = coalesce(p ->> 'tone', ''), disclaimer = coalesce(p ->> 'disclaimer', ''), brand_only = coalesce((p ->> 'brand_only')::boolean, false) where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function brand_kit_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if; delete from brand_kit where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; end $$;

-- the same checks as validateScene, brand-only and locked zones in src/core/studio.ts
create or replace function studio_check(p_pages jsonb, p_w int, p_h int, p_kit uuid, p_tmpl uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare pg jsonb; el jsonb; v_ids text[] := '{}'; c text; k brand_kit; t jsonb; te jsonb; v_n int;
begin
  if jsonb_typeof(p_pages) <> 'array' or jsonb_array_length(p_pages) not between 1 and 20 then perform err('INVALID_INPUT', 'pages'); end if;
  if length(p_pages::text) > 3000000 then perform err('INVALID_INPUT', 'too_big'); end if;
  for pg in select * from jsonb_array_elements(p_pages) loop
    if coalesce(pg ->> 'bg', '') !~ '^#[0-9a-fA-F]{6}$' or jsonb_typeof(pg -> 'els') <> 'array' or jsonb_array_length(pg -> 'els') > 300 then perform err('INVALID_INPUT', 'page'); end if;
    for el in select * from jsonb_array_elements(pg -> 'els') loop
      if coalesce(el ->> 'id', '') = '' or (el ->> 'id') = any (v_ids) or coalesce(el ->> 'type', '') not in ('text', 'rect', 'ellipse', 'line', 'image', 'qr') then perform err('INVALID_INPUT', 'element'); end if; v_ids := v_ids || (el ->> 'id');
      foreach c in array array['x', 'y', 'w', 'h'] loop if jsonb_typeof(el -> c) <> 'number' or abs((el ->> c)::numeric) > 20000 then perform err('INVALID_INPUT', 'geometry'); end if; end loop;
      foreach c in array array['fill', 'stroke', 'color'] loop if el ? c and (el ->> c) <> 'none' and coalesce(el ->> c, '') !~ '^#[0-9a-fA-F]{6}$' then perform err('INVALID_INPUT', 'colour'); end if; end loop;
      if el ? 'src' and (el ->> 'src') <> '' and (el ->> 'src') !~ '^(data:image/(png|jpeg|webp|svg\+xml);base64,|https://)' then perform err('INVALID_INPUT', 'image'); end if;
      if length(coalesce(el ->> 'text', '')) > 2000 then perform err('INVALID_INPUT', 'text'); end if;
    end loop;
  end loop;
  if p_kit is not null then
    select * into k from brand_kit where id = p_kit; if k.brand_only then
      if exists (select 1 from (select jsonb_path_query(p_pages, '$.**.bg') x union all select jsonb_path_query(p_pages, '$.**.fill') union all select jsonb_path_query(p_pages, '$.**.stroke') union all select jsonb_path_query(p_pages, '$.**.color')) s
                 where jsonb_typeof(x) = 'string' and lower(x #>> '{}') not in ('#ffffff', '#000000', 'none') and lower(x #>> '{}') not in (select lower(cc ->> 'hex') from jsonb_array_elements(k.colors) cc)) then perform err('OFF_BRAND', 'colour'); end if;
      if exists (select 1 from (select jsonb_path_query(p_pages, '$.**.font') x) s where jsonb_typeof(x) = 'string' and lower(x #>> '{}') not in (select lower(f) from jsonb_array_elements_text(k.fonts) f)) then perform err('OFF_BRAND', 'font'); end if;
    end if;
  end if;
  if p_tmpl is not null then
    select pages into t from design where id = p_tmpl;
    for te in select e from jsonb_array_elements(t) pgx, jsonb_array_elements(pgx -> 'els') e where e ->> 'zone' = 'locked' loop
      select count(*) into v_n from jsonb_array_elements(p_pages) pgy, jsonb_array_elements(pgy -> 'els') e2 where e2 = te;
      if v_n = 0 then perform err('LOCKED_ZONE', te ->> 'id'); end if;
    end loop;
  end if;
end $$;
create or replace function studio_version_add(p_design uuid, p_name text, p_force boolean) returns void language plpgsql security definer set search_path = public as $$
declare d design; v_last timestamptz; v_n int;
begin
  select * into d from design where id = p_design; select max(created_at), coalesce(max(n), 0) into v_last, v_n from design_version where design_id = p_design;
  if p_force or v_last is null or v_last < now() - interval '60 seconds' then
    insert into design_version (company_id, design_id, n, name, pages, w, h, created_by) values (d.company_id, d.id, v_n + 1, left(coalesce(p_name, ''), 80), d.pages, d.w, d.h, current_profile_id());
    delete from design_version where design_id = p_design and name = '' and id not in (select id from design_version where design_id = p_design and name = '' order by n desc limit 30);
  end if;
end $$;
create or replace function design_save(p_id uuid, p jsonb, p_version int) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); d design; v_id uuid := p_id; v_w int; v_h int; v_kit uuid := nullif(p ->> 'kit_id', '')::uuid; v_ver int; v_tmpl uuid;
begin
  if v_cid is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  begin v_w := (p ->> 'w')::int; v_h := (p ->> 'h')::int; exception when others then perform err('INVALID_INPUT', 'size'); end;
  if v_w not between 100 and 4000 or v_h not between 100 and 4000 then perform err('INVALID_INPUT', 'size'); end if;
  if v_kit is not null and not exists (select 1 from brand_kit where id = v_kit and company_id = v_cid) then perform err('INVALID_INPUT', 'kit'); end if;
  if p_id is null then
    perform studio_check(p -> 'pages', v_w, v_h, v_kit, null);
    begin insert into design (company_id, name, w, h, pages, kit_id, owner_id) values (v_cid, btrim(coalesce(p ->> 'name', '')), v_w, v_h, p -> 'pages', v_kit, current_profile_id()) returning id, version into v_id, v_ver; exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
    perform studio_version_add(v_id, '', true); return jsonb_build_object('id', v_id, 'version', v_ver);
  end if;
  select * into d from design where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if not (d.owner_id = current_profile_id() or is_admin()) or (d.is_template and not is_admin()) then perform err('FORBIDDEN'); end if;
  if d.version <> p_version then perform err('STALE_VERSION'); end if;
  v_tmpl := d.template_id; perform studio_check(p -> 'pages', v_w, v_h, v_kit, v_tmpl);
  begin update design set name = btrim(coalesce(p ->> 'name', '')), w = v_w, h = v_h, pages = p -> 'pages', kit_id = v_kit, version = version + 1, updated_at = now() where id = p_id returning version into v_ver; exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  perform studio_version_add(p_id, '', false); return jsonb_build_object('id', p_id, 'version', v_ver);
end $$;
create or replace function design_snapshot(p_id uuid, p_name text) returns void language plpgsql security definer set search_path = public as $$
declare d design;
begin
  if current_company() is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not (d.owner_id = current_profile_id() or is_admin()) then perform err('FORBIDDEN'); end if;
  if btrim(coalesce(p_name, '')) = '' then perform err('INVALID_INPUT', 'name'); end if; perform studio_version_add(p_id, btrim(p_name), true);
end $$;
create or replace function design_duplicate(p_id uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare d design; v_id uuid;
begin
  if current_company() is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  insert into design (company_id, name, w, h, pages, kit_id, template_id, owner_id) values (d.company_id, left(d.name, 110) || ' copy', d.w, d.h, d.pages, d.kit_id, d.template_id, current_profile_id()) returning id into v_id; perform studio_version_add(v_id, '', true); return v_id;
end $$;
create or replace function design_from_template(p_template uuid, p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare d design; v_id uuid;
begin
  if current_company() is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_template and company_id = current_company() and is_template; if not found then perform err('NOT_FOUND'); end if;
  insert into design (company_id, name, w, h, pages, kit_id, template_id, owner_id) values (d.company_id, left(coalesce(nullif(btrim(p_name), ''), d.name), 120), d.w, d.h, d.pages, d.kit_id, d.id, current_profile_id()) returning id into v_id; perform studio_version_add(v_id, '', true); return v_id;
end $$;
create or replace function design_set_template(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare d design;
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if p_on and not exists (select 1 from jsonb_array_elements(d.pages) pg, jsonb_array_elements(pg -> 'els') e where e ->> 'zone' = 'editable') then perform err('NO_EDITABLE_ZONE'); end if;
  update design set is_template = p_on, updated_at = now() where id = p_id;
end $$;
create or replace function design_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare d design;
begin
  if current_company() is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not (d.owner_id = current_profile_id() or is_admin()) or (d.is_template and not is_admin()) then perform err('FORBIDDEN'); end if;
  delete from design where id = p_id;
end $$;

create or replace function bootstrap_studio(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin insert into permission_set (company_id, name, grants) values (p_company, 'Designer', '{"studio":{"read":true,"create":true,"edit":true}}') on conflict do nothing; end $$;
create or replace function company_studio_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_studio(new.id); return new; end $$;
create trigger trg_company_studio after insert on company for each row execute function company_studio_bootstrap();
select bootstrap_studio(id) from company;
revoke all on function bootstrap_studio(uuid), company_studio_bootstrap(), studio_check(jsonb, int, int, uuid, uuid), studio_version_add(uuid, text, boolean) from public, anon, authenticated;
revoke all on function brand_kit_save(uuid, jsonb), brand_kit_delete(uuid), design_save(uuid, jsonb, int), design_snapshot(uuid, text), design_duplicate(uuid), design_from_template(uuid, text), design_set_template(uuid, boolean), design_delete(uuid) from public, anon;
grant execute on function brand_kit_save(uuid, jsonb), brand_kit_delete(uuid), design_save(uuid, jsonb, int), design_snapshot(uuid, text), design_duplicate(uuid), design_from_template(uuid, text), design_set_template(uuid, boolean), design_delete(uuid) to authenticated;
