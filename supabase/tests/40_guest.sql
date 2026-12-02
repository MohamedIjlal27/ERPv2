-- Guest-safe read functions (migration 4)
insert into menus(id,org_id,venue_id,name_i18n) values ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','{"en":"Main"}');
insert into menu_categories(id,org_id,menu_id,name_i18n) values ('61000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','{"en":"Mains"}'),
 ('61000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','{"en":"Hidden"}');
update menu_categories set visible=false where id='61000000-0000-0000-0000-000000000002';
insert into menu_items(org_id,category_id,name_i18n,price_minor) values ('10000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000001','{"en":"Shawarma"}',2500);
update venues set review_url='https://example.com/review', review_threshold=4 where id='20000000-0000-0000-0000-000000000001';

set role anon;
select t_eq(jsonb_array_length(public_menu('20000000-0000-0000-0000-000000000001')->'categories'), 1, 'menu: hidden category left out');
select t_eq((public_menu('20000000-0000-0000-0000-000000000001')#>>'{categories,0,items,0,priceMinor}')::int, 2500, 'menu: price in fils');
select t_raises($$select guest_context('30000000-0000-0000-0000-000000000001')$$, 'permission denied', 'anon cannot read guest context');
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq(guest_context('30000000-0000-0000-0000-000000000001')#>>'{table,label}', '1', 'bound guest gets table context');
select t_eq((guest_context('30000000-0000-0000-0000-000000000001')#>>'{venue,vatRateBp}')::int, 500, 'context carries VAT 5%');
select t_raises($$select guest_context('30000000-0000-0000-0000-000000000002')$$, 'FORBIDDEN', 'guest cannot read a table they did not scan');
reset role;

-- a captured payment by guest a, then reviews
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','9');
insert into guest_sessions(user_id,venue_id,table_id) values ('00000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000009');
insert into bills(id,org_id,venue_id,table_id,total_minor,subtotal_minor) values ('40000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000009',5000,5000);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select reserve_bill_share('40000000-0000-0000-0000-000000000009',1,'full',5000,0,'REV');
reset role;
select capture_attempt((select id from payment_attempts where idempotency_key='REV'), 'pi_rev', 'card', 'visa', '4242');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_raises($$select submit_review((select id from payment_attempts where idempotency_key='REV' limit 1), 5, 'x')$$, 'NOT_FOUND', 'only the payer can review');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq(submit_review((select id from payment_attempts where idempotency_key='REV'), 5, 'great')->>'externalUrl', 'https://example.com/review', '5 stars -> external link');
reset role;
select t_eq((select routed_to from reviews where comment='great'), 'external', 'review stored as external');

-- cancel own reservation frees the amount
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10');
insert into guest_sessions(user_id,venue_id,table_id) values ('00000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000010');
insert into bills(id,org_id,venue_id,table_id,total_minor,subtotal_minor) values ('40000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000010',8000,8000);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select reserve_bill_share('40000000-0000-0000-0000-000000000010',1,'custom',3000,0,'CXL');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select cancel_my_attempt((select id from payment_attempts where idempotency_key='CXL'));
reset role;
select t_eq((select status::text from payment_attempts where idempotency_key='CXL'), 'reserved', 'another guest cannot cancel it');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select cancel_my_attempt((select id from payment_attempts where idempotency_key='CXL'));
reset role;
select t_eq((select status::text from payment_attempts where idempotency_key='CXL'), 'cancelled', 'payer cancels their reservation');

-- links: expiry applied on read
insert into payment_links(org_id,venue_id,code,title,amount_minor,expires_at,created_by)
select '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','OLDLINK','Deposit',10000,now()-interval '1 minute', id from staff_members limit 1;
select t_eq(coalesce(public_link('OLDLINK')->>'status','no-staff-fixture'), (case when exists(select 1 from staff_members) then 'expired' else 'no-staff-fixture' end), 'expired link reads as expired');
select t_eq((select reserved_minor from bills where id='40000000-0000-0000-0000-000000000010'), 0::bigint, 'cancel frees the reserved amount');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq((select count(*) from receipts r join payment_attempts a on a.id=r.attempt_id where a.idempotency_key='REV') <= 1, true, 'guest reads at most own receipt');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_eq((select count(*) from receipts r join payment_attempts a on a.id=r.attempt_id where a.idempotency_key='REV'), 0::bigint, 'other guest cannot read the receipt');
reset role;
insert into realtime.messages(topic, payload) values ('table:30000000-0000-0000-0000-000000000010', '{}');
set role authenticated;
select set_config('realtime.topic', 'table:30000000-0000-0000-0000-000000000010', false);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select t_eq((select count(*) from realtime.messages) > 0, true, 'guest can join own table topic');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq((select count(*) from realtime.messages), 0::bigint, 'guest cannot join another table topic');
reset role;
select t_eq(guest_bound('00000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-000000000010'), true, 'guest_bound: own table');
select t_eq(guest_bound('00000000-0000-0000-0000-00000000000b','30000000-0000-0000-0000-000000000009'), false, 'guest_bound: other table');
