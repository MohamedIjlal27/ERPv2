-- POS server functions (migration 0007). Org A: owner e1 (PIN 7395), waiter e3 at venue A1 (PIN 4821). Org B: owner e2.
update venues set charges = '[{"code":"service","rate_bp":1000,"vatable":true}]' where id = '20000000-0000-0000-0000-000000000001';
insert into tables(id,org_id,venue_id,label) values ('30000000-0000-0000-0000-000000000020','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','20');
select t_eq(half_even(2.5), 2::bigint, 'half-even rounds 2.5 to 2');
select t_eq(half_even(3.5), 4::bigint, 'half-even rounds 3.5 to 4');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
create temp table tk as select pos_open_ticket('20000000-0000-0000-0000-000000000001','dine_in','30000000-0000-0000-0000-000000000020',2,null) as id;
select t_eq((select count(*) from pos_tickets where bill_id = (select id from tk)), 1::bigint, 'waiter opens a dine-in ticket');
select pos_add_line((select id from tk), (select id from menu_items where name_i18n->>'en' = 'Shawarma'), '{}', 2, 'no onion', 1, 1);
select t_eq((select total_minor from bills where id = (select id from tk)), 5500::bigint, 'server prices it: 2 x 25.00 + 10% service = 55.00');
select t_eq((select vat_minor from bills where id = (select id from tk)), 262::bigint, 'VAT included, half-even: 5500 x 5/105 = 261.9 -> 262');
select t_raises($$select pos_add_line((select id from tk), gen_random_uuid(), '{}', 1, null, null, 1)$$, 'ITEM_UNAVAILABLE', 'unknown item refused');
select t_raises($$select pos_add_line((select id from tk), (select id from menu_items where name_i18n->>'en' = 'Shawarma'), '{}', 99, null, null, 1)$$, 'INVALID_INPUT', 'quantity limit');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select pos_add_line((select id from tk), (select id from menu_items where name_i18n->>'en' = 'Shawarma'), '{}', 1, null, null, 1)$$, 'NOT_FOUND', 'another org cannot ring in here');
reset role;

-- stock: 3 portions of meat, 1 per shawarma
insert into stock_items(id,org_id,venue_id,name,unit,on_hand,par) values ('80000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Shawarma meat','portion',3,1);
insert into recipes values ((select id from menu_items where name_i18n->>'en' = 'Shawarma'),'80000000-0000-0000-0000-000000000001',1);

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from pos_send((select id from tk))), 1::bigint, 'send makes one kitchen ticket');
select t_eq((select bool_and(line_state = 'sent') from bill_items where bill_id = (select id from tk)), true, 'lines marked sent');
select t_eq((select on_hand from stock_items where id = '80000000-0000-0000-0000-000000000001'), 1::bigint, 'stock used: 3 - 2 = 1');
select pos_add_line((select id from tk), (select id from menu_items where name_i18n->>'en' = 'Shawarma'), '{}', 1, null, null, 1);
select count(*) from pos_send((select id from tk));
select t_eq((select available from menu_items where name_i18n->>'en' = 'Shawarma'), false, 'out of stock: dish switched off');
select t_raises($$select pos_add_line((select id from tk), (select id from menu_items where name_i18n->>'en' = 'Shawarma'), '{}', 1, null, null, 1)$$, 'ITEM_UNAVAILABLE', 'sold-out dish cannot be rung in');
select t_raises($$select stock_adjust('80000000-0000-0000-0000-000000000001','receive',5,'')$$, 'FORBIDDEN', 'waiter cannot adjust stock');

-- voids and discounts need a manager PIN
create temp table ln as select id from bill_items where bill_id = (select id from tk) order by created_at limit 1;
select t_raises($$select pos_void_line((select id from ln), 'guest changed mind')$$, 'FORBIDDEN', 'waiter cannot void a sent line alone');
select t_raises($$select pos_void_line((select id from ln), 'guest changed mind', '4821')$$, 'FORBIDDEN', 'a waiter PIN cannot approve');
select pos_void_line((select id from ln), 'guest changed mind', '7395');
select t_eq((select total_minor from bills where id = (select id from tk)), 2750::bigint, 'after void: 1 x 25.00 + 10% = 27.50');
select t_raises($$select pos_discount_line((select id from bill_items where bill_id = (select id from tk) and not voided limit 1), '{"kind":"pct","value":2000,"reason":"regular"}')$$, 'FORBIDDEN', 'big discount needs a manager');
select pos_discount_line((select id from bill_items where bill_id = (select id from tk) and not voided limit 1), '{"kind":"pct","value":2000,"reason":"regular"}', '7395');
select t_eq((select total_minor from bills where id = (select id from tk)), 2200::bigint, 'after 20% off: 20.00 + 10% = 22.00');

-- cash
select t_raises($$select pos_pay_cash((select id from tk), 2200, 'cash-1')$$, 'NO_OPEN_SHIFT', 'cash needs an open shift');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select pos_open_shift('20000000-0000-0000-0000-000000000001', 10000);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select pos_pay_cash((select id from tk), 99999, 'cash-x')$$, 'EXCEEDS_REMAINING', 'cannot take more than what is left');
select t_eq((pos_pay_cash((select id from tk), 2200, 'cash-1')).status::text, 'captured', 'cash captured');
select t_eq((pos_pay_cash((select id from tk), 2200, 'cash-1')).status::text, 'captured', 'same key: same payment, not a second one');
reset role;
select t_eq((select status::text from bills where id = (select id from tk)), 'paid', 'ticket paid');
select t_eq((select count(*) from payment_attempts where idempotency_key = 'cash-1'), 1::bigint, 'exactly one cash payment');
select t_eq((select count(*) from cash_movements where kind = 'sale' and attempt_id = (select id from payment_attempts where idempotency_key = 'cash-1')), 1::bigint, 'cash sale on the open shift');

-- stock receive brings the dish back
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_raises($$select stock_adjust('80000000-0000-0000-0000-000000000001','waste',1,'')$$, 'INVALID_INPUT', 'waste needs a reason');
select stock_adjust('80000000-0000-0000-0000-000000000001','receive',10,'delivery');
select t_eq((select available from menu_items where name_i18n->>'en' = 'Shawarma'), true, 'stock arrived: dish back on');

-- currency
select t_raises($$select venue_set_currency('20000000-0000-0000-0000-000000000001','KWD',0)$$, 'CURRENCY_LOCKED', 'currency locked while bills are open');
reset role;
insert into venues(id,org_id,slug,name_en) values ('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','a9','A9');
insert into menus(id,org_id,venue_id,name_i18n) values ('60000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000009','{"en":"M"}');
insert into menu_categories(id,org_id,menu_id,name_i18n) values ('61000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000009','{"en":"C"}');
insert into menu_items(org_id,category_id,name_i18n,price_minor) values ('10000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000009','{"en":"Tea"}',4200);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select venue_set_currency('20000000-0000-0000-0000-000000000009','KWD',0)$$, 'FORBIDDEN', 'only an owner changes currency');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq(venue_set_currency('20000000-0000-0000-0000-000000000009','KWD',0), 1, 'owner switches to KWD');
reset role;
select t_eq((select price_minor from menu_items where name_i18n->>'en' = 'Tea'), 42000::bigint, 'price keeps its face value: 42.00 -> 42.000');
select t_raises($$update venues set currency = 'XYZ' where id = '20000000-0000-0000-0000-000000000009'$$, '%venue_currency_known', 'unknown currency refused');

-- printers + RLS
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$insert into pos_printers(org_id,venue_id,name,role,connection) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','P','receipt','virtual')$$, 'new row violates row-level security', 'waiter cannot add printers');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
insert into pos_printers(org_id,venue_id,name,role,connection,address) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Kitchen','kitchen','epos','192.168.1.50');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_eq((select count(*) from pos_printers), 0::bigint, 'another org sees no printers');
select t_eq((select count(*) from stock_items), 0::bigint, 'another org sees no stock');
reset role;
