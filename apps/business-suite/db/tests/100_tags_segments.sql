-- Tags and segments: save, apply with rights, static lists, dynamic rule validation, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'lead', record_create('lead', '{"last_name":"TagMe"}'::jsonb);
insert into ids select 'tag', tag_save(null, 'VIP', '#aa3300');
select t_raises($$select tag_save(null, ' vip ', '#aa3300')$$, 'DUPLICATE_NAME', 'tag names are unique ignoring case');
select t_raises($$select tag_save(null, 'Bad', 'red')$$, 'INVALID_INPUT', 'a colour is a hex code');
select t_raises($$select tag_save(null, '', '#aa3300')$$, 'INVALID_INPUT', 'a name is required');
select t_eq(tag_apply((select v from ids where k = 'tag'), 'lead', array[(select v from ids where k = 'lead')], true), 1, 'a tag is put on my record');
select t_eq((select count(*) from record_tag_v), 1::bigint, 'and I can see it');
select t_raises($$select tag_apply((select v from ids where k = 'tag'), 'product', array[gen_random_uuid()], true)$$, 'INVALID_INPUT', 'only CRM records carry tags');
select t_raises($$select tag_apply((select v from ids where k = 'tag'), 'lead', array[gen_random_uuid()], true)$$, 'NOT_FOUND', 'the record must exist');
select t_eq((select uses from tag_v where id = (select v from ids where k = 'tag')), 1, 'the tag counts its uses');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from record_tag_v), 0::bigint, 'a peer who cannot see the record sees no tag on it');
select t_raises($$select tag_apply((select v from ids where k = 'tag'), 'lead', array[(select v from ids where k = 'lead')], false)$$, 'FORBIDDEN', 'and cannot change it');
select t_raises($$select tag_delete((select v from ids where k = 'tag'))$$, 'FORBIDDEN', 'only an administrator deletes a tag');
set request.jwt.claim.sub = :'rep1';
insert into ids select 'seg', segment_save(null, 'Dubai leads', 'lead', 'dynamic', '[{"field":"city","op":"eq","value":"Dubai"},{"field":"tag","op":"has","value":"VIP"}]'::jsonb);
select t_raises($$select segment_save(null, 'x', 'lead', 'dynamic', '[]')$$, 'INVALID_INPUT', 'a dynamic segment needs a rule');
select t_raises($$select segment_save(null, 'x', 'lead', 'dynamic', '[{"field":"Bad Field","op":"eq","value":"a"}]')$$, 'INVALID_INPUT', 'field names are simple');
select t_raises($$select segment_save(null, 'x', 'lead', 'dynamic', '[{"field":"city","op":"drop","value":"a"}]')$$, 'INVALID_INPUT', 'operators are a fixed list');
select t_raises($$select segment_save(null, 'x', 'product', 'static', '[]')$$, 'INVALID_INPUT', 'only leads, accounts and contacts');
select t_raises($$select segment_save(null, 'dubai LEADS', 'lead', 'static', '[]')$$, 'DUPLICATE_NAME', 'segment names are unique');
insert into ids select 'st', segment_save(null, 'Hand picked', 'lead', 'static', '[]');
select t_raises(format($$select segment_set_members('%s', array['%s'::uuid])$$, (select v from ids where k = 'seg'), (select v from ids where k = 'lead')), 'INVALID_STATE', 'a dynamic segment has no hand-picked members');
select segment_set_members((select v from ids where k = 'st'), array[(select v from ids where k = 'lead')]);
select t_eq((select static_count from segment_v where id = (select v from ids where k = 'st')), 1, 'one member');
select t_eq((select count(*) from segment_member_v where segment_id = (select v from ids where k = 'st')), 1::bigint, 'readable');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select segment_set_members('%s', array['%s'::uuid])$$, (select v from ids where k = 'st'), (select v from ids where k = 'lead')), 'FORBIDDEN', 'a peer cannot add a record they cannot see');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from tag_v) + (select count(*) from segment_v) + (select count(*) from record_tag_v), 0::bigint, 'another company sees nothing');
select t_raises($$select tag_apply((select v from ids where k = 'tag'), 'lead', array[]::uuid[], true)$$, 'NOT_FOUND', 'and cannot use our tag');
set request.jwt.claim.sub = :'rep1'; select segment_delete((select v from ids where k = 'seg')); select segment_delete((select v from ids where k = 'st'));
set request.jwt.claim.sub = :'admin'; select tag_delete((select v from ids where k = 'tag'));
select t_eq((select count(*) from tag_v), 0::bigint, 'deleting a tag removes its uses');
