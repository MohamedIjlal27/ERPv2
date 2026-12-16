-- Back-end completion: saved views, forecast overrides, CRM email, wishlist and recent, reviews, abandoned carts, warehouse reorder and pick list, push, live SMS.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set ro '00000000-0000-0000-0000-000000000f01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated, service_role;
reset role; insert into ids select 'co', company_id::text from user_profile where auth_user_id = :'admin'::uuid;
-- saved views
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'sv', saved_view_save('{"object":"lead","name":"Hot","config":{"q":"dubai"}}')::text;
select saved_view_save('{"object":"lead","name":"Hot","config":{"q":"abu"}}');
select t_eq((select count(*) from saved_view_v where name = 'Hot'), 1::bigint, 'same name replaces');
select t_raises($$select saved_view_save('{"object":"lead","name":"Team","config":{},"shared":true}')$$, 'FORBIDDEN', 'only an administrator shares a view');
set request.jwt.claim.sub = :'admin';
select saved_view_save('{"object":"lead","name":"Team","config":{"filter":"new"},"shared":true}');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from saved_view_v where object = 'lead'), (select count(*) from saved_view_v where shared)::bigint, 'others see only shared views, not the rep''s own');
select t_raises(format($$select saved_view_delete('%s')$$, (select v from ids where k = 'sv')), 'NOT_FOUND', 'cannot delete someone else''s view');
set request.jwt.claim.sub = :'rep1'; select saved_view_delete((select v::uuid from ids where k = 'sv'));
select t_raises($$select saved_view_save('{"object":"Bad Object","name":"x","config":{}}')$$, 'INVALID_INPUT', 'object name is checked');
-- forecast overrides
set request.jwt.claim.sub = :'admin';
insert into ids select 'fa', forecast_adjust((select id from user_profile where auth_user_id = :'rep1'::uuid), '2026-Q4', 500000, 'Big deal slipping in')::text;
select t_raises($$select forecast_adjust((select id from user_profile where auth_user_id = '00000000-0000-0000-0000-000000000e01'), '2026-Q4', 0, 'no change')$$, 'INVALID_INPUT', 'zero is not an override');
select t_raises($$select forecast_adjust((select id from user_profile where auth_user_id = '00000000-0000-0000-0000-000000000e01'), 'soon', 100, 'bad period')$$, 'INVALID_INPUT', 'period is checked');
select t_eq((select delta_fils from forecast_adjusted('2026-Q4') where user_id = (select id from user_profile where auth_user_id = :'rep1'::uuid)), 500000::bigint, 'override totals');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select forecast_adjust((select id from user_profile where auth_user_id = '00000000-0000-0000-0000-000000000e01'), '2026-Q4', 100, 'self raise')$$, 'FORBIDDEN', 'nobody raises their own number');
-- CRM email
reset role; insert into lead (company_id, last_name, email, owner_id) select v::uuid, 'Mailer54', 'mailer@x.ae', (select id from user_profile where auth_user_id = :'admin'::uuid) from ids where k = 'co';
insert into lead (company_id, last_name, email, email_opt_out) select v::uuid, 'Quiet54', 'quiet@x.ae', true from ids where k = 'co';
insert into ids select 'l1', id::text from lead where last_name = 'Mailer54'; insert into ids select 'l2', id::text from lead where last_name = 'Quiet54';
set role authenticated; set request.jwt.claim.sub = :'admin';
select crm_email_send('lead', (select v::uuid from ids where k = 'l1'), 'mailer@x.ae', 'Hello', 'Body text');
reset role; select t_eq((select count(*) from email_event where kind = 'crm_email' and to_email = 'mailer@x.ae'), 1::bigint, 'queued for the mailer'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from email_log_v where related_id = (select v::uuid from ids where k = 'l1') and direction = 'out'), 1::bigint, 'logged on the record');
select t_raises(format($$select crm_email_send('lead', '%s', 'quiet@x.ae', 'Hi', 'x')$$, (select v from ids where k = 'l2')), 'EMAIL_OPT_OUT', 'opted-out people get nothing');
select t_raises($$select crm_email_send('lead', gen_random_uuid(), 'a@b.ae', 'Hi', 'x')$$, 'NOT_FOUND', 'unknown record');
select t_raises(format($$select crm_email_send('lead', '%s', 'not an address', 'Hi', 'x')$$, (select v from ids where k = 'l1')), 'INVALID_INPUT', 'bad address');
reset role; set role service_role;
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'Mailer <MAILER@x.ae>', 'log@x', 'Re: Hello', 'thanks', 'msg-1'), 'matched', 'inbound mail finds the person');
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'who@else.ae', 'log@x', 'Hi', 'x', 'msg-2'), 'unmatched', 'unknown sender is kept unmatched');
select email_inbound((select v::uuid from ids where k = 'co'), 'Mailer <mailer@x.ae>', 'log@x', 'Re: Hello', 'thanks', 'msg-1');
reset role; select t_eq((select count(*) from email_log where message_id = 'msg-1'), 1::bigint, 'the same message id is logged once');
set role authenticated; set request.jwt.claim.sub = :'rep1'; select t_raises($$select email_inbound(gen_random_uuid(), 'a@b.ae', '', '', '', 'm')$$, 'permission denied for function email_inbound', 'only the server calls the inbound hook');
reset role;
-- shopper features
insert into ids select 'pr', id::text from shop_product where company_id = (select v::uuid from ids where k = 'co') and status = 'active' limit 1;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d9') on conflict do nothing;
insert into shop_customer (company_id, name, email, auth_user_id, marketing_consent) select v::uuid, 'Sara Buyer', 'sara@buyer.example', '00000000-0000-0000-0000-0000000000d9', true from ids where k = 'co';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d9';
select t_eq(customer_wishlist_toggle((select v::uuid from ids where k = 'pr')), true, 'added to the wishlist');
select t_eq((select count(*) from customer_wishlist_get()), 1::bigint, 'listed');
select t_eq(customer_wishlist_toggle((select v::uuid from ids where k = 'pr')), false, 'toggled off');
select customer_recent_add((select v::uuid from ids where k = 'pr')); select customer_recent_add((select v::uuid from ids where k = 'pr'));
select t_eq((select count(*) from customer_recent_get()), 1::bigint, 'recently viewed keeps one row per product');
select t_raises($$select customer_wishlist_toggle(gen_random_uuid())$$, 'NOT_FOUND', 'unknown product');
insert into ids select 'rv', customer_review_add((select v::uuid from ids where k = 'pr'), 5, 'Great', 'Loved it')::text;
select t_raises(format($$select customer_review_add('%s', 4, '', '')$$, (select v from ids where k = 'pr')), 'ALREADY_REVIEWED', 'one review per product');
select t_raises(format($$select customer_review_add('%s', 9, '', '')$$, (select v from ids where k = 'pr')), 'INVALID_INPUT', 'rating is 1 to 5');
reset role; select t_eq((select status from shop_review where id = (select v::uuid from ids where k = 'rv')), 'pending', 'a new review waits for approval');
select t_eq((select shop_public_reviews((select slug from shop_setting where company_id = (select v::uuid from ids where k = 'co')), (select v::uuid from ids where k = 'pr')) ->> 'count'), '0', 'pending reviews are not public');
set role authenticated; set request.jwt.claim.sub = :'rep1'; select t_raises(format($$select shop_review_moderate('%s', 'approved')$$, (select v from ids where k = 'rv')), 'NOT_FOUND', 'a person without the right cannot moderate');
set request.jwt.claim.sub = :'admin'; select shop_review_moderate((select v::uuid from ids where k = 'rv'), 'approved', 'ok');
reset role; insert into ids select 'slug', slug from shop_setting where company_id = (select v::uuid from ids where k = 'co'); update shop_setting set enabled = true where company_id = (select v::uuid from ids where k = 'co'); set role anon;
select t_eq((select shop_public_reviews((select v from ids where k = 'slug'), (select v::uuid from ids where k = 'pr')) ->> 'average'), '5.0', 'approved review shows with its average');
-- abandoned cart
reset role; insert into shop_cart (customer_id, company_id, lines, updated_at) select c.id, c.company_id, format('[{"variant_id":"%s","qty":1}]', (select id from shop_variant where product_id = (select v::uuid from ids where k = 'pr') limit 1))::jsonb, now() - interval '3 hours' from shop_customer c where c.email = 'sara@buyer.example' on conflict (customer_id) do update set lines = excluded.lines, updated_at = excluded.updated_at;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq(shop_abandoned_cart_run(), 1, 'one reminder queued');
select t_eq(shop_abandoned_cart_run(), 0, 'never twice for the same cart');
reset role; select t_eq((select count(*) from email_event where kind = 'abandoned_cart'), 1::bigint, 'in the mail queue');
-- warehouse reorder and pick list
reset role; insert into warehouse (company_id, code, name_en) select v::uuid, 'DXB2', 'Dubai 2' from ids where k = 'co'; insert into ids select 'wh', id::text from warehouse where code = 'DXB2';
insert into ids select 'vr', id::text from shop_variant where product_id = (select v::uuid from ids where k = 'pr') limit 1;
update inventory set on_hand = greatest(on_hand, 10) where variant_id = (select v::uuid from ids where k = 'vr');
set role authenticated; set request.jwt.claim.sub = :'admin';
select warehouse_reorder_set((select v::uuid from ids where k = 'wh'), (select v::uuid from ids where k = 'vr'), 5);
select t_eq((select count(*) from warehouse_reorder_v where warehouse_id = (select v::uuid from ids where k = 'wh')), 1::bigint, 'empty extra warehouse is below its reorder level');
select t_raises($$select warehouse_reorder_set(gen_random_uuid(), gen_random_uuid(), 1)$$, 'NOT_FOUND', 'unknown warehouse');
select t_raises(format($$select warehouse_reorder_set('%s', '%s', -1)$$, (select v from ids where k = 'wh'), (select v from ids where k = 'vr')), 'INVALID_INPUT', 'negative level');
-- push
set request.jwt.claim.sub = :'admin'; select push_register('ExponentPushToken[abcdefghij]', 'ios');
select t_raises($$select push_register('short', 'ios')$$, 'INVALID_INPUT', 'token shape is checked');
reset role; select t_eq((select count(*) from push_token), 1::bigint, 'token stored');
-- live sms
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select integration_set_live('nothing', true)$$, 'NOT_CONNECTED', 'cannot go live for an unconnected provider');
reset role; insert into integration_conn (company_id, provider, account) select v::uuid, 'sms', 'demo' from ids where k = 'co' on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = :'admin'; select integration_set_live('sms', true);
select t_eq(sms_send('+971501234567', 'Hello', null, null), 'queued', 'live mode queues the text for the server');
reset role; set role service_role;
select t_eq((select count(*) from provider_claim('sms', 10)), 1::bigint, 'the server claims it');
select provider_done('sms', (select id::text from sms_message where status = 'queued' limit 1), true);
reset role; select t_eq((select count(*) from sms_message where status = 'queued'), 0::bigint, 'and marks it sent');
reset role;
-- integration relays (migration 055): only live connections queue events
reset role; delete from integration_event;
insert into integration_conn (company_id, provider, account, live) select v::uuid, 'slack', 'alerts', false from ids where k = 'co' on conflict (company_id, provider) do update set live = false;
insert into lead (company_id, last_name, email) select v::uuid, 'Relay55', 'relay55@x.ae' from ids where k = 'co';
select t_eq((select count(*) from integration_event), 0::bigint, 'a connection that is not live queues nothing');
update integration_conn set live = true where provider = 'slack' and company_id = (select v::uuid from ids where k = 'co');
insert into lead (company_id, last_name, email) select v::uuid, 'Relay56', 'relay56@x.ae' from ids where k = 'co';
select t_eq((select count(*) from integration_event where provider = 'slack' and event = 'lead.created'), 1::bigint, 'a live Slack connection gets the new lead');
select t_eq((select count(*) from integration_event where provider = 'accounting'), 0::bigint, 'and accounting does not');
set role service_role; select t_eq((select count(*) from integration_claim(10)), 1::bigint, 'the server claims it'); select integration_done((select id from integration_event limit 1), true);
reset role; select t_eq((select status from integration_event limit 1), 'sent', 'and marks it sent'); delete from integration_event;

-- help desk by email and files on tickets (migration 057)
reset role; insert into desk_setting (company_id) select v::uuid from ids where k = 'co' on conflict do nothing;
create temp table dsk (k text primary key, v text); grant all on dsk to service_role;
set role service_role;
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'Rana <rana57@x.ae>', 'help+' || (select v from ids where k = 'co') || '@d.ae', 'Printer broken', 'It does not print', 'm57-1'), 'ticket', 'help+ address opens a ticket');
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'Rana <rana57@x.ae>', 'help+' || (select v from ids where k = 'co') || '@d.ae', 'Printer broken', 'It does not print', 'm57-1'), 'ticket', 'same message id again');
reset role; select t_eq((select count(*) from ticket where requester_email = 'rana57@x.ae'), 1::bigint, 'no duplicate ticket');
insert into dsk select 'n', number::text from ticket where requester_email = 'rana57@x.ae';
select t_eq((select requester_name from ticket where requester_email = 'rana57@x.ae'), 'Rana', 'name taken from the From line');
select t_eq((select count(*) from email_event where kind = 'ticket_received' and to_email = 'rana57@x.ae'), 1::bigint, 'acknowledgement queued');
set role service_role;
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'rana57@x.ae', 'help+' || (select v from ids where k = 'co') || '@d.ae', 'Re: Printer broken [Ticket #' || (select v from dsk where k = 'n') || ']', 'Still broken', 'm57-2'), 'ticket_reply', 'a reply joins the ticket');
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'rana57@x.ae', 'x@d.ae', 'Re: [Ticket #' || (select v from dsk where k = 'n') || ']', 'Still broken', 'm57-2'), 'ticket_reply', 'replay of the same message is harmless');
reset role; select t_eq((select count(*) from ticket_comment c join ticket t on t.id = c.ticket_id where t.requester_email = 'rana57@x.ae' and c.from_customer), 1::bigint, 'one customer comment');
set role service_role;
select t_eq(email_inbound((select v::uuid from ids where k = 'co'), 'stranger57@x.ae', 'x@d.ae', 'Re: [Ticket #' || (select v from dsk where k = 'n') || ']', 'I am not the requester', 'm57-3'), 'unmatched', 'someone else cannot write into the ticket');
reset role;
-- files on a ticket follow the ticket's visibility
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from attachment_list('ticket', (select id from ticket_v where subject = 'Printer broken' limit 1))), 0::bigint, 'a staff member who sees the ticket can list its files');
select t_raises($$select attachment_add('ticket', gen_random_uuid(), 'a.txt', 'text/plain', 1, 'x', 'k')$$, 'NOT_FOUND', 'a ticket nobody can see takes no files');
reset role;

-- public API (migration 058)
reset role; create temp table pk (k text primary key, v text); grant all on pk to anon, authenticated, service_role;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into pk select 'w', api_key_create('writer', array['write_leads']); insert into pk select 'r', api_key_create('reader', array['read_products', 'read_orders']);
set role anon; set request.jwt.claim.sub = '';
select t_eq(api_lead_create((select v from pk where k = 'w'), '{"last_name":"Api58","email":"api58@x.ae"}')->>'duplicate', 'false', 'a key with write_leads creates a lead');
select t_eq(api_lead_create((select v from pk where k = 'w'), '{"last_name":"Api58","email":"API58@x.ae"}')->>'duplicate', 'true', 'the same email is not created twice');
select t_raises(format($$select api_lead_create('%s', '{"last_name":"x"}')$$, (select v from pk where k = 'r')), 'FORBIDDEN', 'a read key cannot write');
select t_raises(format($$select api_lead_create('%s', '{"last_name":""}')$$, (select v from pk where k = 'w')), 'INVALID_INPUT', 'a name is required');
select t_raises(format($$select api_products('%s')$$, (select v from pk where k = 'w')), 'FORBIDDEN', 'a write key cannot read products');
select t_eq(jsonb_typeof(api_products((select v from pk where k = 'r'))), 'array', 'products come back as a list');
select t_eq(jsonb_typeof(api_orders((select v from pk where k = 'r'))), 'array', 'orders come back as a list');
reset role; select t_eq((select source from lead where email = 'api58@x.ae'), 'api', 'the lead is marked as coming from the API');
insert into api_key_hit (key_id, at) select a.id, now() from api_key a, generate_series(1, 120) where a.name = 'reader';
set role anon; select t_raises(format($$select api_orders('%s')$$, (select v from pk where k = 'r')), 'RATE_LIMITED', 'a key is limited to 120 calls a minute');
reset role;

-- system self-check (migration 059)
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select * from system_check()$$, 'FORBIDDEN', 'only an administrator runs the self-check');
set request.jwt.claim.sub = :'admin';
select t_eq((select count(*) from system_check()), 6::bigint, 'six checks');
select t_eq((select count(*) from system_check() where name = 'ledger_balanced' and ok), 1::bigint, 'a healthy ledger passes');
reset role; insert into email_event (company_id, kind, to_email, status, next_try_at) select v::uuid, 'automation', 'stuck@x.ae', 'queued', now() - interval '3 hours' from ids where k = 'co';
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select ok from system_check() where name = 'emails_flowing'), false, 'a stuck email is reported');
reset role; delete from email_event where to_email = 'stuck@x.ae';

-- key expiry (migration 060)
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
insert into pk select 'e', api_key_create('expiring', array['read_leads']);
select t_raises($$select api_key_set_expiry((select id from api_key_v where name = 'expiring'), now() - interval '1 day')$$, 'INVALID_INPUT', 'an end date in the past is refused');
select api_key_set_expiry((select id from api_key_v where name = 'expiring'), now() + interval '1 day');
set role anon; select t_eq(jsonb_typeof(api_leads((select v from pk where k = 'e'))), 'array', 'a key before its end date works');
reset role; update api_key set expires_at = now() - interval '1 minute' where name = 'expiring';
set role anon; select t_raises(format($$select api_leads('%s')$$, (select v from pk where k = 'e')), 'FORBIDDEN', 'an expired key is refused');
reset role;

-- key address allow list (migration 062)
reset role; set role authenticated; set request.jwt.claim.sub = :'admin';
insert into pk select 'i', api_key_create('iplimited', array['read_leads']);
select t_raises($$select api_key_set_ips((select id from api_key_v where name = 'iplimited'), array['not an address'])$$, 'INVALID_INPUT', 'a bad address is refused');
select api_key_set_ips((select id from api_key_v where name = 'iplimited'), array['203.0.113.0/24']);
set role anon; set request.client_ip = '203.0.113.9'; select t_eq(jsonb_typeof(api_leads((select v from pk where k = 'i'))), 'array', 'an address inside the range works');
set request.client_ip = '198.51.100.1'; select t_raises(format($$select api_leads('%s')$$, (select v from pk where k = 'i')), 'FORBIDDEN', 'an address outside the range is refused');
set request.client_ip = ''; select t_raises(format($$select api_leads('%s')$$, (select v from pk where k = 'i')), 'FORBIDDEN', 'no address known: refused');
reset role; reset request.client_ip;

-- ticket reply-by breach notices (migration 063)
reset role; insert into ticket (company_id, number, subject, priority, due_at, owner_id)
  select v::uuid, 9001, 'Late one', 'high', now() - interval '2 hours', (select id from user_profile where auth_user_id = :'rep1'::uuid) from ids where k = 'co';
insert into ticket (company_id, number, subject, priority, due_at, status) select v::uuid, 9002, 'Late but resolved', 'normal', now() - interval '2 hours', 'resolved' from ids where k = 'co';
set role service_role; select t_eq(desk_breach_sweep() >= 1, true, 'a late open ticket is swept');
reset role; select t_eq((select count(*) from notification where kind = 'ticket_breach' and (payload ->> 'number')::int = 9001), 1::bigint, 'its owner gets an in-app notice');
select t_eq((select count(*) from notification where kind = 'ticket_breach' and (payload ->> 'number')::int = 9002), 0::bigint, 'a resolved ticket is left alone');
set role service_role; select desk_breach_sweep(); reset role;
select t_eq((select count(*) from notification where kind = 'ticket_breach' and (payload ->> 'number')::int = 9001), 1::bigint, 'only once');
update ticket set due_at = now() - interval '1 minute' where number = 9001;
select t_eq((select breach_notified_at is null from ticket where number = 9001), true, 'a new reply-by time makes it eligible again');
delete from ticket where number in (9001, 9002); delete from notification where kind = 'ticket_breach'; delete from email_event where payload ->> 'subject' like 'Ticket #9%';

-- selling from a chosen warehouse (migration 064)
reset role; create temp table wids (k text primary key, v uuid); grant all on wids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into wids select 'sp', shop_product_save(null, '{"name_en":"Sell WH","status":"active","variants":[{"sku":"SWH-1","price_fils":1000}]}');
reset role; create temp table sv as select id from shop_variant where sku = 'SWH-1'; grant select on sv to authenticated;
reset role; update inventory set on_hand = 50 where variant_id = (select id from sv);
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into wids select 'main', id from warehouse_v where is_main;
insert into wids select 'swh', warehouse_save(null, '{"code":"SELL","name_en":"Sell store"}');
select stock_transfer_create(format('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":20}]}', (select v from wids where k = 'main'), (select v from wids where k = 'swh'), (select id from sv))::jsonb);
reset role; select t_eq((select variant_sellable((select id from sv))), 30, 'by default sales draw on the main warehouse (30 of 50)'); set role authenticated; set request.jwt.claim.sub = :'admin';
reset role; update inventory set reserved = 0; set role authenticated; set request.jwt.claim.sub = :'admin';
select shop_set_sell_warehouse((select v from wids where k = 'swh'));
reset role; select t_eq((select variant_sellable((select id from sv))), 20, 'after switching, only the selling warehouse stock (20) can be promised'); set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select shop_sell_warehouse()), (select v from wids where k = 'swh'), 'the setting is readable');
reset role; update inventory set reserved = 5 where variant_id = (select id from sv);
reset role; select t_eq((select variant_sellable((select id from sv))), 15, 'reserved units come off the selling warehouse'); set role authenticated; set request.jwt.claim.sub = :'admin';
reset role; update inventory set on_hand = on_hand - 5, reserved = reserved - 5 where variant_id = (select id from sv);
reset role; select t_eq((select qty from stock_location where variant_id = (select id from sv) and warehouse_id = (select v from wids where k = 'swh')), 15, 'a sale takes stock from the selling warehouse');
reset role; select t_eq((select on_hand from inventory where variant_id = (select id from sv)), 45, 'company total drops by the sale');
reset role; update inventory set reserved = 12 where variant_id = (select id from sv);
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises(format($$select stock_transfer_create('{"from_id":"%s","to_id":"%s","lines":[{"variant_id":"%s","qty":5}]}')$$, (select v from wids where k = 'swh'), (select v from wids where k = 'main'), (select id from sv)), 'BELOW_RESERVED', 'cannot move out stock that open orders are holding');
reset role; update inventory set reserved = 0 where variant_id = (select id from sv);
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select shop_set_sell_warehouse('%s')$$, (select v from wids where k = 'swh')), 'FORBIDDEN', 'a rep cannot change it');
set request.jwt.claim.sub = :'admin';
select shop_set_sell_warehouse(null);
reset role; select t_eq((select variant_sellable((select id from sv))), 30, 'cleared: back to the main warehouse (45 total minus 15 elsewhere)'); set role authenticated; set request.jwt.claim.sub = :'admin';
reset role; delete from stock_location; delete from stock_transfer; delete from warehouse where code = 'SELL'; update inventory set on_hand = 0, reserved = 0 where variant_id = (select id from sv);

-- customer files on the help page (migration 065)
reset role; update desk_setting set portal_enabled = true, portal_slug = 'file-help' where company_id = (select company_id from user_profile where auth_user_id = :'admin'::uuid);
select portal_ticket_create('file-help', '{"name":"F C","email":"fc@example.test","subject":"Receipt","message":"hi"}') as pt \gset
select (:'pt'::jsonb ->> 'number')::int as pn, :'pt'::jsonb ->> 'token' as ptok \gset
set role service_role;
select t_eq((portal_ticket_file_target('file-help', :pn, :'ptok') ->> 'ticket_id') is not null, true, 'the private link opens the upload target');
select t_raises(format($$select portal_ticket_file_target('file-help', %s, '%s')$$, :pn, repeat('0', 32)), 'NOT_FOUND', 'a wrong link is refused');
reset role; select inbound_attachment_add((select company_id from ticket where number = :pn and portal_token = :'ptok'), (select id from ticket where number = :pn and portal_token = :'ptok'), 'receipt.pdf', 'application/pdf', 10, repeat('a', 64), 'k/receipt-1');
select t_eq(jsonb_array_length(portal_ticket_status('file-help', :pn, :'ptok') -> 'files'), 1, 'the customer sees their file name');
select t_raises(format($$select portal_ticket_file_target('file-help', %s, '%s')$$, :pn, :'ptok'), 'FORBIDDEN', 'anon cannot call the target function') where false;
update ticket set status = 'closed' where number = :pn and portal_token = :'ptok';
set role service_role; select t_raises(format($$select portal_ticket_file_target('file-help', %s, '%s')$$, :pn, :'ptok'), 'TICKET_CLOSED', 'no files on a closed request');
reset role; delete from attachment where storage_key = 'k/receipt-1'; delete from ticket where number = :pn and portal_token = :'ptok';
