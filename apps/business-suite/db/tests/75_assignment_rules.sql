-- Lead assignment rules: only an administrator edits them, owners must be active people of the company, order matters, round robin.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table pu as select auth_user_id a, id from user_profile; grant select on pu to authenticated;
delete from assignment_rule;
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select assignment_rule_save(null, '{"field":"source","equals":"web","owner_ids":["%s"]}')$$, (select id from pu where a = :'rep1'::uuid)), 'FORBIDDEN', 'only an administrator edits the rules');
set request.jwt.claim.sub = :'admin';
insert into ids select 'web', assignment_rule_save(null, format('{"field":"source","equals":"web","owner_ids":["%s","%s"]}', (select id from pu where a = :'rep1'::uuid), (select id from pu where a = :'rep2'::uuid))::jsonb);
insert into ids select 'any', assignment_rule_save(null, format('{"field":"*","owner_ids":["%s"]}', (select id from pu where a = :'mgr'::uuid))::jsonb);
select t_eq((select string_agg(field, ',' order by position) from assignment_rule where company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid)), 'source,*', 'new rules go to the end');
select t_raises($$select assignment_rule_save(null, '{"field":"source","equals":"","owner_ids":["00000000-0000-0000-0000-0000000000aa"]}')$$, 'INVALID_INPUT', 'an owner must be a person of the company');
select t_raises(format($$select assignment_rule_save(null, '{"field":"source","equals":"","owner_ids":["%s"]}')$$, (select id from pu where a = :'rep1'::uuid)), 'INVALID_INPUT', 'a field rule needs a value to match');
select t_raises($$select assignment_rule_save(null, '{"field":"colour","equals":"x","owner_ids":[]}')$$, 'INVALID_INPUT', 'a rule needs at least one owner');
select t_raises(format($$select assignment_rule_save(null, '{"field":"colour","equals":"red","owner_ids":["%s"]}')$$, (select id from pu where a = :'rep1'::uuid)), 'INVALID_INPUT', 'and a known field');
select assignment_rule_move((select v from ids where k = 'any'), -1);
select t_eq((select string_agg(field, ',' order by position) from assignment_rule), '*,source', 'a rule moves up');
select assignment_rule_move((select v from ids where k = 'any'), 1);
select t_eq((select string_agg(field, ',' order by position) from assignment_rule), 'source,*', 'and back down');
select assignment_rule_save((select v from ids where k = 'web'), '{"active":false}');
select t_eq((select active from assignment_rule where id = (select v from ids where k = 'web')), false, 'a rule can be switched off');
select assignment_rule_save((select v from ids where k = 'web'), '{"active":true}');
reset role;
select t_eq(assign_owner((select company_id from user_profile where auth_user_id = :'admin'::uuid), 'web', '', '', '', null), (select id from pu where a = :'rep1'::uuid), 'the first lead from the web goes to the first owner');
select t_eq(assign_owner((select company_id from user_profile where auth_user_id = :'admin'::uuid), 'web', '', '', '', null), (select id from pu where a = :'rep2'::uuid), 'the next to the second (round robin)');
select t_eq(assign_owner((select company_id from user_profile where auth_user_id = :'admin'::uuid), 'referral', '', '', '', null), (select id from pu where a = :'mgr'::uuid), 'anything else falls to the catch-all rule');
set role authenticated; set request.jwt.claim.sub = :'badmin';
select t_raises(format($$select assignment_rule_delete('%s')$$, (select v from ids where k = 'web')), 'NOT_FOUND', 'another company cannot touch our rules');
set request.jwt.claim.sub = :'admin';
select assignment_rule_delete((select v from ids where k = 'web')); select assignment_rule_delete((select v from ids where k = 'any'));
select t_eq((select count(*) from assignment_rule), 0::bigint, 'rules can be deleted');
reset role;
