-- Warehouses: a main warehouse per company, transfers between warehouses, the company total never changes, stock held elsewhere cannot be sold.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'p', shop_product_save(null, '{"name_en":"WH widget","status":"active","variants":[{"sku":"WH-1","price_fils":1000}]}');
reset role; create temp table wv as select id from shop_variant where sku = 'WH-1'; grant select on wv to authenticated;
update inventory set on_hand = 50 where variant_id = (select id from wv);
select t_eq((select count(*) from warehouse where is_main), (select count(*) from company), 'every company has one main warehouse');
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'dxb', warehouse_save(null, '{"code":"dxb","name_en":"Dubai store"}');
insert into ids select 'main', id from warehouse_v where is_main;
select t_eq((select code from warehouse_v where id = (select v from ids where k = 'dxb')), 'DXB', 'codes are upper-cased');
select t_raises($$select warehouse_save(null, '{"code":"DXB","name_en":"Again"}')$$, 'DUPLICATE_CODE', 'codes are unique per company');
select t_raises($$select warehouse_save(null, '{"code":"BAD CODE","name_en":"x"}')$$, 'INVALID_INPUT', 'codes are checked');
select t_eq((select qty from warehouse_stock((select id from wv)) where warehouse_id = (select v from ids where k = 'main')), 50, 'all 50 start in the main warehouse');
insert into ids select 'tr', stock_transfer_create(format('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":20}]}', (select v from ids where k = 'main'), (select v from ids where k = 'dxb'), (select id from wv))::jsonb);
select t_eq((select number ~ '^TR-[0-9]{4}-[0-9]{6}$' from stock_transfer_v where id = (select v from ids where k = 'tr')), true, 'numbered TR-year-sequence');
select t_eq((select qty from warehouse_stock((select id from wv)) where warehouse_id = (select v from ids where k = 'main')), 30, 'main now 30');
select t_eq((select qty from warehouse_stock((select id from wv)) where warehouse_id = (select v from ids where k = 'dxb')), 20, 'Dubai 20');
reset role; select t_eq((select on_hand from inventory where variant_id = (select id from wv)), 50, 'company total unchanged'); set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select stock_transfer_create('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":21}]}')$$, (select v from ids where k = 'dxb'), (select v from ids where k = 'main'), (select id from wv)), 'INSUFFICIENT_STOCK', 'cannot move more than the warehouse holds');
select t_raises(format($$select stock_transfer_create('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":1}]}')$$, (select v from ids where k = 'main'), (select v from ids where k = 'main'), (select id from wv)), 'INVALID_INPUT', 'same warehouse refused');
select t_raises(format($$select warehouse_save('%s', '{"active":false}')$$, (select v from ids where k = 'dxb')), 'IN_USE', 'a warehouse holding stock cannot be closed');
select t_raises(format($$select warehouse_save('%s', '{"active":false}')$$, (select v from ids where k = 'main')), 'IN_USE', 'the main warehouse cannot be closed');
select stock_transfer_create(format('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":20}]}', (select v from ids where k = 'dxb'), (select v from ids where k = 'main'), (select id from wv))::jsonb);
select t_eq((select count(*) from warehouse_stock((select id from wv)) where warehouse_id = (select v from ids where k = 'dxb')), 0::bigint, 'an emptied warehouse row disappears');
select warehouse_save((select v from ids where k = 'dxb'), '{"active":false}');
reset role;
-- stock held elsewhere cannot be sold or used from the main warehouse
set role authenticated; set request.jwt.claim.sub = :'mgr';
select warehouse_save((select v from ids where k = 'dxb'), '{"active":true}');
select stock_transfer_create(format('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":45}]}', (select v from ids where k = 'main'), (select v from ids where k = 'dxb'), (select id from wv))::jsonb);
reset role;
select t_raises($$update inventory set on_hand = 10 where variant_id = (select id from wv)$$, 'STOCK_IN_OTHER_WAREHOUSE', 'cannot sell below what other warehouses hold');
update inventory set on_hand = 45 where variant_id = (select id from wv);
select t_eq((select count(*) from stock_transfer_line where transfer_id in (select id from stock_transfer where company_id = (select company_id from inventory where variant_id = (select id from wv)))) >= 3, true, 'lines are kept');
set role authenticated; set request.jwt.claim.sub = :'ro';
select t_raises(format($$select stock_transfer_create('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":1}]}')$$, (select v from ids where k = 'main'), (select v from ids where k = 'dxb'), (select id from wv)), 'FORBIDDEN', 'someone without inventory rights cannot move stock');
select t_eq((select count(*) from stock_transfer_v), 0::bigint, 'no inventory right: no transfers visible');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from warehouse_v where code = 'DXB'), 0::bigint, 'another company sees nothing');
reset role;
-- clean up for later test files
delete from stock_location; delete from stock_transfer; delete from warehouse where code = 'DXB';
update inventory set on_hand = 0 where variant_id = (select id from wv);
