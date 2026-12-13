-- Commerce: catalogue, inventory, pricing and VAT, promotions, public checkout, payment confirmation, orders, refunds, customers, privacy, CRM link, reports, isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select id as a from company where name like 'Gulf%'; grant select on co to anon, authenticated;
create temp table other as select id as b from company where name = 'Other Co'; grant select on other to anon, authenticated;
create temp table u as select auth_user_id, id from user_profile; grant select on u to authenticated;
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select (select id from u where auth_user_id = :'mgr'::uuid), id, (select a from co) from permission_set where name = 'Shop manager' and company_id = (select a from co);
insert into permission_set_assignment (user_id, set_id, company_id) select (select id from u where auth_user_id = :'rep1'::uuid), id, (select a from co) from permission_set where name = 'Shop staff' and company_id = (select a from co);

-- ---------------------------------------------------------------- closed tables, defaults
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises($$select count(*) from shop_order$$, 'permission denied', 'order table is closed to clients');
select t_raises($$select count(*) from inventory$$, 'permission denied', 'so is inventory');
select t_raises($$select payment_confirm('fake', 'e1', 'x', 'succeeded', 1)$$, 'permission denied', 'a signed-in user cannot confirm a payment');
reset role; set role anon;
select t_raises($$select count(*) from shop_variant$$, 'permission denied', 'the public cannot read tables');
select t_raises($$select payment_confirm('fake', 'e1', 'x', 'succeeded', 1)$$, 'permission denied', 'nor can the public confirm a payment');
select t_raises($$select shop_catalog('shop-nothere')$$, 'SHOP_CLOSED', 'an unknown or closed shop is not served');
reset role;
select t_eq((select count(*) from shipping_zone where company_id = (select a from co)), 3::bigint, 'every company starts with UAE shipping zones');
select t_eq((select enabled from shop_setting where company_id = (select a from co)), false, 'the shop starts closed');

-- ---------------------------------------------------------------- catalogue
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'cat', shop_category_save(null, '{"name_en":"Coffee","name_ar":"قهوة"}');
insert into ids select 'cat2', shop_category_save(null, ('{"name_en":"Beans","parent_id":"' || (select v from ids where k = 'cat') || '"}')::jsonb);
select t_raises(format($$select shop_category_save('%s', '{"name_en":"Coffee","parent_id":"%s"}')$$, (select v from ids where k = 'cat'), (select v from ids where k = 'cat2')), 'CATEGORY_CYCLE', 'categories cannot loop');
insert into ids select 'pA', shop_product_save(null, format('{"name_en":"House blend 1kg","name_ar":"خلطة المنزل","category_id":"%s","status":"active","tags":["coffee","beans"],"variants":[{"sku":"HB-1KG","price_fils":10000,"cost_fils":6000,"options":{"size":"1kg"}},{"sku":"HB-250","price_fils":3000,"cost_fils":1800,"options":{"size":"250g"}}]}', (select v from ids where k = 'cat'))::jsonb);
insert into ids select 'pB', shop_product_save(null, '{"name_en":"Limited roast","status":"active","variants":[{"sku":"LR-1","price_fils":5000,"cost_fils":2500}]}');
insert into ids select 'pC', shop_product_save(null, '{"name_en":"Gift card (zero rated sample)","tax_class":"zero","status":"active","variants":[{"sku":"GC-200","price_fils":20000}]}');
insert into ids select 'pD', shop_product_save(null, '{"name_en":"Sample sachet","status":"active","variants":[{"sku":"SS-1","price_fils":310}]}');
insert into ids select 'pDraft', shop_product_save(null, '{"name_en":"Not ready yet","status":"draft","variants":[{"sku":"ND-1","price_fils":1000}]}');
create temp table vr as select v.sku, v.id from shop_variant_v v; grant select on vr to anon, authenticated;
select t_raises($$select shop_product_save(null, '{"name_en":"Dup","variants":[{"sku":"HB-1KG","price_fils":100}]}')$$, 'DUPLICATE_SKU', 'SKUs are unique per company');
select t_raises($$select shop_product_save(null, '{"name_en":"Free","variants":[{"sku":"FREE-1","price_fils":0}]}')$$, 'INVALID_INPUT', 'a price must be above zero');
select t_raises($$select shop_product_save(null, '{"name_en":"Empty","status":"active","variants":[]}')$$, 'NO_VARIANTS', 'an active product needs a variant');
select t_raises($$select shop_product_save(null, '{"name_en":"Bad cmp","variants":[{"sku":"BC-1","price_fils":1000,"compare_at_fils":900}]}')$$, 'INVALID_INPUT', 'a compare-at price must be higher than the price');
select t_eq((select cost_fils from shop_variant_v where sku = 'HB-1KG'), 6000::bigint, 'a shop manager sees cost');
set request.jwt.claim.sub = :'rep1';
select t_eq((select cost_fils from shop_variant_v where sku = 'HB-1KG'), null::bigint, 'shop staff do not see cost (field-level security)');
select t_raises($$select shop_product_save(null, '{"name_en":"No rights"}')$$, 'FORBIDDEN', 'staff cannot create products');
select t_raises(format($$select shop_product_save('%s', '{"name_en":"x","variants":[{"id":"%s","sku":"HB-1KG","price_fils":10000,"cost_fils":1}]}')$$, (select v from ids where k = 'pA'), (select id from vr where sku = 'HB-1KG')), 'FORBIDDEN', 'staff cannot change prices or cost');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from shop_product_v), 0::bigint, 'people without shop rights see no products');
set request.jwt.claim.sub = :'mgr';
select shop_product_save((select v from ids where k = 'pA'), ('{"name_en":"House blend 1kg","version":1,"variants":[{"id":"' || (select id from vr where sku = 'HB-1KG') || '","sku":"HB-1KG","price_fils":10500,"cost_fils":6000},{"id":"' || (select id from vr where sku = 'HB-250') || '","sku":"HB-250","price_fils":3000}]}')::jsonb, 2);
select shop_product_save((select v from ids where k = 'pA'), ('{"name_en":"House blend 1kg","variants":[{"id":"' || (select id from vr where sku = 'HB-1KG') || '","sku":"HB-1KG","price_fils":10000,"cost_fils":6000},{"id":"' || (select id from vr where sku = 'HB-250') || '","sku":"HB-250","price_fils":3000}]}')::jsonb);
select t_raises(format($$select shop_product_save('%s', '{"name_en":"x"}', 1)$$, (select v from ids where k = 'pA')), 'STALE_VERSION', 'a stale product edit is refused');
reset role;
select t_eq((select count(*) from audit_log where object = 'shop_variant' and action = 'update' and (after ->> 'price_fils') = '10500'), 1::bigint, 'a price change is in the audit log');

-- ---------------------------------------------------------------- inventory
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq(stock_adjust((select id from vr where sku = 'HB-1KG'), 10, 'receive', 'first delivery'), 10, 'staff receive stock');
select stock_adjust((select id from vr where sku = 'HB-250'), 20, 'receive'); select stock_adjust((select id from vr where sku = 'LR-1'), 1, 'receive'); select stock_adjust((select id from vr where sku = 'GC-200'), 50, 'receive'); select stock_adjust((select id from vr where sku = 'SS-1'), 100, 'receive');
select stock_adjust((select id from vr where sku = 'ND-1'), 5, 'receive');
select t_raises(format($$select stock_adjust('%s', -3, 'adjust', '')$$, (select id from vr where sku = 'HB-1KG')), 'REASON_REQUIRED', 'an adjustment needs a reason');
select t_raises(format($$select stock_adjust('%s', -30, 'adjust', 'recount')$$, (select id from vr where sku = 'HB-1KG')), 'BELOW_RESERVED', 'stock cannot go below what is reserved (or below zero)');
select stock_adjust((select id from vr where sku = 'HB-1KG'), -1, 'adjust', 'damaged in store');
select t_eq((select on_hand from inventory_v where variant_id = (select id from vr where sku = 'HB-1KG')), 9, 'on hand is 9 after the adjustment');
set request.jwt.claim.sub = :'rep2'; select t_raises(format($$select stock_adjust('%s', 1, 'receive')$$, (select id from vr where sku = 'HB-1KG')), 'FORBIDDEN', 'people without the right cannot');
reset role;

-- ---------------------------------------------------------------- the public storefront
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises($$select shop_settings_save('{"slug":"A"}')$$, 'INVALID_INPUT', 'a slug must be lowercase letters, digits and dashes');
select shop_settings_save('{"slug":"demo-shop","enabled":true,"store_name":"Demo Coffee"}');
reset role; set role anon;
create temp table cat as select shop_catalog('demo-shop') as j; grant select on cat to anon;
select t_eq(jsonb_array_length(((select j from cat) -> 'products')), 4, 'the storefront lists active products only (not the draft)');
select t_eq((select count(*) from jsonb_array_elements((select j from cat) -> 'products') p where p ->> 'name_en' = 'Not ready yet'), 0::bigint, 'draft products are hidden');
select t_eq(position('cost' in (select j::text from cat)), 0, 'no cost appears in the public catalogue');
select t_eq((select (v ->> 'available')::int from jsonb_array_elements((select j from cat) -> 'products') p, jsonb_array_elements(p -> 'variants') v where v ->> 'sku' = 'HB-1KG'), 9, 'availability is shown');
reset role;

-- ---------------------------------------------------------------- pricing, VAT, shipping, promotions
set role authenticated; set request.jwt.claim.sub = :'mgr';
select promotion_save(null, '{"code":"SAVE10","kind":"percent","value":1000}');
select promotion_save(null, '{"code":"MINUS20","kind":"fixed","value":2000,"min_subtotal_fils":5000}');
select promotion_save(null, '{"code":"SHIPFREE","kind":"free_shipping"}');
select promotion_save(null, '{"code":"BIG","kind":"fixed","value":500,"min_subtotal_fils":100000}');
select promotion_save(null, '{"code":"ONCE","kind":"fixed","value":100,"usage_limit":1}');
select promotion_save(null, format('{"code":"FUTURE","kind":"percent","value":500,"starts_at":"%s"}', now() + interval '1 day')::jsonb);
select t_raises($$select promotion_save(null, '{"code":"BAD","kind":"percent","value":20000}')$$, 'INVALID_INPUT', 'a percentage above 100% is refused');
select t_raises($$select promotion_save(null, '{"code":"save10","kind":"fixed","value":1}')$$, 'DUPLICATE_CODE', 'codes are unique regardless of case');
set request.jwt.claim.sub = :'rep1'; select t_raises($$select promotion_save(null, '{"code":"NOPE","kind":"fixed","value":1}')$$, 'FORBIDDEN', 'staff cannot create promotions');
reset role;
create or replace function q(p_lines text, p_code text default '', p_em text default 'dubai') returns jsonb language sql as $$ select shop_quote('demo-shop', p_lines::jsonb, p_code, p_em) $$;
grant execute on function q(text, text, text) to anon;
set role anon;
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG'))) ->> 'total_fils')::bigint, 12075::bigint, '1 x AED 100 + AED 15 shipping + 5% VAT = AED 120.75');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG'))) ->> 'vat_fils')::bigint, 575::bigint, 'VAT is 5% of the net including shipping');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG')), 'save10') ->> 'total_fils')::bigint, 11025::bigint, '10% off is taken before VAT (code is case-insensitive)');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG')), 'MINUS20') ->> 'discount_fils')::bigint, 2000::bigint, 'a fixed amount off');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG')), 'SHIPFREE') ->> 'shipping_fils')::bigint, 0::bigint, 'free shipping code');
select t_eq((q(format('[{"variant_id":"%s","qty":2}]', (select id from vr where sku = 'HB-1KG'))) ->> 'shipping_fils')::bigint, 0::bigint, 'free shipping over the zone threshold');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG')), '', 'fujairah') ->> 'shipping_fils')::bigint, 3000::bigint, 'northern emirates cost more');
select t_eq((q(format('[{"variant_id":"%s","qty":1},{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'GC-200'), (select id from vr where sku = 'HB-1KG'))) ->> 'vat_fils')::bigint, 500::bigint, 'a zero-rated item carries no VAT');
select t_eq((q(format('[{"variant_id":"%s","qty":1},{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'GC-200'), (select id from vr where sku = 'HB-1KG')), 'SAVE10') ->> 'total_fils')::bigint, 27450::bigint, 'a discount is shared between zero-rated and taxable lines before VAT');
select t_eq((q(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'SS-1'))) ->> 'vat_fils')::bigint, 90::bigint, 'half-even rounding: 5% of 1810 is 90.5, rounds to 90');
select t_eq((q(format('[{"variant_id":"%s","qty":1},{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-1KG'), (select id from vr where sku = 'HB-1KG'))) ->> 'subtotal_fils')::bigint, 20000::bigint, 'repeated lines are merged');
select t_raises(format($$select q('[{"variant_id":"%s","qty":1}]', 'NOSUCH')$$, (select id from vr where sku = 'HB-1KG')), 'PROMO_INVALID', 'an unknown code is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":1}]', 'FUTURE')$$, (select id from vr where sku = 'HB-1KG')), 'PROMO_INVALID', 'a code that has not started is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":1}]', 'BIG')$$, (select id from vr where sku = 'HB-1KG')), 'PROMO_MIN', 'a code with a minimum basket is refused below it');
select t_raises(format($$select q('[{"variant_id":"%s","qty":1}]', '', 'narnia')$$, (select id from vr where sku = 'HB-1KG')), 'NO_SHIPPING', 'an unsupported destination is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":0}]')$$, (select id from vr where sku = 'HB-1KG')), 'QTY_INVALID', 'quantity 0 is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":100}]')$$, (select id from vr where sku = 'HB-1KG')), 'QTY_INVALID', 'quantity 100 is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":10}]')$$, (select id from vr where sku = 'HB-1KG')), 'OUT_OF_STOCK', 'more than available is refused');
select t_raises(format($$select q('[{"variant_id":"%s","qty":1}]')$$, (select id from vr where sku = 'ND-1')), 'UNKNOWN_VARIANT', 'a draft product cannot be bought');
select t_raises($$select q('[]')$$, 'INVALID_INPUT', 'an empty basket is refused');
select t_raises($$select q('[{"variant_id":"00000000-0000-0000-0000-0000000000ff","qty":1}]')$$, 'UNKNOWN_VARIANT', 'an unknown variant is refused');
reset role;

-- ---------------------------------------------------------------- checkout (public)
create or replace function co_(p_lines text, p_key text, p_email text default 'buyer@mail.example', p_code text default '', p_em text default 'dubai') returns jsonb language sql as $$
  select checkout_create('demo-shop', jsonb_build_object('lines', p_lines::jsonb, 'code', p_code, 'idempotency_key', p_key, 'customer', jsonb_build_object('name', 'Rana Buyer', 'email', p_email, 'phone', '+971500000300', 'marketing_consent', false),
    'ship_to', jsonb_build_object('emirate', p_em, 'area', 'Marina', 'line1', 'Villa 12, Street 4'))) $$;
grant execute on function co_(text, text, text, text, text) to anon;
set role anon;
create temp table o1 as select co_(format('[{"variant_id":"%s","qty":2}]', (select id from vr where sku = 'HB-1KG')), 'key-order-0001') as j; grant select on o1 to anon, authenticated;
select t_eq((select j ->> 'number' from o1), 'SO-' || extract(year from now())::int || '-000001', 'orders are numbered per company and year');
select t_eq(((select j from o1) ->> 'total_fils')::bigint, 21000::bigint, 'two bags: AED 200 net, free shipping, VAT AED 10, total AED 210');
select t_eq(co_(format('[{"variant_id":"%s","qty":2}]', (select id from vr where sku = 'HB-1KG')), 'key-order-0001') ->> 'number', (select j ->> 'number' from o1), 'the same idempotency key returns the same order (a double click is harmless)');
select t_eq((co_(format('[{"variant_id":"%s","qty":2}]', (select id from vr where sku = 'HB-1KG')), 'key-order-0001') ->> 'repeat')::boolean, true, 'and says it is a repeat');
select t_raises(format($$select co_('[{"variant_id":"%s","qty":1}]', 'short')$$, (select id from vr where sku = 'HB-1KG')), 'INVALID_INPUT', 'an idempotency key is required');
select t_raises(format($$select co_('[{"variant_id":"%s","qty":1}]', 'key-order-0002', 'not-an-email')$$, (select id from vr where sku = 'HB-1KG')), 'INVALID_INPUT', 'the email must look like one');
select t_raises(format($$select co_('[{"variant_id":"%s","qty":8}]', 'key-order-0003')$$, (select id from vr where sku = 'HB-1KG')), 'OUT_OF_STOCK', 'stock held by an unpaid order is not available to others (9 - 2 reserved = 7)');
reset role;
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 2, 'the repeat reserved nothing extra');
select t_eq((select on_hand from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 9, 'on hand is unchanged until payment');
select t_eq((select count(*) from payment_attempt where order_id = ((select j ->> 'order_id' from o1))::uuid), 1::bigint, 'one payment attempt');
-- the last unit of a scarce item: one buyer wins, the other is told it is gone
set role anon;
create temp table o2 as select co_(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'LR-1')), 'key-order-0004', 'second@mail.example', 'ONCE') as j; grant select on o2 to anon, authenticated;
select t_raises(format($$select co_('[{"variant_id":"%s","qty":1}]', 'key-order-0005', 'third@mail.example')$$, (select id from vr where sku = 'LR-1')), 'OUT_OF_STOCK', 'the second buyer of the last unit is refused');
select t_raises(format($$select co_('[{"variant_id":"%s","qty":1}]', 'key-order-0006', 'third@mail.example', 'ONCE')$$, (select id from vr where sku = 'HB-250')), 'PROMO_INVALID', 'a single-use code cannot be used twice');
reset role;
select t_eq((select count(*) from shop_customer where lower(email) = 'buyer@mail.example'), 1::bigint, 'a customer is created from the order');
set role anon;
create temp table o3 as select co_(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'HB-250')), 'key-order-0007') as j; grant select on o3 to anon, authenticated;
reset role;
select t_eq((select count(*) from shop_customer where lower(email) = 'buyer@mail.example'), 1::bigint, 'the same email is the same customer');

-- ---------------------------------------------------------------- payment confirmation (server only)
create temp table pr as select (j ->> 'order_id')::uuid oid, j ->> 'payment_ref' ref, (j ->> 'total_fils')::bigint total, 1 n from o1 union all select (j ->> 'order_id')::uuid, j ->> 'payment_ref', (j ->> 'total_fils')::bigint, 2 from o2 union all select (j ->> 'order_id')::uuid, j ->> 'payment_ref', (j ->> 'total_fils')::bigint, 3 from o3;
grant select on pr to authenticated;
select t_eq(payment_confirm('fake', 'evt-1', (select ref from pr where n = 1), 'failed', 0), 'failed', 'a failed payment is recorded');
select t_eq((select payment_status from shop_order where id = (select oid from pr where n = 1)), 'failed', 'the order shows the failed payment');
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 2, 'but the stock stays reserved so the shopper can try again');
select t_eq(payment_confirm('fake', 'evt-2', (select ref from pr where n = 1), 'succeeded', 1), 'amount_mismatch', 'a payment of the wrong amount is not accepted');
select t_eq((select status from shop_order where id = (select oid from pr where n = 1)), 'pending_payment', 'and the order stays unpaid');
select t_eq(payment_confirm('fake', 'evt-3', 'pay_unknown', 'succeeded', 1), 'unknown_payment', 'an unknown reference is ignored');
select t_eq(payment_confirm('fake', 'evt-4', (select ref from pr where n = 1), 'succeeded', (select total from pr where n = 1)), 'paid', 'the right amount marks it paid');
select t_eq((select on_hand from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 7, 'stock is taken: 9 - 2');
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 0, 'and the reservation is released');
select t_eq(payment_confirm('fake', 'evt-4', (select ref from pr where n = 1), 'succeeded', (select total from pr where n = 1)), 'duplicate', 'the same webhook twice changes nothing');
select t_eq(payment_confirm('fake', 'evt-5', (select ref from pr where n = 1), 'succeeded', (select total from pr where n = 1)), 'already_paid', 'a second success event for a paid order changes nothing');
select t_eq((select on_hand from inventory where variant_id = (select id from vr where sku = 'HB-1KG')), 7, 'stock was taken only once');
select t_eq((select count(*) from inventory_move where kind = 'sale' and ref = (select number from shop_order where id = (select oid from pr where n = 1))), 1::bigint, 'one sale entry in the stock ledger');
select payment_confirm('fake', 'evt-6', (select ref from pr where n = 2), 'succeeded', (select total from pr where n = 2));

-- ---------------------------------------------------------------- staff handle orders
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from shop_order_v), 3::bigint, 'staff see the orders');
select t_raises(format($$select order_set_status('%s', 'packed', 99)$$, (select oid from pr where n = 1)), 'STALE_VERSION', 'a stale update is refused');
select t_raises(format($$select order_set_status('%s', 'delivered', 2)$$, (select oid from pr where n = 1)), 'INVALID_TRANSITION', 'cannot jump from paid to delivered');
select order_set_status((select oid from pr where n = 1), 'packed', 2);
select t_raises(format($$select order_set_status('%s', 'shipped', 3)$$, (select oid from pr where n = 1)), 'TRACKING_REQUIRED', 'shipping needs a tracking number');
select order_set_status((select oid from pr where n = 1), 'shipped', 3, '{"carrier":"Local courier","tracking":"LC123456"}');
select t_eq((select tracking from fulfilment_v where order_id = (select oid from pr where n = 1)), 'LC123456', 'the tracking number is kept');
select order_set_status((select oid from pr where n = 1), 'delivered', 4);
select t_eq((select status from shop_order_v where id = (select oid from pr where n = 1)), 'delivered', 'delivered');
select t_eq((select count(*) from order_event_v where order_id = (select oid from pr where n = 1)), 7::bigint, 'every step is on the order timeline (placed, failed payment, mismatch, paid, packed, shipped, delivered)');
select t_raises(format($$select order_refund('%s', true, 'damaged')$$, (select oid from pr where n = 1)), 'FORBIDDEN', 'staff cannot refund');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from shop_order_v), 0::bigint, 'people without the right see no orders');
select t_raises(format($$select order_set_status('%s', 'packed', 1)$$, (select oid from pr where n = 2)), 'FORBIDDEN', 'and cannot change them');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select order_refund('%s', true, '')$$, (select oid from pr where n = 1)), 'REASON_REQUIRED', 'a refund needs a reason');
select order_refund((select oid from pr where n = 1), true, 'customer returned both bags');
select t_eq((select payment_status from shop_order_v where id = (select oid from pr where n = 1)), 'refunded', 'the refund is recorded');
select t_eq((select status from shop_order_v where id = (select oid from pr where n = 1)), 'refunded', 'and the order shows refunded');
select t_eq((select on_hand from inventory_v where variant_id = (select id from vr where sku = 'HB-1KG')), 9, 'restocking put the two bags back');
select t_raises(format($$select order_refund('%s', true, 'again')$$, (select oid from pr where n = 1)), 'INVALID_STATE', 'a refund happens once');
-- cancel a paid order: stock returns, money is owed until refunded
select order_set_status((select oid from pr where n = 2), 'cancelled', 2, '{"note":"customer asked"}');
select t_eq((select payment_status from shop_order_v where id = (select oid from pr where n = 2)), 'refund_due', 'cancelling a paid order marks the refund as due');
select t_eq((select on_hand from inventory_v where variant_id = (select id from vr where sku = 'LR-1')), 1, 'and returns the unit to stock');
select order_refund((select oid from pr where n = 2), false, 'refunded to card');
select t_eq((select on_hand from inventory_v where variant_id = (select id from vr where sku = 'LR-1')), 1, 'refunding without restock does not add stock twice');
select t_eq((select status from shop_order_v where id = (select oid from pr where n = 2)), 'cancelled', 'a cancelled order stays cancelled after its refund');
-- cancel an unpaid order: reservation and the promotion use are given back
select t_eq((select used_count from promotion_v where code = 'ONCE'), 1, 'the single-use code was counted when order 2 was placed');
reset role;
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-250')), 1, 'order 3 holds one small bag');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select order_set_status((select oid from pr where n = 3), 'cancelled', 1);
select t_eq((select reserved from inventory_v where variant_id = (select id from vr where sku = 'HB-250')), 0, 'cancelling an unpaid order releases the reservation');
reset role;

-- stale reservations and a late payment
set role anon;
create temp table o4 as select co_(format('[{"variant_id":"%s","qty":3}]', (select id from vr where sku = 'HB-250')), 'key-order-0008', 'late@mail.example') as j; grant select on o4 to authenticated;
reset role;
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-250')), 3, 'three reserved');
update shop_order set placed_at = now() - interval '2 hours' where id = ((select j ->> 'order_id' from o4))::uuid;
select t_eq(release_stale_reservations(), 1, 'the sweep cancels the unpaid order after the reservation time');
select t_eq((select reserved from inventory where variant_id = (select id from vr where sku = 'HB-250')), 0, 'and releases the stock');
select t_eq(payment_confirm('fake', 'evt-late', (select j ->> 'payment_ref' from o4), 'succeeded', ((select j ->> 'total_fils' from o4))::bigint), 'refund_due', 'a payment that arrives after the order lapsed is marked refund due, not shipped');
select t_eq((select on_hand from inventory where variant_id = (select id from vr where sku = 'HB-250')), 20, 'and takes no stock');
set role anon; select t_raises($$select release_stale_reservations()$$, 'permission denied', 'only the server can run the sweep'); reset role;

-- ---------------------------------------------------------------- customer lookup by the shopper
set role anon;
select t_eq(order_lookup('demo-shop', (select j ->> 'number' from o1), 'BUYER@mail.example') ->> 'status', 'refunded', 'a shopper sees their order with the number and email');
select t_raises(format($$select order_lookup('demo-shop', '%s', 'someone@else.example')$$, (select j ->> 'number' from o1)), 'NOT_FOUND', 'a wrong email finds nothing');
reset role;

-- a delivery zone must name at least one emirate (an empty list used to slip through the check)
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises($$select shipping_zone_save(null, '{"name_en":"Nowhere","emirates":[],"rate_fils":100}')$$, 'INVALID_INPUT', 'a delivery zone with no emirates is refused');
reset role;

-- ---------------------------------------------------------------- customers: export, erase, CRM link
set role anon;
create temp table o5 as select co_(format('[{"variant_id":"%s","qty":1}]', (select id from vr where sku = 'SS-1')), 'key-order-0009') as j;
reset role;
set role authenticated; set request.jwt.claim.sub = :'mgr';
create temp table cu as select id, email from shop_customer_v where lower(email) = 'buyer@mail.example'; grant select on cu to authenticated;
select t_eq(shop_customer_export((select id from cu)) -> 'customer' ->> 'email', 'buyer@mail.example', 'a customer can be exported');
select t_raises(format($$select shop_customer_anonymise('%s')$$, (select id from cu)), 'OPEN_ORDERS', 'customers with open orders cannot be erased yet');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select shop_customer_anonymise('%s')$$, (select id from cu)), 'FORBIDDEN', 'staff cannot erase customers');
-- the CRM link is off by default
set request.jwt.claim.sub = :'mgr';
create temp table ct as select record_create('contact', '{"last_name":"Buyer","first_name":"Rana","email":"buyer@mail.example"}') as id; grant select on ct to authenticated;
select t_raises(format($$select shop_link_contact('%s', '%s')$$, (select id from cu), (select id from ct)), 'LINK_DISABLED', 'linking orders to CRM contacts is off until the company switches it on');
select t_eq(crm_contact_orders((select id from ct)), '[]'::jsonb, 'and no orders show on the contact');
reset role;
update company set settings = settings || '{"commerce_crm_link": true}' where id = (select a from co);
select t_eq((select count(*) from audit_log where object = 'company' and company_id = (select a from co)), 1::bigint, 'a change to company settings is audited (this used to fail: the audit trigger assumed a company_id column)');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select shop_link_contact((select id from cu), (select id from ct));
select t_eq(jsonb_array_length(crm_contact_orders((select id from ct))), 3, 'once linked, the contact shows the customer''s orders');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select crm_contact_orders('%s')$$, (select id from ct)), 'FORBIDDEN', 'a person without order rights cannot see them');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select shop_link_contact('%s', '%s')$$, (select id from cu), (select id from ct)), 'FORBIDDEN', 'staff cannot make links');
set request.jwt.claim.sub = :'mgr';
select shop_link_contact((select id from cu), null);
select t_eq(crm_contact_orders((select id from ct)), '[]'::jsonb, 'removing the link removes the orders from the contact');
reset role;
select t_eq((select count(*) from audit_log where object = 'shop_customer' and note like '%CRM%'), 2::bigint, 'linking and unlinking are in the audit log');
-- finish the customer's open orders then erase
update shop_order set status = 'delivered' where customer_id = (select id from cu) and status in ('pending_payment', 'paid', 'packed', 'shipped');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select shop_customer_anonymise((select id from cu));
select t_eq((select name from shop_customer_v where id = (select id from cu)), 'Deleted customer', 'the customer is anonymised');
select t_eq((select ship_to from shop_order_v where id = (select oid from pr where n = 1)), '{}'::jsonb, 'delivery addresses are removed from their orders');
select t_eq((select total_fils from shop_order_v where id = (select oid from pr where n = 1)), 21000::bigint, 'but the order and its totals stay');
reset role;
select t_eq((select count(*) from audit_log where object = 'shop_order' and record_id in (select id from shop_order where customer_id = (select id from cu)) and (coalesce(after::text, '') like '%Villa 12%' or coalesce(before::text, '') like '%Villa 12%')), 0::bigint, 'old audit entries no longer hold the address');
select t_eq((select count(*) from audit_log where object = 'shop_customer' and (coalesce(after::text, '') like '%buyer@mail%')), 0::bigint, 'nor the email');

-- ---------------------------------------------------------------- reports
set role anon;
create temp table o6 as select co_(format('[{"variant_id":"%s","qty":2}]', (select id from vr where sku = 'HB-250')), 'key-order-0010', 'report@mail.example') as j;
reset role;
select payment_confirm('fake', 'evt-o6', (select j ->> 'payment_ref' from o6), 'succeeded', ((select j ->> 'total_fils' from o6))::bigint);
create temp table paid_totals as select count(*) filter (where paid_at is not null) n, coalesce(sum(net_fils) filter (where payment_status = 'paid'), 0)::bigint net, coalesce(sum(vat_fils) filter (where payment_status = 'paid'), 0)::bigint vat,
  (select sum(i.on_hand::bigint * coalesce(v.cost_fils, 0))::bigint from inventory i join shop_variant v on v.id = i.variant_id where i.company_id = (select a from co)) stock from shop_order where company_id = (select a from co);
grant select on paid_totals to authenticated;
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_eq(shop_report(current_date - 1, current_date) -> 'orders', to_jsonb((select n from paid_totals)), 'the report counts orders paid in the period');
select t_eq((shop_report(current_date - 1, current_date) ->> 'revenue_net_fils')::bigint, (select net from paid_totals), 'revenue counts only orders still paid (refunds excluded)');
select t_eq((shop_report(current_date - 1, current_date) ->> 'vat_fils')::bigint, (select vat from paid_totals), 'VAT collected matches');
select t_eq(shop_report(current_date - 1, current_date) -> 'by_product' -> 0 ->> 'sku', 'HB-250', 'sales by product');
select t_eq((shop_report(current_date - 1, current_date) -> 'stock_value_cost_fils')::bigint, (select stock from paid_totals), 'stock value uses cost (visible to cost readers)');
select t_raises($$select shop_report(current_date, current_date - 5)$$, 'INVALID_INPUT', 'a reversed range is refused');
set request.jwt.claim.sub = :'rep1'; select t_raises($$select shop_report(current_date - 1, current_date)$$, 'FORBIDDEN', 'staff without the report right cannot run reports');
reset role;

-- ---------------------------------------------------------------- tenant isolation
set role authenticated; set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from shop_order_v), 0::bigint, 'another company sees none of the orders');
select t_eq((select count(*) from shop_product_v), 0::bigint, 'nor products');
select t_raises(format($$select order_set_status('%s', 'packed', 1)$$, (select oid from pr where n = 3)), 'NOT_FOUND', 'cannot change our orders');
select t_raises(format($$select stock_adjust('%s', 5, 'receive')$$, (select id from vr where sku = 'HB-1KG')), 'NOT_FOUND', 'cannot touch our stock');
reset role; set role anon;
select t_raises(format($$select shop_quote('shop-%s', '[{"variant_id":"%s","qty":1}]', '', 'dubai')$$, substr(replace((select b::text from other), '-', ''), 1, 8), (select id from vr where sku = 'HB-1KG')), 'SHOP_CLOSED', 'the other company shop is closed by default');
reset role;
