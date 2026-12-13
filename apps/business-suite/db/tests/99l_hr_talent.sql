-- HR talent: interviews and scorecards, offers, talent pool, careers page, checklists, attendance rules and report, expense payout.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
reset role; insert into ids select 'co', company_id::text from user_profile where auth_user_id = :'admin'::uuid;
insert into job_opening (company_id, title_en, description) select v::uuid, 'Barista', 'Make coffee' from ids where k = 'co'; insert into ids select 'jo', id::text from job_opening where title_en = 'Barista';
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'cd', candidate_add('{"name":"Lina Haddad","email":"lina@x.ae","consent":true}')::text;
insert into ids select 'ap', application_create((select v::uuid from ids where k = 'jo'), (select v::uuid from ids where k = 'cd'))::text;
-- interviews
insert into ids select 'iv', hr_interview_save(null, format('{"application_id":"%s","scheduled_at":"2026-12-20T10:00:00Z","mode":"video"}', (select v from ids where k = 'ap'))::jsonb)::text;
select t_raises($$select hr_interview_save(null, '{"application_id":"00000000-0000-0000-0000-00000000dead","scheduled_at":"2026-12-20T10:00:00Z"}')$$, 'NOT_FOUND', 'unknown application');
select t_raises(format($$select hr_interview_save(null, '{"application_id":"%s","scheduled_at":"2026-12-20T10:00:00Z","mode":"smoke"}')$$, (select v from ids where k = 'ap')), 'INVALID_INPUT', 'unknown mode');
select t_raises(format($$select hr_interview_score('%s', '{"skills":9,"communication":3,"culture":3,"recommendation":"hire"}')$$, (select v from ids where k = 'iv')), 'INVALID_INPUT', 'scores are 1 to 5');
select hr_interview_score((select v::uuid from ids where k = 'iv'), '{"skills":4,"communication":5,"culture":4,"recommendation":"hire","notes":"Strong"}');
select t_eq((select status from hr_interview_v where id = (select v::uuid from ids where k = 'iv')), 'done', 'scored interview is done');
select t_raises(format($$select hr_interview_score('%s', '{"skills":4,"communication":5,"culture":4,"recommendation":"hire"}')$$, (select v from ids where k = 'iv')), 'NOT_FOUND', 'cannot score twice');
-- offers
insert into ids select 'of', hr_offer_save((select v::uuid from ids where k = 'ap'), '{"salary_fils":900000,"start_date":"2027-01-10","probation_months":6}')::text;
select hr_offer_save((select v::uuid from ids where k = 'ap'), '{"salary_fils":950000,"start_date":"2027-01-10","probation_months":3}');
select t_eq((select salary_fils from hr_offer_v where application_id = (select v::uuid from ids where k = 'ap')), 950000::bigint, 'a draft offer is replaced, not duplicated');
select t_raises(format($$select hr_offer_status('%s', 'accepted')$$, (select v from ids where k = 'of')), 'INVALID_STATE', 'a draft cannot jump to accepted');
select hr_offer_status((select v::uuid from ids where k = 'of'), 'sent');
select t_raises(format($$select hr_offer_save('%s', '{"salary_fils":1,"start_date":"2027-01-10"}')$$, (select v from ids where k = 'ap')), 'LOCKED', 'a sent offer is locked');
select hr_offer_status((select v::uuid from ids where k = 'of'), 'accepted');
-- talent pool
select hr_pool_set((select v::uuid from ids where k = 'cd'), true, 'Great for next season');
select t_eq((select count(*) from hr_talent_pool_v)::int, 1, 'candidate is in the pool'); select hr_pool_set((select v::uuid from ids where k = 'cd'), false, ''); select t_eq((select count(*) from hr_talent_pool_v)::int, 0, 'and out again');
-- careers page
select t_raises($$select careers_view('acme-jobs')$$, 'NOT_FOUND', 'closed until enabled');
select hr_careers_save('{"slug":"acme-jobs","enabled":true,"intro":"Join us"}');
reset role; set role anon;
select t_eq((select count(*)::int from jsonb_array_elements(careers_view('acme-jobs') -> 'openings') o where o ->> 'title_en' = 'Barista'), 1, 'the public page lists the open job');
select t_raises(format($$select careers_apply('acme-jobs', '{"opening_id":"%s","name":"Sam Ali","email":"sam@x.ae"}')$$, (select v from ids where k = 'jo')), 'CONSENT_REQUIRED', 'consent first');
select t_raises(format($$select careers_apply('acme-jobs', '{"opening_id":"%s","name":"Sam Ali","email":"nope","consent":true}')$$, (select v from ids where k = 'jo')), 'INVALID_INPUT', 'email must look like one');
select careers_apply('acme-jobs', format('{"opening_id":"%s","name":"Sam Ali","email":"sam@x.ae","phone":"0501234567","consent":true}', (select v from ids where k = 'jo'))::jsonb);
select t_raises(format($$select careers_apply('acme-jobs', '{"opening_id":"%s","name":"Sam Ali","email":"SAM@x.ae","consent":true}')$$, (select v from ids where k = 'jo')), 'ALREADY_APPLIED', 'one application per person and job');
select t_raises($$select careers_view('nope')$$, 'NOT_FOUND', 'unknown page');
reset role; select t_eq((select count(*) from application where candidate_id = (select id from candidate where email = 'sam@x.ae'))::int, 1, 'the application arrived in the pipeline'); select t_eq((select source from candidate where email = 'sam@x.ae'), 'careers page', 'tagged with its source');
-- checklists
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'tp', hr_checklist_template_save(null, '{"name":"New joiner","kind":"onboarding","items":["Sign contract","Laptop","  ","Badge"]}')::text;
select t_raises($$select hr_checklist_template_save(null, '{"name":"Bad","kind":"onboarding","items":[]}')$$, 'INVALID_INPUT', 'a template needs at least one item');
insert into ids select 'em', (select id::text from employee_v limit 1);
insert into ids select 'ck', hr_checklist_start((select v::uuid from ids where k = 'em'), (select v::uuid from ids where k = 'tp'))::text;
select t_eq((select jsonb_array_length(items) from hr_checklist_v where id = (select v::uuid from ids where k = 'ck')), 3, 'blank items are dropped');
select hr_checklist_tick((select v::uuid from ids where k = 'ck'), 1, true); select hr_checklist_tick((select v::uuid from ids where k = 'ck'), 2, true);
select t_eq((select completed_at is null from hr_checklist_v where id = (select v::uuid from ids where k = 'ck')), true, 'not complete yet');
select hr_checklist_tick((select v::uuid from ids where k = 'ck'), 3, true);
select t_eq((select completed_at is not null from hr_checklist_v where id = (select v::uuid from ids where k = 'ck')), true, 'complete when every item is done');
select t_raises(format($$select hr_checklist_tick('%s', 9, true)$$, (select v from ids where k = 'ck')), 'INVALID_INPUT', 'index out of range');
-- attendance rules and report: a 09:30 Dubai check-in is 30 minutes late with a 10 minute grace, a 10 hour day is 120 minutes overtime
select hr_attendance_rule_save('{"work_start":"09:00","grace_minutes":10,"std_minutes":480}');
select t_raises($$select hr_attendance_rule_save('{"grace_minutes":500}')$$, 'INVALID_INPUT', 'grace is limited');
reset role; insert into attendance (company_id, employee_id, check_in, check_out) select v::uuid, (select v::uuid from ids where k = 'em'), '2026-11-10T05:30:00Z', '2026-11-10T15:30:00Z' from ids where k = 'co';
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq((select (x ->> 'late_minutes')::int from jsonb_array_elements(hr_attendance_report('2026-11-15')) x where x ->> 'employee_id' = (select v from ids where k = 'em')), 30, 'late by 30 minutes');
select t_eq((select (x ->> 'overtime_minutes')::int from jsonb_array_elements(hr_attendance_report('2026-11-15')) x where x ->> 'employee_id' = (select v from ids where k = 'em')), 120, 'two hours overtime');
-- expense payout
reset role; insert into expense_claim (company_id, employee_id, title, status, total_fils) select v::uuid, (select v::uuid from ids where k = 'em'), 'Taxi', 'approved', 5000 from ids where k = 'co';
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq(jsonb_array_length((select jsonb_agg(x) from jsonb_array_elements(hr_expense_payout_list()) x where x ->> 'title' = 'Taxi')), 1, 'approved claim is on the payout list');
select t_eq(hr_expense_payout_mark(array(select (x ->> 'claim_id')::uuid from jsonb_array_elements(hr_expense_payout_list()) x)) >= 1, true, 'marking pays them');
select t_eq((select count(*) from jsonb_array_elements(hr_expense_payout_list()) x where x ->> 'title' = 'Taxi')::int, 0, 'and they leave the list');
-- rights
select set_config('request.jwt.claim.sub', :'rep1', false);
select t_raises($$select hr_offer_save('00000000-0000-0000-0000-00000000dead', '{}')$$, 'FORBIDDEN', 'without recruitment rights no offers');
select t_raises($$select hr_careers_save('{"slug":"x-x","enabled":true}')$$, 'FORBIDDEN', 'nor careers settings');
select t_raises($$select hr_expense_payout_list()$$, 'FORBIDDEN', 'payout lists are for HR');
