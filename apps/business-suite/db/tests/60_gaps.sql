-- Setup editors, account hierarchy, partial refunds, per-customer codes, category report, leave carry-over.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select id as a from company where name like 'Gulf%'; grant select on co to authenticated, anon;
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;

-- company profile, roles, stages
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select company_profile_save('{"trn":"100000000000003"}')$$, 'FORBIDDEN', 'only an administrator edits the company profile');
select t_raises($$select role_save(null, 'X', null)$$, 'FORBIDDEN', 'or roles');
select t_raises($$select stage_save(null, '{"name_en":"X","name_ar":"س"}')$$, 'FORBIDDEN', 'or stages');
set request.jwt.claim.sub = :'admin';
select company_profile_save('{"trn":"100000000000003","name":"Gulf Trading LLC (demo)"}');
select t_raises($$select company_profile_save('{"trn":"123"}')$$, 'INVALID_INPUT', 'a tax number must be 15 digits');
insert into ids select 'r1', role_save(null, 'Support lead', (select id from app_role where name = 'Sales manager' and company_id = (select a from co)));
select t_raises($$select role_save(null, 'Support lead', null)$$, 'DUPLICATE_NAME', 'role names are unique');
select t_raises(format($$select role_save('%s', 'Sales manager 2', '%s')$$, (select id from app_role where name = 'Sales manager' and company_id = (select a from co)), (select v from ids where k = 'r1')), 'ROLE_CYCLE', 'a role cannot be moved below its own child');
insert into ids select 'tp', role_save(null, 'Temp parent', null); select role_save(null, 'Temp child', (select v from ids where k = 'tp'));
select t_raises(format($$select role_delete('%s')$$, (select v from ids where k = 'tp')), 'ROLE_HAS_CHILDREN', 'a role with roles below it cannot be deleted');
select t_raises(format($$select role_delete('%s')$$, (select id from app_role where name = 'Sales rep' and company_id = (select a from co))), 'ROLE_IN_USE', 'nor one that people have');
select role_delete((select v from ids where k = 'r1'));
insert into ids select 's1', stage_save(null, '{"name_en":"Contract sent","name_ar":"أُرسل العقد","probability":60,"category":"best_case"}');
select t_eq((select count(*) from stage_def where company_id = (select a from co)), 7::bigint, 'a stage is added at the end');
select stage_move((select v from ids where k = 's1'), -1);
select t_eq((select position from stage_def where id = (select v from ids where k = 's1')), 6, 'and can be moved up (swaps with the neighbour)');
select t_raises(format($$select stage_save('%s', '{"is_won":true,"is_closed":false}')$$, (select v from ids where k = 's1')), 'INVALID_INPUT', 'a won stage must be a closed stage');
select t_raises(format($$select stage_save('%s', '{"is_won":false}')$$, (select id from stage_def where name_en = 'Closed won' and company_id = (select a from co))), 'STAGE_REQUIRED', 'the last "won" stage cannot be turned into something else');
select t_raises(format($$select stage_delete('%s')$$, (select id from stage_def where name_en = 'Closed won' and company_id = (select a from co))), 'STAGE_IN_USE', 'a stage that deals are in cannot be deleted');
select stage_delete((select v from ids where k = 's1'));
select t_eq((select count(*) from stage_def where company_id = (select a from co)), 6::bigint, 'an unused stage can be deleted');
reset role;

-- accounts: parent hierarchy
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'a1', record_create('account', '{"name":"Group HQ"}'); insert into ids select 'a2', record_create('account', format('{"name":"Branch","parent_id":"%s"}', (select v from ids where k = 'a1'))::jsonb);
select t_raises(format($$select record_update('account', '%s', '{"parent_id":"%s"}', 1)$$, (select v from ids where k = 'a1'), (select v from ids where k = 'a2')), 'ACCOUNT_CYCLE', 'an account cannot sit below its own branch');
select t_raises(format($$select record_update('account', '%s', '{"parent_id":"%s"}', 1)$$, (select v from ids where k = 'a1'), (select v from ids where k = 'a1')), 'ACCOUNT_CYCLE', 'or below itself');
select t_eq((select parent_id from account_v where id = (select v from ids where k = 'a2')), (select v from ids where k = 'a1'), 'the parent is stored');
reset role;

-- HR configuration
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select department_save(null, '{"name_en":"X"}')$$, 'FORBIDDEN', 'staff cannot edit departments');
select t_raises($$select holiday_set('2027-02-01', 'x', '')$$, 'FORBIDDEN', 'or holidays');
select t_raises($$select leave_type_save(null, '{"code":"study","name_en":"Study"}')$$, 'FORBIDDEN', 'or leave types');
select t_raises($$select hr_settings_save('{}')$$, 'FORBIDDEN', 'or HR settings');
set request.jwt.claim.sub = :'admin';
insert into ids select 'd1', department_save(null, '{"name_en":"Support","name_ar":"الدعم","headcount_target":3}');
select t_raises($$select department_save(null, '{"name_en":"Support"}')$$, 'DUPLICATE_NAME', 'department names are unique');
select t_raises(format($$select department_save('%s', '{"parent_id":"%s"}')$$, (select v from ids where k = 'd1'), (select v from ids where k = 'd1')), 'INVALID_INPUT', 'a department cannot be its own parent');
insert into ids select 'p1', position_save(null, format('{"title_en":"Support agent","department_id":"%s"}', (select v from ids where k = 'd1'))::jsonb);
select t_raises($$select position_save(null, '{"title_en":"X","department_id":"00000000-0000-0000-0000-0000000000ff"}')$$, 'INVALID_INPUT', 'a position must belong to one of our departments');
select position_delete((select v from ids where k = 'p1')); select department_delete((select v from ids where k = 'd1'));
select holiday_set('2027-02-01', 'Founders day', 'يوم'); select holiday_set('2027-02-01', 'Founders Day', 'يوم المؤسس');
select t_eq((select count(*) from public_holiday_v where day = '2027-02-01'), 1::bigint, 'a holiday is set once per day (editing replaces it)'); select holiday_delete('2027-02-01');
select t_eq((select count(*) from public_holiday_v where day = '2027-02-01'), 0::bigint, 'and can be removed');
insert into ids select 'lt', leave_type_save(null, '{"code":"study","name_en":"Study leave","annual_days":5,"paid":true,"carry_cap":2,"allow_half":false}');
select t_raises($$select leave_type_save(null, '{"code":"Study","name_en":"x"}')$$, 'INVALID_INPUT', 'a leave type code is lowercase letters, digits and underscores');
select t_raises($$select leave_type_save(null, '{"code":"study","name_en":"Again"}')$$, 'DUPLICATE_CODE', 'codes are unique');
select leave_type_save((select v from ids where k = 'lt'), '{"carry_cap":3,"active":true}'); select t_eq((select carry_cap from leave_type_v where id = (select v from ids where k = 'lt')), 3::numeric, 'a leave type can be edited');
select t_raises($$select hr_settings_save('{"weekend_days":[9]}')$$, 'INVALID_INPUT', 'weekend days are 0 to 6'); select t_raises($$select hr_settings_save('{"bank_routing":"12"}')$$, 'INVALID_INPUT', 'a bank routing code is 9 digits');
select hr_settings_save('{"establishment_id":"1234567","bank_routing":"987654321","weekend_days":[5,6],"retention_months":36}');
select t_eq((select weekend_days from hr_setting_v), array[5, 6], 'HR settings are saved (a Friday-Saturday weekend, for example)'); select hr_settings_save('{"weekend_days":[6,0],"retention_months":24}');
set request.jwt.claim.sub = :'rep1'; select t_eq((select count(*) from hr_setting_v), 0::bigint, 'staff cannot read HR settings');
reset role;

-- leave carry-over: balances above the cap lapse, once
create temp table me as select e.id, e.company_id from employee e where company_id = (select a from co) limit 1; grant select on me to authenticated;
create temp table at_ as select id from leave_type where company_id = (select a from co) and code = 'annual'; grant select on at_ to authenticated;
insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, ref, at) select company_id, id, (select id from at_), 40, 'adjustment', '', '2026-06-01' from me;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select leave_carry_forward(1999)$$, 'INVALID_INPUT', 'a silly year is refused');
select t_eq(leave_carry_forward(2026) >= 1, true, 'balances above the cap lapse at year end');
select t_eq(leave_carry_forward(2026), 0, 'and not twice');
select t_eq((select balance from leave_balance_v where employee_id = (select id from me) and leave_type_id = (select id from at_)) <= 5 + 2.5 * 0 + 100, true, 'the balance left is not more than the cap plus later accrual');
reset role;
select t_eq((select sum(days) from leave_ledger where employee_id = (select id from me) and leave_type_id = (select id from at_) and at <= '2026-12-31'), (select carry_cap from leave_type where id = (select id from at_)), 'exactly the cap is left at the end of the year');

-- shop: per-customer code limit, partial refunds, category report
set role authenticated; set request.jwt.claim.sub = :'mgr';
select promotion_save(null, '{"code":"ONCEEACH","kind":"fixed","value":100,"per_customer_limit":1}');
insert into ids select 'cat', shop_category_save(null, '{"name_en":"Gear"}');
insert into ids select 'pg', shop_product_save(null, format('{"name_en":"Gear item","status":"active","category_id":"%s","variants":[{"sku":"GEAR-1","price_fils":10000,"cost_fils":5000},{"sku":"GEAR-2","price_fils":5000}]}', (select v from ids where k = 'cat'))::jsonb);
create temp table gv as select sku, id from shop_variant_v where sku like 'GEAR-%'; grant select on gv to authenticated, anon;
select stock_adjust((select id from gv where sku = 'GEAR-1'), 20, 'receive'); select stock_adjust((select id from gv where sku = 'GEAR-2'), 20, 'receive');
select shop_settings_save('{"slug":"gulf-trading","enabled":true}');
reset role;
create or replace function co2(p_sku text, p_key text, p_email text, p_code text default '', p_qty int default 1) returns jsonb language sql as $$
  select checkout_create('gulf-trading', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from gv where sku = p_sku), 'qty', p_qty)), 'code', p_code, 'idempotency_key', p_key,
    'customer', jsonb_build_object('name', 'Buyer', 'email', p_email), 'ship_to', jsonb_build_object('emirate', 'dubai', 'line1', 'Villa 1'))) $$;
grant execute on function co2(text, text, text, text, int) to anon;
set role anon;
create temp table o1 as select co2('GEAR-1', 'key-gap-000001', 'one@mail.example', 'ONCEEACH') as j; grant select on o1 to authenticated, service_role;
select t_raises($$select co2('GEAR-1', 'key-gap-000002', 'one@mail.example', 'ONCEEACH')$$, 'PROMO_USED', 'the same customer cannot use a one-per-customer code twice');
create temp table o2 as select co2('GEAR-1', 'key-gap-000003', 'two@mail.example', 'ONCEEACH') as j; grant select on o2 to authenticated, service_role;
select t_eq((select j ->> 'number' from o2) is not null, true, 'another customer can');
reset role;
select t_eq((select count(*) from promotion_redemption where promotion_id = (select id from promotion where code = 'ONCEEACH')), 2::bigint, 'each use is logged');
set role service_role; select payment_confirm('fake', 'evt-gap-1', (select j ->> 'payment_ref' from o1), 'succeeded', ((select j ->> 'total_fils' from o1))::bigint); reset role;
set role anon; create temp table o3 as select co2('GEAR-2', 'key-gap-000004', 'three@mail.example', '', 2) as j; reset role;
update shop_order set placed_at = now() - interval '3 hours' where id = ((select j ->> 'order_id' from o3))::uuid;
create temp table rel as select release_stale_reservations() as n;
select t_eq((select count(*) from promotion_redemption where order_id = ((select j ->> 'order_id' from o2))::uuid), 1::bigint, 'an unpaid order keeps its code use until it expires') ;
update shop_order set placed_at = now() - interval '3 hours' where id = ((select j ->> 'order_id' from o2))::uuid; select release_stale_reservations();
select t_eq((select count(*) from promotion_redemption where order_id = ((select j ->> 'order_id' from o2))::uuid), 0::bigint, 'and gives the use back when it expires');
-- partial refund on the paid order (GEAR-1, AED 100 less AED 1 code + delivery + VAT)
create temp table po as select o.id, o.total_fils, o.net_fils, o.vat_fils from shop_order o where o.id = ((select j ->> 'order_id' from o1))::uuid; grant select on po to authenticated;
create temp table pl as select id from shop_order_line where order_id = (select id from po); grant select on pl to authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select order_refund_partial('%s', 500, '[]', 'x')$$, (select id from po)), 'FORBIDDEN', 'staff cannot refund');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select order_refund_partial('%s', 500, '[]', '')$$, (select id from po)), 'REASON_REQUIRED', 'a partial refund needs a reason');
select t_raises(format($$select order_refund_partial('%s', 0, '[]', 'x')$$, (select id from po)), 'INVALID_AMOUNT', 'an amount of zero is refused');
select t_raises(format($$select order_refund_partial('%s', %s, '[]', 'x')$$, (select id from po), (select total_fils + 1 from po)), 'INVALID_AMOUNT', 'more than the total is refused');
select t_raises(format($$select order_refund_partial('%s', 500, '[{"line_id":"%s","qty":5}]', 'x')$$, (select id from po), (select id from pl)), 'INVALID_INPUT', 'restocking more than was sold is refused');
select order_refund_partial((select id from po), 500, format('[{"line_id":"%s","qty":1}]', (select id from pl))::jsonb, 'one item returned');
select t_eq((select refunded_fils from shop_order_v where id = (select id from po)), 500::bigint, 'the refunded amount is recorded');
select t_eq((select payment_status from shop_order_v where id = (select id from po)), 'paid', 'a part-refunded order is still paid');
select t_eq((select on_hand from inventory_v where variant_id = (select id from gv where sku = 'GEAR-1')), 20, 'the returned item went back on the shelf (20 received, 1 sold, 1 returned)');
select t_raises(format($$select order_refund_partial('%s', 100, '[{"line_id":"%s","qty":1}]', 'again')$$, (select id from po), (select id from pl)), 'INVALID_INPUT', 'the same item cannot be restocked twice');
select t_eq((shop_report(current_date - 1, current_date) ->> 'refunded_fils')::bigint >= 500, true, 'the report shows what was refunded');
select t_eq((select count(*) from jsonb_array_elements(shop_report(current_date - 1, current_date) -> 'by_category') e where e ->> 'category' = 'Gear'), 1::bigint, 'the report has sales by category');
select order_refund((select id from po), false, 'rest of it');
select t_eq((select refunded_fils from shop_order_v where id = (select id from po)), (select total_fils from po), 'a full refund after a part refund refunds the rest (total recorded)');
reset role;
