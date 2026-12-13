-- Shop completion: low-stock alerts.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table inv0 as select variant_id, on_hand, reserved, low_stock_at from inventory;
update inventory set on_hand = 2, reserved = 0, low_stock_at = 3 where variant_id = (select id from shop_variant where sku = 'GEAR-1');
delete from notification where kind = 'shop_low_stock'; delete from email_event where kind = 'low_stock';
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_eq((shop_low_stock_notify('2027-01-01') >= 1), true, 'people who manage stock are told');
select t_eq(shop_low_stock_notify('2027-01-01'), 0, 'once a day: a second run tells nobody again');
select t_eq((shop_low_stock_notify('2027-01-02') >= 1), true, 'and again the next day');
set request.jwt.claim.sub = :'ro';
select t_raises($$select shop_low_stock_notify('2027-01-03')$$, 'FORBIDDEN', 'others cannot run it');
reset role;
select t_eq((select count(*) > 0 from email_event where kind = 'low_stock' and payload::text like '%GEAR-1%'), true, 'the email lists the variant');
select t_eq((select count(*) from notification where kind = 'shop_low_stock' and user_id in (select id from user_profile where auth_user_id = :'ro'::uuid)), 0::bigint, 'a person without the right gets no notice');
update inventory set low_stock_at = 0 where variant_id = (select id from shop_variant where sku = 'GEAR-1'); delete from notification where kind = 'shop_low_stock'; delete from email_event where kind = 'low_stock';
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_eq(shop_low_stock_notify('2027-02-01') >= 0, true, 'a level of 0 means not tracked');
reset role;
select t_eq((select count(*) from email_event where kind = 'low_stock' and payload::text like '%GEAR-1%'), 0::bigint, 'and it is left out of the email');
update inventory i set on_hand = o.on_hand, reserved = o.reserved, low_stock_at = o.low_stock_at from inv0 o where o.variant_id = i.variant_id;
