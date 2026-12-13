-- Teams: members share CRM records; leaving the team ends it; not for other objects; admin only; isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table me as select id, auth_user_id from user_profile where auth_user_id in (:'rep1'::uuid, :'rep2'::uuid); grant select on me to authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'lead', record_create('lead', '{"last_name":"TeamShared"}'::jsonb);
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from lead_v where last_name = 'TeamShared'), 0::bigint, 'a peer cannot see it before the team exists');
select t_raises($$select team_save(null, 'Sales A')$$, 'FORBIDDEN', 'only an administrator makes teams');
set request.jwt.claim.sub = :'admin';
insert into ids select 't', team_save(null, 'Sales A', true);
select t_raises($$select team_save(null, ' sales a ')$$, 'DUPLICATE_NAME', 'names are unique ignoring case');
select t_raises($$select team_save(null, '')$$, 'INVALID_INPUT', 'a name is required');
select t_raises(format($$select team_set_members('%s', array['%s'::uuid])$$, (select v from ids where k = 't'), gen_random_uuid()), 'INVALID_INPUT', 'only people of this company');
select team_set_members((select v from ids where k = 't'), (select array_agg(id) from me));
select t_eq((select jsonb_array_length(member_ids) from team_v where id = (select v from ids where k = 't')), 2, 'two members');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from lead_v where last_name = 'TeamShared'), 1::bigint, 'a team mate sees the record');
select record_update('lead', (select v from ids where k = 'lead'), '{"city":"Dubai"}'::jsonb, 1); select t_eq((select city from lead_v where id = (select v from ids where k = 'lead')), 'Dubai', 'and can edit it with the edit right');
select t_eq((select count(*) from team_v), 0::bigint, 'only an administrator lists teams');
set request.jwt.claim.sub = :'admin'; select team_save((select v from ids where k = 't'), 'Sales A', false);
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from lead_v where last_name = 'TeamShared'), 0::bigint, 'a team that does not share gives nothing');
set request.jwt.claim.sub = :'admin'; select team_save((select v from ids where k = 't'), 'Sales A', true); select team_set_members((select v from ids where k = 't'), (select array_agg(id) from me where auth_user_id = :'rep1'::uuid));
set request.jwt.claim.sub = :'rep2'; select t_eq((select count(*) from lead_v where last_name = 'TeamShared'), 0::bigint, 'leaving the team ends the access');
set request.jwt.claim.sub = :'badmin'; select t_raises(format($$select team_delete('%s')$$, (select v from ids where k = 't')), 'NOT_FOUND', 'another company cannot touch it');
set request.jwt.claim.sub = :'admin'; select team_delete((select v from ids where k = 't')); select t_eq((select count(*) from team_v where id = (select v from ids where k = 't')), 0::bigint, 'deleted');
reset role; delete from lead where last_name = 'TeamShared';
