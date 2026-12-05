-- API surface: session context, atomic admin changes, import, AI storage, HR documents, key store.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select id as a from company where name like 'Gulf%'; grant select on co to authenticated, service_role;
create temp table u as select auth_user_id, id from user_profile; grant select on u to authenticated;
create temp table emp as select id from employee where company_id = (select a from co) limit 1; grant select on emp to authenticated;

set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq(session_info() #>> '{user,name}', 'Maya', 'session_info returns the signed-in person');
select t_eq(session_info() ->> 'role_name', 'Sales rep', 'with their role name');
select t_eq(jsonb_array_length(session_info() -> 'set_grants'), (select count(*)::int from permission_set_assignment a join u on u.id = a.user_id where u.auth_user_id = :'rep1'::uuid), 'and the grants of each of their permission sets');
select t_eq(session_info() -> 'company' ->> 'name', 'Gulf Trading LLC (demo)', 'and the company');
select t_eq(session_info() ->> 'employee_id' is not null, true, 'and the employee record when they have one');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ee';
select t_eq(session_info() is null, true, 'someone without a profile gets nothing');
reset role;
-- deactivated users get nothing
update user_profile set active = false where auth_user_id = :'rep2'::uuid;
set role authenticated; set request.jwt.claim.sub = :'rep2'; select t_eq(session_info() is null, true, 'a deactivated person gets nothing'); reset role;
update user_profile set active = true where auth_user_id = :'rep2'::uuid;

-- atomic admin changes
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select admin_set_grants('%s', '{}', '{}')$$, (select id from permission_set where name = 'Read only' and company_id = (select a from co))), 'FORBIDDEN', 'only an administrator changes grants');
select t_raises(format($$select admin_assign_sets('%s', '{}')$$, (select id from u where auth_user_id = :'rep2'::uuid)), 'FORBIDDEN', 'or assigns sets');
select t_raises(format($$select admin_set_user('%s', null, true, false, false)$$, (select id from u where auth_user_id = :'rep2'::uuid)), 'FORBIDDEN', 'or changes a role');
set request.jwt.claim.sub = :'admin';
create temp table ro as select id from permission_set where name = 'Read only' and company_id = (select a from co); grant select on ro to authenticated;
select admin_set_grants((select id from ro), '{"lead":{"read":true,"view_all":true}}', '{"lead.rating":{"read":true,"edit":false}}');
select t_eq((select can_read from field_permission where set_id = (select id from ro) and field = 'rating'), true, 'field permissions are replaced with the new set');
select t_eq((select count(*) from field_permission where set_id = (select id from ro)), 1::bigint, 'and the old ones are gone');
select t_raises(format($$select admin_set_grants('%s', '{}', '{"lead.first_name":{"read":true}}')$$, (select id from ro)), 'INVALID_INPUT', 'only protected fields can carry field permissions');
select admin_assign_sets((select id from u where auth_user_id = :'rep2'::uuid), array[(select id from ro)]);
select t_eq((select count(*) from permission_set_assignment where user_id = (select id from u where auth_user_id = :'rep2'::uuid)), 1::bigint, 'sets are replaced for a person');
select admin_assign_sets((select id from u where auth_user_id = :'rep2'::uuid), array[(select id from permission_set where name = 'Sales rep' and company_id = (select a from co)), (select id from permission_set where name = 'Shop staff' and company_id = (select a from co))]);
select t_raises(format($$select admin_set_user('%s', null, false, false, true)$$, (select id from u where auth_user_id = :'admin'::uuid)), 'INVALID_INPUT', 'an administrator cannot deactivate themselves');
set request.jwt.claim.sub = :'badmin';
select t_raises(format($$select admin_assign_sets('%s', '{}')$$, (select id from u where auth_user_id = :'rep2'::uuid)), 'NOT_FOUND', 'another company''s administrator cannot touch our people');
reset role;

-- import
set role authenticated; set request.jwt.claim.sub = :'rep1';
create temp table imp as select import_rows('lead', '[{"last_name":"Imp1","email":"imp1@x.ae"},{"last_name":"Imp2","email":"imp2@x.ae"},{"first_name":"","last_name":"","email":"bad","status":"nonsense"}]') as j; grant select on imp to authenticated;
select t_eq((select j ->> 'created' from imp), '2', 'valid rows are created');
select t_eq((select j ->> 'skipped' from imp), '1', 'a bad row is skipped, not fatal');
select t_eq((select count(*) from lead_v where last_name in ('Imp1', 'Imp2')), 2::bigint, 'and they belong to the importer');
select t_raises($$select import_rows('opportunity', '[]')$$, 'INVALID_INPUT', 'only leads, contacts and accounts import');
reset role;
select t_eq((select count(*) from audit_log where action = 'import' and object = 'lead'), 1::bigint, 'the import is in the audit log');

-- export log
set role authenticated; set request.jwt.claim.sub = :'rep1'; select export_log('lead', 3); reset role;
select t_eq((select count(*) from audit_log where action = 'export' and object = 'lead' and note = '3 rows'), 1::bigint, 'exports are logged');

-- AI storage is off until the company switches it on
set role authenticated; set request.jwt.claim.sub = :'rep1';
create temp table imp_lead as select id from lead_v where last_name = 'Imp1'; grant select on imp_lead to authenticated;
select t_raises(format($$select lead_score_save('%s', 70, '[]', 0.8, 'fake')$$, (select id from imp_lead)), 'AI_DISABLED', 'AI results are refused while AI is off');
reset role; update company set settings = settings || '{"ai_enabled": true}' where id = (select a from co);
set role authenticated; set request.jwt.claim.sub = :'rep1';
select lead_score_save((select id from imp_lead), 72, '[{"code":"phone"}]', 0.8, 'fake');
select t_eq((select score from lead_v where id = (select id from imp_lead)), 72, 'a score is stored on the lead');
select t_raises(format($$select lead_score_save('%s', 5, '[]', 0.1, 'fake')$$, (select id from lead_v where owner_id <> (select id from u where auth_user_id = :'rep1'::uuid) limit 1)), 'NOT_FOUND', 'a lead they cannot see is refused') where exists (select 1 from lead_v where owner_id <> (select id from u where auth_user_id = :'rep1'::uuid));
reset role; update company set settings = settings || '{"ai_enabled": false}' where id = (select a from co);

-- HR documents and pay sheets
create temp table psl as select id from pay_sheet where company_id = (select a from co); grant select on psl to authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select hr_document_add('%s', '{"type":"other","name":"x.pdf"}')$$, (select id from emp)), 'FORBIDDEN', 'staff cannot add documents');
select t_raises($$select pay_sheet_list()$$, 'FORBIDDEN', 'nor list pay sheets');
set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from pay_sheet_list()), (select count(*) from psl), 'an administrator lists pay sheets');
select t_raises(format($$select hr_document_add('%s', '{"type":"bogus","name":"x.pdf"}')$$, (select id from emp)), 'INVALID_INPUT', 'a bad document type is refused');
select hr_document_add((select id from emp), '{"type":"contract","name":"c.pdf","expires_on":"2027-01-01"}');
reset role;

-- the key store is for the server role only
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select company_key_get((select a from co))$$, 'permission denied', 'a signed-in administrator cannot read the wrapped data key');
select t_raises($$select count(*) from company_key$$, 'permission denied', 'nor the key table');
reset role; set role anon; select t_raises($$select company_key_get('00000000-0000-0000-0000-000000000001')$$, 'permission denied', 'nor the public'); reset role;
set role service_role; select company_key_store((select a from co), 'wrapped-demo'); select t_eq(company_key_get((select a from co)), 'wrapped-demo', 'the server role stores and reads it'); select company_key_store((select a from co), 'other'); select t_eq(company_key_get((select a from co)), 'wrapped-demo', 'and cannot overwrite it by accident'); reset role;
