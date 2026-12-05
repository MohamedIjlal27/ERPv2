-- CRM: conversion, pipeline, quotes, forecast, reports, activities, privacy. Uses the companies and users created in 10_foundation.sql.
\set admin '00000000-0000-0000-0000-000000000a01'
\set ceo '00000000-0000-0000-0000-000000000c01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set mgr2 '00000000-0000-0000-0000-000000000d02'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table co as select id as a from company where name like 'Gulf%'; grant select on co to authenticated;
create temp table u as select auth_user_id, id from user_profile; grant select on u to authenticated;
create temp table st as select name_en, id, position from stage_def where company_id = (select a from co); grant select on st to authenticated;

-- ---------------------------------------------------------------- closed tables and config policies
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises($$select count(*) from quote$$, 'permission denied', 'quotes cannot be read directly');
select t_raises($$select count(*) from opportunity$$, 'permission denied', 'nor opportunities');
select t_raises($$delete from account$$, 'permission denied', 'nor deleted directly');
select t_eq((select count(*) from stage_def), 6::bigint, 'stages are readable (company configuration)');
update stage_def set probability = 99;
select t_eq((select count(*) from stage_def where probability = 99), 0::bigint, 'a rep''s attempt to change stages changes nothing');
reset role;

-- ---------------------------------------------------------------- assignment rules (round robin)
insert into assignment_rule (company_id, position, field, equals, owner_ids) select a, 1, '*', '', array[(select id from u where auth_user_id = :'rep1'::uuid), (select id from u where auth_user_id = :'rep2'::uuid)] from co;
set role authenticated;
set request.jwt.claim.sub = :'mgr';
create temp table rr as select record_create('lead', '{"last_name":"RR1"}') as a, record_create('lead', '{"last_name":"RR2"}') as b, record_create('lead', '{"last_name":"RR3"}') as c;
select t_eq((select array_agg(x.owner_id order by x.last_name) from lead_v x where x.last_name in ('RR1', 'RR2', 'RR3')), array[(select id from u where auth_user_id = :'rep1'::uuid), (select id from u where auth_user_id = :'rep2'::uuid), (select id from u where auth_user_id = :'rep1'::uuid)], 'new leads without an owner go round robin to the rule''s people');
reset role;
update assignment_rule set active = false;

-- ---------------------------------------------------------------- lead conversion
set role authenticated;
set request.jwt.claim.sub = :'rep1';
create temp table lc as select record_create('lead', '{"first_name":"Ahmed","last_name":"Al Ali","company_name":"Falcon Logistics LLC","email":"ahmed@falcon.ae","source":"web","industry":"Logistics","city":"Dubai"}') as id;
select activity_log(format('{"kind":"call","subject":"Intro call","related_type":"lead","related_id":"%s","idempotency_key":"k-call-1"}', (select id from lc))::jsonb);
select note_add('lead', (select id from lc), 'Asked for a price list', 'k-note-1');
create temp table conv as select lead_convert((select id from lc), '{"create_opportunity":true,"opportunity_name":"Falcon: first order"}') as r;
select t_eq((select status from lead_v where id = (select id from lc)), 'converted', 'the lead is marked converted');
select t_eq((select name from account_v where id = ((select r from conv) ->> 'account_id')::uuid), 'Falcon Logistics LLC', 'an account was created from the company');
select t_eq((select last_name from contact_v where id = ((select r from conv) ->> 'contact_id')::uuid), 'Al Ali', 'and a contact from the person');
select t_eq((select account_id from contact_v where id = ((select r from conv) ->> 'contact_id')::uuid), ((select r from conv) ->> 'account_id')::uuid, 'linked to that account');
select t_eq((select s.name_en from opportunity_v o join stage_def s on s.id = o.stage_id where o.id = ((select r from conv) ->> 'opportunity_id')::uuid), 'Prospecting', 'the opportunity starts in the first open stage');
select t_eq((select lead_source from opportunity_v where id = ((select r from conv) ->> 'opportunity_id')::uuid), 'web', 'and keeps the lead source');
select t_eq((select related_type from activity_v where idempotency_key = 'k-call-1'), 'contact', 'history follows the person: the call moved to the contact');
select t_eq((select related_id from note_v where body = 'Asked for a price list'), ((select r from conv) ->> 'contact_id')::uuid, 'and so did the note');
select t_raises(format($$select lead_convert(%L, '{"create_opportunity":false}')$$, (select id from lc)), 'ALREADY_CONVERTED', 'a lead converts once');
set request.jwt.claim.sub = :'rep2';
create temp table lc2 as select record_create('lead', '{"last_name":"NoCompany"}') as id;
select t_raises(format($$select lead_convert(%L, '{"create_opportunity":false}')$$, (select id from lc2)), 'MISSING_COMPANY', 'a lead with no company cannot create an account');
select t_raises(format($$select lead_convert(%L, jsonb_build_object('account_id', %L, 'create_opportunity', true))$$, (select id from lc2), ((select r from conv) ->> 'account_id')), 'OPPORTUNITY_NAME_REQUIRED', 'an opportunity needs a name');
set request.jwt.claim.sub = :'rep2';
create temp table lc3 as select record_create('lead', '{"last_name":"Reuse","company_name":"Whatever"}') as id;
reset role;
create temp table before_n as select count(*) n from account where company_id = (select a from co);
set role authenticated;
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select lead_convert(%L, jsonb_build_object('account_id', gen_random_uuid(), 'create_opportunity', false))$$, (select id from lc3)), 'ACCOUNT_NOT_FOUND', 'an unknown account is refused');
reset role;
select t_eq((select count(*) from account where company_id = (select a from co)), (select n from before_n), 'a refused conversion leaves no half-created records');
select t_eq((select count(*) from audit_log where action = 'convert' and record_id = (select id from lc)), 1::bigint, 'the conversion is in the audit log');
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select lead_convert(%L, '{"create_opportunity":false}')$$, (select id from lc2)), 'FORBIDDEN', 'a rep cannot convert a peer''s lead');
reset role;

-- ---------------------------------------------------------------- pipeline
create temp table opp as select ((select r from conv) ->> 'opportunity_id')::uuid as id; grant select on opp to authenticated;
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_eq(record_update('opportunity', (select id from opp), '{"amount":33333}', 1), 2, 'amount edit bumps the version');
select t_eq((select expected_revenue from opportunity_v where id = (select id from opp)), 3333::bigint, 'expected revenue = amount x probability (10% of 33333, half-even)');
select t_detail(format($$select record_update('opportunity', %L, jsonb_build_object('stage_id', (select id from st where name_en = 'Proposal')), 2)$$, (select id from opp)), 'protected:stage_id', 'stage cannot be edited directly: it goes through move_stage');
select t_raises(format($$select move_stage(%L, (select id from st where name_en = 'Qualification'), 1, null)$$, (select id from opp)), 'STALE_VERSION', 'a drag made on an old copy is refused');
create temp table mv as select move_stage((select id from opp), (select id from st where name_en = 'Qualification'), 2, null) as r;
select t_eq(((select r from mv) ->> 'probability')::int, 25, 'moving sets the stage probability');
select t_eq((select expected_revenue from opportunity_v where id = (select id from opp)), 8333::bigint, 'and recalculates expected revenue (8333.25 -> 8333)');
select t_eq((select forecast_category from opportunity_v where id = (select id from opp)), 'pipeline', 'and the forecast category');
select t_raises(format($$select move_stage(%L, (select id from st where name_en = 'Qualification'), 3, null)$$, (select id from opp)), 'SAME_STAGE', 'moving to the same stage is a no-op error');
select t_raises(format($$select move_stage(%L, gen_random_uuid(), 3, null)$$, (select id from opp)), 'UNKNOWN_STAGE', 'unknown stage');
select t_raises(format($$select move_stage(%L, (select id from st where name_en = 'Closed lost'), 3, ' ')$$, (select id from opp)), 'LOST_REASON_REQUIRED', 'closing lost needs a reason');
select move_stage((select id from opp), (select id from st where name_en = 'Negotiation'), 3, null);
select t_eq((select forecast_category from opportunity_v where id = (select id from opp)), 'commit', 'Negotiation is a commit-level stage');
select move_stage((select id from opp), (select id from st where name_en = 'Closed won'), 4, null);
select t_eq((select close_date from opportunity_v where id = (select id from opp)), (now() at time zone 'Asia/Dubai')::date, 'closing sets the close date to today (Dubai)');
select t_eq((select is_won and is_closed from opportunity_v where id = (select id from opp)), true, 'won and closed');
select t_eq((select count(*) from opportunity_stage_history_v where opportunity_id = (select id from opp)), 4::bigint, 'every move is in the history (creation + 3 moves so far)');
select move_stage((select id from opp), (select id from st where name_en = 'Closed lost'), 5, 'Chose a competitor');
select t_eq((select lost_reason from opportunity_v where id = (select id from opp)), 'Chose a competitor', 'lost reason stored');
select move_stage((select id from opp), (select id from st where name_en = 'Qualification'), 6, null);
select t_eq((select lost_reason || is_closed::text from opportunity_v where id = (select id from opp)), 'false', 're-opening clears the lost reason and the closed flag');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select move_stage(%L, (select id from st where name_en = 'Proposal'), 7, null)$$, (select id from opp)), 'FORBIDDEN', 'a peer cannot move another rep''s deal');
reset role;
select t_eq((select count(*) from audit_log where action = 'move_stage' and record_id = (select id from opp)), 5::bigint, 'moves are audited');

-- ---------------------------------------------------------------- quotes: totals come from the database
set role authenticated;
set request.jwt.claim.sub = :'rep1';
create temp table q1 as select quote_save(null, format('{"opportunity_id":"%s"}', (select id from opp))::jsonb, '[{"qty":2,"unit_price":10000,"discount_bp":1000}]', null) as id;
select t_eq((select subtotal || '/' || vat || '/' || grand_total from quote_v where id = (select id from q1)), '18000/900/18900', '2 x 100.00 less 10% = 180.00, VAT 9.00, total 189.00');
select t_eq((select number like 'Q-____-000001' from quote_v where id = (select id from q1)), true, 'quote numbers are sequential per year');
create temp table q2 as select quote_save(null, format('{"opportunity_id":"%s"}', (select id from opp))::jsonb, '[{"qty":1,"unit_price":1050,"discount_bp":0}]', null) as id;
select t_eq((select vat from quote_v where id = (select id from q2)), 52::bigint, 'VAT 52.5 fils rounds half-even to 52');
create temp table q3 as select quote_save(null, format('{"opportunity_id":"%s"}', (select id from opp))::jsonb, '[{"qty":1,"unit_price":1070,"discount_bp":0}]', null) as id;
select t_eq((select vat from quote_v where id = (select id from q3)), 54::bigint, 'and 53.5 rounds to 54');
select t_eq((select number like 'Q-____-000003' from quote_v where id = (select id from q3)), true, 'third number');
select quote_save((select id from q1), '{"discount_bp":500,"shipping_fils":2500}', '[{"qty":1,"unit_price":100000,"discount_bp":0},{"qty":3,"unit_price":5000,"discount_bp":0}]', 2);
select t_eq((select subtotal || '/' || discount_total || '/' || net || '/' || vat || '/' || grand_total from quote_v where id = (select id from q1)), '115000/5750/111750/5588/117338', 'order discount, then shipping, VAT on the net, total adds up (5587.5 -> 5588)');
select t_eq((select count(*) from quote_line_v where quote_id = (select id from q1)), 2::bigint, 'lines are replaced on edit');
select t_raises(format($$select quote_save(%L, '{}', '[{"qty":1,"unit_price":1,"discount_bp":0}]', 2)$$, (select id from q1)), 'STALE_VERSION', 'stale quote edits are refused');
select t_raises($$select quote_save(null, '{}', '[]', null)$$, 'NO_LINES', 'a quote needs lines');
select t_raises(format($$select quote_save(null, '{"opportunity_id":"%s"}', '[{"qty":0,"unit_price":1,"discount_bp":0}]', null)$$, (select id from opp)), 'BAD_QTY', 'quantity must be at least 1');
select t_raises(format($$select quote_save(null, '{"opportunity_id":"%s"}', '[{"qty":1,"unit_price":-5,"discount_bp":0}]', null)$$, (select id from opp)), 'BAD_PRICE', 'price cannot be negative');
select t_raises(format($$select quote_save(null, '{"opportunity_id":"%s"}', '[{"qty":1,"unit_price":5,"discount_bp":10001}]', null)$$, (select id from opp)), 'BAD_DISCOUNT', 'discount cannot exceed 100%');
select t_raises(format($$select quote_set_status(%L, 'accepted', 3)$$, (select id from q1)), 'BAD_TRANSITION', 'a draft cannot jump to accepted');
select quote_set_status((select id from q1), 'sent', 3);
select t_raises(format($$select quote_save(%L, '{}', '[{"qty":1,"unit_price":1,"discount_bp":0}]', 4)$$, (select id from q1)), 'QUOTE_LOCKED', 'a sent quote is locked');
select quote_set_status((select id from q1), 'accepted', 4);
select t_eq((select amount from opportunity_v where id = (select id from opp)), 111750::bigint, 'accepting a quote sets the opportunity amount to its net');
select t_eq((select synced_quote_id from opportunity_v where id = (select id from opp)), (select id from q1), 'and links the quote');
select t_raises(format($$select quote_set_status(%L, 'draft', 5)$$, (select id from q1)), 'BAD_TRANSITION', 'an accepted quote cannot go back');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from quote_v), 0::bigint, 'a peer sees none of these quotes');
set request.jwt.claim.sub = :'ro';
select t_eq((select grand_total from quote_v where id = (select id from q1)), null::bigint, 'read-only sees the quote but not its totals');
select t_eq((select net from quote_v where id = (select id from q1)), null::bigint, 'nor the parts that would give them away');
select t_eq((select max(unit_price) from quote_line_v where quote_id = (select id from q1)), null::bigint, 'nor the line prices');
select t_eq((select count(*) from quote_v where id = (select id from q1)), 1::bigint, 'but the quote itself is visible');
reset role;

-- ---------------------------------------------------------------- products: cost is field-secured
set role authenticated;
set request.jwt.claim.sub = :'mgr';
create temp table p1 as select record_create('product', '{"sku":"SKU-1","name_en":"Annual licence","name_ar":"ترخيص سنوي","unit_price":120000,"cost":40000}') as id;
select t_eq((select cost from product_v where id = (select id from p1)), 40000::bigint, 'the manager sees product cost');
set request.jwt.claim.sub = :'rep1';
select t_eq((select cost from product_v where id = (select id from p1)), null::bigint, 'a rep does not');
select t_eq((select unit_price from product_v where id = (select id from p1)), 120000::bigint, 'but sees the price');
select t_raises($$select record_create('product', '{"sku":"SKU-2","name_en":"X"}')$$, 'FORBIDDEN', 'and cannot create products');
reset role;

-- ---------------------------------------------------------------- forecast (period 2031-12 so nothing else interferes)
create temp table fx as select (select id from account where company_id = (select a from co) limit 1) as acc;
insert into opportunity (company_id, owner_id, account_id, name, stage_id, amount, close_date, probability, forecast_category, is_closed, is_won)
select (select a from co), (select id from u where auth_user_id = o.auth::uuid), (select acc from fx), o.name, (select id from st where name_en = o.stage), o.amount, o.close::date, 0, o.cat, o.cat in ('closed', 'omitted'), o.cat = 'closed'
from (values (:'rep1', 'F1', 'Closed won', 10000, '2031-12-05', 'closed'), (:'rep1', 'F2', 'Negotiation', 20000, '2031-12-20', 'commit'), (:'rep2', 'F3', 'Proposal', 30000, '2031-12-25', 'best_case'),
  (:'rep2', 'F4', 'Prospecting', 40000, '2031-12-28', 'pipeline'), (:'rep2', 'F5', 'Closed lost', 99900, '2031-12-10', 'omitted'), (:'rep1', 'F6', 'Negotiation', 55500, '2032-01-02', 'commit'),
  (:'mgr', 'F7', 'Closed won', 5000, '2031-12-31', 'closed')) o(auth, name, stage, amount, close, cat);
insert into forecast_quota (company_id, user_id, period, amount) select (select a from co), (select id from u where auth_user_id = x.auth::uuid), '2031-12', x.amount from (values (:'rep1', 40000), (:'rep2', 60000), (:'mgr', 0)) x(auth, amount);
set role authenticated;
set request.jwt.claim.sub = :'mgr';
create temp table fc as select * from forecast('2031-12');
select t_eq((select count(*) from fc), 5::bigint, 'the manager sees themself and everyone below (4 people in the rep role)');
select t_eq((select own_closed || '/' || own_commit from fc where user_id = (select id from u where auth_user_id = :'rep1'::uuid)), '10000/20000', 'a rep''s own numbers: January deal excluded');
select t_eq((select own_best_case || '/' || own_pipeline from fc where user_id = (select id from u where auth_user_id = :'rep2'::uuid)), '30000/40000', 'lost deals never count');
select t_eq((select team_closed || '/' || team_commit || '/' || team_best_case || '/' || team_pipeline from fc where user_id = (select id from u where auth_user_id = :'mgr'::uuid)), '15000/20000/30000/40000', 'the manager''s team rolls up everyone below');
select t_eq((select team_quota || '/' || attainment_bp from fc where user_id = (select id from u where auth_user_id = :'mgr'::uuid)), '100000/1500', 'team quota and attainment (15% of quota closed)');
select t_eq((select attainment_bp from fc where user_id = (select id from u where auth_user_id = :'rep1'::uuid)), 2500, 'a rep''s attainment');
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from forecast('2031-12')), 1::bigint, 'a rep sees only their own row');
select t_eq((select count(*) from forecast('2031-Q4')), 1::bigint, 'quarters work');
select t_raises($$select * from forecast('nonsense')$$, 'INVALID_PERIOD', 'bad period');
set request.jwt.claim.sub = :'ro';
select t_raises($$select * from forecast('2031-12')$$, 'FORBIDDEN_FIELD', 'no forecast without access to the amount field');
set request.jwt.claim.sub = :'badmin';
select t_eq((select coalesce(sum(team_closed + team_commit + team_best_case + team_pipeline), 0) from forecast('2031-12')), 0::numeric, 'another company''s forecast contains none of our numbers');
reset role;

-- ---------------------------------------------------------------- reports
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_eq((select count(*) from jsonb_array_elements(run_report('{"object":"lead","columns":["last_name"]}') -> 'rows')) = (select count(*) from lead_v), true, 'a report returns exactly the rows the caller may see');
select t_eq((run_report('{"object":"lead","columns":["last_name"],"filters":[{"field":"last_name","op":"eq","value":"Al Ali"}]}') -> 'rows' -> 0 ->> 'last_name'), 'Al Ali', 'filters work');
select t_eq((run_report('{"object":"opportunity","columns":[],"group_by":"forecast_category","aggregate":{"fn":"sum","field":"amount"}}') -> 'groups' -> 0 ->> 'key') is not null, true, 'grouping with a sum works');
select t_detail($$select run_report('{"object":"lead","columns":["password"]}')$$, 'password', 'unknown fields are refused');
select t_detail($$select run_report('{"object":"lead","columns":["last_name\"; drop table lead; --"]}')$$, 'last_name"; drop table lead; --', 'an identifier injection is refused by the whitelist');
select t_eq(jsonb_array_length(run_report('{"object":"lead","columns":["last_name"],"filters":[{"field":"last_name","op":"eq","value":"x''; drop table lead; --"}]}') -> 'rows'), 0, 'a value injection is just a value that matches nothing');
select t_eq((select count(*) from lead_v) > 0, true, 'and the table is still there');
select t_raises($$select run_report('{"object":"user_profile","columns":["email"]}')$$, 'UNKNOWN_OBJECT', 'only business objects can be reported on');
select t_raises($$select run_report('{"object":"lead","columns":["last_name"],"filters":[{"field":"last_name","op":"; drop","value":"x"}]}')$$, 'BAD_OP', 'unknown operators are refused');
select t_detail($$select run_report('{"object":"lead","columns":[],"group_by":"status","aggregate":{"fn":"sum","field":"last_name"}}')$$, 'last_name', 'cannot sum a text field');
set request.jwt.claim.sub = :'ro';
select t_detail($$select run_report('{"object":"lead","columns":["annual_revenue"]}')$$, 'annual_revenue', 'a hidden field cannot be put in a report');
select t_detail($$select run_report('{"object":"lead","columns":["last_name"],"filters":[{"field":"annual_revenue","op":"gt","value":1}]}')$$, 'annual_revenue', 'nor filtered on (that would leak it)');
select t_detail($$select run_report('{"object":"opportunity","columns":[],"group_by":"stage_id","aggregate":{"fn":"sum","field":"amount"}}')$$, 'amount', 'nor summed');
select t_detail($$select run_report('{"object":"opportunity","columns":["name"],"sort_by":"amount"}')$$, 'amount', 'nor sorted by');
select t_eq(jsonb_array_length(run_report('{"object":"opportunity","columns":["name"]}') -> 'rows') > 0, true, 'but the same user can report on fields they may see');
set request.jwt.claim.sub = :'badmin';
select t_eq(jsonb_array_length(run_report('{"object":"lead","columns":["last_name"]}') -> 'rows'), 0, 'another company''s report sees none of our rows');
reset role;

-- ---------------------------------------------------------------- activities and notes
set role authenticated;
set request.jwt.claim.sub = :'rep1';
create temp table a1 as select activity_log(format('{"kind":"task","subject":"Send deck","related_type":"contact","related_id":"%s","idempotency_key":"k-same"}', ((select r from conv) ->> 'contact_id'))::jsonb) as id;
select t_eq(activity_log(format('{"kind":"task","subject":"Send deck","related_type":"contact","related_id":"%s","idempotency_key":"k-same"}', ((select r from conv) ->> 'contact_id'))::jsonb), (select id from a1), 'replaying an activity with the same key does not duplicate it');
select t_eq(note_add('contact', ((select r from conv) ->> 'contact_id')::uuid, 'Same note', 'k-n2'), note_add('contact', ((select r from conv) ->> 'contact_id')::uuid, 'Same note', 'k-n2'), 'nor does a note');
select t_eq((select count(*) from activity_v where idempotency_key = 'k-same'), 1::bigint, 'one row');
set request.jwt.claim.sub = :'rep2';
select t_raises(format($$select activity_log('{"kind":"task","subject":"Spy","related_type":"contact","related_id":"%s"}')$$, ((select r from conv) ->> 'contact_id')), 'NOT_FOUND', 'cannot log on a record you cannot see');
select t_raises(format($$select note_add('contact', %L, 'Spy')$$, ((select r from conv) ->> 'contact_id')::uuid), 'NOT_FOUND', 'nor add notes');
select t_eq((select count(*) from note_v where related_id = ((select r from conv) ->> 'contact_id')::uuid), 0::bigint, 'nor read them');
set request.jwt.claim.sub = :'mgr';
select t_eq((select count(*) from note_v where related_id = ((select r from conv) ->> 'contact_id')::uuid), 2::bigint, 'the manager reads notes on their reps'' records');
reset role;

-- ---------------------------------------------------------------- privacy: erasure and subject export
create temp table pc as select ((select r from conv) ->> 'contact_id')::uuid as id; grant select on pc to authenticated;
insert into email_log (company_id, related_type, related_id, direction, from_addr, to_addr, subject, body, message_id, matched) select a, 'contact', (select id from pc), 'in', 'ahmed@falcon.ae', 'sales@demo.ae', 'Price list please', 'Hello, my number is 0501234567', 'msg-1', true from co;
set role authenticated;
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select request_deletion('contact', %L)$$, (select id from pc)), 'FORBIDDEN', 'only an admin can run an erasure');
select t_raises(format($$select export_subject('contact', %L)$$, (select id from pc)), 'FORBIDDEN', 'or a subject export');
set request.jwt.claim.sub = :'admin';
create temp table ex as select export_subject('contact', (select id from pc)) as j;
select t_eq((select j -> 'subject' ->> 'email' from ex), 'ahmed@falcon.ae', 'the export holds the person''s data');
select t_eq(jsonb_array_length((select j -> 'emails' from ex)), 1, 'with their emails');
select t_eq(jsonb_array_length((select j -> 'notes' from ex)), 2, 'notes');
select t_eq(jsonb_array_length((select j -> 'activities' from ex)), 2, 'and activities');
set request.jwt.claim.sub = :'badmin';
select t_raises(format($$select request_deletion('contact', %L)$$, (select id from pc)), 'NOT_FOUND', 'another company''s admin cannot erase our contacts');
set request.jwt.claim.sub = :'admin';
select request_deletion('contact', (select id from pc));
select t_eq((select last_name || '|' || email || '|' || first_name from contact_v where id = (select id from pc)), 'Deleted person||', 'the person is anonymised');
select t_eq((select anonymised_at is not null from contact_v where id = (select id from pc)), true, 'and marked');
select t_eq((select account_id is not null from contact_v where id = (select id from pc)), true, 'but the row and its place in the deal history stay');
select t_eq((select count(*) from note_v where body = 'Same note'), 0::bigint, 'notes about them are removed');
select t_eq((select subject || body from email_log_v where message_id = 'msg-1'), '[removed]', 'their emails are scrubbed');
select t_eq((select count(*) from audit_log where object = 'contact' and record_id = (select id from pc) and (after ? 'email' or after ? 'first_name' or before ? 'email' or before ? 'last_name')), 0::bigint, 'old audit entries no longer hold their personal data');
select t_eq((select count(*) from audit_log where action = 'privacy' and record_id = (select id from pc)), 1::bigint, 'but the erasure itself is logged');
select t_eq((select status from deletion_request where subject_id = (select id from pc)), 'done', 'the request is closed');
reset role;
