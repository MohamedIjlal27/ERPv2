-- Foundation: company isolation, closed tables, roles, permission sets, visibility, field-level security, custom fields, audit, consent.
create or replace function t_eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin if actual is distinct from expected then raise exception 'FAIL %: got %, expected %', label, actual, expected; end if; raise notice 'ok  %', label; end $$;
create or replace function t_raises(sql text, expect text, label text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm like expect || '%' then raise notice 'ok  % (%)', label, sqlerrm; return; end if;
    raise exception 'FAIL %: raised % (expected %)', label, sqlerrm, expect;
  end;
  raise exception 'FAIL %: did not raise %', label, expect;
end $$;
-- the DETAIL (our validation codes) of a failing statement
create or replace function t_detail(sql text, expect text, label text) returns void language plpgsql as $$
declare d text;
begin
  begin execute sql; exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if d = expect then raise notice 'ok  % (%)', label, d; return; end if;
    raise exception 'FAIL %: detail % (expected %), message %', label, d, expect, sqlerrm;
  end;
  raise exception 'FAIL %: did not raise', label;
end $$;

\set admin '00000000-0000-0000-0000-000000000a01'
\set ceo '00000000-0000-0000-0000-000000000c01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set mgr2 '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'

insert into auth.users select unnest(array[:'admin', :'ceo', :'mgr', :'mgr2', :'rep1', :'rep2', :'ro', :'badmin']::uuid[]);
create temp table co as select bootstrap_company('Gulf Trading LLC (demo)') as a, bootstrap_company('Other Co') as b;
grant select on co to authenticated;
insert into app_role (company_id, name, parent_id) select a, 'Other manager', (select id from app_role where company_id = a and name = 'CEO') from co;
select bootstrap_user((select a from co), :'admin'::uuid, 'Noura', 'noura@demo.ae', 'CEO', true, '{}');
select bootstrap_user((select a from co), :'ceo'::uuid, 'Hamad', 'hamad@demo.ae', 'CEO', false, '{"Sales manager"}');
select bootstrap_user((select a from co), :'mgr'::uuid, 'Karim', 'karim@demo.ae', 'Sales manager', false, '{"Sales manager"}');
select bootstrap_user((select a from co), :'mgr2'::uuid, 'Layla', 'layla@demo.ae', 'Other manager', false, '{"Sales manager"}');
select bootstrap_user((select a from co), :'rep1'::uuid, 'Maya', 'maya@demo.ae', 'Sales rep', false, '{"Sales rep"}');
select bootstrap_user((select a from co), :'rep2'::uuid, 'Omar', 'omar@demo.ae', 'Sales rep', false, '{"Sales rep"}');
select bootstrap_user((select a from co), :'ro'::uuid, 'Sana', 'sana@demo.ae', 'Sales rep', false, '{"Read only"}');
select bootstrap_user((select b from co), :'badmin'::uuid, 'Bea', 'bea@other.ae', null, true, '{}');
create temp table u as select auth_user_id, id from user_profile;
grant select on u to authenticated;

-- ---------------------------------------------------------------- the API roles cannot touch business tables
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises($$select count(*) from lead$$, 'permission denied', 'base tables are closed to clients: no direct select');
select t_raises($$insert into lead (company_id, last_name) values ((select a from co), 'X')$$, 'permission denied', 'no direct insert either');
select t_raises($$update lead set last_name = 'x'$$, 'permission denied', 'no direct update');
select t_eq((select count(*) from lead_v), 0::bigint, 'views work (nothing there yet)');
reset role;

-- ---------------------------------------------------------------- role hierarchy
select t_eq((select count(*) from role_closure where company_id = (select a from co) and ancestor_id = (select id from app_role where name = 'CEO' and company_id = (select a from co))), 4::bigint, 'closure: the CEO has 4 roles in their subtree (self, 2 managers, reps)');
select t_eq((select count(*) from role_closure where descendant_id = (select id from app_role where name = 'Sales rep' and company_id = (select a from co))), 3::bigint, 'closure: a rep sits below rep, manager and CEO');
select t_raises($$update app_role set parent_id = (select id from app_role where name = 'Sales rep' and company_id = (select a from co)) where name = 'CEO' and company_id = (select a from co)$$, 'ROLE_CYCLE', 'a role cannot be placed below its own descendant');
select t_raises($$update app_role set parent_id = id where name = 'Sales rep' and company_id = (select a from co)$$, 'ROLE_CYCLE', 'a role cannot be its own parent');

-- ---------------------------------------------------------------- permissions, visibility
set role authenticated;
set request.jwt.claim.sub = :'rep1';
create temp table l_rep1 as select record_create('lead', '{"last_name":"Mansoori","first_name":"Sara","company_name":"Gulf Trading","email":"sara@gulf.ae","annual_revenue":500000000,"rating":"hot"}') as id;
set request.jwt.claim.sub = :'rep2';
create temp table l_rep2 as select record_create('lead', '{"last_name":"Khan","company_name":"Khan Co","email":"k@khan.ae"}') as id;
reset role;
create function as_count(u text) returns bigint language plpgsql as $$
declare n bigint; begin
  perform set_config('request.jwt.claim.sub', u, false);
  set local role authenticated;
  select count(*) into n from lead_v;
  reset role;
  return n;
end $$;
select t_eq(as_count(:'rep1'), 1::bigint, 'a rep sees only their own lead');
select t_eq(as_count(:'rep2'), 1::bigint, 'the other rep sees only theirs (peers are private)');
select t_eq(as_count(:'mgr'), 2::bigint, 'the manager sees both reps'' leads (subordinates)');
select t_eq(as_count(:'mgr2'), 0::bigint, 'another manager''s branch sees neither');
select t_eq(as_count(:'ceo'), 2::bigint, 'the CEO sees everything below');
select t_eq(as_count(:'admin'), 2::bigint, 'an admin sees everything');
select t_eq(as_count(:'ro'), 2::bigint, 'a read-only user with view_all sees everything');
select t_eq(as_count(:'badmin'), 0::bigint, 'another company sees nothing');

-- a rep cannot create what no set grants, nor delete without the permission; sets are additive
set role authenticated;
set request.jwt.claim.sub = :'ro';
select t_raises(format($$select record_create('lead', '{"last_name":"Nope"}')$$), 'FORBIDDEN', 'read-only cannot create');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select record_delete('lead', %L)$$, (select id from l_rep1)), 'FORBIDDEN', 'a rep has no delete permission');
reset role;
insert into permission_set (company_id, name, grants) select a, 'Can delete leads', '{"lead":{"delete":true}}' from co;
insert into permission_set_assignment (user_id, set_id, company_id) select (select id from u where auth_user_id = :'rep1'::uuid), (select id from permission_set where name = 'Can delete leads'), a from co;
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select record_delete('lead', %L)$$, (select id from l_rep2)), 'FORBIDDEN', 'delete needs visibility too: not a peer''s lead');
create temp table l_tmp as select record_create('lead', '{"last_name":"Temp"}') as id;
select record_delete('lead', (select id from l_tmp));
select t_eq((select count(*) from lead_v where last_name = 'Temp'), 0::bigint, 'sets are additive: with the extra set the rep can delete their own lead');
reset role;

-- ---------------------------------------------------------------- field-level security
set role authenticated;
set request.jwt.claim.sub = :'ro';
select t_eq((select annual_revenue from lead_v where id = (select id from l_rep1)), null::bigint, 'read-only cannot see annual revenue');
select t_eq((select rating from lead_v where id = (select id from l_rep1)), null::text, 'nor the rating');
select t_eq((select last_name from lead_v where id = (select id from l_rep1)), 'Mansoori', 'but sees ordinary fields');
set request.jwt.claim.sub = :'rep1';
select t_eq((select annual_revenue from lead_v where id = (select id from l_rep1)), 500000000::bigint, 'the owner rep sees it');
set request.jwt.claim.sub = :'mgr';
select t_eq((select annual_revenue from lead_v where id = (select id from l_rep1)), 500000000::bigint, 'the manager sees it');
reset role;
insert into permission_set (company_id, name, grants) select a, 'Rep (amounts read-only)', (select grants from permission_set where name = 'Sales rep' and company_id = a) from co;
insert into field_permission (set_id, company_id, object, field, can_read, can_edit) select (select id from permission_set where name = 'Rep (amounts read-only)'), a, 'opportunity', 'amount', true, false from co;
insert into auth.users values ('00000000-0000-0000-0000-000000000e03');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000e03', 'Rami', 'rami@demo.ae', 'Sales rep', false, '{"Rep (amounts read-only)"}');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000e03';
select t_detail($$select record_create('account', '{"name":"Probe","trn":"123456789012345"}')$$, 'trn', 'writing a hidden field is refused (account TRN is not granted to reps)');
create temp table a_rami as select record_create('account', '{"name":"Rami Account"}') as id;
select t_detail(format($$select record_create('opportunity', jsonb_build_object('account_id', %L, 'name', 'Deal', 'close_date', '2027-01-31', 'amount', 1000))$$, (select id from a_rami)), 'amount', 'read-only field cannot be set on create');
create temp table o_rami as select record_create('opportunity', jsonb_build_object('account_id', (select id from a_rami), 'name', 'Deal', 'close_date', '2027-01-31')) as id;
select t_detail(format($$select record_update('opportunity', %L, '{"amount": 5000}', 1)$$, (select id from o_rami)), 'amount', 'nor changed on update');
select record_update('opportunity', (select id from o_rami), '{"name":"Renamed deal"}', 1);
select t_eq((select name from opportunity_v where id = (select id from o_rami)), 'Renamed deal', 'but other fields on the same record can be edited');
reset role;

-- ---------------------------------------------------------------- unknown and protected columns, stale writes
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_detail(format($$select record_update('lead', %L, '{"company_id":"00000000-0000-0000-0000-000000000001"}', 1)$$, (select id from l_rep1)), 'protected:company_id', 'company_id cannot be moved');
select t_detail(format($$select record_update('lead', %L, '{"converted_at":"2020-01-01"}', 1)$$, (select id from l_rep1)), 'protected:converted_at', 'conversion fields are protected');
select t_detail(format($$select record_update('lead', %L, '{"bogus":1}', 1)$$, (select id from l_rep1)), 'unknown:bogus', 'unknown columns are refused, not ignored');
select t_raises(format($$select record_update('lead', %L, '{"last_name":"X"}', 99)$$, (select id from l_rep1)), 'STALE_VERSION', 'a stale version is refused');
select t_eq(record_update('lead', (select id from l_rep1), '{"title":"CFO"}', 1), 2, 'a good update bumps the version');
select t_raises(format($$select record_update('lead', %L, '{"title":"x"}', 1)$$, (select id from l_rep1)), 'STALE_VERSION', 'replaying the old version fails');
select t_raises(format($$select record_update('lead', %L, '{"last_name":"Hack"}', 1)$$, (select id from l_rep2)), 'FORBIDDEN', 'cannot edit a peer''s record');
select t_raises($$select record_update('lead', gen_random_uuid(), '{}', 1)$$, 'NOT_FOUND', 'unknown record');
select t_raises(format($$select record_update('lead', %L, '{"annual_revenue":"abc"}', 2)$$, (select id from l_rep1)), 'INVALID_INPUT', 'bad value types are refused cleanly');
reset role;

-- ---------------------------------------------------------------- another company can touch nothing
set role authenticated;
set request.jwt.claim.sub = :'badmin';
select t_raises(format($$select record_update('lead', %L, '{"title":"x"}', 2)$$, (select id from l_rep1)), 'NOT_FOUND', 'company B cannot update a company A lead');
select t_raises(format($$select lead_convert(%L, '{"create_opportunity":false}')$$, (select id from l_rep1)), 'NOT_FOUND', 'nor convert it');
select t_raises(format($$select record_delete('lead', %L)$$, (select id from l_rep1)), 'NOT_FOUND', 'nor delete it');
select t_eq((select count(*) from user_profile), 1::bigint, 'company B sees only its own users');
select t_eq((select count(*) from app_role where company_id = (select a from co)), 0::bigint, 'and none of company A''s roles');
select t_eq((select count(*) from permission_set where company_id = (select a from co)), 0::bigint, 'nor A''s permission sets');
select t_eq((select count(*) from audit_log where company_id = (select a from co)), 0::bigint, 'nor A''s audit log');
reset role;

-- ---------------------------------------------------------------- custom fields
insert into custom_field_def (company_id, object, key, label_en, label_ar, type, required, options, sensitive) select a, 'account', 'tier', 'Tier', 'الفئة', 'picklist', true, '["gold","silver"]', false from co;
insert into custom_field_def (company_id, object, key, label_en, label_ar, type, sensitive) select a, 'account', 'seats', 'Seats', 'المقاعد', 'number', false from co;
insert into custom_field_def (company_id, object, key, label_en, label_ar, type, sensitive) select a, 'account', 'budget', 'Budget', 'الميزانية', 'currency', true from co;
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_detail($$select record_create('account', '{"name":"Acme","custom":{}}')$$, 'tier:REQUIRED', 'a required custom field is enforced');
select t_detail($$select record_create('account', '{"name":"Acme","custom":{"tier":"bronze"}}')$$, 'tier:NOT_IN_OPTIONS', 'picklist values are checked');
select t_detail($$select record_create('account', '{"name":"Acme","custom":{"tier":"gold","ghost":1}}')$$, 'ghost:UNKNOWN_FIELD', 'unknown custom keys are refused');
select t_detail($$select record_create('account', '{"name":"Acme","custom":{"tier":"gold","seats":"five"}}')$$, 'seats:TYPE', 'types are checked');
create temp table a1 as select record_create('account', '{"name":"Acme Trading","custom":{"tier":"gold","seats":5}}') as id;
select t_eq((select custom ->> 'tier' from account_v where id = (select id from a1)), 'gold', 'a valid custom value is stored');
reset role;
-- sensitive custom field: hidden unless a set grants it
insert into field_permission (set_id, company_id, object, field, can_read, can_edit) select (select id from permission_set where name = 'Sales manager' and company_id = a), a, 'account', 'custom.budget', true, true from co;
set role authenticated;
set request.jwt.claim.sub = :'mgr';
select record_update('account', (select id from a1), '{"custom":{"budget":9000000}}', 1);
select t_eq((select custom ->> 'budget' from account_v where id = (select id from a1)), '9000000', 'the manager can set and read the sensitive custom field');
set request.jwt.claim.sub = :'ro';
select t_eq((select custom ? 'budget' from account_v where id = (select id from a1)), false, 'read-only never sees it');
select t_eq((select custom ->> 'tier' from account_v where id = (select id from a1)), 'gold', 'but sees the ordinary custom fields');
set request.jwt.claim.sub = :'rep1';
select t_detail(format($$select record_update('account', %L, '{"custom":{"budget":1}}', 2)$$, (select id from a1)), 'custom.budget', 'a rep cannot write it');
reset role;
select t_raises($$update custom_field_def set type = 'date' where key = 'seats'$$, 'FIELD_IN_USE', 'changing a field''s type once records hold values is refused');
update custom_field_def set type = 'text' where key = 'seats';
select t_eq((select type from custom_field_def where key = 'seats'), 'text', 'a safe widening (number to text) is allowed');
select t_raises($$delete from custom_field_def where key = 'tier'$$, 'FIELD_IN_USE', 'a field in use cannot be deleted');
select t_raises($$insert into custom_field_def (company_id, object, key, label_en, label_ar, type) select a, 'lead', 'owner_id', 'x', 'x', 'text' from co$$, 'new row for relation "custom_field_def" violates check constraint', 'reserved keys are refused');
select t_raises($$insert into custom_field_def (company_id, object, key, label_en, label_ar, type) select a, 'lead', 'pick', 'x', 'x', 'picklist' from co$$, 'INVALID_INPUT', 'a picklist needs options');

-- ---------------------------------------------------------------- audit log
select t_eq((select count(*) from audit_log where object = 'lead' and record_id = (select id from l_rep1) and action = 'create'), 1::bigint, 'creating a lead is logged');
select t_eq((select after ->> 'title' from audit_log where object = 'lead' and record_id = (select id from l_rep1) and action = 'update' order by id desc limit 1), 'CFO', 'an update logs the changed field only');
select t_eq((select before ? 'last_name' from audit_log where object = 'lead' and record_id = (select id from l_rep1) and action = 'update' order by id desc limit 1), false, 'and not the untouched ones');
select t_eq((select actor_id from audit_log where object = 'lead' and record_id = (select id from l_rep1) and action = 'update' order by id desc limit 1), (select id from u where auth_user_id = :'rep1'::uuid), 'the actor is recorded');
select t_eq((select count(*) from audit_log where object = 'permission_set_assignment') > 0, true, 'permission changes are logged');
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from audit_log), 0::bigint, 'non-admins cannot read the log');
select log_read('lead', (select id from l_rep1), array['annual_revenue']);
set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from audit_log where action = 'read' and note = 'annual_revenue'), 1::bigint, 'a logged read shows up for the admin');
select t_raises($$insert into audit_log (company_id, action, object) select a, 'create', 'x' from co$$, 'permission denied', 'nobody can write to the log directly');
select t_raises($$update audit_log set note = 'x'$$, 'permission denied', 'nor edit it');
select t_raises($$delete from audit_log$$, 'permission denied', 'nor delete from it');
reset role;

-- ---------------------------------------------------------------- consent
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select consent_set('lead', %L, 'marketing', true, '')$$, (select id from l_rep1)), 'PROOF_REQUIRED', 'consent needs proof of how it was given');
select consent_set('lead', (select id from l_rep1), 'marketing', true, 'Ticked the box on the website form, 2026-12-01');
select t_eq(has_marketing_consent('lead', (select id from l_rep1)), true, 'consent recorded');
select consent_set('lead', (select id from l_rep1), 'marketing', false, '');
select t_eq(has_marketing_consent('lead', (select id from l_rep1)), false, 'withdrawing works');
select t_eq((select count(*) from consent where subject_id = (select id from l_rep1)), 2::bigint, 'and history is kept');
select t_raises(format($$select consent_set('lead', %L, 'marketing', true, 'x')$$, (select id from l_rep2)), 'NOT_FOUND', 'cannot record consent on a record you cannot see');
reset role;
