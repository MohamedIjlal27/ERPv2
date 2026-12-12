-- Approvals: a rule gates sending a quote, request locks it, a non-requester above decides, new version needs a new approval.
\set admin '00000000-0000-0000-0000-000000000a01'
\set mgr '00000000-0000-0000-0000-000000000d01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select approval_rule_save(null, 'x', null, null, 'admin', null, true)$$, 'INVALID_INPUT', 'a rule needs a threshold');
select t_raises($$select approval_rule_save(null, 'x', 1500, null, 'user', null, true)$$, 'INVALID_INPUT', 'a named approver must be a person here');
insert into ids select 'r', approval_rule_save(null, 'Discount over 15%', 1500, null, 'manager', null, true);
select t_raises($$select approval_rule_save(null, ' discount over 15% ', 1500, null, 'manager', null, true)$$, 'DUPLICATE_NAME', 'rule names are unique');
set request.jwt.claim.sub = :'rep1';
select t_raises($$select approval_rule_save(null, 'y', 1500, null, 'admin', null, true)$$, 'FORBIDDEN', 'only an administrator sets rules');
insert into ids select 'acc', record_create('account', '{"name":"Approval Co"}'::jsonb);
insert into ids select 'opp', record_create('opportunity', jsonb_build_object('account_id', (select v from ids where k = 'acc'), 'name', 'Big deal', 'close_date', '2027-06-30'));
insert into ids select 'q', quote_save(null, format('{"opportunity_id":"%s"}', (select v from ids where k = 'opp'))::jsonb, '[{"qty":1,"unit_price":100000,"discount_bp":2000}]', null);
select t_eq((quote_approval_state((select v from ids where k = 'q')) ->> 'needed')::boolean, true, 'a 20% discount needs approval');
select t_raises(format($$select quote_set_status('%s', 'sent', 2)$$, (select v from ids where k = 'q')), 'APPROVAL_REQUIRED', 'it cannot be sent yet');
insert into ids select 'req', quote_approval_request((select v from ids where k = 'q'), 'Strategic customer');
select t_raises(format($$select quote_approval_request('%s', '')$$, (select v from ids where k = 'q')), 'INVALID_STATE', 'one open request at a time');
select t_raises(format($$select quote_save('%s', '{}'::jsonb, '[{"qty":1,"unit_price":100000,"discount_bp":0}]', 2)$$, (select v from ids where k = 'q')), 'APPROVAL_PENDING', 'a pending quote is locked');
select t_raises(format($$select approval_decide('%s', true, '')$$, (select v from ids where k = 'req')), 'FORBIDDEN', 'the requester cannot approve their own request');
set request.jwt.claim.sub = :'rep2';
select t_eq((select count(*) from approval_request_v), 0::bigint, 'a peer sees no request');
select t_raises(format($$select approval_decide('%s', true, '')$$, (select v from ids where k = 'req')), 'NOT_FOUND', 'and cannot decide it');
set request.jwt.claim.sub = :'mgr';
select t_eq((select can_decide from approval_request_v where id = (select v from ids where k = 'req')), true, 'the manager above sees it and may decide');
select t_raises(format($$select approval_decide('%s', false, '')$$, (select v from ids where k = 'req')), 'NOTE_REQUIRED', 'a rejection needs a reason');
select approval_decide((select v from ids where k = 'req'), true, 'ok');
select t_eq((select status from approval_request_v where id = (select v from ids where k = 'req')), 'approved', 'approved');
select t_raises(format($$select approval_decide('%s', true, '')$$, (select v from ids where k = 'req')), 'INVALID_STATE', 'decided once');
set request.jwt.claim.sub = :'rep1';
select t_eq((quote_approval_state((select v from ids where k = 'q')) ->> 'approved')::boolean, true, 'the requester sees it approved');
select t_eq(quote_set_status((select v from ids where k = 'q'), 'sent', 2), 3, 'and can now send it');
select quote_set_status((select v from ids where k = 'q'), 'draft', 3);
select quote_save((select v from ids where k = 'q'), '{}'::jsonb, '[{"qty":1,"unit_price":100000,"discount_bp":2500}]', 4);
select t_eq((quote_approval_state((select v from ids where k = 'q')) ->> 'approved')::boolean, false, 'a changed quote needs a new approval');
select t_raises(format($$select quote_set_status('%s', 'sent', 5)$$, (select v from ids where k = 'q')), 'APPROVAL_REQUIRED', 'before it is sent');
insert into ids select 'req2', quote_approval_request((select v from ids where k = 'q'), '');
select approval_recall((select v from ids where k = 'req2'));
select t_eq((select status from approval_request_v where id = (select v from ids where k = 'req2')), 'recalled', 'a request can be recalled');
set request.jwt.claim.sub = :'badmin';
select t_eq((select count(*) from approval_rule_v) + (select count(*) from approval_request_v), 0::bigint, 'another company sees nothing');
