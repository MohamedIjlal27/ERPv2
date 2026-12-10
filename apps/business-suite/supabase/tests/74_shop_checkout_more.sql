-- Weight tiers, express, cash on delivery, stacking and buy-X-get-Y. The numbers are the same as in src/core/commerce.test.ts.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set ro '00000000-0000-0000-0000-000000000f01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table sl as select slug s from shop_setting where company_id = (select id from company where name like 'Gulf%'); grant select on sl to anon, authenticated;
create temp table sh0 as select company_id, enabled from shop_setting; update shop_setting set enabled = true where company_id = (select id from company where name like 'Gulf%');
create or replace function q2(p_lines text, p_code text default '', p_em text default 'umm_al_quwain', p_method text default 'standard', p_cod boolean default false) returns jsonb language sql as $$ select shop_quote((select s from sl), p_lines::jsonb, p_code, p_em, p_method, p_cod) $$;
create or replace function sq(p text) returns text language sql as $$ select (select v::text from ids where k = p) $$;
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'beans', shop_product_save(null, '{"name_en":"Tier beans","status":"active","variants":[{"sku":"TB-1","price_fils":10000,"weight_g":500}]}');
insert into ids select 'machine', shop_product_save(null, '{"name_en":"Tier machine","status":"active","variants":[{"sku":"TM-1","price_fils":50000,"weight_g":8000}]}');
reset role; create temp table vv as select sku, id from shop_variant where sku in ('TB-1', 'TM-1'); grant select on vv to authenticated, anon;
create temp table lv as select (select id from vv where sku = 'TB-1') b, (select id from vv where sku = 'TM-1') m; grant select on lv to anon, authenticated;
create or replace function co(p_key text, p_qty int) returns jsonb language sql as $$ select checkout_create((select s from sl), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('variant_id', (select b from lv), 'qty', p_qty)), 'code', '', 'idempotency_key', p_key, 'payment_method', 'cod',
  'customer', jsonb_build_object('name', 'Cod Buyer', 'email', 'cod@buyer.example', 'phone', '+971500000400'), 'ship_to', jsonb_build_object('emirate', 'umm_al_quwain', 'line1', 'Villa 4'))) $$;
set role authenticated; set request.jwt.claim.sub = :'mgr';
select stock_adjust((select id from vv where sku = 'TB-1'), 50, 'receive'); select stock_adjust((select id from vv where sku = 'TM-1'), 50, 'receive');
select shipping_zone_save(null, '{"name_en":"Tiered","emirates":["umm_al_quwain"],"rate_fils":1500,"free_over_fils":100000,"weight_tiers":[{"up_to_g":1000,"rate_fils":1000},{"up_to_g":5000,"rate_fils":2000}],"express_extra_fils":2500,"cod_fee_fils":1000,"cod_max_fils":60000}');
select t_raises($$select shipping_zone_save(null, '{"name_en":"Bad","emirates":["dubai"],"rate_fils":1,"weight_tiers":[{"up_to_g":0,"rate_fils":5}]}')$$, 'INVALID_INPUT', 'a weight tier needs a limit of at least 1 gram');
select promotion_save(null, '{"code":"TEN","kind":"percent","value":1000,"stackable":true}'); select promotion_save(null, '{"code":"FIVE","kind":"fixed","value":500,"stackable":true}'); select promotion_save(null, '{"code":"SOLO","kind":"percent","value":2000}');
select t_raises($$select promotion_save(null, '{"code":"BAD","kind":"bogo","value":0}')$$, 'INVALID_INPUT', 'buy-X-get-Y needs its quantities and its item');
select promotion_save(null, format('{"code":"B2G1","kind":"bogo","value":0,"buy_qty":2,"get_qty":1,"variant_id":"%s"}', (select id from vv where sku = 'TB-1'))::jsonb);
set role anon;
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select b from lv))) ->> 'shipping_fils')::int, 1000, 'tier 1: 500 g costs 1000');
select t_eq((q2(format('[{"variant_id":"%s","qty":4}]', (select b from lv))) ->> 'shipping_fils')::int, 2000, 'tier 2: 2 kg costs 2000');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select m from lv))) ->> 'shipping_fils')::int, 2000, 'heavier than the last tier pays the last tier');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select b from lv)), '', 'fujairah') ->> 'shipping_fils')::int, 3000, 'a zone without tiers keeps its flat rate');
select t_eq((q2(format('[{"variant_id":"%s","qty":2}]', (select m from lv))) ->> 'shipping_fils')::int, 0, 'free over the threshold');
select t_eq((q2(format('[{"variant_id":"%s","qty":2}]', (select m from lv)), '', 'umm_al_quwain', 'express') ->> 'shipping_fils')::int, 2500, 'express still costs its extra when delivery is free');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select b from lv)), '', 'umm_al_quwain', 'express') ->> 'shipping_fils')::int, 3500, 'express adds to the tier rate');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select b from lv)), '', 'umm_al_quwain', 'express') ->> 'eta_max')::int, 1, 'and arrives in one day');
select t_raises(format($$select q2('[{"variant_id":"%s","qty":1}]', '', 'fujairah', 'express')$$, (select b from lv)), 'METHOD_UNAVAILABLE', 'no express where the zone has none');
select t_raises(format($$select q2('[{"variant_id":"%s","qty":1}]', '', 'umm_al_quwain', 'teleport')$$, (select b from lv)), 'INVALID_INPUT', 'an unknown method is refused');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select b from lv)), '', 'umm_al_quwain', 'standard', true) ->> 'total_fils')::int, 12600, 'cash on delivery: fee 10.00 before VAT, total 126.00');
select t_raises(format($$select q2('[{"variant_id":"%s","qty":2}]', '', 'umm_al_quwain', 'standard', true)$$, (select m from lv)), 'COD_LIMIT', 'cash on delivery has an order limit');
select t_raises(format($$select q2('[{"variant_id":"%s","qty":1}]', '', 'fujairah', 'standard', true)$$, (select b from lv)), 'COD_UNAVAILABLE', 'and is not offered in every zone');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select m from lv)), 'ten, five') ->> 'discount_fils')::int, 5450, 'stacking: codes apply alphabetically: 5.00 off, then 10% of the rest');
select t_raises(format($$select q2('[{"variant_id":"%s","qty":1}]', 'ten,solo')$$, (select m from lv)), 'PROMO_NOT_STACKABLE', 'a code that does not allow stacking is refused with another');
select t_eq((q2(format('[{"variant_id":"%s","qty":1}]', (select m from lv)), 'solo') ->> 'discount_fils')::int, 10000, 'alone it works');
select t_eq((q2(format('[{"variant_id":"%s","qty":3}]', (select b from lv)), 'b2g1') ->> 'discount_fils')::int, 10000, 'buy 2 get 1: three items, one free');
select t_eq((q2(format('[{"variant_id":"%s","qty":2}]', (select b from lv)), 'b2g1') ->> 'discount_fils')::int, 0, 'two items: none free');
select t_eq((q2(format('[{"variant_id":"%s","qty":6}]', (select b from lv)), 'b2g1') ->> 'discount_fils')::int, 20000, 'six items: two free');
select t_eq((q2(format('[{"variant_id":"%s","qty":3}]', (select m from lv)), 'b2g1') ->> 'discount_fils')::int, 0, 'the offer is for its own item only');
-- cash on delivery orders
select t_eq((co('cod-key-0001', 1) ->> 'cod')::boolean, true, 'a cash-on-delivery order needs no payment page');
reset role;
select t_eq((select status || '/' || payment_status || '/' || stock_state from shop_order where idempotency_key = 'cod-key-0001'), 'paid/cod_pending/sold', 'it is confirmed at once, payment pending, stock sold');
select t_eq((select count(*) from payment_attempt where order_id = (select id from shop_order where idempotency_key = 'cod-key-0001')), 0::bigint, 'with no payment attempt');
select t_eq((select on_hand from inventory where variant_id = (select b from lv)), 49, 'the stock is taken now');
select t_eq((select count(*) from email_event where kind = 'order_confirmed' and to_email = 'cod@buyer.example'), 1::bigint, 'the customer gets an order-received email');
create temp table cod1 as select id, version from shop_order where idempotency_key = 'cod-key-0001'; grant select on cod1 to authenticated;
set role authenticated; set request.jwt.claim.sub = :'mgr';
select order_set_status((select id from cod1), 'packed', (select version from cod1));
select order_set_status((select id from cod1), 'shipped', (select version from cod1) + 1, '{"tracking":"TRK-1","carrier":"Aramex"}');
select order_set_status((select id from cod1), 'delivered', (select version from cod1) + 2);
reset role;
select t_eq((select payment_status from shop_order where id = (select id from cod1)), 'paid', 'delivering a cash-on-delivery order records the cash as collected');
select t_eq((select paid_at is not null from shop_order where id = (select id from cod1)), true, 'with the date');
select t_eq((select count(*) from order_event where order_id = (select id from cod1) and kind = 'cod_collected'), 1::bigint, 'and an event');
set role anon; select co('cod-key-0002', 2); reset role;
create temp table cod2 as select id, version from shop_order where idempotency_key = 'cod-key-0002'; grant select on cod2 to authenticated;
set role authenticated; set request.jwt.claim.sub = :'mgr';
select order_set_status((select id from cod2), 'cancelled', (select version from cod2));
reset role;
select t_eq((select payment_status from shop_order where id = (select id from cod2)), 'unpaid', 'cancelling before shipping owes nothing back: payment stays unpaid');
select t_eq((select on_hand from inventory where variant_id = (select b from lv)), 49, 'and the stock goes back');
set role authenticated; set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from shop_order_v), 0::bigint, 'a person without the right sees no orders');
reset role;
update shop_setting s set enabled = o.enabled from sh0 o where o.company_id = s.company_id;

-- saved carts of signed-in shoppers
create temp table cart_cust as select id, company_id from shop_customer where email = 'cod@buyer.example' limit 1;
update shop_customer set auth_user_id = '00000000-0000-0000-0000-0000000000c9' where id = (select id from cart_cust);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000c9') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c9';
select customer_cart_save(format('[{"variant_id":"%s","qty":2}]', (select b from lv))::jsonb, 'TEN');
select t_eq(customer_cart_get() -> 'lines' -> 0 ->> 'qty', '2', 'a signed-in shopper''s cart is kept');
select t_eq(customer_cart_get() ->> 'code', 'TEN', 'with its code');
select t_raises($$select customer_cart_save('[{"variant_id":"nope","qty":1}]')$$, 'INVALID_INPUT', 'a bad line is refused');
select t_raises(format($$select customer_cart_save('[{"variant_id":"%s","qty":500}]')$$, (select b from lv)), 'INVALID_INPUT', 'so is a silly quantity');
set request.jwt.claim.sub = :'mgr';
select t_raises($$select customer_cart_get()$$, 'FORBIDDEN', 'staff are not shoppers: no cart');
reset role;
select t_eq((select count(*) from shop_cart), 1::bigint, 'one cart');
update shop_customer set anonymised_at = now() where id = (select id from cart_cust);
select t_eq((select count(*) from shop_cart), 0::bigint, 'erasing the shopper deletes the cart');

-- public product photos
reset role;
insert into attachment (company_id, parent_type, parent_id, name, mime, size_bytes, sha256, storage_key) select company_id, 'shop_product', (select v from ids where k = 'beans'), 'photo.png', 'image/png', 100, repeat('a', 64), 'co/photo-1' from shop_product where id = (select v from ids where k = 'beans');
insert into attachment (company_id, parent_type, parent_id, name, mime, size_bytes, sha256, storage_key) select company_id, 'shop_product', (select v from ids where k = 'machine'), 'sheet.pdf', 'application/pdf', 100, repeat('b', 64), 'co/sheet-1' from shop_product where id = (select v from ids where k = 'machine');
update shop_setting set enabled = true where company_id = (select id from company where name like 'Gulf%');
set role anon;
select t_eq((select storage_key from shop_product_image((select s from sl), (select v from ids where k = 'beans'))), 'co/photo-1', 'the first image of an active product is public');
select t_eq((select count(*) from shop_product_image((select s from sl), (select v from ids where k = 'machine'))), 0::bigint, 'a PDF is never served as a photo');
select t_eq((select count(*) > 0 from jsonb_array_elements(shop_catalog((select s from sl)) -> 'products') p where p ->> 'image_url' like '/shop-image/%'), true, 'the catalogue points to the photo');
reset role;
update shop_setting set enabled = false where company_id = (select id from company where name like 'Gulf%');
set role anon;
select t_raises($$select * from shop_product_image('nope-shop', gen_random_uuid())$$, 'SHOP_CLOSED', 'a closed or unknown shop serves nothing');
reset role;
update shop_setting s set enabled = o.enabled from sh0 o where o.company_id = s.company_id;
