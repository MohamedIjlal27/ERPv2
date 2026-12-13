-- Manufacturing: bills of materials, production orders, stock in and out, cost, separate rights.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'rep1'::uuid and s.name = 'Production planner') or (p.auth_user_id = :'rep2'::uuid and s.name = 'Production floor') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'fin', shop_product_save(null, '{"name_en":"Mfg gift box","status":"active","variants":[{"sku":"MF-BOX","price_fils":20000}]}');
insert into ids select 'c1', shop_product_save(null, '{"name_en":"Mfg beans","status":"active","variants":[{"sku":"MF-BEAN","price_fils":3000}]}');
insert into ids select 'c2', shop_product_save(null, '{"name_en":"Mfg tin","status":"active","variants":[{"sku":"MF-TIN","price_fils":500}]}');
reset role; create temp table mv as select sku, id from shop_variant where sku like 'MF-%'; grant select on mv to authenticated;
update shop_variant set cost_fils = 1000 where sku = 'MF-BEAN'; update shop_variant set cost_fils = 200 where sku = 'MF-TIN';
update inventory set on_hand = 100 where variant_id in (select id from mv where sku in ('MF-BEAN', 'MF-TIN')); update inventory set on_hand = 0 where variant_id = (select id from mv where sku = 'MF-BOX');
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'bom', bom_save(null, format('{"variant_id":"%s","yield_qty":2,"lines":[{"variant_id":"%s","qty":3},{"variant_id":"%s","qty":1}]}', (select id from mv where sku = 'MF-BOX'), (select id from mv where sku = 'MF-BEAN'), (select id from mv where sku = 'MF-TIN'))::jsonb);
select t_raises(format($$select bom_save(null, '{"variant_id":"%s","lines":[{"variant_id":"%s","qty":1}]}')$$, (select id from mv where sku = 'MF-BOX'), (select id from mv where sku = 'MF-BEAN')), 'DUPLICATE_BOM', 'one active recipe per finished item');
select t_raises(format($$select bom_save(null, '{"variant_id":"%s","lines":[{"variant_id":"%s","qty":1}]}')$$, (select id from mv where sku = 'MF-TIN'), (select id from mv where sku = 'MF-TIN')), 'INVALID_INPUT', 'an item cannot be its own component');
select t_raises(format($$select bom_save(null, '{"variant_id":"%s","lines":[]}')$$, (select id from mv where sku = 'MF-TIN')), 'INVALID_INPUT', 'a recipe needs components');
insert into ids select 'mo', production_save(null, format('{"bom_id":"%s","runs":5,"planned_on":"2027-04-01"}', (select v from ids where k = 'bom'))::jsonb);
select t_eq((select number from production_order_v where id = (select v from ids where k = 'mo')) ~ '^MO-[0-9]{4}-[0-9]{6}$', true, 'numbered MO-year-sequence');
select t_raises(format($$select production_complete('%s')$$, (select v from ids where k = 'mo')), 'FORBIDDEN', 'the planner cannot confirm production');
select production_set_status((select v from ids where k = 'mo'), 'released', (select version from production_order_v where id = (select v from ids where k = 'mo')));
select t_raises(format($$select bom_save('%s', '{"lines":[{"variant_id":"%s","qty":2}]}')$$, (select v from ids where k = 'bom'), (select id from mv where sku = 'MF-BEAN')), 'IN_USE', 'a recipe in a live production order is not changed');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select bom_save(null, '{}')$$, 'FORBIDDEN', 'the floor cannot plan');
select production_complete((select v from ids where k = 'mo'));
select t_eq((select status || '/' || produced_qty from production_order_v where id = (select v from ids where k = 'mo')), 'done/10', '5 runs of 2 make 10');
select t_eq((select cost_fils from production_order_v where id = (select v from ids where k = 'mo')), 5::bigint * (3 * 1000 + 200), 'components cost 5 x (3 x 10.00 + 2.00) = 160.00');
reset role;
select t_eq((select on_hand from inventory where variant_id = (select id from mv where sku = 'MF-BEAN')), 85, 'beans: 100 - 15');
select t_eq((select on_hand from inventory where variant_id = (select id from mv where sku = 'MF-TIN')), 95, 'tins: 100 - 5');
select t_eq((select on_hand from inventory where variant_id = (select id from mv where sku = 'MF-BOX')), 10, 'boxes: 0 + 10');
select t_eq((select cost_fils from shop_variant where sku = 'MF-BOX'), 1600::bigint, 'the box now costs 160.00 / 10 = 16.00 each');
select t_eq((select count(*) from inventory_move where ref = (select number from production_order where id = (select v from ids where k = 'mo'))), 3::bigint, 'three stock moves: two out, one in');
set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select production_complete('%s')$$, (select v from ids where k = 'mo')), 'INVALID_STATE', 'a finished order cannot be run again');
set request.jwt.claim.sub = :'rep1';
insert into ids select 'mo2', production_save(null, format('{"bom_id":"%s","runs":1000}', (select v from ids where k = 'bom'))::jsonb);
select production_set_status((select v from ids where k = 'mo2'), 'released', (select version from production_order_v where id = (select v from ids where k = 'mo2')));
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select production_complete('%s')$$, (select v from ids where k = 'mo2')), 'SHORT_OF_STOCK', 'not enough components: refused, nothing taken');
reset role;
select t_eq((select on_hand from inventory where variant_id = (select id from mv where sku = 'MF-BEAN')), 85, 'and the stock is untouched');
set role authenticated; set request.jwt.claim.sub = :'rep1';
select production_set_status((select v from ids where k = 'mo2'), 'cancelled', (select version from production_order_v where id = (select v from ids where k = 'mo2')));
select t_raises(format($$select production_save('%s', '{"runs":2}')$$, (select v from ids where k = 'mo2')), 'LOCKED', 'a cancelled order is closed');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from bom_v), 0::bigint, 'a person without the right sees no recipes');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from production_order_v), 0::bigint, 'another company sees nothing');
reset role;
