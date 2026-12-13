-- Design studio: richer elements (shapes, gradients, shadows, text styles, image filters) pass the same server-side checks.
create or replace function studio_check(p_pages jsonb, p_w int, p_h int, p_kit uuid, p_tmpl uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare pg jsonb; el jsonb; v_ids text[] := '{}'; c text; k brand_kit; t jsonb; te jsonb; v_n int;
begin
  if jsonb_typeof(p_pages) <> 'array' or jsonb_array_length(p_pages) not between 1 and 20 then perform err('INVALID_INPUT', 'pages'); end if;
  if length(p_pages::text) > 3000000 then perform err('INVALID_INPUT', 'too_big'); end if;
  for pg in select * from jsonb_array_elements(p_pages) loop
    if coalesce(pg ->> 'bg', '') !~ '^#[0-9a-fA-F]{6}$' or (pg ? 'bg2' and coalesce(pg ->> 'bg2', '') !~ '^#[0-9a-fA-F]{6}$') or (pg ? 'patc' and coalesce(pg ->> 'patc', '') !~ '^#[0-9a-fA-F]{6}$') or (pg ? 'pat' and coalesce(pg ->> 'pat', '') not in ('dots', 'stripes', 'grid')) or jsonb_typeof(pg -> 'els') <> 'array' or jsonb_array_length(pg -> 'els') > 300 then perform err('INVALID_INPUT', 'page'); end if;
    for el in select * from jsonb_array_elements(pg -> 'els') loop
      if coalesce(el ->> 'id', '') = '' or (el ->> 'id') = any (v_ids) or coalesce(el ->> 'type', '') not in ('text', 'rect', 'ellipse', 'line', 'image', 'qr', 'shape') then perform err('INVALID_INPUT', 'element'); end if; v_ids := v_ids || (el ->> 'id');
      foreach c in array array['x', 'y', 'w', 'h'] loop if jsonb_typeof(el -> c) <> 'number' or abs((el ->> c)::numeric) > 20000 then perform err('INVALID_INPUT', 'geometry'); end if; end loop;
      foreach c in array array['fill', 'stroke', 'color', 'fill2', 'sc'] loop if el ? c and (el ->> c) <> 'none' and coalesce(el ->> c, '') !~ '^#[0-9a-fA-F]{6}$' then perform err('INVALID_INPUT', 'colour'); end if; end loop;
      if el ? 'src' and (el ->> 'src') <> '' and (el ->> 'src') !~ '^(data:image/(png|jpeg|webp|svg\+xml);base64,|https://)' then perform err('INVALID_INPUT', 'image'); end if;
      if el ->> 'type' = 'shape' and coalesce(el ->> 'shape', '') not in ('triangle','diamond','pentagon','hexagon','star','cross','heart','burst','ribbon','tag','speech','shield','arrow','chevron','uturn','phone','pin','clock','mail','sun','check','moon','leaf','bolt','cup') then perform err('INVALID_INPUT', 'element'); end if;
      foreach c in array array['sh','sx','sy','ls','lh','curve','fb','fc','fs','fg','fbl','ga','sw','size','rot'] loop if el ? c and (jsonb_typeof(el -> c) <> 'number' or abs((el ->> c)::numeric) > 2000) then perform err('INVALID_INPUT', 'number'); end if; end loop;
      if length(coalesce(el ->> 'text', '')) > 2000 then perform err('INVALID_INPUT', 'text'); end if;
    end loop;
  end loop;
  if p_kit is not null then
    select * into k from brand_kit where id = p_kit; if k.brand_only then
      if exists (select 1 from (select jsonb_path_query(p_pages, '$.**.bg') x union all select jsonb_path_query(p_pages, '$.**.fill') union all select jsonb_path_query(p_pages, '$.**.stroke') union all select jsonb_path_query(p_pages, '$.**.color') union all select jsonb_path_query(p_pages, '$.**.fill2') union all select jsonb_path_query(p_pages, '$.**.sc') union all select jsonb_path_query(p_pages, '$.**.bg2') union all select jsonb_path_query(p_pages, '$.**.patc')) s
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
