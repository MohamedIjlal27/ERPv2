-- Price books and customer accounts.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
create temp table gv as select sku, id from shop_variant where sku = 'GEAR-1'; grant select on gv to authenticated, anon;

set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_raises($$select price_book_save(null, '{"name":"X"}')$$, 'FORBIDDEN', 'only people who edit products make price books');
set request.jwt.claim.sub = :'mgr';
insert into ids select 'b1', price_book_save(null, '{"name":"Wholesale","note":"Trade customers"}', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'price_fils', 7000)) from gv));
select t_raises($$select price_book_save(null, '{"name":" wholesale "}')$$, 'DUPLICATE_NAME', 'names are unique, ignoring case');
select t_raises($$select price_book_save(null, '{"name":"Bad dates","starts_on":"2027-02-01","ends_on":"2027-01-01"}')$$, 'INVALID_INPUT', 'an end date before the start is refused');
select t_raises(format($$select price_book_save('%s', '{}', '[{"variant_id":"%s","price_fils":-5}]')$$, (select v from ids where k = 'b1'), (select id from gv)), 'INVALID_INPUT', 'a negative price is refused');
select t_raises($$select price_book_save(null, '{"name":"Ghost"}', '[{"variant_id":"00000000-0000-0000-0000-0000000000ff","price_fils":5}]')$$, 'INVALID_INPUT', 'prices are only for our own variants');
select t_eq((select entries from shop_price_book_v where id = (select v from ids where k = 'b1')), 1::bigint, 'the book lists its prices');
reset role;

-- two customers sign in for the first time (the server calls this after it checked an emailed code)
insert into ids select 'vip_auth', customer_account_login('gulf-trading', 'VIP@mail.example');
insert into ids select 'plain_auth', customer_account_login('gulf-trading', 'plain@mail.example');
select t_eq(customer_account_login('gulf-trading', 'vip@mail.example'), (select v from ids where k = 'vip_auth'), 'signing in again gives the same account');
select t_raises($$select customer_account_login('no-such-shop', 'a@b.example')$$, 'SHOP_CLOSED', 'only for an open shop');
insert into ids select 'vipc', id from shop_customer where lower(email) = 'vip@mail.example';
set role authenticated; set request.jwt.claim.sub = :'mgr';
select customer_set_book((select id from shop_customer_v where lower(email) = 'vip@mail.example'), (select v from ids where k = 'b1'));
select t_eq((select price_book_id from shop_customer_v where lower(email) = 'vip@mail.example'), (select v from ids where k = 'b1'), 'staff assign a customer to a book');
select t_eq((select count(*) from information_schema.columns where table_name = 'shop_customer_v' and column_name = 'auth_user_id'), 0::bigint, 'staff never see the customers'' sign-in ids');
set request.jwt.claim.sub = :'rep2'; select t_raises(format($$select customer_set_book('%s', null)$$, (select v from ids where k = 'vipc')), 'FORBIDDEN', 'assigning needs the right to edit customers');

-- prices
reset role; set role anon;
select t_eq((select (shop_quote('gulf-trading', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'qty', 1)) from gv), '', 'dubai') -> 'lines' -> 0 ->> 'unit_price_fils')::bigint), 10000::bigint, 'a visitor pays the normal price');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'plain_auth'), false);
select t_eq((select (shop_quote('gulf-trading', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'qty', 1)) from gv), '', 'dubai') -> 'lines' -> 0 ->> 'unit_price_fils')::bigint), 10000::bigint, 'a customer without a book pays the normal price');
select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
select t_eq((select (shop_quote('gulf-trading', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'qty', 2)) from gv), '', 'dubai') -> 'lines' -> 0 ->> 'unit_price_fils')::bigint), 7000::bigint, 'a customer in the book pays the book price');
select t_eq((select (shop_catalog('gulf-trading') -> 'products' -> 0 -> 'variants' -> 0 ->> 'price_fils')::bigint is not null), true, 'the catalogue shows prices for them');

-- a customer is not staff
select t_eq((select count(*) from lead_v) + (select count(*) from account_v) + (select count(*) from opportunity_v) + (select count(*) from hr_document_v), 0::bigint, 'customers see none of the staff data');
select t_raises($$select price_book_save(null, '{"name":"Hack"}')$$, 'FORBIDDEN', 'cannot make price books');
select t_raises($$select record_create('lead', '{"last_name":"x"}')$$, 'FORBIDDEN', 'or create records');
select t_raises($$select count(*) from shop_customer$$, 'permission denied', 'or read the customer table');
select t_eq((select count(*) from shop_customer_v), 0::bigint, 'or the staff view of customers');
select t_eq(session_info() is null, true, 'they have no staff session');

-- checkout on their own account: their price, their customer, whatever email is typed
reset role;
create or replace function co3(p_key text, p_email text, p_qty int default 1) returns jsonb language sql as $$
  select checkout_create('gulf-trading', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from gv), 'qty', p_qty)), 'idempotency_key', p_key,
    'customer', jsonb_build_object('name', 'VIP Buyer', 'email', p_email, 'phone', '+971500000777'), 'ship_to', jsonb_build_object('emirate', 'dubai', 'line1', 'Villa 9'))) $$;
reset role; grant execute on function co3(text, text, int) to authenticated;
set role authenticated; select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
create temp table vo as select co3('key-acct-000001', 'someone-else@mail.example', 2) as j; grant select on vo to authenticated, service_role;
reset role;
select t_eq((select total_fils from shop_order where number = (select j ->> 'number' from vo)), 16275::bigint, 'the order is priced from the book (2 x 70.00 + AED 15 delivery + 5% VAT)');
select t_eq((select c.id from shop_order o join shop_customer c on c.id = o.customer_id where o.number = (select j ->> 'number' from vo)), (select id from shop_customer where lower(email) = 'vip@mail.example'), 'and belongs to the signed-in customer, not the typed email');
select t_eq((select count(*) from shop_customer where lower(email) = 'someone-else@mail.example'), 0::bigint, 'no stray customer was made');
select t_eq((select phone from shop_customer where lower(email) = 'vip@mail.example'), '+971500000777', 'the phone was kept on the account');

-- their orders, and only theirs
insert into ids select 'void', id from shop_order where number = (select j ->> 'number' from vo);
set role authenticated; select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
select t_eq((select count(*) from customer_orders()), 1::bigint, 'a customer lists their own orders');
select t_eq((select count(*) from customer_order_lines((select v from ids where k = 'void'))), 1::bigint, 'with their lines');
select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'plain_auth'), false);
select t_eq((select count(*) from customer_orders()), 0::bigint, 'another customer sees none of them');
select t_eq((select count(*) from customer_order_lines((select v from ids where k = 'void'))), 0::bigint, 'nor their lines');

-- book window and switch
reset role; update shop_price_book set ends_on = current_date - 1 where id = (select v from ids where k = 'b1');
set role authenticated; select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
select t_eq((select (shop_quote('gulf-trading', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'qty', 1)) from gv), '', 'dubai') -> 'lines' -> 0 ->> 'unit_price_fils')::bigint), 10000::bigint, 'an ended book no longer applies');
reset role; update shop_price_book set ends_on = null, active = false where id = (select v from ids where k = 'b1');
set role authenticated; select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
select t_eq((select (shop_quote('gulf-trading', (select jsonb_build_array(jsonb_build_object('variant_id', id, 'qty', 1)) from gv), '', 'dubai') -> 'lines' -> 0 ->> 'unit_price_fils')::bigint), 10000::bigint, 'nor does a switched-off one');

-- profile and addresses
select customer_profile_save('{"name":"Vera VIP","marketing_consent":true}');
select t_eq(customer_profile() ->> 'name', 'Vera VIP', 'a customer edits their profile');
select t_raises($$select customer_profile_save('{"name":"  "}')$$, 'INVALID_INPUT', 'but not to nothing');
insert into ids select 'ad1', customer_address_save(null, '{"label":"Home","emirate":"dubai","area":"Marina","line1":"Villa 9"}');
insert into ids select 'ad2', customer_address_save(null, '{"label":"Work","emirate":"sharjah","line1":"Office 4","is_default":true}');
select t_eq((select label from customer_addresses() limit 1), 'Work', 'the default address comes first');
select t_eq((select count(*) from customer_addresses() where is_default), 1::bigint, 'only one is the default');
select t_raises($$select customer_address_save(null, '{"emirate":"mars","line1":"x"}')$$, 'INVALID_INPUT', 'an emirate must be real');
select t_raises(format($$select customer_address_delete('%s')$$, gen_random_uuid()), 'NOT_FOUND', 'deleting someone else''s or a missing address fails');
select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'plain_auth'), false);
select t_raises(format($$select customer_address_delete('%s')$$, (select v from ids where k = 'ad1')), 'NOT_FOUND', 'another customer cannot delete it');
select t_eq((select count(*) from customer_addresses()), 0::bigint, 'or see it');
select customer_address_save(null, '{"emirate":"dubai","line1":"a"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"b"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"c"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"d"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"e"}');
select customer_address_save(null, '{"emirate":"dubai","line1":"f"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"g"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"h"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"i"}'); select customer_address_save(null, '{"emirate":"dubai","line1":"j"}');
select t_raises($$select customer_address_save(null, '{"emirate":"dubai","line1":"k"}')$$, 'TOO_MANY_ADDRESSES', 'ten addresses at most');

-- erasing the account
select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'vip_auth'), false);
select t_raises($$select customer_erase()$$, 'OPEN_ORDERS', 'an account with an order in progress cannot be erased yet');
select set_config('request.jwt.claim.sub', (select v::text from ids where k = 'plain_auth'), false);
select customer_erase();
select t_eq(customer_profile() is null, true, 'an erased account has no profile');
reset role;
select t_eq((select name from shop_customer where lower(email) like 'deleted-%' and anonymised_at is not null order by anonymised_at desc limit 1), 'Deleted customer', 'and the person is gone from the records');
select t_eq((select count(*) from shop_customer_address where customer_id in (select id from shop_customer where anonymised_at is not null)), 0::bigint, 'with their addresses');

-- another company
set role authenticated; set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from shop_price_book_v), 0::bigint, 'another company sees none of the books');
select t_raises(format($$select price_book_delete('%s')$$, (select v from ids where k = 'b1')), 'NOT_FOUND', 'and cannot delete them');
