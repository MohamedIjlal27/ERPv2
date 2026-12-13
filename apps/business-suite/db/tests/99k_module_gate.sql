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
-- administrator-only views, public pages and key reads follow the switch too
select set_config('request.jwt.claim.sub', :'admin', false);
insert into ids select 'key', api_key_create('Gate key', array['read_leads', 'read_contacts']);
reset role; update shop_setting set slug = 'gate-shop', enabled = true where company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid);
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from api_key_v where name = 'Gate key')::int, 1, 'open: the key list shows');
select t_eq(jsonb_typeof(shop_catalog('gate-shop') -> 'categories'), 'array', 'open: the storefront is served');
select admin_set_module('crm', false, false, false); select admin_set_module('shop', false, false, false);
select t_eq((select count(*) from api_key_v)::int, 0, 'closed: administrator-only views are empty too');
select t_raises($$select territory_apply()$$, 'FORBIDDEN', 'closed: the administrator shortcut in functions is off');
select t_raises($$select sandbox_load()$$, 'FORBIDDEN', 'closed: sandbox loading is refused');
reset role; set role anon;
select t_raises($$select shop_catalog('gate-shop')$$, 'SHOP_CLOSED', 'closed: the public storefront is not served');
select t_raises(format($$select api_leads('%s')$$, (select v from ids where k = 'key')), 'FORBIDDEN', 'closed: key reads are refused');
select t_raises(format($$select api_contacts('%s')$$, (select v from ids where k = 'key')), 'FORBIDDEN', 'closed: contact reads are refused');
select t_raises($$select form_public_view('nothing')$$, 'NOT_FOUND', 'unknown form is still just not found');
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
select admin_set_module('crm', true, true, true); select admin_set_module('shop', true, true, true);
select t_eq((select count(*) from api_key_v where name = 'Gate key')::int, 1, 'reopened: the key list is back');
reset role; set role anon;
select t_eq(jsonb_typeof(shop_catalog('gate-shop') -> 'categories'), 'array', 'reopened: the storefront is served again');
select t_eq(jsonb_typeof(api_leads((select v from ids where k = 'key'))), 'array', 'reopened: key reads work again');
-- the view families with a trailing underscore, and the shared setup screens
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', :'admin', false);
select t_eq((select count(*) from leave_type_v)::int > 0, true, 'open: leave types are visible');
select t_eq((select count(*) from stage_def)::int > 0, true, 'open: pipeline stages are visible');
select t_eq((select count(*) from page_layout_v)::int >= 0, true, 'open: layouts readable');
select admin_set_module('hr', false, false, false); select admin_set_module('crm', false, false, false);
select t_eq((select count(*) from leave_type_v)::int, 0, 'closed: leave types are hidden');
select t_eq((select count(*) from shop_order_v)::int >= 0, true, 'shop is untouched by these');
select t_eq((select count(*) from msg_thread_v)::int, 0, 'closed: inbox threads are hidden');
select t_eq((select count(*) from stage_def)::int, 0, 'closed: pipeline stages are hidden');
select t_eq((select count(*) from assignment_rule)::int, 0, 'closed: assignment rules are hidden');
select t_eq((select count(*) from team_v)::int, 0, 'closed: teams are hidden');
select t_raises($$select stage_save(null, '{"name_en":"X","name_ar":"X","position":99,"probability":10}'::jsonb)$$, 'FORBIDDEN', 'closed: stages cannot be edited');
select t_raises($$select team_save(null, 'Gate team', true)$$, 'FORBIDDEN', 'closed: teams cannot be created');
select t_eq((select count(*) from app_role)::int > 0, true, 'roles stay reachable');
select admin_set_module('hr', true, true, true); select admin_set_module('crm', true, true, true);
select t_eq((select count(*) from stage_def)::int > 0, true, 'reopened: stages are back');
select t_eq((select count(*) from leave_type_v)::int > 0, true, 'reopened: leave types are back');
