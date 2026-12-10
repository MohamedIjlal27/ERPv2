-- Service desk: permissions, queue vs owned visibility, SLA, replies, first response, assignment notice, company isolation.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into permission_set_assignment (user_id, set_id, company_id) select p.id, s.id, p.company_id from user_profile p join permission_set s on s.company_id = p.company_id
  where (p.auth_user_id = :'mgr'::uuid and s.name = 'Support lead') or (p.auth_user_id in (:'rep1'::uuid, :'rep2'::uuid) and s.name = 'Support agent');
insert into ids select 'rep1p', id from user_profile where auth_user_id = :'rep1'::uuid;
set role authenticated; set request.jwt.claim.sub = :'mgr';
insert into ids select 'queue', ticket_save(null, '{"subject":"Printer broken","priority":"urgent"}');
select t_eq((select number from ticket_v where id = (select v from ids where k = 'queue')), 1, 'first ticket is number 1');
select t_eq((select extract(epoch from due_at - created_at)::int from ticket_v where id = (select v from ids where k = 'queue')), 4 * 3600, 'urgent: reply by 4 hours');
insert into ids select 'mine', ticket_save(null, format('{"subject":"Login fails","owner_id":"%s"}', (select v from ids where k = 'rep1p'))::jsonb);
select t_eq((select number from ticket_v where id = (select v from ids where k = 'mine')), 2, 'numbers count up');
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from ticket_v), 2::bigint, 'the owner sees the queue and their own ticket');
select t_eq((select count(*) from notification where kind = 'ticket_assigned' and user_id = (select v from ids where k = 'rep1p')), 1::bigint, 'being assigned a ticket notifies you');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from ticket_v), 1::bigint, 'another agent sees the queue but not a colleague''s ticket');
select t_raises(format($$select ticket_save('%s', '{"status":"closed"}')$$, (select v from ids where k = 'mine')), 'NOT_FOUND', 'and cannot change it');
select t_raises(format($$select ticket_comment_add('%s', 'hi')$$, (select v from ids where k = 'mine')), 'NOT_FOUND', 'nor reply to it');
set request.jwt.claim.sub = :'mgr';
select t_eq((select count(*) from ticket_v), 2::bigint, 'the lead (view_all) sees both');
set request.jwt.claim.sub = :'ro';
select t_eq((select count(*) from ticket_v), 0::bigint, 'a read-only person sees no tickets');
select t_raises($$select ticket_save(null, '{"subject":"x"}')$$, 'FORBIDDEN', 'and cannot open one');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select ticket_save(null, '{"subject":" "}')$$, 'INVALID_INPUT', 'a blank subject is refused');
select t_raises($$select ticket_save(null, '{"subject":"x","priority":"asap"}')$$, 'INVALID_INPUT', 'so is an unknown priority');
select t_raises($$select ticket_save(null, '{"subject":"x","account_id":"00000000-0000-0000-0000-0000000000ff"}')$$, 'INVALID_INPUT', 'and an account from nowhere');
select t_raises($$select ticket_save(null, '{"subject":"x","status":"closed"}')$$, 'INVALID_INPUT', 'status is not a field at creation');
select ticket_comment_add((select v from ids where k = 'mine'), 'Looking into it', true);
select t_eq((select first_response_at is null from ticket_v where id = (select v from ids where k = 'mine')), true, 'an internal note is not a first response');
select ticket_comment_add((select v from ids where k = 'mine'), 'Please try again', false);
select t_eq((select first_response_at is not null from ticket_v where id = (select v from ids where k = 'mine')), true, 'the first public reply stamps the first response');
select t_eq((select count(*) from ticket_comment_v where ticket_id = (select v from ids where k = 'mine')), 2::bigint, 'the thread has both');
select t_raises(format($$select ticket_comment_add('%s', '  ')$$, (select v from ids where k = 'mine')), 'INVALID_INPUT', 'an empty reply is refused');
select ticket_save((select v from ids where k = 'mine'), '{"priority":"low"}');
select t_eq((select extract(epoch from due_at - created_at)::int from ticket_v where id = (select v from ids where k = 'mine')), 72 * 3600, 'a new priority moves the reply-by time from creation');
select t_raises(format($$select ticket_save('%s', '{"status":"pending"}', 1)$$, (select v from ids where k = 'mine')), 'STALE_VERSION', 'an old version is refused');
select ticket_save((select v from ids where k = 'mine'), '{"status":"resolved"}');
select t_eq((select resolved_at is not null from ticket_v where id = (select v from ids where k = 'mine')), true, 'resolving stamps the time');
select ticket_save((select v from ids where k = 'mine'), '{"status":"open"}');
select t_eq((select resolved_at is null from ticket_v where id = (select v from ids where k = 'mine')), true, 'reopening clears it');
select ticket_save((select v from ids where k = 'mine'), '{"status":"closed"}');
select t_raises(format($$select ticket_comment_add('%s', 'late')$$, (select v from ids where k = 'mine')), 'TICKET_CLOSED', 'a closed ticket takes no replies');
set request.jwt.claim.sub = :'mgr';
select t_raises($$select desk_settings_save('{"urgent":0,"high":8,"normal":24,"low":72}')$$, 'FORBIDDEN', 'only an administrator sets reply times');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from ticket_v), 0::bigint, 'another company sees nothing');
set request.jwt.claim.sub = :'admin';
select desk_settings_save('{"urgent":2,"high":8,"normal":24,"low":72}');
select t_eq((select desk_settings() ->> 'urgent'), '2', 'an administrator sets reply times');
select t_raises($$select desk_settings_save('{"urgent":0,"high":8,"normal":24,"low":72}')$$, 'INVALID_INPUT', 'hours must be 1 to 720');
reset role;
select t_eq((select count(*) > 0 from audit_log where object = 'ticket' and record_id = (select v from ids where k = 'mine')), true, 'and the audit has entries');
select t_eq((select count(*) from permission_set where name in ('Support agent', 'Support lead')) >= 4, true, 'every company has the support permission sets');
