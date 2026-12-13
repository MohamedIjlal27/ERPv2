-- Automation: API keys, webhooks with delivery log, smart alerts, territories.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'u1', id::text from user_profile where auth_user_id = :'rep1'::uuid;
-- API keys
insert into ids select 'key', api_key_create('Website', array['read_leads']);
select t_eq((select left(v, 3) from ids where k = 'key'), 'sk_', 'key has its prefix');
select t_eq((select count(*) from api_key_v where name = 'Website')::int, 1, 'listed without the secret');
reset role; select t_eq((select count(*) from api_key where key_hash = (select v from ids where k = 'key'))::int, 0, 'the plain key is not stored'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select api_key_create('', array['read_leads'])$$, 'INVALID_INPUT', 'a key needs a name');
select t_raises($$select api_key_create('x', array['write_everything'])$$, 'INVALID_INPUT', 'unknown scope');
insert into ids select 'lead', record_create('lead', '{"first_name":"Api","last_name":"Visible"}'::jsonb);
reset role; set role anon;
select t_eq(jsonb_path_exists(api_leads((select v from ids where k = 'key')), '$[*] ? (@.last_name == "Visible")'), true, 'a valid key reads the leads without signing in');
select t_raises($$select api_leads('sk_nope')$$, 'FORBIDDEN', 'a wrong key is refused');
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
select api_key_revoke((select id from api_key_v where name = 'Website' limit 1));
reset role; set role anon; select t_raises(format($$select api_leads('%s')$$, (select v from ids where k = 'key')), 'FORBIDDEN', 'a revoked key stops working');
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
-- webhooks
insert into ids select 'wh', webhook_save(null, 'https://example.test/hook', array['lead.created'], true);
select t_raises($$select webhook_save(null, 'http://insecure.test', array['lead.created'], true)$$, 'INVALID_INPUT', 'https only');
select t_raises($$select webhook_save(null, 'https://a.test', array['nope'], true)$$, 'INVALID_INPUT', 'known events only');
select record_create('lead', '{"first_name":"Hook","last_name":"Fire"}'::jsonb);
select t_eq((select count(*) from webhook_delivery_v where event = 'lead.created' and status = 'pending')::int, 1, 'a new lead queues one delivery');
select t_eq(webhook_send((select id from webhook_delivery_v where status = 'pending' limit 1)), 'sent', 'simulated send succeeds');
insert into ids select 'whf', webhook_save(null, 'https://fail.test/x', array['lead.created'], true);
select record_create('lead', '{"first_name":"Hook","last_name":"Again"}'::jsonb);
select t_eq(webhook_send((select id from webhook_delivery_v where webhook_id = (select v::uuid from ids where k = 'whf') limit 1)), 'failed', 'an unreachable address fails and is logged');
select t_eq((select failed from webhook_v where id = (select v::uuid from ids where k = 'whf')), 1, 'failure counted');
select t_eq(webhook_send_pending() >= 1, true, 'retry run picks up pending and failed');
-- territories
select territory_save(null, format('{"name":"Dubai retail","city":"Dubai","industry":"Retail","owner_id":"%s","priority":10}', (select v from ids where k = 'u1'))::jsonb);
select t_raises($$select territory_save(null, '{"name":"Empty","owner_id":"00000000-0000-0000-0000-000000000a01"}')$$, 'NOT_FOUND', 'owner must be a user profile of the company');
select t_raises(format($$select territory_save(null, '{"name":"No rule","owner_id":"%s"}')$$, (select v from ids where k = 'u1')), 'INVALID_INPUT', 'a rule needs a city or industry');
insert into ids select 'tl', record_create('lead', '{"first_name":"Terr","last_name":"Match","city":"dubai","industry":"retail"}'::jsonb);
select t_eq(territory_apply() >= 1, true, 'apply hands matching leads over');
reset role; select t_eq((select owner_id::text from lead where id = (select v::uuid from ids where k = 'tl')), (select v from ids where k = 'u1'), 'the lead is now with the territory owner'); set role authenticated; set request.jwt.claim.sub = :'admin';
-- signals
insert into ids select 'hot', record_create('lead', '{"first_name":"Hot","last_name":"Lead","rating":"hot"}'::jsonb);
reset role; update lead set created_at = now() - interval '10 days' where id = (select v::uuid from ids where k = 'hot'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq(signal_scan() >= 1, true, 'scan opens an alert for an untouched hot lead');
select t_eq(signal_scan(), 0, 'scanning twice does not duplicate');
select signal_set((select id from signal_v where subject_id = (select v::uuid from ids where k = 'hot')), 'snoozed', 3);
select t_eq((select status from signal_v where subject_id = (select v::uuid from ids where k = 'hot')), 'snoozed', 'snoozed');
select t_raises(format($$select signal_set('%s', 'snoozed', 0)$$, (select id from signal_v limit 1)), 'INVALID_INPUT', 'snooze needs days');
select signal_rule_set('stale_deal', 30, true); select t_eq((select days from signal_rule_v where kind = 'stale_deal'), 30, 'rule threshold changed');
select t_raises($$select signal_rule_set('stale_deal', 0, true)$$, 'INVALID_INPUT', 'threshold range');
-- rights
select set_config('request.jwt.claim.sub', :'rep1', false);
select t_raises($$select api_key_create('x', array['read_leads'])$$, 'FORBIDDEN', 'only administrators make keys');
select t_eq((select count(*) from webhook_v)::int, 0, 'webhooks are hidden from others');
select t_raises($$select territory_apply()$$, 'FORBIDDEN', 'without the permission nobody applies territories');
