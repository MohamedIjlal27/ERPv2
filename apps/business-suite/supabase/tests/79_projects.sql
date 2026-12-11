-- Projects: rights, tasks, time tracking (own time only), closed projects, summary and the hidden rate.
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'mgr'::uuid and s.name = 'Project manager') or (p.auth_user_id in (:'rep1'::uuid, :'rep2'::uuid) and s.name = 'Project member') on conflict do nothing;
create temp table pu as select auth_user_id a, id from user_profile; grant select on pu to authenticated;
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'p', project_save(null, '{"name":"Store rollout","status":"active","budget_minutes":600,"hourly_rate_fils":15000,"start_on":"2027-01-01","due_on":"2027-03-01"}');
select t_eq((select code from project_v where id = (select v from ids where k = 'p')), 'PRJ-0001', 'projects are numbered');
select t_raises($$select project_save(null, '{"name":"Bad dates","start_on":"2027-03-01","due_on":"2027-01-01"}')$$, 'INVALID_INPUT', 'a project cannot end before it starts');
select t_raises($$select project_save(null, '{"name":" "}')$$, 'INVALID_INPUT', 'a project needs a name');
insert into ids select 't1', task_save(null, format('{"project_id":"%s","title":"Install tills","assignee_id":"%s","estimate_minutes":240}', (select v from ids where k = 'p'), (select id from pu where a = :'rep1'::uuid))::jsonb);
insert into ids select 't2', task_save(null, format('{"project_id":"%s","title":"Train staff"}', (select v from ids where k = 'p'))::jsonb);
select t_raises(format($$select task_save(null, '{"project_id":"%s","title":"x","assignee_id":"00000000-0000-0000-0000-0000000000aa"}')$$, (select v from ids where k = 'p')), 'INVALID_INPUT', 'a task goes to a person of the company');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select project_save(null, '{"name":"Nope"}')$$, 'FORBIDDEN', 'a member cannot create projects');
select t_raises(format($$select task_save(null, '{"project_id":"%s","title":"Nope"}')$$, (select v from ids where k = 'p')), 'FORBIDDEN', 'nor add tasks');
select t_eq((select hourly_rate_fils is null from project_v where id = (select v from ids where k = 'p')), true, 'the hourly rate is hidden from a member');
select task_set_status((select v from ids where k = 't1'), 'doing');
select t_eq((select status from project_task_v where id = (select v from ids where k = 't1')), 'doing', 'the assignee moves their own task');
select t_raises(format($$select task_set_status('%s', 'done')$$, (select v from ids where k = 't2')), 'FORBIDDEN', 'but not someone else''s');
insert into ids select 'e1', time_log((select v from ids where k = 'p'), (select v from ids where k = 't1'), current_date, 120, 'tills', true);
insert into ids select 'e2', time_log((select v from ids where k = 'p'), null, current_date, 60, 'meeting', false);
select t_raises(format($$select time_log('%s', null, current_date, 0)$$, (select v from ids where k = 'p')), 'INVALID_INPUT', 'time must be at least a minute');
select t_raises(format($$select time_log('%s', null, current_date, 1441)$$, (select v from ids where k = 'p')), 'INVALID_INPUT', 'and at most a day');
select t_raises(format($$select time_log('%s', null, current_date + 5, 30)$$, (select v from ids where k = 'p')), 'INVALID_INPUT', 'not in the future');
set request.jwt.claim.sub = :'rep2';
insert into ids select 'e3', time_log((select v from ids where k = 'p'), null, current_date, 90, '', true);
select t_eq((select count(*) from time_entry_v), 1::bigint, 'a member sees only their own time');
select t_raises(format($$select time_delete('%s')$$, (select v from ids where k = 'e1')), 'NOT_FOUND', 'and cannot remove a colleague''s entry');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'billable_fils') is null, true, 'the billable value is hidden from a member');
set request.jwt.claim.sub = :'mgr';
select t_eq((select count(*) from time_entry_v), 3::bigint, 'the manager sees all time');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'minutes')::int, 270, 'total time 270 minutes');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'billable_minutes')::int, 210, 'of which billable 210');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'billable_fils')::bigint, 52500::bigint, '210 min at 150.00 an hour = 525.00');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'tasks_done')::int, 0, 'no task done yet');
select task_set_status((select v from ids where k = 't1'), 'done');
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'tasks_done')::int, 1, 'one done');
select time_delete((select v from ids where k = 'e2'));
select t_eq((project_summary((select v from ids where k = 'p')) ->> 'minutes')::int, 210, 'a manager can remove an entry');
select project_save((select v from ids where k = 'p'), '{"status":"done"}');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select time_log('%s', null, current_date, 30)$$, (select v from ids where k = 'p')), 'PROJECT_CLOSED', 'no time on a finished project');
set request.jwt.claim.sub = :'mgr';
select t_raises(format($$select project_save('%s', '{"name":"x","version":99}')$$, (select v from ids where k = 'p')), 'STALE_VERSION', 'a stale version is refused');
select task_delete((select v from ids where k = 't2'));
select t_eq((select count(*) from project_task_v where project_id = (select v from ids where k = 'p')), 1::bigint, 'a task can be removed');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from project_v), 0::bigint, 'a person without the right sees nothing');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from project_v), 0::bigint, 'another company sees nothing');
reset role;
