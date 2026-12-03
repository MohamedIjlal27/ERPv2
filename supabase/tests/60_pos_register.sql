-- Halabill POS register (migration 0006). Org A: owner e1 (org-wide), waiter e3 (venue A1). Org B: owner e2.
insert into kitchen_tickets(org_id, venue_id, bill_id, station, label, items) values
  ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','kitchen','Table 1','[{"name":"Hummus","qty":1}]');

set role authenticated;
-- PINs
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select pos_set_pin('60000000-0000-0000-0000-000000000001','4821')$$, 'FORBIDDEN', 'waiter cannot set the owner''s PIN');
select pos_set_pin('60000000-0000-0000-0000-000000000003','4821');
select t_raises($$select pos_set_pin('60000000-0000-0000-0000-000000000003','1234')$$, 'INVALID_INPUT', 'obvious PINs refused');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select pos_set_pin('60000000-0000-0000-0000-000000000001','7395');
select t_eq((select display_name from pos_check_pin('20000000-0000-0000-0000-000000000001','4821')), 'Waiter A', 'PIN identifies the waiter');
select t_eq((select role::text from pos_check_pin('20000000-0000-0000-0000-000000000001','7395')), 'owner', 'PIN returns the role at this venue');
select t_raises($$select * from pos_check_pin('20000000-0000-0000-0000-000000000001','9999')$$, 'FORBIDDEN', 'wrong PIN refused');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select * from pos_check_pin('20000000-0000-0000-0000-000000000001','4821')$$, 'FORBIDDEN', 'another org cannot check PINs here');
select t_eq((select count(*) from staff_pins), 0::bigint, 'PIN table not readable by anyone');
reset role;
select t_eq((select count(*) from staff_pins where pin_hash like '$2%' and pin_hash not like '%4821%'), 2::bigint, 'PINs stored only as bcrypt hashes');

-- shifts
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select pos_open_shift('20000000-0000-0000-0000-000000000001', 50000)$$, 'FORBIDDEN', 'waiter cannot open the cash drawer shift');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select pos_open_shift('20000000-0000-0000-0000-000000000001', 50000);
select t_raises($$select pos_open_shift('20000000-0000-0000-0000-000000000001', 1000)$$, 'SHIFT_OPEN', 'one open shift per venue');
select pos_cash_move('20000000-0000-0000-0000-000000000001','paid_out',2000,'ice delivery');
select pos_cash_move('20000000-0000-0000-0000-000000000001','no_sale',0,'change for a note');
reset role;

-- a cash payment captured on the POS lands on the shift once
insert into payment_attempts(id, org_id, venue_id, channel, split_mode, idempotency_key, share_minor)
values ('70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','pos','custom','POSCASH1',7150);
update payment_attempts set status = 'captured', method = 'cash', captured_at = now() where id = '70000000-0000-0000-0000-000000000001';
update payment_attempts set status = 'captured' where id = '70000000-0000-0000-0000-000000000001';
select t_eq((select count(*) from cash_movements where kind = 'sale'), 1::bigint, 'cash sale recorded on the shift exactly once');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from pos_shifts), 0::bigint, 'waiters cannot see cash shifts');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_eq((select count(*) from pos_shifts), 0::bigint, 'another org cannot see cash shifts');
select t_eq((select count(*) from kitchen_tickets), 0::bigint, 'another org cannot see kitchen tickets');
select t_raises($$select kitchen_bump((select id from kitchen_tickets limit 1))$$, 'NOT_FOUND', 'another org cannot bump');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select kitchen_bump((select id from kitchen_tickets limit 1));
select t_eq((select bumped_at is not null from kitchen_tickets limit 1), true, 'waiter bumps a kitchen ticket');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((pos_close_shift('20000000-0000-0000-0000-000000000001', 55000)).expected_cash_minor, 55150::bigint, 'expected cash = float + sale - paid out');
select t_eq((select variance_minor from pos_shifts), -150::bigint, 'short by 1.50 after the blind count');
select t_raises($$select pos_cash_move('20000000-0000-0000-0000-000000000001','paid_in',100,'tips jar')$$, 'NO_OPEN_SHIFT', 'no cash moves after close');
reset role;
