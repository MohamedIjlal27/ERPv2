-- Loyalty: points earn once per reference, tiers multiply, redeem needs balance, ledger rows are reversed not edited, packages and wallet never go below zero, only admins set rules.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep1 '00000000-0000-0000-0000-000000000e01'
create temp table ids (k text primary key, v text); grant all on ids to anon, authenticated;
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises($$select loyalty_setting_save('{"points_per_aed":5000}')$$, 'INVALID_INPUT', 'rule limits');
select loyalty_setting_save('{"enabled":true,"points_per_aed":1,"points_per_visit":10,"fils_per_100_points":500,"expiry_months":12}');
insert into ids select 't', loyalty_tier_save(null, '{"name":"Gold","min_points":100,"multiplier_bp":20000}');
select t_raises($$select loyalty_tier_save(null, '{"name":" gold ","min_points":5}')$$, 'DUPLICATE_NAME', 'tier names are unique');
insert into ids select 'c', record_create('contact', '{"first_name":"Loyal","last_name":"Customer"}'::jsonb);
select t_eq(loyalty_earn((select v::uuid from ids where k = 'c'), 5000, false, 'INV-1'), 50, 'AED 50 earns 50 points');
select t_raises(format($$select loyalty_earn('%s', 5000, false, 'INV-1')$$, (select v from ids where k = 'c')), 'ALREADY_EARNED', 'the same reference never earns twice');
select t_eq(loyalty_earn((select v::uuid from ids where k = 'c'), 5000, false, 'INV-2'), 50, 'still below the Gold line, no multiplier');
select t_eq(loyalty_earn((select v::uuid from ids where k = 'c'), 5000, false, 'INV-3'), 100, 'Gold doubles the points');
select t_eq((loyalty_summary((select v::uuid from ids where k = 'c')) ->> 'tier'), 'Gold', 'the tier follows the points earned in 12 months');
select t_raises(format($$select loyalty_redeem('%s', 150)$$, (select v from ids where k = 'c')), 'INVALID_INPUT', 'redeem in steps of 100');
select t_eq(loyalty_redeem((select v::uuid from ids where k = 'c'), 100), 500::bigint, '100 points are AED 5');
select t_raises(format($$select loyalty_redeem('%s', 500)$$, (select v from ids where k = 'c')), 'INSUFFICIENT_POINTS', 'cannot spend more than the balance');
insert into ids select 'e', id::text from loyalty_ledger_v where ref = 'INV-3';
select loyalty_reverse((select v::uuid from ids where k = 'e'), 'refund');
select t_raises(format($$select loyalty_reverse('%s', '')$$, (select v from ids where k = 'e')), 'ALREADY_REVERSED', 'a row is reversed once');
select t_eq((loyalty_summary((select v::uuid from ids where k = 'c')) ->> 'points')::int, 0, 'earn 200, redeem 100, reverse 100 leaves 0');
insert into ids select 'p', loyalty_package_save(null, '{"name":"10 sessions","sessions":2,"price_fils":50000}');
insert into ids select 'cp', package_sell((select v::uuid from ids where k = 'c'), (select v::uuid from ids where k = 'p'));
select t_eq(package_use((select v::uuid from ids where k = 'cp')), 1, 'a session is used'); select package_use((select v::uuid from ids where k = 'cp'));
select t_raises(format($$select package_use('%s')$$, (select v from ids where k = 'cp')), 'NO_SESSIONS_LEFT', 'sessions never go below zero');
select t_eq(wallet_add((select v::uuid from ids where k = 'c'), 10000, 'topup', ''), 10000::bigint, 'wallet top-up');
select t_raises(format($$select wallet_add('%s', 20000, 'spend', '')$$, (select v from ids where k = 'c')), 'INSUFFICIENT_CREDIT', 'credit cannot go below zero');
insert into ids select 'mp', membership_plan_save(null, '{"name":"Gold club","monthly_fils":9900,"discount_bp":1000,"bonus_points":50}');
insert into ids select 'm', membership_join((select v::uuid from ids where k = 'c'), (select v::uuid from ids where k = 'mp'));
select t_raises(format($$select membership_join('%s', '%s')$$, (select v from ids where k = 'c'), (select v from ids where k = 'mp')), 'ALREADY_MEMBER', 'one active membership');
select t_eq((loyalty_summary((select v::uuid from ids where k = 'c')) ->> 'points')::int, 50, 'the welcome bonus was added');
select membership_cancel((select v::uuid from ids where k = 'm'));
select t_eq(loyalty_expire(now() + interval '13 months'), 1, 'old unused points expire');
select t_eq((loyalty_summary((select v::uuid from ids where k = 'c')) ->> 'points')::int, 0, 'and the balance is zero');
set request.jwt.claim.sub = :'rep1';
select t_raises(format($$select loyalty_adjust('%s', 10, 'x')$$, (select v from ids where k = 'c')), 'FORBIDDEN', 'adjustments are for administrators');
select t_raises($$select loyalty_setting_save('{}')$$, 'FORBIDDEN', 'rules are for administrators');
