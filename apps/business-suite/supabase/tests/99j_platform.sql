-- Platform: integrations hub, SMS, backups with restore, sandbox, contact API.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
-- integrations
select t_raises($$select integration_connect('nope', 'x')$$, 'INVALID_INPUT', 'unknown provider');
select t_raises($$select integration_connect('sms', '')$$, 'INVALID_INPUT', 'account label needed');
select t_raises($$select sms_send('+971500000001', 'Hello', null, null)$$, 'NOT_CONNECTED', 'sms needs its connection first');
select t_raises($$select integration_sync('sms')$$, 'NOT_CONNECTED', 'cannot sync what is not connected');
select integration_connect('sms', 'Demo carrier +971 4 000 0000');
select t_eq((select account from integration_v where provider = 'sms'), 'Demo carrier +971 4 000 0000', 'connected');
select integration_connect('sms', 'Demo carrier 2'); select t_eq((select count(*) from integration_v where provider = 'sms')::int, 1, 'connecting again updates, not duplicates');
select t_eq(integration_sync('sms') >= 0, true, 'sync counts records'); select t_eq((select last_sync_at is not null from integration_v where provider = 'sms'), true, 'sync stamped');
-- sms
select t_eq(sms_send('+971 50 123 4567', 'Your quote is ready', null, null), 'sent', 'sms sent through the stand-in carrier');
select t_eq(sms_send('+971501230000', 'Hello', null, null), 'failed', 'a number ending 0000 is refused');
select t_raises($$select sms_send('abc', 'Hello', null, null)$$, 'INVALID_INPUT', 'bad number');
select t_raises($$select sms_send('+971501234567', '   ', null, null)$$, 'INVALID_INPUT', 'empty text');
select t_eq((select count(*) from sms_message_v)::int, 2, 'both attempts are logged');
-- backups: delete a lead, restore it
insert into ids select 'l', record_create('lead', '{"first_name":"Back","last_name":"Me"}'::jsonb);
insert into ids select 'b', backup_create('Before cleanup');
select t_eq((select (counts ->> 'lead')::int >= 1 from backup_v where id = (select v::uuid from ids where k = 'b')), true, 'backup counts leads');
select t_raises($$select backup_create('', 'manual')$$, 'INVALID_INPUT', 'label needed');
reset role; delete from lead where id = (select v::uuid from ids where k = 'l'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((backup_restore((select v::uuid from ids where k = 'b')) ->> 'lead')::int, 1, 'restore puts the deleted lead back');
reset role; select t_eq((select count(*) from lead where id = (select v::uuid from ids where k = 'l'))::int, 1, 'the lead exists again'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((backup_restore((select v::uuid from ids where k = 'b')) ->> 'lead')::int, 0, 'restoring twice changes nothing');
select t_eq(jsonb_typeof(backup_export((select v::uuid from ids where k = 'b')) -> 'data'), 'object', 'export returns the data');
-- sandbox
select t_eq(sandbox_load(), 5, 'five sample leads'); select t_eq(sandbox_load(), 0, 'loading twice adds none'); select t_eq(sandbox_count(), 5, 'counted');
select t_eq(sandbox_clear(), 5, 'clear removes only sample leads'); select t_eq(sandbox_count(), 0, 'none left');
-- contact API needs the scope
insert into ids select 'k', api_key_create('Assistant', array['read_leads']);
insert into ids select 'k2', api_key_create('Assistant 2', array['read_contacts']);
reset role; set role anon;
select t_raises(format($$select api_contacts('%s')$$, (select v from ids where k = 'k')), 'FORBIDDEN', 'a leads-only key cannot read contacts');
select t_eq(jsonb_typeof(api_contacts((select v from ids where k = 'k2'))), 'array', 'a contacts key can');
reset role; set role authenticated; set request.jwt.claim.sub = :'rep1';
-- rights
select t_raises($$select backup_create('x', 'manual')$$, 'FORBIDDEN', 'only administrators back up');
select t_raises($$select integration_connect('sms', 'x')$$, 'FORBIDDEN', 'only administrators connect');
select t_raises($$select sandbox_load()$$, 'FORBIDDEN', 'only administrators load samples');
select t_eq((select count(*) from backup_v)::int, 0, 'backups are hidden from others');
select t_eq((select count(*) from sms_message_v)::int, 0, 'sms log shows only what you sent');
