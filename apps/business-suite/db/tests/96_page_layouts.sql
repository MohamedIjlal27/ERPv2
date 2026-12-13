-- Page layouts: save, replace, per role, validation, delete, admin only, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table co as select company_id id, role_id from user_profile where auth_user_id = :'rep1'::uuid; grant select on co to authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'd', page_layout_save('lead', null, '[{"key":"last_name","required":true},{"key":"email","heading_en":"Contact","heading_ar":"التواصل"},{"key":"city","hidden":true}]'::jsonb);
select t_eq((select jsonb_array_length(fields) from page_layout_v where id = (select v from ids where k = 'd')), 3, 'the default layout is stored');
select t_eq(page_layout_save('lead', null, '[{"key":"last_name"}]'::jsonb), (select v from ids where k = 'd'), 'saving again replaces it');
select t_eq((select version from page_layout_v where id = (select v from ids where k = 'd')), 2, 'and bumps the version');
insert into ids select 'r', page_layout_save('lead', (select role_id from co), '[{"key":"email"}]'::jsonb);
select t_eq((select count(*) from page_layout_v where object = 'lead'), 2::bigint, 'a role layout sits beside the default');
select t_raises($$select page_layout_save('lead', null, '[]')$$, 'INVALID_INPUT', 'at least one field');
select t_raises($$select page_layout_save('lead', null, '[{"key":"Bad Key"}]')$$, 'INVALID_INPUT', 'field keys are simple names');
select t_raises($$select page_layout_save('lead', null, '[{"key":"a"},{"key":"a"}]')$$, 'INVALID_INPUT', 'a field twice');
select t_raises($$select page_layout_save('lead', null, '[{"key":"a","hidden":"yes"}]')$$, 'INVALID_INPUT', 'flags are true or false');
select t_raises($$select page_layout_save('invoice', null, '[{"key":"a"}]')$$, 'INVALID_INPUT', 'only CRM objects');
select t_raises(format($$select page_layout_save('lead', '%s', '[{"key":"a"}]')$$, gen_random_uuid()), 'INVALID_INPUT', 'the role must be ours');
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from page_layout_v where object = 'lead'), 2::bigint, 'everyone in the company can read layouts');
select t_raises($$select page_layout_save('lead', null, '[{"key":"a"}]')$$, 'FORBIDDEN', 'only an administrator saves');
select t_raises($$select page_layout_delete('lead', null)$$, 'FORBIDDEN', 'or deletes');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from page_layout_v), 0::bigint, 'another company sees none');
select t_raises($$select page_layout_delete('lead', null)$$, 'NOT_FOUND', 'and cannot delete ours');
set request.jwt.claim.sub = :'admin'; select page_layout_delete('lead', (select role_id from co)); select page_layout_delete('lead', null); select t_eq((select count(*) from page_layout_v), 0::bigint, 'deleted');
