-- Help portal: customers open and follow requests without signing in; private links; limits; staff see the requester and replies reach the customer.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id where p.auth_user_id = :'mgr'::uuid and s.name = 'Support lead' on conflict do nothing;
create temp table res (k text primary key, n int, tok text); grant all on res to anon, authenticated;
insert into contact (company_id, first_name, last_name, email) select (select id from company where name like 'Gulf%'), 'Portal', 'Customer', 'portal.customer@example.test';
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_raises($$select desk_portal_save(true, 'help-gulf')$$, 'FORBIDDEN', 'only an administrator opens the portal');
set request.jwt.claim.sub = :'admin';
select t_raises($$select desk_portal_save(true, '')$$, 'INVALID_INPUT', 'an open portal needs a handle');
select t_raises($$select desk_portal_save(true, 'A B')$$, 'INVALID_INPUT', 'a handle is lowercase letters, digits and dashes');
select desk_portal_save(true, 'help-gulf'); select t_eq(desk_portal() ->> 'slug', 'help-gulf', 'the portal is open under its handle');
set request.jwt.claim.sub = :'badmin'; select t_raises($$select desk_portal_save(true, 'help-gulf')$$, 'DUPLICATE_SLUG', 'a handle belongs to one company');
reset role; set role anon;
select t_raises($$select portal_ticket_create('nope', '{}')$$, 'PORTAL_CLOSED', 'an unknown portal is closed');
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"","email":"a@b.test","subject":"s","message":"m"}')$$, 'INVALID_INPUT', 'a name is needed');
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"A","email":"not-an-email","subject":"s","message":"m"}')$$, 'INVALID_INPUT', 'and an email');
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"A","email":"a@b.test","subject":"","message":"m"}')$$, 'INVALID_INPUT', 'and a subject');
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"A","email":"a@b.test","subject":"s","message":""}')$$, 'INVALID_INPUT', 'and a message');
insert into res select 'one', (r ->> 'number')::int, r ->> 'token' from (select portal_ticket_create('help-gulf', '{"name":"Portal Customer","email":"Portal.Customer@Example.Test","subject":"Cannot print receipts","message":"The printer jams."}') r) x;
select t_eq((select length(tok) from res where k = 'one'), 32, 'a private link token is issued');
select t_eq((portal_ticket_status('help-gulf', (select n from res where k = 'one'), (select tok from res where k = 'one')) ->> 'status'), 'open', 'the customer follows it with the token');
select t_raises(format($$select portal_ticket_status('help-gulf', %s, '%s')$$, (select n from res where k = 'one'), repeat('0', 32)), 'NOT_FOUND', 'a wrong token finds nothing');
select t_raises(format($$select portal_ticket_status('help-gulf', %s, 'short')$$, (select n from res where k = 'one')), 'NOT_FOUND', 'neither does a malformed one');
select portal_ticket_reply('help-gulf', (select n from res where k = 'one'), (select tok from res where k = 'one'), 'It is the left tray.');
select t_eq(jsonb_array_length(portal_ticket_status('help-gulf', (select n from res where k = 'one'), (select tok from res where k = 'one')) -> 'replies'), 1, 'the customer can reply');
select t_raises(format($$select portal_ticket_reply('help-gulf', %s, '%s', 'x')$$, (select n from res where k = 'one'), repeat('1', 32)), 'NOT_FOUND', 'but only with their own token');
select t_raises(format($$select portal_ticket_reply('help-gulf', %s, '%s', ' ')$$, (select n from res where k = 'one'), (select tok from res where k = 'one')), 'INVALID_INPUT', 'an empty reply is refused');
select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"1","message":"m"}'); select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"2","message":"m"}'); select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"3","message":"m"}');
select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"4","message":"m"}'); select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"5","message":"m"}');
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"R","email":"limit@example.test","subject":"6","message":"m"}')$$, 'RATE_LIMITED', 'five requests a day per address, then slow down');
reset role;
select t_eq((select count(*) from email_event where kind = 'ticket_received' and to_email = 'portal.customer@example.test'), 1::bigint, 'the customer got a "received" email (address lower-cased)');
select t_eq((select contact_id is not null from ticket where portal_token = (select tok from res where k = 'one')), true, 'the request is linked to the contact with that email');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_eq((select requester_name from ticket_v where number = (select n from res where k = 'one')), 'Portal Customer', 'staff see who asked');
select t_eq((select count(*) from ticket_comment_v where ticket_id = (select id from ticket_v where number = (select n from res where k = 'one')) and from_customer), 1::bigint, 'and which replies are the customer''s');
select ticket_comment_add((select id from ticket_v where number = (select n from res where k = 'one')), 'Try the left tray.', true);
reset role; select t_eq((select count(*) from email_event where kind = 'ticket_reply' and to_email = 'portal.customer@example.test'), 0::bigint, 'an internal note is never emailed');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select ticket_comment_add((select id from ticket_v where number = (select n from res where k = 'one')), 'Please try the left tray.', false);
reset role; select t_eq((select count(*) from email_event where kind = 'ticket_reply' and to_email = 'portal.customer@example.test'), 1::bigint, 'a public reply is emailed with the private link');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select ticket_save((select id from ticket_v where number = (select n from res where k = 'one')), '{"status":"closed"}');
reset role; set role anon;
select t_raises(format($$select portal_ticket_reply('help-gulf', %s, '%s', 'thanks')$$, (select n from res where k = 'one'), (select tok from res where k = 'one')), 'TICKET_CLOSED', 'a closed request takes no replies');
reset role;
set role authenticated; set request.jwt.claim.sub = :'admin'; select desk_portal_save(false, 'help-gulf'); reset role; set role anon;
select t_raises($$select portal_ticket_create('help-gulf', '{"name":"A","email":"a@b.test","subject":"s","message":"m"}')$$, 'PORTAL_CLOSED', 'switching the portal off closes it');
reset role;
-- leave the desk as later tests expect it
delete from ticket where portal_token is not null; update desk_setting set next_number = 1, portal_enabled = false, portal_slug = null; delete from email_event where kind in ('ticket_received', 'ticket_reply'); delete from contact where email = 'portal.customer@example.test'; delete from permission_set_assignment where user_id = (select id from user_profile where auth_user_id = :'mgr'::uuid) and set_id in (select id from permission_set where name = 'Support lead');
