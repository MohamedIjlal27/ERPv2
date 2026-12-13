-- Demo data for the adapter integration tests (runs after the migrations).
insert into auth.users select unnest(array['00000000-0000-0000-0000-000000000a01', '00000000-0000-0000-0000-000000000d01', '00000000-0000-0000-0000-000000000d02', '00000000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-000000000e02',
  '00000000-0000-0000-0000-000000000f01', '00000000-0000-0000-0000-000000000c01', '00000000-0000-0000-0000-000000000b01']::uuid[]);
create temp table co as select bootstrap_company('Gulf Trading LLC (demo)') as a, bootstrap_company('Other Co') as b;
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000a01', 'Noura', 'noura@demo.ae', 'CEO', true, '{}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000c01', 'Hamad', 'hamad@demo.ae', 'CEO', false, '{"Sales manager","Payroll"}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000d01', 'Karim', 'karim@demo.ae', 'Sales manager', false, '{"Sales manager","Shop manager","Support lead","Purchasing manager","Accountant","Production planner","Project manager","Marketing manager"}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000d02', 'Dana', 'dana@demo.ae', 'Sales manager', false, '{"HR admin","Recruiter"}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000e01', 'Maya', 'maya@demo.ae', 'Sales rep', false, '{"Sales rep","Shop staff","Support agent","Buyer","Project member","Marketer","Designer","Loyalty desk","Inbox agent","Outreach","Team collaboration","Automation desk"}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000e02', 'Omar', 'omar@demo.ae', 'Sales rep', false, '{"Sales rep","Stores","Accounts viewer","Production floor"}');
select bootstrap_user((select a from co), '00000000-0000-0000-0000-000000000f01', 'Sana', 'sana@demo.ae', 'Sales rep', false, '{"Read only"}');
select bootstrap_user((select b from co), '00000000-0000-0000-0000-000000000b01', 'Bea', 'bea@other.ae', null, true, '{}');
-- people, org chart
insert into employee (company_id, name_en, user_id, status, hire_date) select (select a from co), 'Hamad', id, 'active', '2020-01-01' from user_profile where name = 'Hamad';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Karim', u.id, (select id from employee where name_en = 'Hamad'), 'active', '2021-01-01' from user_profile u where u.name = 'Karim';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Maya', u.id, (select id from employee where name_en = 'Karim'), 'active', '2022-03-01' from user_profile u where u.name = 'Maya';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Omar', u.id, (select id from employee where name_en = 'Karim'), 'active', '2022-05-01' from user_profile u where u.name = 'Omar';
insert into employee (company_id, name_en, user_id, manager_id, status, hire_date) select (select a from co), 'Dana', u.id, (select id from employee where name_en = 'Hamad'), 'active', '2021-09-01' from user_profile u where u.name = 'Dana';
insert into public_holiday (company_id, day, name_en) select a, '2027-01-01', 'New Year' from co;
-- shop
update shop_setting set slug = 'gulf-trading', enabled = true, store_name = 'Gulf Coffee (demo)' where company_id = (select a from co);
