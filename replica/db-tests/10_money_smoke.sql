\set ON_ERROR_STOP 0
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
insert into organizations(id,name) values ('10000000-0000-0000-0000-000000000001','Org');
insert into venues(id,org_id,slug,name_en) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','v1','V1');
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','T1');
insert into guest_sessions(user_id,venue_id,table_id) values
 ('00000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
insert into bills(id,org_id,venue_id,table_id,total_minor,subtotal_minor) values
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',30000,30000);

\echo '--- A reserves 200 AED (v1)'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select status, share_minor from reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',20000,2000,'idem-A');
\echo '--- A replays same key -> same attempt, no double reserve'
select status, share_minor from reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',20000,2000,'idem-A');
select reserved_minor from bills;
\echo '--- B tries Full 300 -> EXCEEDS_REMAINING expected'
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'full',30000,0,'idem-B1');
\echo '--- B reserves remaining 100'
select status from reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',10000,0,'idem-B2');
\echo '--- stale version -> BILL_CHANGED expected'
select reserve_bill_share('40000000-0000-0000-0000-000000000001',0,'custom',100,0,'idem-B3');
\echo '--- POS voids items: total 250. Newest reservation (B) shed'
select version, total_minor, reserved_minor, status from apply_bill_totals('40000000-0000-0000-0000-000000000001',25000,0,0,0,25000);
select idempotency_key, status, failure_code from payment_attempts order by created_at;
\echo '--- A captured by webhook, twice (idempotent)'
select capture_attempt(id,'psp_1','apple_pay',null,null) from payment_attempts where idempotency_key='idem-A';
select capture_attempt(id,'psp_1','apple_pay',null,null) from payment_attempts where idempotency_key='idem-A';
select paid_minor, reserved_minor, status from bills;
select count(*) as tip_rows, sum(amount_minor) from tip_allocations;
\echo '--- unbound guest cannot reserve -> FORBIDDEN expected'
insert into auth.users values ('00000000-0000-0000-0000-00000000000c');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select reserve_bill_share('40000000-0000-0000-0000-000000000001',2,'custom',1000,0,'idem-C');
\echo '--- webhook dedupe'
insert into provider_events(provider,event_id,type,payload,signature_ok) values ('fake','evt_1','x','{}',true);
insert into provider_events(provider,event_id,type,payload,signature_ok) values ('fake','evt_1','x','{}',true) on conflict do nothing;
select count(*) from provider_events;
select count(*) as broadcasts from realtime.sent;
