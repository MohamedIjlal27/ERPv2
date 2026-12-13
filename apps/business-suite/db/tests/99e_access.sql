-- Access: the administrator switches modules per company (web and mobile) and per person; a delegated access manager can do the per-person parts but never touch administrators, other managers or themselves.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_eq((access_info() -> 'modules' -> 'books' ->> 'web')::boolean, true, 'everything is on by default');
select t_eq((access_info() ->> 'can_manage')::boolean, false, 'not a manager');
select t_raises($$select admin_set_module('books', false, false)$$, 'FORBIDDEN', 'only an administrator switches company modules');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select admin_set_manager(current_profile_id(), true)$$, 'FORBIDDEN', 'nobody makes themselves a manager');
select t_raises(format($$select admin_set_user_module('%s', 'hr', false, false)$$, current_profile_id()), 'FORBIDDEN', 'a non-manager cannot set module access');
set request.jwt.claim.sub = :'admin';
select admin_set_module('books', false, true);
insert into ids select 'o', id::text from user_profile where auth_user_id = :'rep2';
insert into ids select 'm', id::text from user_profile where auth_user_id = :'rep1';
insert into ids select 'a', id::text from user_profile where auth_user_id = :'admin';
select admin_set_user_module((select v::uuid from ids where k = 'o'), 'hr', true, false);
set request.jwt.claim.sub = :'rep2';
select t_eq((access_info() -> 'modules' -> 'books' ->> 'web')::boolean, false, 'company switch off: web off');
select t_eq((access_info() -> 'modules' -> 'books' ->> 'mobile')::boolean, true, 'company switch on: mobile on');
select t_eq((access_info() -> 'modules' -> 'hr' ->> 'mobile')::boolean, false, 'personal switch: mobile off for hr');
select t_eq((access_info() -> 'modules' -> 'hr' ->> 'web')::boolean, true, 'personal switch: web stays on');
set request.jwt.claim.sub = :'admin';
select admin_set_user_module((select v::uuid from ids where k = 'o'), 'hr', null, null);
select t_eq((access_info() -> 'modules' -> 'books' ->> 'desktop')::boolean, true, 'desktop is on by default');
select admin_set_manager((select v::uuid from ids where k = 'm'), true);
set request.jwt.claim.sub = :'rep1';
select t_eq((access_info() ->> 'can_manage')::boolean, true, 'delegated manager');
select admin_set_user_module((select v::uuid from ids where k = 'o'), 'shop', false, false);
select t_raises(format($$select admin_set_user_module('%s', 'shop', false, false)$$, (select v from ids where k = 'a')), 'FORBIDDEN', 'a manager cannot touch an administrator');
select t_raises(format($$select admin_set_user_module('%s', 'shop', false, false)$$, (select v from ids where k = 'm')), 'FORBIDDEN', 'a manager cannot touch themselves');
select t_raises(format($$select admin_assign_sets('%s', '{}')$$, (select v from ids where k = 'm')), 'FORBIDDEN', 'a manager cannot change their own sets');
select t_raises(format($$select admin_set_manager('%s', true)$$, (select v from ids where k = 'o')), 'FORBIDDEN', 'a manager cannot make another manager');
select t_raises($$select admin_set_module('hr', false, false)$$, 'FORBIDDEN', 'a manager cannot switch company modules');
select admin_assign_sets((select v::uuid from ids where k = 'o'), (select coalesce(array_agg(set_id), '{}') from permission_set_assignment where user_id = (select v::uuid from ids where k = 'o')));
select t_raises(format($$select admin_set_grants('%s', '{}', '{}')$$, (select id from permission_set where name = 'Sales rep')), 'FORBIDDEN', 'a manager cannot edit a set they hold');
select admin_set_grants((select id from permission_set where name = 'Accounts viewer'), (select grants from permission_set where name = 'Accounts viewer'), '{}');
set request.jwt.claim.sub = :'rep2';
select t_eq((access_info() -> 'modules' -> 'shop' ->> 'web')::boolean, false, 'the manager switched shop off for this person');
