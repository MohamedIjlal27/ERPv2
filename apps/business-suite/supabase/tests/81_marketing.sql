-- Marketing: consent decides who is emailed, rights are separate, the unsubscribe link works without sign-in and is safe to repeat.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'rep1'::uuid and s.name = 'Marketer') or (p.auth_user_id = :'mgr'::uuid and s.name = 'Marketing manager') on conflict do nothing;
create temp table co as select id from company where name like 'Gulf%'; grant select on co to authenticated;
delete from consent where subject_id in (select id from contact where email like '%@mk.example') or subject_id in (select id from lead where email like '%@mk.example'); delete from contact where email like '%@mk.example'; delete from lead where email like '%@mk.example';
insert into contact (company_id, first_name, last_name, email) select (select id from co), x, 'Mk', x || '@mk.example' from unnest(array['yes1', 'yes2', 'noconsent', 'withdrawn']) x;
insert into contact (company_id, first_name, last_name, email, email_opt_out) select (select id from co), 'optout', 'Mk', 'optout@mk.example', true;
insert into lead (company_id, last_name, company_name, email) select (select id from co), 'Mk', 'Mk Co', 'lead1@mk.example';
insert into lead (company_id, last_name, company_name, email) select (select id from co), 'Mk', 'Dup', 'yes1@mk.example';
insert into consent (company_id, subject_type, subject_id, purpose, granted, proof) select (select id from co), 'contact', id, 'marketing', true, 'web form' from contact where email in ('yes1@mk.example', 'yes2@mk.example', 'optout@mk.example');
insert into consent (company_id, subject_type, subject_id, purpose, granted, proof) select (select id from co), 'lead', id, 'marketing', true, 'web form' from lead where email in ('lead1@mk.example', 'yes1@mk.example');
insert into consent (company_id, subject_type, subject_id, purpose, granted, proof, withdrawn_at) select (select id from co), 'contact', id, 'marketing', true, 'old', now() from contact where email = 'withdrawn@mk.example';
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into ids select 'c', campaign_save(null, '{"name":"Spring offer","subject":"Spring offer / عرض الربيع","body":"20 percent off this month.","audience":"both"}');
select t_raises($$select campaign_save(null, '{"name":" "}')$$, 'INVALID_INPUT', 'a campaign needs a name');
select t_raises($$select campaign_save(null, '{"name":"x","audience":"everyone"}')$$, 'INVALID_INPUT', 'and a known audience');
select t_eq((campaign_audience((select v from ids where k = 'c')) ->> 'eligible')::int, 3, 'eligible: yes1 (once, though also a lead), yes2 and the lead; not the one without consent, with consent withdrawn, or opted out');
select t_raises(format($$select campaign_launch('%s')$$, (select v from ids where k = 'c')), 'FORBIDDEN', 'a marketer cannot send');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select campaign_save(null, '{"name":"Nope"}')$$, 'FORBIDDEN', 'a person without the right cannot make campaigns');
set request.jwt.claim.sub = :'mgr';
insert into ids select 'empty', campaign_save(null, '{"name":"Empty","subject":"","body":""}');
select t_raises(format($$select campaign_launch('%s')$$, (select v from ids where k = 'empty')), 'NOT_READY', 'a campaign needs a subject and a body');
select t_eq(campaign_launch((select v from ids where k = 'c')), 3, 'sending queues one email per eligible person');
select t_raises(format($$select campaign_launch('%s')$$, (select v from ids where k = 'c')), 'INVALID_STATE', 'and cannot be sent twice');
select t_raises(format($$select campaign_save('%s', '{"name":"x"}')$$, (select v from ids where k = 'c')), 'LOCKED', 'a sent campaign is closed');
reset role;
select t_eq((select count(*) from email_event where kind = 'campaign' and payload ->> 'campaign_id' = (select v::text from ids where k = 'c')), 3::bigint, 'three emails are in the outbox');
select t_eq((select count(*) from email_event where kind = 'campaign' and to_email in ('noconsent@mk.example', 'withdrawn@mk.example', 'optout@mk.example')), 0::bigint, 'none to people without consent');
select t_eq((select count(distinct to_email) from email_event where kind = 'campaign' and payload ->> 'campaign_id' = (select v::text from ids where k = 'c')), 3::bigint, 'one per address');
create temp table tok as select s.token, s.email from campaign_send s where s.campaign_id = (select v from ids where k = 'c'); grant select on tok to anon;
set role anon;
select t_eq((marketing_unsubscribe((select token from tok where email = 'yes2@mk.example')) ->> 'ok')::boolean, true, 'the unsubscribe link works without signing in');
select t_eq((marketing_unsubscribe((select token from tok where email = 'yes2@mk.example')) ->> 'ok')::boolean, true, 'and twice');
select t_raises($$select marketing_unsubscribe('nope')$$, 'NOT_FOUND', 'a made-up token finds nothing');
select t_raises($$select marketing_unsubscribe('00000000000000000000000000000000')$$, 'NOT_FOUND', 'neither does an unused one');
reset role;
select t_eq((select email_opt_out from contact where email = 'yes2@mk.example'), true, 'the contact is marked opted out');
select t_eq((select count(*) from consent where subject_id = (select id from contact where email = 'yes2@mk.example') and purpose = 'marketing' and granted and withdrawn_at is null), 0::bigint, 'and the marketing consent is withdrawn');
set role authenticated; set request.jwt.claim.sub = :'mgr';
select t_eq((select unsubscribed from campaign_v where id = (select v from ids where k = 'c')), 1, 'the campaign shows one unsubscribe');
insert into ids select 'c2', campaign_save(null, '{"name":"Second","subject":"Hello","body":"Again","audience":"contacts"}');
select t_eq((campaign_audience((select v from ids where k = 'c2')) ->> 'eligible')::int, 1, 'later campaigns skip the person who unsubscribed (only yes1 is left)');
select campaign_cancel((select v from ids where k = 'c2'));
select t_raises(format($$select campaign_cancel('%s')$$, (select v from ids where k = 'c2')), 'NOT_FOUND', 'a cancelled campaign is closed');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from campaign_v), 0::bigint, 'a person without the right sees no campaigns');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from campaign_v), 0::bigint, 'another company sees none');
reset role;
