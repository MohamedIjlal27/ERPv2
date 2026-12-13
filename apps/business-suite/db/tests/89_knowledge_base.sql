-- Knowledge base: drafts, publish rights, audience, public portal list, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table prev as select portal_enabled e, portal_slug s from desk_setting where company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid); grant select on prev to authenticated;
select t_eq((select count(*) from permission_set where name in ('Knowledge editor', 'Knowledge reader')), 2::bigint * (select count(*) from company), 'every company has the knowledge sets');
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id where p.auth_user_id = :'rep2'::uuid and s.name = 'Knowledge reader' on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'pub', kb_save(null, '{"title_en":"Reset your password","title_ar":"إعادة تعيين كلمة المرور","body_en":"Use the link on the sign-in page.","category":"Account","audience":"public","status":"published"}'::jsonb);
insert into ids select 'staff', kb_save(null, '{"title_en":"Refund policy (internal)","body_en":"Refund within 14 days.","audience":"staff","status":"published"}'::jsonb);
insert into ids select 'draft', kb_save(null, '{"title_en":"Work in progress","body_en":"Not ready.","audience":"public"}'::jsonb);
select t_raises($$select kb_save(null, '{"title_en":"","body_en":"x"}')$$, 'INVALID_INPUT', 'a title is required');
select t_raises($$select kb_save(null, '{"title_en":"x","body_en":"x","audience":"everyone"}')$$, 'INVALID_INPUT', 'audience is staff or public');
select t_eq((select count(*) from kb_article_v where id in (select v from ids)), 3::bigint, 'an editor sees the draft too');
select kb_save((select v from ids where k = 'pub'), '{"body_en":"Use the Forgot password link."}', 1); select t_eq((select version from kb_article_v where id = (select v from ids where k = 'pub')), 2, 'edits bump the version');
select t_raises(format($$select kb_save('%s', '{"body_en":"x"}', 1)$$, (select v from ids where k = 'pub')), 'STALE_VERSION', 'an old version is refused');
select desk_portal_save(true, 'kb-gulf');
reset role; set role anon; select t_eq((select jsonb_array_length(portal_articles('kb-gulf'))), 1, 'the public sees only the published public article');
select t_eq((portal_articles('kb-gulf') -> 0 ->> 'title_en'), 'Reset your password', 'and it is the right one');
select t_raises($$select portal_articles('no-such-help')$$, 'PORTAL_CLOSED', 'an unknown handle is closed');
set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from kb_article_v where id in (select v from ids)), 2::bigint, 'a reader sees published articles of both audiences but not the draft');
select t_raises($$select kb_save(null, '{"title_en":"x","body_en":"x"}')$$, 'FORBIDDEN', 'a reader cannot create');
select t_raises(format($$select kb_delete('%s')$$, (select v from ids where k = 'pub')), 'FORBIDDEN', 'nor delete');
set request.jwt.claim.sub = :'ro'; select t_eq((select count(*) from kb_article_v), 0::bigint, 'no right: nothing visible');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from kb_article_v), 0::bigint, 'another company sees nothing'); select t_raises(format($$select kb_delete('%s')$$, (select v from ids where k = 'pub')), 'NOT_FOUND', 'and cannot delete ours');
set request.jwt.claim.sub = :'admin'; select kb_delete((select v from ids where k = 'draft')); select kb_delete((select v from ids where k = 'staff')); select kb_delete((select v from ids where k = 'pub'));
select t_eq((select count(*) from kb_article_v where id in (select v from ids)), 0::bigint, 'deleted');
reset role; update desk_setting set portal_enabled = coalesce((select e from prev), false), portal_slug = (select s from prev) where company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid);
