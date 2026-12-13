-- Tags (coloured labels on leads, accounts, contacts, deals) and segments (static hand-picked lists or dynamic rules).
-- Dynamic rules are evaluated by the application over the rows the person may read, so rights and field masks always apply; the database stores and validates the definition.
create table tag (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40), color text not null default '#2f6fb3' check (color ~ '^#[0-9a-fA-F]{6}$'), created_at timestamptz not null default now()
);
create unique index tag_name_ci on tag (company_id, lower(btrim(name)));
create table record_tag (
  id uuid not null default gen_random_uuid() unique, company_id uuid not null references company(id) on delete cascade, tag_id uuid not null references tag(id) on delete cascade,
  object text not null check (object in ('lead', 'account', 'contact', 'opportunity')), record_id uuid not null, primary key (tag_id, object, record_id)
);
create index on record_tag (company_id, object, record_id);
create table segment (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), object text not null check (object in ('lead', 'account', 'contact')), kind text not null check (kind in ('static', 'dynamic')),
  rules jsonb not null default '[]' check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 50), version int not null default 1, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index segment_name_ci on segment (company_id, lower(btrim(name)));
create table segment_member (
  id uuid not null default gen_random_uuid() unique, company_id uuid not null references company(id) on delete cascade, segment_id uuid not null references segment(id) on delete cascade, record_id uuid not null, primary key (segment_id, record_id)
);
alter table tag enable row level security; alter table record_tag enable row level security; alter table segment enable row level security; alter table segment_member enable row level security;
revoke all on tag, record_tag, segment, segment_member from anon, authenticated;
create trigger aud_tag after insert or update or delete on tag for each row execute function audit_row('tag');
create trigger aud_segment after insert or update or delete on segment for each row execute function audit_row('segment');
create trigger aud_record_tag after insert or delete on record_tag for each row execute function audit_row('record_tag');
create trigger aud_segment_member after insert or delete on segment_member for each row execute function audit_row('segment_member');

create view tag_v as select t.id, t.company_id, t.name, t.color, (select count(*) from record_tag r where r.tag_id = t.id)::int as uses from tag t where t.company_id = current_company();
create view record_tag_v as select r.tag_id, r.object, r.record_id, r.company_id from record_tag r where r.company_id = current_company() and (
  (r.object = 'lead' and exists (select 1 from lead_v x where x.id = r.record_id)) or (r.object = 'account' and exists (select 1 from account_v x where x.id = r.record_id))
  or (r.object = 'contact' and exists (select 1 from contact_v x where x.id = r.record_id)) or (r.object = 'opportunity' and exists (select 1 from opportunity_v x where x.id = r.record_id)));
create view segment_v as select s.id, s.company_id, s.name, s.object, s.kind, s.rules, s.version, s.created_at,
  (select count(*) from segment_member m where m.segment_id = s.id)::int as static_count from segment s where s.company_id = current_company() and has_perm(s.object, 'read');
create view segment_member_v as select m.segment_id, m.record_id from segment_member m join segment_v s on s.id = m.segment_id;
grant select on tag_v, record_tag_v, segment_v, segment_member_v to authenticated;

create or replace function tag_save(p_id uuid, p_name text, p_color text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not (is_admin() or has_perm('contact', 'edit') or has_perm('lead', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_name, '')) = '' or length(btrim(p_name)) > 40 then perform err('INVALID_INPUT', 'name'); end if;
  if p_color !~ '^#[0-9a-fA-F]{6}$' then perform err('INVALID_INPUT', 'color'); end if;
  begin
    if p_id is null then insert into tag (company_id, name, color) values (v_cid, btrim(p_name), p_color) returning id into v_id;
    else update tag set name = btrim(p_name), color = p_color where id = p_id and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  return v_id;
end $$;
create or replace function tag_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from tag where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- add or remove a tag on up to 500 records of one object; each record must be one the person may change
create or replace function tag_apply(p_tag uuid, p_object text, p_ids uuid[], p_add boolean) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_n int := 0; v_id uuid; v_owner uuid; v_rc int;
begin
  if v_cid is null then raise exception 'FORBIDDEN'; end if;
  if p_object not in ('lead', 'account', 'contact', 'opportunity') then perform err('INVALID_INPUT', 'object'); end if;
  if not has_perm(p_object, 'edit') then raise exception 'FORBIDDEN'; end if;
  perform 1 from tag where id = p_tag and company_id = v_cid; if not found then perform err('NOT_FOUND'); end if;
  if coalesce(array_length(p_ids, 1), 0) > 500 then perform err('INVALID_INPUT', 'ids'); end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    execute format('select owner_id from %I where id = $1 and company_id = $2', p_object) into v_owner using v_id, v_cid; get diagnostics v_rc = row_count; if v_rc = 0 then perform err('NOT_FOUND'); end if;
    if not can_see(p_object, v_owner) then raise exception 'FORBIDDEN'; end if;
    if p_add then insert into record_tag (company_id, tag_id, object, record_id) values (v_cid, p_tag, p_object, v_id) on conflict do nothing; else delete from record_tag where tag_id = p_tag and object = p_object and record_id = v_id; end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function segment_check_rules(p_rules jsonb) returns void language plpgsql immutable as $$
declare e jsonb;
begin
  for e in select * from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e ->> 'field', '') !~ '^[a-z][a-z0-9_.]{0,59}$' or coalesce(e ->> 'op', '') not in ('eq', 'neq', 'contains', 'gt', 'lt', 'empty', 'notempty', 'has', 'nothas')
       or length(coalesce(e ->> 'value', '')) > 200 then perform err('INVALID_INPUT', 'rules'); end if;
  end loop;
end $$;
create or replace function segment_save(p_id uuid, p_name text, p_object text, p_kind text, p_rules jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; v_old segment;
begin
  if v_cid is null or p_object not in ('lead', 'account', 'contact') then perform err('INVALID_INPUT', 'object'); end if;
  if not (is_admin() or has_perm(p_object, 'edit')) then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_name, '')) = '' or length(btrim(p_name)) > 80 then perform err('INVALID_INPUT', 'name'); end if;
  if p_kind not in ('static', 'dynamic') then perform err('INVALID_INPUT', 'kind'); end if;
  if jsonb_typeof(coalesce(p_rules, '[]')) <> 'array' or jsonb_array_length(coalesce(p_rules, '[]')) > 50 then perform err('INVALID_INPUT', 'rules'); end if;
  perform segment_check_rules(coalesce(p_rules, '[]'));
  if p_kind = 'dynamic' and jsonb_array_length(coalesce(p_rules, '[]')) = 0 then perform err('INVALID_INPUT', 'rules'); end if;
  begin
    if p_id is null then insert into segment (company_id, name, object, kind, rules, created_by) values (v_cid, btrim(p_name), p_object, p_kind, case when p_kind = 'dynamic' then coalesce(p_rules, '[]') else '[]' end, current_profile_id()) returning id into v_id;
    else
      select * into v_old from segment where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
      if v_old.object <> p_object or v_old.kind <> p_kind then perform err('INVALID_STATE'); end if;
      update segment set name = btrim(p_name), rules = case when p_kind = 'dynamic' then coalesce(p_rules, '[]') else '[]' end, version = version + 1, updated_at = now() where id = p_id;
    end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  return v_id;
end $$;
create or replace function segment_set_members(p_segment uuid, p_ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); s segment; v_id uuid; v_owner uuid; v_rc int;
begin
  if v_cid is null then raise exception 'FORBIDDEN'; end if;
  select * into s from segment where id = p_segment and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if not (is_admin() or has_perm(s.object, 'edit')) then raise exception 'FORBIDDEN'; end if;
  if s.kind <> 'static' then perform err('INVALID_STATE'); end if;
  if coalesce(array_length(p_ids, 1), 0) > 5000 then perform err('INVALID_INPUT', 'ids'); end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    execute format('select owner_id from %I where id = $1 and company_id = $2', s.object) into v_owner using v_id, v_cid; get diagnostics v_rc = row_count; if v_rc = 0 then perform err('NOT_FOUND'); end if;
    if not can_see(s.object, v_owner) then raise exception 'FORBIDDEN'; end if;
  end loop;
  delete from segment_member where segment_id = p_segment and not (record_id = any (coalesce(p_ids, '{}')));
  insert into segment_member (company_id, segment_id, record_id) select v_cid, p_segment, u from unnest(coalesce(p_ids, '{}')) u on conflict do nothing;
  update segment set version = version + 1, updated_at = now() where id = p_segment;
end $$;
create or replace function segment_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s segment;
begin
  select * into s from segment where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  if not (is_admin() or has_perm(s.object, 'edit')) then raise exception 'FORBIDDEN'; end if;
  delete from segment where id = p_id;
end $$;
revoke all on function tag_save(uuid, text, text), tag_delete(uuid), tag_apply(uuid, text, uuid[], boolean), segment_check_rules(jsonb), segment_save(uuid, text, text, text, jsonb), segment_set_members(uuid, uuid[]), segment_delete(uuid) from public, anon;
grant execute on function tag_save(uuid, text, text), tag_delete(uuid), tag_apply(uuid, text, uuid[], boolean), segment_save(uuid, text, text, text, jsonb), segment_set_members(uuid, uuid[]), segment_delete(uuid) to authenticated;
