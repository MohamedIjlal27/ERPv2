-- Outreach: cadences run each step once and stop when the person replies, public forms make one lead per email under a rate limit, reviews are rated once and a low rating makes a follow-up task.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select cadence_save(null, '{"name":"x","steps":[]}')$$, 'FORBIDDEN', 'only people with edit rights change cadences');
select set_config('request.jwt.claim.sub', :'admin', false);
select t_raises($$select cadence_save(null, '{"name":"Bad","steps":[{"day":3,"kind":"task","title":"a"},{"day":1,"kind":"task","title":"b"}]}')$$, 'INVALID_INPUT', 'days must not go backwards');
select t_raises($$select cadence_save(null, '{"name":"Bad","steps":[{"day":1,"kind":"message","title":"a"}]}')$$, 'INVALID_INPUT', 'a message step needs text');
insert into ids select 'c', cadence_save(null, '{"name":"Welcome","steps":[{"day":0,"kind":"message","title":"Say hello","body":"Hi {{first_name}}, welcome!"},{"day":0,"kind":"task","title":"Call them"},{"day":5,"kind":"task","title":"Check in"}]}');
select t_raises($$select cadence_save(null, '{"name":" welcome ","steps":[]}')$$, 'DUPLICATE_NAME', 'cadence names are unique');
insert into ids select 'l', record_create('lead', '{"first_name":"Dina","last_name":"Cad","phone":"0501239876","email":"dina.cad@x.ae"}'::jsonb);
insert into ids select 'e', cadence_enroll((select v::uuid from ids where k = 'c'), 'lead', (select v::uuid from ids where k = 'l'));
select t_raises(format($$select cadence_enroll('%s', 'lead', '%s')$$, (select v from ids where k = 'c'), (select v from ids where k = 'l')), 'ALREADY_ENROLLED', 'one active enrolment per person and cadence');
select t_eq(cadence_run(), 2, 'the two steps due today run');
select t_eq(cadence_run(), 0, 'and never again');
select t_eq((select count(*) from activity_v where related_id = (select v::uuid from ids where k = 'l') and subject = 'Call them')::int, 1, 'the task step made a task');
select t_eq((select count(*) from msg_message_v where body = 'Hi Dina, welcome!')::int, 1, 'the message step wrote to the inbox with the first name');
select t_eq((select step_index from cadence_enrollment_v where id = (select v::uuid from ids where k = 'e')), 2, 'the next step is day 5');
select inbox_receive('whatsapp', '0501239876', '', 'thanks!');
select t_eq((select status from cadence_enrollment_v where id = (select v::uuid from ids where k = 'e')), 'stopped', 'a reply stops the cadence');
select t_eq((select stopped_reason from cadence_enrollment_v where id = (select v::uuid from ids where k = 'e')), 'replied', 'with the reason');
-- forms
select t_raises($$select outreach_form_save(null, '{"name":"F","slug":"x","fields":[{"key":"email","label":"Email"}]}')$$, 'INVALID_INPUT', 'slug shape');
select t_raises($$select outreach_form_save(null, '{"name":"F","slug":"contact-us","fields":[{"key":"first_name","label":"Name"}]}')$$, 'INVALID_INPUT', 'a form needs an email or phone field');
select t_raises($$select outreach_form_save(null, '{"name":"F","slug":"contact-us","fields":[{"key":"email","label":"Email"},{"key":"email","label":"Again"}]}')$$, 'INVALID_INPUT', 'no repeated field');
insert into ids select 'f', outreach_form_save(null, format('{"name":"Contact us","slug":"contact-us","title":"Talk to us","consent_text":"Send me offers","cadence_id":"%s","fields":[{"key":"first_name","label":"Name","required":true},{"key":"email","label":"Email","type":"email","required":true},{"key":"message","label":"Message","type":"textarea"}]}', (select v from ids where k = 'c'))::jsonb);
reset role; set role anon;
select t_eq(form_public_view('contact-us') ->> 'title', 'Talk to us', 'the public page loads without signing in');
select t_raises($$select form_public_submit('contact-us', '{"first_name":"A","email":"nope"}')$$, 'INVALID_INPUT', 'a bad email is refused');
select t_raises($$select form_public_submit('contact-us', '{"email":"a@x.ae"}')$$, 'INVALID_INPUT', 'a required field is refused when empty');
select t_eq(form_public_submit('contact-us', '{"first_name":"Rana","email":"rana.form@x.ae","message":"Hello"}', true) ->> 'thanks', 'Thank you. We will be in touch.', 'submitted');
select t_eq(form_public_submit('contact-us', '{"first_name":"Rana","email":"RANA.form@x.ae"}', false) ->> 'thanks', 'Thank you. We will be in touch.', 'again with the same email');
select t_raises($$select form_public_view('nothing-here')$$, 'NOT_FOUND', 'unknown form');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :'admin', false);
select t_eq((select count(*) from lead_v where lower(email) = 'rana.form@x.ae')::int, 1, 'one lead for one email');
select t_eq((select source from lead_v where lower(email) = 'rana.form@x.ae'), 'web form', 'the source is the form');
reset role; select t_eq((select count(*) from consent where purpose = 'marketing' and proof = 'form contact-us')::int, 1, 'consent recorded once, only because the box was ticked'); set role authenticated; select set_config('request.jwt.claim.sub', :'admin', false);
select t_eq((select submissions from outreach_form_v where slug = 'contact-us'), 2, 'both submissions are kept');
select t_eq((select count(*) from cadence_enrollment_v where subject_type = 'lead' and status = 'active' and subject_id = (select id from lead_v where lower(email) = 'rana.form@x.ae'))::int, 1, 'the new lead joined the form cadence');
-- reviews
insert into ids select 'k', record_create('contact', '{"first_name":"Hana","last_name":"Rev","mobile":"0504440000"}'::jsonb);
select outreach_setting_save('{"review_url":"https://example.com/review","review_threshold":4}');
select t_raises($$select outreach_setting_save('{"review_url":"http://insecure"}')$$, 'INVALID_INPUT', 'https only');
insert into ids select 'r', review_request_send((select v::uuid from ids where k = 'k')) ->> 'token';
select t_raises(format($$select review_request_send('%s')$$, (select v from ids where k = 'k')), 'ALREADY_REQUESTED', 'one open request per 30 days');
select t_eq((select count(*) from msg_message_v where body like 'Hi Hana, how did we do? Please rate us: /r/%')::int, 1, 'the request went to the inbox with the link');
reset role; set role anon;
select t_eq(review_public_view((select v from ids where k = 'r')) ->> 'first_name', 'Hana', 'public review page');
select t_raises($$select review_public_submit('wrong', 5, '')$$, 'NOT_FOUND', 'unknown token');
select t_raises(format($$select review_public_submit('%s', 9, '')$$, (select v from ids where k = 'r')), 'INVALID_INPUT', 'rating 1 to 5');
select t_eq(review_public_submit((select v from ids where k = 'r'), 2, 'Slow service') ->> 'share_url', null, 'a low rating gets no share link');
select t_raises(format($$select review_public_submit('%s', 5, '')$$, (select v from ids where k = 'r')), 'ALREADY_RATED', 'rated once');
reset role; set role authenticated; select set_config('request.jwt.claim.sub', :'admin', false);
select t_eq((select count(*) from activity_v where subject like 'Follow up: 2 star review%')::int, 1, 'a low rating makes a follow-up task');
