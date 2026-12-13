-- Report subscriptions: own only, only reports one may see, the table is closed.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'rep1';
insert into report (company_id, owner_id, name, definition, shared) select company_id, id, 'My private report', '{"object":"lead","columns":["last_name"],"filters":[]}', false from user_profile where auth_user_id = :'rep1';
insert into report (company_id, owner_id, name, definition, shared) select company_id, id, 'Team report', '{"object":"lead","columns":["last_name"],"filters":[]}', true from user_profile where auth_user_id = :'rep1';
insert into ids select 'r_private', id from report where name = 'My private report'; insert into ids select 'r_shared', id from report where name = 'Team report';
insert into ids select 's1', report_subscribe((select v from ids where k = 'r_private'), 'weekly');
select t_eq((select frequency from report_subscription_v where id = (select v from ids where k = 's1')), 'weekly', 'a person subscribes to their own report');
select t_eq(report_subscribe((select v from ids where k = 'r_private'), 'monthly'), (select v from ids where k = 's1'), 'subscribing again changes the frequency, not the count');
select t_eq((select frequency from report_subscription_v where report_id = (select v from ids where k = 'r_private')), 'monthly', 'to the new one');
select t_raises($$select report_subscribe('00000000-0000-0000-0000-0000000000ff', 'weekly')$$, 'NOT_FOUND', 'a missing report cannot be subscribed to');
select t_raises(format($$select report_subscribe('%s', 'daily')$$, (select v from ids where k = 'r_shared')), 'INVALID_INPUT', 'only weekly or monthly');
select t_raises($$select count(*) from report_subscription$$, 'permission denied', 'the table is closed');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select report_subscribe('%s', 'weekly')$$, (select v from ids where k = 'r_private')), 'NOT_FOUND', 'a colleague cannot subscribe to a private report');
insert into ids select 's2', report_subscribe((select v from ids where k = 'r_shared'), 'weekly');
select t_eq((select count(*) from report_subscription_v), 1::bigint, 'a person sees only their own subscriptions');
select t_raises(format($$select report_unsubscribe('%s')$$, (select v from ids where k = 's1')), 'NOT_FOUND', 'and cannot remove someone else''s');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from report_subscription_v), 0::bigint, 'another company sees none');
select t_raises(format($$select report_subscribe('%s', 'weekly')$$, (select v from ids where k = 'r_shared')), 'NOT_FOUND', 'and cannot subscribe to our reports');
set request.jwt.claim.sub = :'rep1'; select report_unsubscribe((select v from ids where k = 's1'));
select t_eq((select count(*) from report_subscription_v), 0::bigint, 'unsubscribing removes it');
reset role;
