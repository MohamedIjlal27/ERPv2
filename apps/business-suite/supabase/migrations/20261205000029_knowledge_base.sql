-- Knowledge base: help articles in English and Arabic. Audience "staff" = signed-in people with kb read; "public" = also shown on the public help page (when the portal is on).
-- Drafts are seen only by people with kb edit. Permission object "kb": read, create, edit (edit covers publish and delete).
create table kb_article (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  title_en text not null check (length(btrim(title_en)) between 1 and 200), title_ar text not null default '' check (length(title_ar) <= 200), body_en text not null check (length(btrim(body_en)) between 1 and 20000), body_ar text not null default '' check (length(body_ar) <= 20000),
  category text not null default '' check (length(category) <= 60), audience text not null default 'staff' check (audience in ('staff', 'public')), status text not null default 'draft' check (status in ('draft', 'published')),
  created_by uuid references user_profile(id) on delete set null, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on kb_article (company_id, status, audience);
alter table kb_article enable row level security; revoke all on kb_article from anon, authenticated;
create trigger aud_kb_article after insert or update or delete on kb_article for each row execute function audit_row('kb_article');
create view kb_article_v as select a.* from kb_article a where a.company_id = current_company() and has_perm('kb', 'read') and (a.status = 'published' or has_perm('kb', 'edit'));
grant select on kb_article_v to authenticated;

create or replace function kb_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); a kb_article; v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('kb', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then select * into a from kb_article where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if p_version is not null and p_version <> a.version then perform err('STALE_VERSION'); end if; end if;
  -- publishing is an edit right: someone who can only create may save drafts
  if coalesce(p ->> 'status', 'draft') = 'published' and not has_perm('kb', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then insert into kb_article (company_id, title_en, title_ar, body_en, body_ar, category, audience, status, created_by) values (v_cid, coalesce(p ->> 'title_en', ''), coalesce(p ->> 'title_ar', ''), coalesce(p ->> 'body_en', ''), coalesce(p ->> 'body_ar', ''), coalesce(p ->> 'category', ''), coalesce(p ->> 'audience', 'staff'), coalesce(p ->> 'status', 'draft'), current_profile_id()) returning id into v_id;
    else update kb_article set title_en = coalesce(p ->> 'title_en', title_en), title_ar = coalesce(p ->> 'title_ar', title_ar), body_en = coalesce(p ->> 'body_en', body_en), body_ar = coalesce(p ->> 'body_ar', body_ar), category = coalesce(p ->> 'category', category), audience = coalesce(p ->> 'audience', audience), status = coalesce(p ->> 'status', status), version = version + 1, updated_at = now() where id = p_id; end if;
  exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function kb_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('kb', 'edit') then raise exception 'FORBIDDEN'; end if;
  delete from kb_article where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- the public help page: published public articles only, no sign-in
create or replace function portal_articles(p_slug text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title_en', title_en, 'title_ar', title_ar, 'body_en', body_en, 'body_ar', body_ar, 'category', category) order by category, title_en) from kb_article where company_id = v_c and status = 'published' and audience = 'public'), '[]'::jsonb);
end $$;

create or replace function bootstrap_kb(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Knowledge editor', '{"kb":{"read":true,"create":true,"edit":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Knowledge reader', '{"kb":{"read":true}}') on conflict do nothing;
  update permission_set set grants = grants || '{"kb":{"read":true}}'::jsonb where company_id = p_company and name = 'Support agent' and not (grants ? 'kb');
  update permission_set set grants = grants || '{"kb":{"read":true,"create":true,"edit":true}}'::jsonb where company_id = p_company and name = 'Support lead' and not (grants ? 'kb');
end $$;
create or replace function company_kb_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_kb(new.id); return new; end $$;
create trigger trg_company_kb after insert on company for each row execute function company_kb_bootstrap();
select bootstrap_kb(id) from company;
revoke all on function bootstrap_kb(uuid), company_kb_bootstrap() from public, anon, authenticated;
revoke all on function kb_save(uuid, jsonb, int), kb_delete(uuid) from public, anon; grant execute on function kb_save(uuid, jsonb, int), kb_delete(uuid) to authenticated;
revoke all on function portal_articles(text) from public; grant execute on function portal_articles(text) to anon, authenticated;
