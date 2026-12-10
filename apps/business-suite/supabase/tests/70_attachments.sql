-- File attachments: who may attach, see and remove, and that the table itself is closed.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp view sha as select repeat('a', 64) as h; grant select on sha to authenticated;

set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'lead1', record_create('lead', '{"last_name":"Attach Test","company_name":"Files LLC"}');
select t_raises($$select count(*) from attachment$$, 'permission denied', 'the table cannot be read directly');
insert into ids select 'a1', attachment_add('lead', (select v from ids where k = 'lead1'), 'brief.pdf', 'application/pdf', 1000, repeat('a', 64), 'co/key-1');
select t_eq((select count(*) from attachment_list('lead', (select v from ids where k = 'lead1'))), 1::bigint, 'the owner sees the file on their record');
select t_raises(format($$select attachment_add('lead', '%s', 'x.exe', 'application/x-msdownload', 10, repeat('a', 64), 'co/key-2')$$, (select v from ids where k = 'lead1')), 'INVALID_INPUT', 'only allowed file types');
select t_raises(format($$select attachment_add('lead', '%s', 'big.pdf', 'application/pdf', 20000000, repeat('a', 64), 'co/key-3')$$, (select v from ids where k = 'lead1')), 'INVALID_INPUT', 'and no more than 10 MB');
select t_raises(format($$select attachment_add('lead', '%s', 'x.pdf', 'application/pdf', 10, 'zz', 'co/key-4')$$, (select v from ids where k = 'lead1')), 'INVALID_INPUT', 'with a real checksum');
select t_raises($$select attachment_add('lead', '00000000-0000-0000-0000-0000000000ff', 'x.pdf', 'application/pdf', 10, repeat('a', 64), 'co/key-5')$$, 'NOT_FOUND', 'only on a record that exists and is visible');
select t_raises(format($$select attachment_add('lead', '%s', 'y.pdf', 'application/pdf', 10, repeat('a', 64), 'co/key-1')$$, (select v from ids where k = 'lead1')), 'INVALID_INPUT', 'storage keys are unique');

-- a colleague who cannot see the lead cannot list, download or remove
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from attachment_list('lead', (select v from ids where k = 'lead1'))), 0::bigint, 'a colleague without access to the record sees no files');
select t_eq((select count(*) from attachment_get((select v from ids where k = 'a1'))), 0::bigint, 'cannot fetch it either');
select t_raises(format($$select attachment_remove('%s')$$, (select v from ids where k = 'a1')), 'NOT_FOUND', 'or remove it');
select t_raises(format($$select attachment_add('lead', '%s', 'z.pdf', 'application/pdf', 10, repeat('a', 64), 'co/key-6')$$, (select v from ids where k = 'lead1')), 'NOT_FOUND', 'or add one');

-- read-only people can see but not add or remove (when they can see the record)
set request.jwt.claim.sub = :'ro';
select t_raises(format($$select attachment_add('lead', '%s', 'z.pdf', 'application/pdf', 10, repeat('a', 64), 'co/key-7')$$, (select v from ids where k = 'lead1')), 'FORBIDDEN', 'people without edit rights cannot attach');

-- another company
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from attachment_get((select v from ids where k = 'a1'))), 0::bigint, 'another company cannot fetch it');
select t_raises(format($$select attachment_remove('%s')$$, (select v from ids where k = 'a1')), 'NOT_FOUND', 'or remove it');

-- the uploader removes it and gets the storage key back so the bytes can go too
set request.jwt.claim.sub = :'rep1';
select t_eq(attachment_remove((select v from ids where k = 'a1')), 'co/key-1', 'removing returns the storage key');
select t_eq((select count(*) from attachment_list('lead', (select v from ids where k = 'lead1'))), 0::bigint, 'and the file is gone from the record');
reset role;
select t_eq((select count(*) from audit_log where object = 'attachment'), 2::bigint, 'adding and removing are audited');
