-- Purchasing: separate rights to order, receive and pay; totals and VAT; receiving adds stock; payments only for goods received.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'rep1'::uuid and s.name = 'Buyer') or (p.auth_user_id = :'rep2'::uuid and s.name = 'Stores') or (p.auth_user_id = :'mgr'::uuid and s.name = 'Purchasing manager') on conflict do nothing;
create temp table gv as select id, sku from shop_variant where sku = 'GEAR-1'; grant select on gv to authenticated;
create temp table stock0 as select on_hand from inventory where variant_id = (select id from gv); grant select on stock0 to authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 's1', supplier_save(null, '{"name":"Gulf Beans Trading","trn":"100123456700003","email":"sales@gulfbeans.example","payment_days":45}');
select t_raises($$select supplier_save(null, '{"name":" gulf beans trading "}')$$, 'DUPLICATE_NAME', 'supplier names are unique, ignoring case');
select t_raises($$select supplier_save(null, '{"name":"Bad TRN","trn":"123"}')$$, 'INVALID_INPUT', 'a TRN has 15 digits');
insert into ids select 'po', po_save(null, format('{"supplier_id":"%s","expected_on":"2027-03-01","lines":[{"variant_id":"%s","qty":10,"unit_cost_fils":5000}]}', (select v from ids where k = 's1'), (select id from gv))::jsonb);
select t_eq((select total_fils from purchase_order_v where id = (select v from ids where k = 'po')), 52500::bigint, 'totals: 500.00 goods + 25.00 VAT = 525.00');
select t_eq((select number from purchase_order_v where id = (select v from ids where k = 'po')) ~ '^PO-[0-9]{4}-[0-9]{6}$', true, 'the number is PO-year-sequence');
select t_raises(format($$select po_save(null, '{"supplier_id":"%s","lines":[{"variant_id":"%s","qty":0,"unit_cost_fils":5}]}')$$, (select v from ids where k = 's1'), (select id from gv)), 'INVALID_INPUT', 'a line needs a quantity');
select t_raises(format($$select po_set_status('%s', 'sent', 99)$$, (select v from ids where k = 'po')), 'STALE_VERSION', 'a stale version is refused');
select po_set_status((select v from ids where k = 'po'), 'sent', (select version from purchase_order_v where id = (select v from ids where k = 'po')));
select t_raises(format($$select po_save('%s', '{"note":"x"}')$$, (select v from ids where k = 'po')), 'LOCKED', 'a sent order cannot be edited');
select t_raises(format($$select po_receive('%s', '[]')$$, (select v from ids where k = 'po')), 'FORBIDDEN', 'a buyer cannot receive goods');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from purchase_order_v), 1::bigint, 'stores staff see the orders');
select t_raises($$select supplier_save(null, '{"name":"Nope"}')$$, 'FORBIDDEN', 'but cannot create suppliers');
select t_raises(format($$select po_pay('%s', 100)$$, (select v from ids where k = 'po')), 'FORBIDDEN', 'nor pay');
select t_raises(format($$select po_receive('%s', '[{"line_id":"%s","qty":11}]')$$, (select v from ids where k = 'po'), (select id from purchase_line_v where order_id = (select v from ids where k = 'po'))), 'INVALID_INPUT', 'no more than ordered can be received');
select po_receive((select v from ids where k = 'po'), format('[{"line_id":"%s","qty":4}]', (select id from purchase_line_v where order_id = (select v from ids where k = 'po')))::jsonb);
select t_eq((select status from purchase_order_v where id = (select v from ids where k = 'po')), 'partial', 'a part delivery makes the order partial');
select t_eq((select received_value_fils from purchase_order_v where id = (select v from ids where k = 'po')), 21000::bigint, '4 x 50.00 plus VAT 10.00 = 210.00 received');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select po_pay('%s', 21001)$$, (select v from ids where k = 'po')), 'INVALID_AMOUNT', 'paying more than received is refused');
select po_pay((select v from ids where k = 'po'), 10000, 'bank', 'TRX-1');
select t_eq((select paid_fils from purchase_order_v where id = (select v from ids where k = 'po')), 10000::bigint, 'a payment is recorded');
set request.jwt.claim.sub = :'rep2';
select po_receive((select v from ids where k = 'po'), format('[{"line_id":"%s","qty":6}]', (select id from purchase_line_v where order_id = (select v from ids where k = 'po')))::jsonb);
select t_eq((select status from purchase_order_v where id = (select v from ids where k = 'po')), 'received', 'the rest completes it');
reset role;
select t_eq((select on_hand from inventory where variant_id = (select id from gv)), (select on_hand + 10 from stock0), 'stock went up by 10');
select t_eq((select cost_fils from shop_variant where id = (select id from gv)), 5000::bigint, 'the variant cost follows the last price');
select t_eq((select count(*) from inventory_move where ref = (select number from purchase_order where id = (select v from ids where k = 'po')) and kind = 'receive'), 2::bigint, 'each receipt is a stock move');
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'po2', po_save(null, format('{"supplier_id":"%s","lines":[{"variant_id":"%s","qty":1,"unit_cost_fils":100}]}', (select v from ids where k = 's1'), (select id from gv))::jsonb);
select po_set_status((select v from ids where k = 'po2'), 'cancelled', (select version from purchase_order_v where id = (select v from ids where k = 'po2')));
select t_raises(format($$select po_set_status('%s', 'sent', 99)$$, (select v from ids where k = 'po2')), 'STALE_VERSION', 'a cancelled order is closed');
set request.jwt.claim.sub = :'mgr';
insert into ids select 'po3', po_save(null, format('{"supplier_id":"%s","lines":[{"variant_id":"%s","qty":1,"unit_cost_fils":100}]}', (select v from ids where k = 's1'), (select id from gv))::jsonb);
select t_raises(format($$select po_pay('%s', 1)$$, (select v from ids where k = 'po3')), 'NOTHING_RECEIVED', 'nothing is owed before goods arrive');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from purchase_order_v), 0::bigint, 'a person without the right sees nothing');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from supplier_v), 0::bigint, 'another company sees nothing');
reset role;
