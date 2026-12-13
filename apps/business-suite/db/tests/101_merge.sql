-- Merge: copy chosen values, relink related rows, undo within 7 days, redirect, rights, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'm', record_create('contact', '{"last_name":"Master","first_name":"Mia"}'::jsonb);
insert into ids select 'l', record_create('contact', '{"last_name":"Master","first_name":"Mia","email":"mia@example.ae","phone":"+971500000001"}'::jsonb);
insert into ids select 'a', record_create('activity', format('{"subject":"Call Mia","kind":"call","related_type":"contact","related_id":"%s"}', (select v from ids where k = 'l'))::jsonb);
insert into ids select 'tag', tag_save(null, 'MergeTag', '#112233');
select tag_apply((select v from ids where k = 'tag'), 'contact', array[(select v from ids where k = 'l')], true);
select t_raises($$select record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'm'), '{}')$$, 'INVALID_INPUT', 'a record cannot merge into itself');
select t_raises($$select record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'l'), array['id'])$$, 'INVALID_INPUT', 'system columns cannot be copied');
select t_raises($$select record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'l'), array['no_such'])$$, 'INVALID_INPUT', 'nor columns that do not exist');
select t_raises($$select record_merge('lead', (select v from ids where k = 'm'), (select v from ids where k = 'l'), '{}')$$, 'INVALID_INPUT', 'only contacts and accounts');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'l'), '{}')$$, 'FORBIDDEN', 'a person who cannot see the records cannot merge them');
set request.jwt.claim.sub = :'rep1';
insert into ids select 'g', record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'l'), array['email', 'phone']);
select t_eq((select email from contact_v where id = (select v from ids where k = 'm')), 'mia@example.ae', 'the chosen value was copied to the master');
select t_eq((select count(*) from contact_v where id = (select v from ids where k = 'l')), 0::bigint, 'the other record is gone');
select t_eq((select related_id from activity_v where id = (select v from ids where k = 'a')), (select v from ids where k = 'm'), 'its activity moved to the master');
select t_eq((select count(*) from record_tag_v where record_id = (select v from ids where k = 'm')), 1::bigint, 'and its tag');
select t_eq(merge_redirect('contact', (select v from ids where k = 'l')), (select v from ids where k = 'm'), 'the old id redirects');
select t_eq((select can_undo from merge_log_v where id = (select v from ids where k = 'g')), true, 'it can be undone');
select merge_undo((select v from ids where k = 'g'));
select t_eq((select count(*) from contact_v where id = (select v from ids where k = 'l')), 1::bigint, 'undo brings the record back');
select t_eq((select related_id from activity_v where id = (select v from ids where k = 'a')), (select v from ids where k = 'l'), 'with its activity');
select t_eq((select email from contact_v where id = (select v from ids where k = 'm')), '', 'and the master value is restored');
select t_eq(merge_redirect('contact', (select v from ids where k = 'l')), null, 'no redirect any more');
select t_raises($$select merge_undo((select v from ids where k = 'g'))$$, 'INVALID_STATE', 'undo only once');
select duplicate_dismiss('contact', (select v from ids where k = 'l'), (select v from ids where k = 'm'));
select t_eq((select count(*) from duplicate_dismissed_v), 1::bigint, 'a dismissed pair is remembered');
insert into ids select 'g2', record_merge('contact', (select v from ids where k = 'm'), (select v from ids where k = 'l'), '{}');
reset role; update merge_log set merged_at = now() - interval '8 days' where id = (select v from ids where k = 'g2'); set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select merge_undo((select v from ids where k = 'g2'))$$, 'INVALID_STATE', 'after 7 days it is final');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from merge_log_v) + (select count(*) from duplicate_dismissed_v), 0::bigint, 'another company sees nothing');
select t_raises($$select record_merge('contact', (select v from ids where k = 'm'), gen_random_uuid(), '{}')$$, 'NOT_FOUND', 'and cannot merge our records');
