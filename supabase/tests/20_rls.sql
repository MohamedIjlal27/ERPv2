-- Access rules, run as Supabase's non-superuser 'authenticated' / 'anon' roles.
-- The key check from replica-backend: a second user gets nothing back.
insert into auth.users values ('00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000e2'),('00000000-0000-0000-0000-0000000000e3'),('00000000-0000-0000-0000-0000000000f1');
insert into organizations(id,name) values ('10000000-0000-0000-0000-000000000002','Org B');
insert into venues(id,org_id,slug,name_en) values ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','b1','B1');
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','1');
insert into bills(id,org_id,venue_id,table_id,total_minor) values ('40000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000003',5000);
insert into staff_members(id,org_id,user_id,display_name) values
  ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e1','Owner A'),
  ('60000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000e2','Owner B'),
  ('60000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e3','Waiter A');
insert into staff_roles(org_id,staff_id,venue_id,role) values
  ('10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001',null,'owner'),
  ('10000000-0000-0000-0000-000000000002','60000000-0000-0000-0000-000000000002',null,'owner'),
  ('10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001','waiter');
insert into diners(id,user_id,name) values ('50000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000f1','Diner F');
insert into consents(diner_id,purpose,granted,policy_version,source) values ('50000000-0000-0000-0000-000000000002','service',true,'v1','test');
insert into realtime.messages(topic,payload) values ('bill:40000000-0000-0000-0000-000000000001','{}'),('bill:40000000-0000-0000-0000-000000000003','{}');

set role authenticated;
-- owner of org A sees A's bills and payments only
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((select count(*) from bills), 2::bigint, 'owner A sees 2 A bills');
select t_eq((select count(*) from bills where org_id='10000000-0000-0000-0000-000000000002'), 0::bigint, 'owner A sees no B bills');
select t_eq((select count(*) from payment_attempts where venue_id='20000000-0000-0000-0000-000000000002'), 0::bigint, 'owner A sees no B payments');
-- second user: owner of org B gets nothing of A
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_eq((select count(*) from bills), 1::bigint, 'owner B sees only its 1 bill');
select t_eq((select count(*) from payment_attempts), 0::bigint, 'owner B sees none of A''s payments');
select t_eq((select count(*) from staff_members where org_id='10000000-0000-0000-0000-000000000001'), 0::bigint, 'owner B cannot list A staff');
select t_eq((select count(*) from audit_log where org_id='10000000-0000-0000-0000-000000000001'), 0::bigint, 'owner B cannot read A audit');
-- waiter: reads venue data, cannot read refunds or settlements
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from bills) > 0, true, 'waiter A sees venue bills');
select t_eq((select count(*) from refunds), 0::bigint, 'waiter cannot read refunds');
-- writes the API must never allow directly
select t_raises($$insert into refunds(org_id,venue_id,attempt_id,idempotency_key,amount_minor,reason,requested_by) select org_id,venue_id,id,'x',100,'x','60000000-0000-0000-0000-000000000003' from payment_attempts limit 1$$, 'new row violates row-level security', 'direct refund insert blocked');
do $$ declare n int; begin update bills set paid_minor = total_minor; get diagnostics n = row_count; perform t_eq(n, 0, 'direct bill update affects 0 rows'); end $$;
select t_raises($$select capture_attempt(gen_random_uuid(),'x','card',null,null)$$, 'permission denied', 'capture not callable by clients');
-- guest bound to table A1: sees that bill only
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq((select count(*) from bills), 1::bigint, 'guest sees only own table bill');
select t_eq((select count(*) from bill_items b join bills x on x.id=b.bill_id where x.table_id <> '30000000-0000-0000-0000-000000000001'), 0::bigint, 'guest sees no other table items');
-- realtime: guest receives own bill topic, not another venue's
set realtime.topic = 'bill:40000000-0000-0000-0000-000000000001';
select t_eq((select count(*) from realtime.messages where topic = realtime.topic()), 1::bigint, 'guest can join own bill topic');
set realtime.topic = 'bill:40000000-0000-0000-0000-000000000003';
select t_eq((select count(*) from realtime.messages where topic = realtime.topic()), 0::bigint, 'guest cannot join other bill topic');
-- diners own their data
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select t_eq((select count(*) from consents), 1::bigint, 'diner sees own consent');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((select count(*) from consents), 0::bigint, 'staff cannot read diner consents');
-- anon gets nothing
reset request.jwt.claim.sub;
set role anon;
select t_eq((select count(*) from bills), 0::bigint, 'anon sees no bills');
select t_eq((select count(*) from leads), 0::bigint, 'anon cannot read leads');
reset role;
