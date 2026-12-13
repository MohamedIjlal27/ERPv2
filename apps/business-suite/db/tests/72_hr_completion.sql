-- Expiry emails, kiosk check-in, optional location capture.
\set hr '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
insert into ids select 'maya', id from employee where name_en = 'Maya';
update employee set number = 'K-1' where id = (select v from ids where k = 'maya');
insert into employee_private (company_id, employee_id, visa_expiry) select company_id, id, '2027-01-20' from employee where id = (select v from ids where k = 'maya') on conflict (employee_id) do update set visa_expiry = '2027-01-20';
delete from email_event where kind = 'expiry_reminder'; delete from notification where kind = 'hr_expiry';
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_eq((expiry_sweep('2027-01-01') > 0), true, 'the sweep raises a reminder');
reset role;
select t_eq((select count(*) > 0 from email_event where kind = 'expiry_reminder' and payload ->> 'document' = 'visa'), true, 'and queues an email for each person told');
select t_eq((select count(*) from email_event where kind = 'expiry_reminder' and payload::text ~ '[0-9]{8,}'), 0::bigint, 'the email has dates but no document numbers');
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_eq(expiry_sweep('2027-01-01'), 0, 'a second sweep tells nobody twice');
reset role;
update attendance set check_out = now() where check_out is null;
set role authenticated; set request.jwt.claim.sub = :'hr';
select t_eq(attendance_kiosk('K-1') ->> 'action', 'in', 'the kiosk checks someone in by number');
select t_eq(attendance_kiosk(' K-1 ') ->> 'action', 'out', 'and out when they are already in');
select t_raises($$select attendance_kiosk('NOPE')$$, 'NOT_FOUND', 'an unknown number is refused');
set request.jwt.claim.sub = :'rep2';
select t_raises($$select attendance_kiosk('K-1')$$, 'FORBIDDEN', 'a person without the right cannot run the kiosk');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select attendance_check_in('kiosk')$$, 'FORBIDDEN', 'a person cannot claim to be the kiosk');
select attendance_check_in('web', '', 25.2, 55.27);
select t_eq((select lat from attendance_v where check_out is null and employee_id = (select v from ids where k = 'maya')), null::numeric, 'location is not stored while the company has it off');
select attendance_check_out();
reset role; update hr_setting set geo_logging = true;
set role authenticated; set request.jwt.claim.sub = :'rep1';
select attendance_check_in('web', '', 25.2, 55.27);
select t_eq((select lat from attendance_v where check_out is null and employee_id = (select v from ids where k = 'maya')), 25.2, 'it is stored when the company switches it on');
select attendance_check_out();
select t_raises($$select attendance_check_in('web', '', 99, 0)$$, 'INVALID_INPUT', 'an impossible location is refused');
reset role; update hr_setting set geo_logging = false;
