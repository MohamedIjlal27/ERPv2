-- POS settings (migration 0005). Owner A (e1) owns org A; waiter A (e3); owner B (e2) owns org B.
insert into pos_connections(org_id, venue_id, provider, status, location_ref) values
  ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','fake','connected','LOC-A1');
select t_raises($$insert into pos_connections(org_id, venue_id, provider) values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','madeup')$$, '%pos_provider_known', 'unknown POS provider refused');
select t_raises($$update pos_connections set location_ref = 'bad ref!' where venue_id = '20000000-0000-0000-0000-000000000001'$$, '%location_ref_check', 'location ref format enforced');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from pos_connections), 0::bigint, 'waiter cannot read POS settings');
select t_raises($$select pos_set_options('20000000-0000-0000-0000-000000000001', '{"syncMenu": true}')$$, 'FORBIDDEN', 'waiter cannot change POS options');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_eq((select count(*) from pos_connections), 0::bigint, 'other org sees no POS settings');
select t_raises($$select pos_disconnect('20000000-0000-0000-0000-000000000001')$$, 'FORBIDDEN', 'other org cannot disconnect');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((select location_ref from pos_connections), 'LOC-A1', 'owner reads own POS settings');
select t_eq((pos_set_options('20000000-0000-0000-0000-000000000001', '{"syncMenu": true}')->>'syncMenu')::boolean, true, 'owner changes options');
select t_raises($$select pos_set_options('20000000-0000-0000-0000-000000000001', '{"syncMenu": "yes"}')$$, 'INVALID_INPUT', 'options must be booleans');
select t_raises($$select pos_set_options('20000000-0000-0000-0000-000000000001', '{"dropTables": true}')$$, 'INVALID_INPUT', 'unknown option keys refused');
update pos_connections set location_ref = 'HIJACK-1';
select t_eq((select location_ref from pos_connections), 'LOC-A1', 'direct client writes change nothing (no update policy)');
select pos_disconnect('20000000-0000-0000-0000-000000000001');
select t_eq((select status from pos_connections), 'disconnected', 'owner disconnects');
select t_eq((select count(*) from pos_sync_log), 1::bigint, 'disconnect is logged and visible to the owner');
reset role;
select t_eq((select pos_mode from venues where id = '20000000-0000-0000-0000-000000000001'), 'standalone', 'venue falls back to standalone');
select t_eq((select count(*) from audit_log where entity = 'pos_connections'), 3::bigint, 'POS changes land in the audit log');
