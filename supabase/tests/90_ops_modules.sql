-- Migration 0010: menu editor, time windows, venue look, tip pooling, devices, receipts, credit notes, pickup counters.
-- Fixtures from earlier files: venue A1 (org A), owner A = e1, waiter A = e3, owner B = e2, menu 6000..01 with category 6100..01.

-- helper: the error DETAIL (our validation codes) of a failing statement
create or replace function t_detail(sql text, expect text, label text) returns void language plpgsql as $$
declare d text;
begin
  begin execute sql; exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if d = expect then raise notice 'ok  % (%)', label, d; return; end if;
    raise exception 'FAIL %: detail % (expected %), message %', label, d, expect, sqlerrm;
  end;
  raise exception 'FAIL %: did not raise', label;
end $$;

-- ---------------------------------------------------------------- time windows
select t_eq(window_open('{"days":[1],"from":"07:00","to":"11:30"}', '2026-12-07 09:00:00+04', 'Asia/Dubai'), true, 'window: Monday 09:00 is inside Mon 07:00-11:30');
select t_eq(window_open('{"days":[1],"from":"07:00","to":"11:30"}', '2026-12-07 11:30:00+04', 'Asia/Dubai'), false, 'window: end is exclusive');
select t_eq(window_open('{"days":[1],"from":"07:00","to":"11:30"}', '2026-12-07 05:30:00+04', 'Asia/Dubai'), false, 'window: before opening');
select t_eq(window_open('{"days":[1],"from":"07:00","to":"11:30"}', '2026-12-07 03:30:00+00', 'Asia/Dubai'), true, 'window is evaluated in venue time, not UTC');
select t_eq(window_open('{"days":[5],"from":"22:00","to":"02:00"}', '2026-12-11 23:00:00+04', 'Asia/Dubai'), true, 'past midnight: Friday 23:00');
select t_eq(window_open('{"days":[5],"from":"22:00","to":"02:00"}', '2026-12-12 01:30:00+04', 'Asia/Dubai'), true, 'past midnight: Saturday 01:30 belongs to Friday''s window');
select t_eq(window_open('{"days":[5],"from":"22:00","to":"02:00"}', '2026-12-13 01:30:00+04', 'Asia/Dubai'), false, 'past midnight: Sunday 01:30 does not');
select t_eq(schedule_open(null, now(), 'Asia/Dubai'), true, 'no schedule = always');
select t_eq(schedule_open('[]', now(), 'Asia/Dubai'), true, 'empty schedule = always');
select t_eq(valid_schedule('[{"days":[1,2],"from":"07:00","to":"11:30"}]'), true, 'good schedule');
select t_eq(valid_schedule('[{"days":[],"from":"07:00","to":"11:30"}]'), false, 'no days refused');
select t_eq(valid_schedule('[{"days":[7],"from":"07:00","to":"11:30"}]'), false, 'day 7 refused');
select t_eq(valid_schedule('[{"days":[1],"from":"25:00","to":"11:30"}]'), false, 'bad time refused');
select t_eq(valid_schedule('[{"days":[1],"from":"07:00","to":"07:00"}]'), false, 'same start and end refused');

-- ---------------------------------------------------------------- menu editor
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
create temp table mi as select menu_save_item('61000000-0000-0000-0000-000000000001', null,
  '{"name":{"en":"Falafel wrap","ar":"لفافة فلافل"},"description":{"en":"Crisp"},"priceMinor":2600,"photoUrl":"https://example.com/f.jpg",
    "groups":[{"name":{"en":"Sauce"},"min":1,"max":1,"modifiers":[{"name":{"en":"Tahini"},"priceDeltaMinor":0},{"name":{"en":"Chilli"},"priceDeltaMinor":200}]}]}') as id;
select t_eq((select price_minor from menu_items where id = (select id from mi)), 2600::bigint, 'owner creates an item');
select t_eq((select count(*) from modifiers m join modifier_groups g on g.id = m.group_id where g.item_id = (select id from mi)), 2::bigint, 'with its options');
create temp table ids1 as select array_agg(m.id order by m.sort) as mods, (select array_agg(g.id) from modifier_groups g where g.item_id = (select id from mi)) as groups
  from modifiers m join modifier_groups g on g.id = m.group_id where g.item_id = (select id from mi);
select menu_save_item('61000000-0000-0000-0000-000000000001', (select id from mi),
  '{"name":{"en":"Falafel wrap"},"priceMinor":2800,"groups":[{"name":{"en":"Sauce"},"min":1,"max":1,"modifiers":[{"name":{"en":"Tahini"},"priceDeltaMinor":0},{"name":{"en":"Chilli"},"priceDeltaMinor":250}]}]}');
select t_eq((select price_minor from menu_items where id = (select id from mi)), 2800::bigint, 'edit changes the price');
select t_eq((select array_agg(m.id order by m.sort) from modifiers m join modifier_groups g on g.id = m.group_id where g.item_id = (select id from mi)), (select mods from ids1), 'option ids stay the same when edited');
select t_eq((select price_delta_minor from modifiers m join modifier_groups g on g.id = m.group_id where g.item_id = (select id from mi) and m.sort = 2), 250::bigint, 'option price updated in place');
select menu_save_item('61000000-0000-0000-0000-000000000001', (select id from mi), '{"name":{"en":"Falafel wrap"},"priceMinor":2800,"groups":[]}');
select t_eq((select count(*) from modifier_groups where item_id = (select id from mi)), 0::bigint, 'removing the groups removes them');
select t_detail($$select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"x"},"priceMinor":-1,"photoUrl":"javascript:alert(1)","groups":[]}')$$, 'NAME,PHOTO_URL,PRICE', 'bad draft: codes come back');
select t_detail($$select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"Bad group"},"priceMinor":100,"groups":[{"name":{"en":"G"},"min":2,"max":1,"modifiers":[{"name":{"en":"A"},"priceDeltaMinor":0}]}]}')$$, 'GROUP_RANGE', 'min above max refused');
select t_detail($$select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"Bad time"},"priceMinor":100,"schedule":[{"days":[],"from":"07:00","to":"11:00"}],"groups":[]}')$$, 'SCHEDULE', 'bad schedule refused');
select t_detail(format($q$select menu_save_item('61000000-0000-0000-0000-000000000001', %L::uuid, '{"name":{"en":"Falafel wrap"},"priceMinor":100,"upsellIds":["%s"],"groups":[]}'::jsonb)$q$, (select id from mi), (select id from mi)), 'UPSELL_SELF', 'an item cannot suggest itself');

-- suggestions: kept only when they are this venue's items; removed everywhere when the item is deleted
create temp table mi2 as select menu_save_item('61000000-0000-0000-0000-000000000001', null,
  format('{"name":{"en":"Lemonade"},"priceMinor":900,"groups":[],"upsellIds":["%s","%s"]}', (select id from mi), gen_random_uuid())::jsonb) as id;
select t_eq((select upsell_ids from menu_items where id = (select id from mi2)), array[(select id from mi)], 'suggestions to unknown items are dropped');
select menu_delete_item((select id from mi));
select t_eq((select upsell_ids from menu_items where id = (select id from mi2)), '{}'::uuid[], 'deleting an item removes it from suggestions');

-- sort order
create temp table mv as select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"Tea"},"priceMinor":500,"groups":[]}') as id;
select menu_move('item', (select id from mv), -1);
select t_eq((select array_position(array_agg(id order by sort), (select id from mv)) from menu_items where category_id = '61000000-0000-0000-0000-000000000001'), 2, 'item moved up one place');
select menu_move('item', (select id from mv), 1);
select t_eq((select array_position(array_agg(id order by sort), (select id from mv)) from menu_items where category_id = '61000000-0000-0000-0000-000000000001'), 3, 'and back down');

-- categories
create temp table mc as select menu_save_category('20000000-0000-0000-0000-000000000001', null, '{"en":"Specials","ar":"الأطباق الخاصة"}', '[{"days":[5,6],"from":"09:00","to":"15:00"}]') as id;
select t_eq((select schedule->0->>'from' from menu_categories where id = (select id from mc)), '09:00', 'category created with a window');
select menu_delete_category((select id from mc));
select t_raises($$select menu_delete_category('61000000-0000-0000-0000-000000000001')$$, 'INVALID_INPUT', 'a category with items cannot be deleted');
select t_eq((select version from menus where id = '60000000-0000-0000-0000-000000000001') > 1, true, 'every change bumps the menu version (guests refresh)');

-- who may edit
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"Nope"},"priceMinor":100,"groups":[]}')$$, 'FORBIDDEN', 'waiter cannot edit the menu');
select t_raises($$select menu_delete_item((select id from menu_items limit 1))$$, 'FORBIDDEN', 'waiter cannot delete items');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select menu_save_item('61000000-0000-0000-0000-000000000001', null, '{"name":{"en":"Nope"},"priceMinor":100,"groups":[]}')$$, 'FORBIDDEN', 'another organisation cannot edit this menu');
reset role;

-- guests read photos, windows and suggestions; the item's own window wins over its category's
update menu_categories set schedule = '[{"days":[0,1,2,3,4,5,6],"from":"07:00","to":"11:30"}]' where id = '61000000-0000-0000-0000-000000000001';
update menu_items set schedule = '[{"days":[5],"from":"09:00","to":"15:00"}]', image_path = 'https://example.com/m.jpg' where id = (select id from mv);
select t_eq((select i->'schedule'->0->>'to' from jsonb_array_elements(public_menu('20000000-0000-0000-0000-000000000001')#>'{categories,0,items}') i where i->>'id' = (select id::text from mv)), '15:00', 'guest read: item window wins');
select t_eq((select i->'schedule'->0->>'to' from jsonb_array_elements(public_menu('20000000-0000-0000-0000-000000000001')#>'{categories,0,items}') i where i->>'name' = '{"en": "Lemonade"}'), '11:30', 'guest read: category window applies to items without one');
select t_eq((select i->>'photoUrl' from jsonb_array_elements(public_menu('20000000-0000-0000-0000-000000000001')#>'{categories,0,items}') i where i->>'id' = (select id::text from mv)), 'https://example.com/m.jpg', 'guest read: photo');

-- the database itself refuses to put an off-window item on a bill (guest orders, register, "one more")
update menu_items set schedule = '[{"days":[0,1,2,3,4,5,6],"from":"00:00","to":"00:01"}]' where id = (select id from mv);
select t_raises($$insert into bill_items(org_id, bill_id, name, qty, unit_price_minor, line_total_minor, menu_item_id)
  select '10000000-0000-0000-0000-000000000001', id, 'Tea', 1, 500, 500, (select id from mv) from bills where venue_id = '20000000-0000-0000-0000-000000000001' limit 1$$, 'ITEM_UNAVAILABLE', 'off-window item cannot be added to a bill');
update menu_items set schedule = null where id = (select id from mv);
update menu_categories set schedule = null where id = '61000000-0000-0000-0000-000000000001';
insert into bill_items(org_id, bill_id, name, qty, unit_price_minor, line_total_minor, menu_item_id)
  select '10000000-0000-0000-0000-000000000001', id, 'Tea', 1, 500, 500, (select id from mv) from bills where venue_id = '20000000-0000-0000-0000-000000000001' limit 1;
select t_eq(true, true, 'an item with no window can be added');

-- ---------------------------------------------------------------- venue look
select t_eq(contrast_ratio('#000000', '#ffffff') > 20.9, true, 'contrast: black on white is 21:1');
select t_eq(contrast_ratio('#047857', '#ffffff') >= 4.5, true, 'contrast: the default green passes AA with white text');
select t_eq(contrast_ratio('#fde047', '#ffffff') < 4.5, true, 'contrast: light yellow fails');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select venue_set_branding('20000000-0000-0000-0000-000000000001', '{"accent":"#1D4ED8","tagline":{"en":"Fresh daily"},"coverUrl":"https://example.com/c.jpg"}');
select t_eq((select branding->'look'->>'accent' from venues where id = '20000000-0000-0000-0000-000000000001'), '#1d4ed8', 'look saved, accent lower-cased');
select t_detail($$select venue_set_branding('20000000-0000-0000-0000-000000000001', '{"accent":"#fde047"}')$$, 'ACCENT_CONTRAST', 'too-light accent refused');
select t_detail($$select venue_set_branding('20000000-0000-0000-0000-000000000001', '{"accent":"#1d4ed8","coverUrl":"http://example.com/c.jpg"}')$$, 'COVER_URL', 'only https images');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select venue_set_branding('20000000-0000-0000-0000-000000000001', null)$$, 'FORBIDDEN', 'waiter cannot change the look');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_eq(guest_context('30000000-0000-0000-0000-000000000001')#>>'{venue,branding,accent}', '#1d4ed8', 'guest context carries the venue look');
select t_eq(guest_context('30000000-0000-0000-0000-000000000001')#>>'{table,kind}', 'table', 'guest context says what kind of table');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select venue_set_branding('20000000-0000-0000-0000-000000000001', null);
select t_eq((select branding ? 'look' from venues where id = '20000000-0000-0000-0000-000000000001'), false, 'reset removes the look');
reset role;

-- ---------------------------------------------------------------- tip pooling
select t_eq(split_exact(1000, array[1, 1, 1]), array[334, 333, 333]::bigint[], 'split: odd fils go to the earliest');
select t_eq(split_exact(1000, array[1, 0.5, 1]), array[400, 200, 400]::bigint[], 'split: by weight');
select t_eq((select sum(x) from unnest(split_exact(123457, array[1, 0.5, 0.5, 2])) x), 123457::numeric, 'split never loses a fil');
select t_eq(split_exact(0, array[1, 1]), array[0, 0]::bigint[], 'split: nothing to split');

insert into auth.users values ('00000000-0000-0000-0000-0000000000e4');
insert into staff_members(id, org_id, user_id, display_name) values ('60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e4', 'Waiter Two');
insert into staff_roles(org_id, staff_id, venue_id, role) values ('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', 'waiter');
-- tips: waiter A earned 1000 and waiter Two 333 on their own tables, 50 had no server
insert into payment_attempts(id, org_id, venue_id, bill_id, channel, status, split_mode, share_minor, tip_minor, idempotency_key, tip_staff_id)
select gen_random_uuid(), '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', null, 'qr', 'captured', 'full', 5000, t.tip, 'tip-' || t.k, t.staff
from (values ('a', 1000, '60000000-0000-0000-0000-000000000003'::uuid), ('b', 333, '60000000-0000-0000-0000-000000000004'::uuid), ('c', 50, null::uuid)) t(k, tip, staff);
-- these rows sit ten days ahead so the report window below covers only them (earlier test files leave their own tips)
insert into tip_allocations(org_id, venue_id, attempt_id, staff_id, amount_minor, created_at)
select '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', id, tip_staff_id, tip_minor, now() + interval '10 days' from payment_attempts where idempotency_key like 'tip-%';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((select sum(tips_minor) from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')), 1383::numeric, 'individual: total is every tip');
select t_eq((select tips_minor from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days') where name = 'Waiter A'), 1000::bigint, 'individual: a server keeps their own tables');
select tip_rules_save('20000000-0000-0000-0000-000000000001', 'pooled_equal', '{"owner":0,"manager":0,"cashier":0.5,"waiter":1}');
select t_eq((select sum(tips_minor) from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')), 1383::numeric, 'pooled: total unchanged, nothing lost or invented');
select t_eq((select count(*) from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')), 2::bigint, 'pooled: owners are not in the pool (share 0); two waiters are');
select t_eq((select array_agg(tips_minor order by name) from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')), array[692, 691]::bigint[], 'pooled equal: 1383 split 692 / 691');
select t_eq((select own_tips_minor from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days') where name = 'Waiter A'), 1000::bigint, 'pooled: own tables still shown beside what they receive');
select t_eq((select branding->>'tip_mode' from venues where id = '20000000-0000-0000-0000-000000000001'), 'pooled', 'guests are told tips are shared');
select t_detail($$select tip_rules_save('20000000-0000-0000-0000-000000000001', 'pooled_weighted', '{"owner":0,"manager":0,"cashier":0,"waiter":0}')$$, 'NO_ONE_IN_POOL', 'a pool needs someone in it');
select t_detail($$select tip_rules_save('20000000-0000-0000-0000-000000000001', 'pooled_weighted', '{"waiter":11}')$$, 'WEIGHT', 'share above 10 refused');
select t_detail($$select tip_rules_save('20000000-0000-0000-0000-000000000001', 'sideways', '{}')$$, 'MODE', 'unknown mode refused');
-- a waiter sees only their own row, and cannot change the rule
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')), 1::bigint, 'waiter sees only their own row');
select t_raises($$select tip_rules_save('20000000-0000-0000-0000-000000000001', 'individual', '{}')$$, 'FORBIDDEN', 'waiter cannot change the tip rule');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select * from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days')$$, 'FORBIDDEN', 'another organisation cannot read the report');
reset role;

-- ---------------------------------------------------------------- devices
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
create temp table dv as select * from device_register('20000000-0000-0000-0000-000000000001', 'Terrace phone', 'softpos_phone');
select t_eq((select pairing_code ~ '^[0-9]{6}$' from dv), true, 'device gets a six-digit code');
select t_eq((select status from terminal_devices where id = (select id from dv)), 'pairing', 'waiting to pair');
select t_raises($$select device_register('20000000-0000-0000-0000-000000000001', 'x', 'softpos_phone')$$, 'INVALID_INPUT', 'name too short');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_raises($$select device_register('20000000-0000-0000-0000-000000000001', 'Waiter phone', 'softpos_phone')$$, 'FORBIDDEN', 'waiter cannot register devices');
select t_eq((select device_pair('000000', 'android')), null::uuid, 'a wrong code pairs nothing');
select device_pair((select pairing_code from dv), 'android');
select t_eq((select status || ':' || coalesce(platform, '') || ':' || (pairing_code is null)::text from terminal_devices where id = (select id from dv)), 'active:android:true', 'pairing activates the device and clears the code');
select t_eq((select device_pair((select pairing_code from dv), 'android')), null::uuid, 'a used code is gone');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select device_set_status((select id from dv), 'disabled');
select t_eq((select status from terminal_devices where id = (select id from dv)), 'disabled', 'a lost phone can be disabled');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select device_set_status((select id from dv), 'active')$$, 'NOT_FOUND', 'another organisation cannot touch it');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
-- an expired code does not pair
create temp table dv2 as select * from device_register('20000000-0000-0000-0000-000000000001', 'Late phone', 'softpos_phone');
reset role;
update terminal_devices set pairing_expires_at = now() - interval '1 minute' where id = (select id from dv2);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select device_pair((select pairing_code from dv2), 'ios')), null::uuid, 'an expired code does not pair');
-- guessing is rate-limited
do $$ begin for i in 1 .. 9 loop begin perform device_pair(lpad(i::text, 6, '0'), 'ios'); exception when others then null; end; end loop; end $$;
select t_raises($$select device_pair('999999', 'ios')$$, 'RATE_LIMITED', 'too many wrong codes: locked for a while');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select device_remove((select id from dv));
select t_eq((select count(*) from terminal_devices where id = (select id from dv)), 0::bigint, 'a device can be removed');
reset role;

-- ---------------------------------------------------------------- receipt deliveries
select t_eq(normalize_receipt_target('sms', '050 123 4567'), '+971501234567', 'receipts: UAE mobile typed locally');
select t_eq(normalize_receipt_target('sms', '00971501234567'), '+971501234567', 'receipts: 00971 form');
select t_eq(normalize_receipt_target('sms', '12345'), null::text, 'receipts: junk number refused');
select t_eq(normalize_receipt_target('email', ' Sara@Example.COM '), 'sara@example.com', 'receipts: email lower-cased');
select t_eq(normalize_receipt_target('email', 'sara@'), null::text, 'receipts: junk email refused');
select t_eq(mask_receipt_target('sms', '+971501234567'), '+971 ••• ••• 567', 'receipts: phone masked');
select t_eq(mask_receipt_target('email', 'sara@example.com'), 's•••@example.com', 'receipts: email masked');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
create temp table rq as select receipt_queue((select id from payment_attempts where idempotency_key = 'cash-1'), 'sms', '050 123 4567') as id;
select t_eq((select to_masked from receipt_deliveries where id = (select id from rq)), '+971 ••• ••• 567', 'staff see the recipient masked');
select t_eq((select receipt_queue((select id from payment_attempts where idempotency_key = 'cash-1'), 'sms', '0501234567')), (select id from rq), 'the same receipt twice in a minute is one message');
select t_eq((select count(*) from receipt_targets), 0::bigint, 'staff cannot read the full address');
select t_detail($$select receipt_queue((select id from payment_attempts where idempotency_key = 'cash-1'), 'email', 'nope')$$, 'email', 'bad email refused');
select t_raises($$select receipt_queue(gen_random_uuid(), 'email', 'a@b.co')$$, 'NOT_FOUND', 'unknown payment');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select t_raises($$select receipt_queue((select id from payment_attempts where idempotency_key = 'cash-1'), 'email', 'a@b.co')$$, 'NOT_FOUND', 'another organisation cannot send our receipts');
select t_eq((select count(*) from receipt_deliveries), 0::bigint, 'another organisation cannot read the log');
reset role;
select t_eq((select target from receipt_targets where delivery_id = (select id from rq)), '+971501234567', 'the server keeps the full number to deliver it');

-- ---------------------------------------------------------------- credit notes
create temp table inv as select id from e_invoices where number = 'INV-T-1';
select t_eq(credit_note_creditable((select id from inv)), 0::bigint, 'nothing refunded: nothing to credit');
insert into refunds(org_id, venue_id, attempt_id, idempotency_key, amount_minor, reason, status, requested_by)
select '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', attempt_id, 'rf-cn-1', 1000, 'Dish sent back', 'succeeded', '60000000-0000-0000-0000-000000000001' from e_invoices where number = 'INV-T-1';
select t_eq(credit_note_creditable((select id from inv)), 1000::bigint, 'a refund makes that amount creditable');
select t_raises($$insert into credit_notes(org_id, venue_id, invoice_id, attempt_id, number, total_minor, currency, reason, xml, asp, asp_status)
  select org_id, venue_id, id, attempt_id, 'CN-T-0', 1001, 'AED', 'Dish sent back', '<CreditNote/>', 'fake_asp', 'accepted' from e_invoices where number = 'INV-T-1'$$, 'EXCEEDS_REMAINING', 'a credit note cannot exceed the refund');
insert into credit_notes(org_id, venue_id, invoice_id, attempt_id, number, total_minor, currency, reason, xml, asp, asp_status)
  select org_id, venue_id, id, attempt_id, 'CN-T-1', 1000, 'AED', 'Dish sent back', '<CreditNote/>', 'fake_asp', 'accepted' from e_invoices where number = 'INV-T-1';
select t_eq(credit_note_creditable((select id from inv)), 0::bigint, 'after the credit note nothing is left to credit');
select t_raises($$insert into credit_notes(org_id, venue_id, invoice_id, attempt_id, number, total_minor, currency, reason, xml, asp, asp_status)
  select org_id, venue_id, id, attempt_id, 'CN-T-2', 1, 'AED', 'Again', '<CreditNote/>', 'fake_asp', 'accepted' from e_invoices where number = 'INV-T-1'$$, 'EXCEEDS_REMAINING', 'credited in full: no more');
select t_raises($$insert into credit_notes(org_id, venue_id, invoice_id, attempt_id, number, total_minor, currency, reason, xml, asp, asp_status)
  select org_id, venue_id, id, attempt_id, 'CN-T-1', 1, 'AED', 'Dup number', '<CreditNote/>', 'fake_asp', 'rejected' from e_invoices where number = 'INV-T-1'$$, '%credit_notes_org_id_number_key', 'credit note numbers are unique per supplier');
select t_eq(next_credit_note_number('10000000-0000-0000-0000-000000000001') like 'CN-20__-000001', true, 'credit note numbering starts at 1');
select t_eq(next_credit_note_number('10000000-0000-0000-0000-000000000001') like 'CN-20__-000002', true, 'and is sequential');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select t_eq((select count(*) from credit_notes), 0::bigint, 'waiters cannot read tax documents');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select t_eq((select count(*) from credit_notes), 1::bigint, 'owner reads them');
select t_raises($$select next_credit_note_number('10000000-0000-0000-0000-000000000001')$$, 'permission denied', 'numbers only issued by the server');
reset role;

-- ---------------------------------------------------------------- pickup counters
insert into tables(id, org_id, venue_id, label, kind) values ('30000000-0000-0000-0000-000000000031', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Pool bar', 'counter');
insert into orders(org_id, venue_id, table_id, idempotency_key, pay_mode, total_minor) values
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000031', 'pk-1', 'now', 900),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000031', 'pk-2', 'now', 900),
  ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'pk-3', 'later', 900);
select t_eq((select array_agg(pickup_number order by created_at, idempotency_key) from orders where idempotency_key in ('pk-1', 'pk-2')), array[1, 2], 'counter orders get 1, 2');
select t_eq((select pickup_number from orders where idempotency_key = 'pk-3'), null::int, 'table orders have no pickup number');
update orders set status = 'ready' where idempotency_key = 'pk-1';
select t_eq((select status::text from orders where idempotency_key = 'pk-1'), 'ready', 'the ready status exists');
select t_raises($$update orders set pickup_number = 2 where idempotency_key = 'pk-3'$$, '%one_pickup_number_per_day', 'a pickup number cannot repeat on the same day');

-- tip rate needs the base each person's tips were paid on
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select tip_rules_save('20000000-0000-0000-0000-000000000001', 'individual', '{}');
select t_eq((select base_minor from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days') where name = 'Waiter A'), 5000::bigint, 'report carries the base the tips were paid on');
select tip_rules_save('20000000-0000-0000-0000-000000000001', 'pooled_equal', '{"waiter":1}');
select t_eq((select base_minor from tips_report('20000000-0000-0000-0000-000000000001', now() + interval '9 days', now() + interval '11 days') where name = 'Waiter A'), 5000::bigint, 'and in a pool it is still their own tables''');
reset role;
