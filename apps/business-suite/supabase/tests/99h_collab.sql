-- Collaboration: calls become activities, meetings refuse double-booking and respect who can see them, action items become tasks, chat channels and direct messages.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'u1', id::text from user_profile where auth_user_id = :'rep1'::uuid;
insert into ids select 'c', record_create('contact', '{"first_name":"Call","last_name":"Person"}'::jsonb);
insert into ids select 'call', call_log_add(format('{"contact_id":"%s","direction":"out","duration_s":125,"outcome":"answered","note":"Asked for a quote"}', (select v from ids where k = 'c'))::jsonb);
select t_eq((select count(*) from activity_v where kind = 'call' and subject = 'Call with Call Person (answered)')::int, 1, 'a call also lands on the person''s timeline');
select t_raises($$select call_log_add('{"direction":"out","duration_s":5,"outcome":"answered"}')$$, 'INVALID_INPUT', 'a call needs a person');
select t_raises(format($$select call_log_add('{"contact_id":"%s","direction":"sideways","duration_s":5,"outcome":"answered"}')$$, (select v from ids where k = 'c')), 'INVALID_INPUT', 'direction');
select t_raises(format($$select call_log_add('{"contact_id":"%s","direction":"in","duration_s":-4,"outcome":"answered"}')$$, (select v from ids where k = 'c')), 'INVALID_INPUT', 'no negative durations');
select call_log_note((select v::uuid from ids where k = 'call'), 'Quote sent'); select t_eq((select note from call_log_v where id = (select v::uuid from ids where k = 'call')), 'Quote sent', 'note updated');
-- meetings
insert into ids select 'm', meeting_save(null, format('{"title":"Kick-off","starts_at":"2027-01-10T09:00:00Z","ends_at":"2027-01-10T10:00:00Z","contact_id":"%s","agenda":"Scope","attendees":["%s"]}', (select v from ids where k = 'c'), (select v from ids where k = 'u1'))::jsonb);
select t_eq((select jsonb_array_length(attendees) from meeting_v where id = (select v::uuid from ids where k = 'm')), 2, 'the organiser is always an attendee');
select t_raises($$select meeting_save(null, '{"title":"Clash","starts_at":"2027-01-10T09:30:00Z","ends_at":"2027-01-10T10:30:00Z"}')$$, 'CONFLICT', 'no double booking for an attendee');
select meeting_save(null, '{"title":"Right after","starts_at":"2027-01-10T10:00:00Z","ends_at":"2027-01-10T10:30:00Z"}');
select t_raises($$select meeting_save(null, '{"title":"Backwards","starts_at":"2027-01-11T10:00:00Z","ends_at":"2027-01-11T09:00:00Z"}')$$, 'INVALID_INPUT', 'ends after it starts');
select t_raises($$select meeting_save(null, '{"title":"Too long","starts_at":"2027-01-12T01:00:00Z","ends_at":"2027-01-12T20:00:00Z"}')$$, 'INVALID_INPUT', 'at most 12 hours');
insert into ids select 'a', meeting_action_add((select v::uuid from ids where k = 'm'), 'Send the proposal', (select v::uuid from ids where k = 'u1'));
select t_eq((select count(*) from activity_v where subject = 'Send the proposal' and related_id = (select v::uuid from ids where k = 'c'))::int, 1, 'an action for someone is also their task on the contact');
select t_raises(format($$select meeting_action_add('%s', 'x', '%s')$$, (select v from ids where k = 'm'), gen_random_uuid()), 'INVALID_INPUT', 'an action goes to someone in the meeting');
select meeting_action_done((select v::uuid from ids where k = 'a'), true); select t_eq((select (actions -> 0 ->> 'done')::boolean from meeting_v where id = (select v::uuid from ids where k = 'm')), true, 'action ticked');
select meeting_notes((select v::uuid from ids where k = 'm'), 'Agreed on scope'); select meeting_status((select v::uuid from ids where k = 'm'), 'done'); select t_eq((select status from meeting_v where id = (select v::uuid from ids where k = 'm')), 'done', 'meeting done');
select t_raises(format($$select meeting_save('%s', '{"title":"Edit after done","starts_at":"2027-02-01T09:00:00Z","ends_at":"2027-02-01T10:00:00Z"}')$$, (select v from ids where k = 'm')), 'NOT_FOUND', 'a finished meeting is not edited');
-- visibility and rights
insert into ids select 'ps', id::text from permission_set where name = 'Team collaboration' limit 1;
select admin_assign_sets((select id from user_profile where auth_user_id = :'rep1'::uuid), array[(select v::uuid from ids where k = 'ps')]);
insert into ids select 'm2', meeting_save(null, '{"title":"Private one","starts_at":"2027-03-01T09:00:00Z","ends_at":"2027-03-01T10:00:00Z"}');
select set_config('request.jwt.claim.sub', :'rep1', false);
select t_eq((select count(*) from meeting_v where title = 'Private one')::int, 0, 'a meeting is visible only to its people');
select t_eq((select count(*) from meeting_v where title = 'Kick-off')::int, 1, 'but not hidden from an attendee');
select t_raises(format($$select meeting_notes('%s', 'x')$$, (select v from ids where k = 'm2')), 'NOT_FOUND', 'cannot write on a meeting you are not in');
-- chat
insert into ids select 'ch', chat_channel_create('Sales team');
select t_raises($$select chat_channel_create(' sales TEAM ')$$, 'DUPLICATE_NAME', 'channel names are unique');
select chat_send((select v::uuid from ids where k = 'ch'), 'Morning all');
select set_config('request.jwt.claim.sub', :'admin', false);
select t_eq((select unread from chat_channel_v where id = (select v::uuid from ids where k = 'ch')), 1, 'the other person has one unread');
select chat_read((select v::uuid from ids where k = 'ch')); select t_eq((select unread from chat_channel_v where id = (select v::uuid from ids where k = 'ch')), 0, 'reading clears it');
select t_eq((select count(*) from chat_channel_v where name = 'general')::int, 1, 'a general channel exists');
insert into ids select 'dm', chat_dm((select id from user_profile where auth_user_id = :'rep1'::uuid));
select t_eq(chat_dm((select id from user_profile where auth_user_id = :'rep1'::uuid))::text, (select v from ids where k = 'dm'), 'one direct chat per pair');
select t_raises($$select chat_dm(current_profile_id())$$, 'NOT_FOUND', 'no chat with yourself');
select chat_send((select v::uuid from ids where k = 'dm'), 'Just us');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :'rep1', false);
select t_eq((select count(*) from chat_message_v where body = 'Just us')::int, 1, 'the other person sees the direct message');
select t_raises(format($$select chat_send('%s', '   ')$$, (select v from ids where k = 'ch')), 'INVALID_INPUT', 'no empty messages');
select set_config('request.jwt.claim.sub', :'rep2', false);
select t_eq((select count(*) from chat_message_v where body = 'Just us')::int, 0, 'a third person cannot read it');
