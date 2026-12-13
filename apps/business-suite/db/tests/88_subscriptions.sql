-- Subscriptions: recurring invoices, catch-up, auto issue, end date, pause, rights.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 's1', subscription_save(null, '{"customer_name":"Retainer Co","period":"monthly","next_run":"2030-01-15","lines":[{"description":"Monthly support","qty":1,"unit_price_fils":100000}]}'::jsonb);
insert into ids select 's2', subscription_save(null, '{"customer_name":"Auto Co","period":"quarterly","next_run":"2030-01-01","end_date":"2030-05-01","auto_issue":true,"lines":[{"description":"Licence","qty":2,"unit_price_fils":50000}]}'::jsonb);
select t_raises($$select subscription_save(null, '{"customer_name":"x","period":"weekly","next_run":"2030-01-01","lines":[{"description":"a","qty":1,"unit_price_fils":1}]}')$$, 'INVALID_INPUT', 'only monthly, quarterly or yearly');
select t_raises($$select subscription_save(null, '{"customer_name":"x","period":"monthly","next_run":"2030-01-01","lines":[{"description":"a","qty":0,"unit_price_fils":1}]}')$$, 'INVALID_INPUT', 'a bad line fails at save');
select t_eq(subscription_run('2029-12-31'), 0, 'nothing due yet');
select t_eq(subscription_run('2030-01-20'), 2, 'both are due on 20 January');
select t_eq((select count(*) from invoice_v where subscription_id = (select v from ids where k = 's1') and status = 'draft'), 1::bigint, 'a draft for the first');
select t_eq((select count(*) from invoice_v where subscription_id = (select v from ids where k = 's2') and status = 'issued' and number is not null), 1::bigint, 'issued at once for the auto one');
select t_eq((select next_run::text from subscription_v where id = (select v from ids where k = 's1')), '2030-02-15', 'next month');
select t_eq(subscription_run('2030-01-20'), 0, 'running again bills nothing twice');
select t_eq(subscription_run('2030-04-20'), 4, 'catch-up: Feb, Mar, Apr for the first, Apr for the second');
select t_eq((select status || runs::text from subscription_v where id = (select v from ids where k = 's2')), 'ended2', 'second ran Jan and Apr; its next date is past the end date so it ended');
select t_eq(subscription_run('2030-07-01'), 2, 'May and June for the first; the ended one bills nothing');
select subscription_set_status((select v from ids where k = 's1'), 'paused');
select t_eq(subscription_run('2031-01-01'), 0, 'paused bills nothing');
select t_raises(format($$select subscription_set_status('%s', 'active')$$, (select v from ids where k = 's2')), 'INVALID_STATE', 'an ended one stays ended');
select subscription_set_status((select v from ids where k = 's1'), 'active');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from subscription_v) >= 2, true, 'a billing viewer can read');
select t_raises($$select subscription_run()$$, 'FORBIDDEN', 'but cannot run');
select t_raises($$select subscription_save(null, '{}')$$, 'FORBIDDEN', 'nor create');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from subscription_v), 0::bigint, 'another company sees nothing');
