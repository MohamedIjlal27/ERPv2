-- Module gate: a module that is off on every channel is closed for data too (administrators included); off on one channel only stays open.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'l', record_create('lead', '{"first_name":"Gate","last_name":"Test"}'::jsonb);
select t_eq((select count(*) from lead_v where last_name = 'Test')::int, 1, 'open: the lead is visible');
-- one channel off: still open
select admin_set_module('crm', false, true, true);
select t_eq((select count(*) from lead_v where last_name = 'Test')::int, 1, 'web off only: data stays reachable (mobile and desktop are on)');
-- every channel off: closed for everyone, administrators included
select admin_set_module('crm', false, false, false);
select t_eq((select count(*) from lead_v)::int, 0, 'closed: no lead is readable');
select t_raises($$select record_create('lead', '{"first_name":"No","last_name":"Way"}'::jsonb)$$, 'FORBIDDEN', 'closed: nothing can be created');
select t_eq(has_perm('lead', 'read'), false, 'closed: has_perm says no, even for the administrator');
select t_eq(has_perm('shop_order', 'read'), true, 'other modules are untouched');
-- the switch itself still works, and reopening brings the data back
select admin_set_module('crm', true, true, true);
select t_eq((select count(*) from lead_v where last_name = 'Test')::int, 1, 'reopened: the lead is back');
-- a personal switch closes the module for that person only
select admin_set_user_module((select id from user_profile where auth_user_id = :'rep1'::uuid), 'crm', false, false, false);
select t_eq((select count(*) from lead_v where last_name = 'Test')::int, 1, 'the administrator still sees it');
select set_config('request.jwt.claim.sub', :'rep1', false);
select t_eq((select count(*) from lead_v)::int, 0, 'the person with their own switch off sees nothing');
select set_config('request.jwt.claim.sub', :'admin', false);
select admin_set_user_module((select id from user_profile where auth_user_id = :'rep1'::uuid), 'crm', null, null, null);
select set_config('request.jwt.claim.sub', :'rep1', false);
select t_eq(has_perm('lead', 'read'), true, 'back to the default: allowed again');
-- HR self-service stops when HR is closed
select set_config('request.jwt.claim.sub', :'admin', false);
select admin_set_module('hr', false, false, false);
select t_eq((select count(*) from employee_v)::int, 0, 'hr closed: no employee records');
select t_eq(hr_me() is null, true, 'hr closed: self-service finds no employee');
select admin_set_module('hr', true, true, true);
select t_eq((select count(*) from employee_v)::int > 0, true, 'hr reopened: records are back');
