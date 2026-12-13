-- Inbox: threads open by handle, link to known people, the chatbot answers by keyword and can capture a lead, replies and status, templates, permissions.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select inbox_template_save(null, '{"name":"x","channel":"sms","body":"y"}')$$, 'FORBIDDEN', 'a front-desk agent cannot edit templates');
select set_config('request.jwt.claim.sub', :'admin', false);
insert into ids select 't', inbox_template_save(null, '{"name":"Welcome back","channel":"whatsapp","body":"Hi {{first_name}} from {{company}}"}');
select t_raises($$select inbox_template_save(null, '{"name":" welcome BACK ","channel":"sms","body":"y"}')$$, 'DUPLICATE_NAME', 'template names are unique');
select t_raises($$select inbox_template_save(null, '{"name":"Bad","channel":"fax","body":"y"}')$$, 'INVALID_INPUT', 'channel must be one we support');
select t_eq(msg_render('Hi {{first_name}} {{last_name}} from {{company}}', 'Sara', 'Ali', 'Acme'), 'Hi Sara Ali from Acme', 'placeholders are filled');
select t_eq(msg_render('Hi {{first_name}}', '', '', ''), 'Hi there', 'a missing first name reads naturally');
insert into ids select 'f', inbox_flow_save(null, '{"name":"Prices","keywords":["Price"," cost "],"reply":"Prices start at AED 100.","capture_lead":true}');
insert into ids select 'a', inbox_receive('whatsapp', '+971 50 111 2233', 'Layla', 'What is the price?');
select t_eq((select count(*) from msg_message_v where thread_id = (select v::uuid from ids where k = 'a'))::int, 2, 'the customer message and the bot reply');
select t_eq((select direction from msg_message_v where thread_id = (select v::uuid from ids where k = 'a') order by created_at desc, direction limit 1), 'bot', 'the bot answered');
select t_eq((select lead_id is not null from msg_thread_v where id = (select v::uuid from ids where k = 'a')), true, 'the flow captured a lead');
select t_eq((select count(*) from lead_v where phone = '+971 50 111 2233' and source = 'chat')::int, 1, 'one lead with the number and source chat');
insert into ids select 'a2', inbox_receive('whatsapp', '+971501112233', '', 'price again');
select t_eq((select count(*) from lead_v where source = 'chat' and last_name = 'Layla')::int, 1, 'a second message does not make a second lead');
select t_eq((select unread from msg_thread_v where id = (select v::uuid from ids where k = 'a'))::int, 2, 'unread counts the customer messages');
select inbox_read((select v::uuid from ids where k = 'a')); select t_eq((select unread from msg_thread_v where id = (select v::uuid from ids where k = 'a'))::int, 0, 'reading clears it');
select inbox_reply((select v::uuid from ids where k = 'a'), 'Thanks, calling you now');
select t_eq((select assignee_id from msg_thread_v where id = (select v::uuid from ids where k = 'a')), current_profile_id(), 'the first reply assigns the thread');
select t_raises($$select inbox_reply(gen_random_uuid(), 'hi')$$, 'NOT_FOUND', 'unknown thread');
select t_raises(format($$select inbox_reply('%s', '   ')$$, (select v from ids where k = 'a')), 'INVALID_INPUT', 'empty replies are refused');
select inbox_status((select v::uuid from ids where k = 'a'), 'closed'); select t_eq((select status from msg_thread_v where id = (select v::uuid from ids where k = 'a')), 'closed', 'closed');
insert into ids select 'a3', inbox_receive('whatsapp', '+971501112233', '', 'hello again'); select t_eq((select status from msg_thread_v where id = (select v::uuid from ids where k = 'a')), 'open', 'a new message reopens it');
select t_raises($$select inbox_receive('telegram', 'x', '', 'hi')$$, 'INVALID_INPUT', 'only known channels');
insert into ids select 'c', record_create('contact', '{"first_name":"Known","last_name":"Person","mobile":"0507776655"}'::jsonb);
insert into ids select 'k', inbox_receive('sms', '050 777 6655', '', 'hello');
select t_eq((select contact_id::text from msg_thread_v where id = (select v::uuid from ids where k = 'k')), (select v from ids where k = 'c'), 'a known mobile number links to the contact');
reset role; set role anon; select t_raises($$select inbox_receive('sms', 'x', '', 'hi')$$, 'permission denied', 'no anonymous access');
