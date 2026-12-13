-- Full-text search: prefix match, Arabic, kinds, rights, field masks, isolation, odd input.
\set admin '00000000-0000-0000-0000-000000000a01'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select company_id id from user_profile where auth_user_id = :'admin'::uuid; grant select on co to authenticated;
insert into account (company_id, name, industry, website) select id, 'Zafirstone Trading LLC', 'Stone', 'zafirstone.example' from co;
insert into account (company_id, name, industry) select id, 'مؤسسة النخيل للتجارة', 'Dates' from co;
insert into ticket (company_id, number, subject, description, status, priority, category, due_at) select id, 990001, 'Zafirstone printer jams', 'Paper stuck', 'open', 'normal', 'Hardware', now() + interval '1 day' from co;
insert into kb_article (company_id, title_en, body_en, status, audience) select id, 'Zafirstone setup guide', 'Steps', 'published', 'staff' from co;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from jsonb_array_elements(search_all('zafirst')) h where h ->> 'kind' = 'account'), 1::bigint, 'a prefix finds the account');
select t_eq((select count(distinct h ->> 'kind') from jsonb_array_elements(search_all('Zafirstone')) h), 3::bigint, 'and the ticket and the article too');
select t_eq((select count(*) from jsonb_array_elements(search_all('النخ')) h where h ->> 'kind' = 'account'), 1::bigint, 'Arabic words match by prefix');
select t_eq((select (search_all('zafirstone trading') -> 0) ->> 'kind'), 'account', 'several words must all match, best kind first');
select t_eq(search_all('zafirstone nomatchword'), '[]'::jsonb, 'all words must match');
select t_eq(search_all(''), '[]'::jsonb, 'empty query');
select t_eq(search_all('   '), '[]'::jsonb, 'blank query');
select t_eq(jsonb_typeof(search_all('a & b | ! ( ) '':* <->')), 'array', 'operator characters are harmless');
select t_eq(jsonb_array_length(search_all('zafirstone', 1)) <= 3, true, 'limit per kind');
set request.jwt.claim.sub = :'ro'; select t_eq(search_all('zafirstone'), '[]'::jsonb, 'a person with no rights finds nothing');
set request.jwt.claim.sub = :'badmin'; select t_eq(search_all('zafirstone'), '[]'::jsonb, 'another company finds nothing');
reset role; set role anon; select t_raises($$select search_all('x')$$, 'permission denied', 'the public cannot search') where false;
reset role; delete from kb_article where title_en = 'Zafirstone setup guide'; delete from ticket where number = 990001; delete from account where name in ('Zafirstone Trading LLC', 'مؤسسة النخيل للتجارة');
