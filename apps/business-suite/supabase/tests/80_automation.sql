-- Automation rules, the email outbox and customer order emails.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;

set role authenticated; set request.jwt.claim.sub = :'rep1';
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","action":"create_task","params":{"subject":"Call"}}')$$, 'FORBIDDEN', 'only an administrator makes rules');
select t_raises($$select count(*) from automation_rule$$, 'permission denied', 'the table is closed');
set request.jwt.claim.sub = :'admin';
select t_raises($$select automation_rule_save(null, '{"name":"","trigger":"lead_created","action":"create_task","params":{"subject":"Call"}}')$$, 'INVALID_INPUT', 'a rule needs a name');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","action":"create_task","params":{"subject":""}}')$$, 'INVALID_INPUT', 'a task needs a subject');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","action":"set_field","params":{"field":"email","value":"a"}}')$$, 'INVALID_INPUT', 'only safe fields can be set');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"opportunity_created","action":"set_field","params":{"field":"status","value":"new"}}')$$, 'INVALID_INPUT', 'and only fields of the right record');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","action":"send_email","params":{"to":"address","address":"nope","subject":"s","body":"b"}}')$$, 'INVALID_INPUT', 'an email rule needs a real address');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","conditions":[{"field":"a b","op":"eq","value":"1"}],"action":"create_task","params":{"subject":"s"}}')$$, 'INVALID_INPUT', 'conditions use plain field names');
select t_raises($$select automation_rule_save(null, '{"name":"x","trigger":"lead_created","conditions":[{"field":"source","op":"sql","value":"1"}],"action":"create_task","params":{"subject":"s"}}')$$, 'INVALID_INPUT', 'and known operators');
insert into ids select 'r1', automation_rule_save(null, '{"name":"Follow up web leads","trigger":"lead_created","conditions":[{"field":"source","op":"eq","value":"web"}],"action":"create_task","params":{"subject":"Call {{last_name}} within a day","due_in_days":1}}');
insert into ids select 'r2', automation_rule_save(null, '{"name":"Logistics are hot","trigger":"lead_created","conditions":[{"field":"industry","op":"contains","value":"logist"}],"action":"set_field","params":{"field":"rating","value":"hot"}}');
insert into ids select 'r3', automation_rule_save(null, '{"name":"Tell the owner","trigger":"lead_created","conditions":[{"field":"source","op":"eq","value":"web"}],"action":"send_email","params":{"to":"owner","subject":"New web lead {{last_name}}","body":"Please follow up with {{company_name}}."}}');
insert into ids select 'r4', automation_rule_save(null, '{"name":"Broken rule","trigger":"lead_created","conditions":[{"field":"source","op":"eq","value":"web"}],"action":"set_field","params":{"field":"status","value":"not-a-status"}}');

set request.jwt.claim.sub = :'rep1';
insert into ids select 'l1', record_create('lead', '{"last_name":"Rule Test","company_name":"Auto LLC","source":"web","industry":"Logistics"}');
insert into ids select 'l2', record_create('lead', '{"last_name":"Quiet","source":"referral"}');
select t_eq((select count(*) from activity_v where related_id = (select v from ids where k = 'l1') and subject = 'Call Rule Test within a day'), 1::bigint, 'a matching rule creates its task, with the record''s name filled in');
select t_eq((select due_date from activity_v where related_id = (select v from ids where k = 'l1') and subject like 'Call%'), current_date + 1, 'due tomorrow');
select t_eq((select count(*) from activity_v where related_id = (select v from ids where k = 'l2')), 0::bigint, 'a lead that does not match gets nothing');
select t_eq((select rating from lead_v where id = (select v from ids where k = 'l1')), 'hot', 'a field rule changes the field');
select t_eq((select status from lead_v where id = (select v from ids where k = 'l1')), 'new', 'a rule that fails changes nothing and the lead is still saved');
reset role;
select t_eq((select count(*) from email_event where kind = 'automation' and payload ->> 'subject' = 'New web lead Rule Test'), 1::bigint, 'an email rule queues one message');
select t_eq((select to_email from email_event where kind = 'automation' order by id desc limit 1), (select email from user_profile where auth_user_id = :'rep1'), 'to the record owner');
select t_eq((select count(*) from automation_run where rule_id = (select v from ids where k = 'r4') and not ok), 1::bigint, 'the failed rule is logged as failed');
select t_eq((select count(*) from automation_run where record_id = (select v from ids where k = 'l1') and ok), 3::bigint, 'and the three that worked as ok');

-- stage change rule
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'r5', automation_rule_save(null, '{"name":"Won: onboarding","trigger":"opportunity_stage_changed","conditions":[{"field":"stage_name","op":"contains","value":"won"}],"action":"create_task","params":{"subject":"Start onboarding for {{name}}","kind":"task"}}');
set request.jwt.claim.sub = :'rep1';
insert into ids select 'acc', record_create('account', '{"name":"Auto Account"}');
insert into ids select 'op', record_create('opportunity', format('{"name":"Auto deal","account_id":"%s","close_date":"2027-03-01","amount":100000}', (select v from ids where k = 'acc'))::jsonb);
select t_eq((select count(*) from activity_v where related_id = (select v from ids where k = 'op')), 0::bigint, 'creating the deal does not fire a stage rule');
select move_stage((select v from ids where k = 'op'), (select id from stage_def where is_won and company_id = (select company_id from user_profile where auth_user_id = :'rep1') limit 1), 1, null);
select t_eq((select count(*) from activity_v where related_id = (select v from ids where k = 'op') and subject = 'Start onboarding for Auto deal'), 1::bigint, 'moving it to won fires the rule');
-- deactivate
set request.jwt.claim.sub = :'admin';
select automation_rule_save((select v from ids where k = 'r1'), '{"active":false}');
set request.jwt.claim.sub = :'rep1'; insert into ids select 'l3', record_create('lead', '{"last_name":"After off","source":"web"}');
select t_eq((select count(*) from activity_v where related_id = (select v from ids where k = 'l3')), 0::bigint, 'a switched-off rule does nothing');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from automation_rule_v), 0::bigint, 'another company sees none of the rules');
select t_raises(format($$select automation_rule_save('%s', '{"name":"hijack"}')$$, (select v from ids where k = 'r1')), 'NOT_FOUND', 'and cannot edit them');
set request.jwt.claim.sub = :'admin';
select automation_rule_delete((select v from ids where k = 'r4')); select t_raises(format($$select automation_rule_delete('%s')$$, (select v from ids where k = 'r4')), 'NOT_FOUND', 'rules can be deleted once');
select t_eq((select count(*) from automation_run_v where rule_name = 'Follow up web leads'), 1::bigint, 'the run log is visible to the administrator');
set request.jwt.claim.sub = :'rep1'; select t_eq((select count(*) from automation_run_v), 0::bigint, 'and to nobody else');
select t_eq((select count(*) from email_event_v), 0::bigint, 'the email log is administrators only');
reset role;

-- order emails
select t_eq((select count(*) >= 1 from email_event where kind = 'order_paid'), true, 'paying an order queued a customer email');
insert into order_event (company_id, order_id, kind, note) select company_id, id, 'shipped', 'test' from shop_order where payment_status = 'paid' limit 1;
select t_eq((select kind from email_event order by id desc limit 1), 'order_shipped', 'shipping queues an email');
insert into order_event (company_id, order_id, kind, note) select company_id, id, 'placed', 'x' from shop_order limit 1;
select t_eq((select kind from email_event order by id desc limit 1), 'order_shipped', 'steps that are not customer news send nothing new');
