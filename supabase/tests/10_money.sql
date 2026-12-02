-- Money rules: reservations, overpay, stale version, POS edit, idempotent capture, discounts + points.
create or replace function t_eq(actual anyelement, expected anyelement, label text) returns void language plpgsql as $$
begin if actual is distinct from expected then raise exception 'FAIL %: got %, expected %', label, actual, expected; end if; raise notice 'ok  %', label; end $$;
create or replace function t_raises(sql text, expect text, label text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm like expect || '%' then raise notice 'ok  % (%)', label, sqlerrm; return; end if;
    raise exception 'FAIL %: raised % (expected %)', label, sqlerrm, expect;
  end;
  raise exception 'FAIL %: did not raise %', label, expect;
end $$;

insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-0000000000d1');
insert into organizations(id,name) values ('10000000-0000-0000-0000-000000000001','Org A');
insert into venues(id,org_id,slug,name_en) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','a1','A1');
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','1'),
  ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','2');
insert into guest_sessions(user_id,venue_id,table_id) values
 ('00000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
insert into bills(id,org_id,venue_id,table_id,total_minor,subtotal_minor) values
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',30000,30000);

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq((reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',20000,2000,'A')).share_minor, 20000::bigint, 'reserve 200');
select t_eq((reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',20000,2000,'A')).share_minor, 20000::bigint, 'replay same key');
select t_eq((select reserved_minor from bills), 20000::bigint, 'no double reservation');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_raises($$select reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'full',30000,0,'B1')$$, 'EXCEEDS_REMAINING', 'overpay refused');
select t_raises($$select reserve_bill_share('40000000-0000-0000-0000-000000000001',0,'custom',1000,0,'B2')$$, 'BILL_CHANGED', 'stale version refused');
select t_eq((reserve_bill_share('40000000-0000-0000-0000-000000000001',1,'custom',10000,0,'B3')).status, 'reserved'::attempt_status, 'B reserves rest');
select t_eq((apply_bill_totals('40000000-0000-0000-0000-000000000001',25000,0,0,0,25000)).version, 2, 'POS edit bumps version');
select t_eq((select status from payment_attempts where idempotency_key='B3'), 'cancelled'::attempt_status, 'newest reservation shed');
select capture_attempt(id,'psp_1','apple_pay',null,null) from payment_attempts where idempotency_key='A';
select capture_attempt(id,'psp_1','apple_pay',null,null) from payment_attempts where idempotency_key='A';
select t_eq((select paid_minor from bills), 20000::bigint, 'capture idempotent');
select t_eq((select count(*) from tip_allocations), 1::bigint, 'one tip allocation');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select t_raises($$select reserve_bill_share('40000000-0000-0000-0000-000000000001',2,'custom',1000,0,'C')$$, 'FORBIDDEN', 'unbound guest refused');

-- discounts + points (0002)
reset request.jwt.claim.sub;
insert into diners(id,user_id,name) values ('50000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d1','Member');
insert into points_ledger(diner_id,delta,reason,idempotency_key) values ('50000000-0000-0000-0000-000000000001',120,'adjustment','seed');
insert into points_ledger(diner_id,delta,reason,idempotency_key,created_at) values ('50000000-0000-0000-0000-000000000001',500,'adjustment','old',now()-interval '400 days');
select t_eq(points_balance('50000000-0000-0000-0000-000000000001'), 120, 'points older than 12 months expire');
insert into bills(id,org_id,venue_id,table_id,total_minor) values ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002',10000);
set request.jwt.claim.role = 'service_role';
select t_eq((reserve_bill_share('40000000-0000-0000-0000-000000000002',1,'full',10000,0,'M',p_member_discount=>2000,p_diner=>'50000000-0000-0000-0000-000000000001',p_points=>9999)).discount_minor, 2120::bigint, 'member 20 AED + points capped to balance');
select t_eq((select amount_minor from payment_attempts where idempotency_key='M'), 7880::bigint, 'amount = share - discounts');
select capture_attempt(id,'psp_2','card',null,null) from payment_attempts where idempotency_key='M';
select capture_attempt(id,'psp_2','card',null,null) from payment_attempts where idempotency_key='M';
select t_eq(points_balance('50000000-0000-0000-0000-000000000001'), 100, '120 spent once, 100 earned once');
select t_eq((select status from bills where id='40000000-0000-0000-0000-000000000002'), 'paid'::bill_status, 'venue-funded discount: bill fully paid');
reset request.jwt.claim.role;

-- 48 h refund rule
insert into subscriptions(diner_id,plan,status,current_period_end,last_charge_at) values ('50000000-0000-0000-0000-000000000001','monthly','active',now()+interval '29 days',now()-interval '2 hours');
select t_eq((select refund_due from cancel_subscription('50000000-0000-0000-0000-000000000001')), true, 'cancel within 48h -> refund');
select t_eq((select status from subscriptions where diner_id='50000000-0000-0000-0000-000000000001'), 'cancelled'::sub_status, 'and ends now');

-- deletion unlinks payments and wipes PII
select delete_diner('50000000-0000-0000-0000-000000000001');
select t_eq((select count(*) from payment_attempts where diner_id='50000000-0000-0000-0000-000000000001'), 0::bigint, 'payments unlinked');
select t_eq((select name from diners where id='50000000-0000-0000-0000-000000000001'), 'Deleted member', 'PII scrubbed');
