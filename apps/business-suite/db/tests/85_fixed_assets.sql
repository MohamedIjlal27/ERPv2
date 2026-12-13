-- Fixed assets: register, straight-line depreciation by month with catch-up, rounding in the last month, disposal with gain or loss, rights, ledger stays balanced.
\set admin '00000000-0000-0000-0000-000000000a01'
\set rep2 '00000000-0000-0000-0000-000000000e02'
\set ro '00000000-0000-0000-0000-000000000f01'
\set badmin '00000000-0000-0000-0000-000000000b01'
create temp table ids (k text primary key, v uuid); grant all on ids to anon, authenticated;
select t_eq((select count(*) from ledger_account where system_key in ('fixed_assets', 'accum_depr', 'depreciation', 'asset_disposal')), 4::bigint * (select count(*) from company), 'every company has the four asset accounts');
select t_eq(depreciation_amount(1000000, 1, 4, 0), 249999::bigint, 'equal shares');
select t_eq(depreciation_amount(1000000, 1, 4, 3), 250002::bigint, 'the rounding left over goes in the last month');
select t_eq(depreciation_amount(1000000, 1, 4, 4), 0::bigint, 'nothing after the life');
select t_eq((select sum(depreciation_amount(1000000, 1, 4, k))::bigint from generate_series(0, 3) k), 999999::bigint, 'shares add up to cost minus salvage');
set role authenticated; set request.jwt.claim.sub = :'admin';
insert into ids select 'a1', asset_register('{"name":"Delivery van","cost_fils":1200000,"purchased_on":"2027-06-15","life_months":12,"paid_from":"bank","vat_fils":60000}');
insert into ids select 'a2', asset_register('{"name":"Packing table","cost_fils":1000000,"salvage_fils":1,"purchased_on":"2027-06-20","life_months":4,"paid_from":"none"}');
select t_eq((select number ~ '^FA-[0-9]{6}$' from fixed_asset_v where id = (select v from ids where k = 'a1')), true, 'numbered FA-sequence');
select t_raises($$select asset_register('{"name":"x","cost_fils":0,"purchased_on":"2027-06-01","life_months":12}')$$, 'INVALID_INPUT', 'cost must be positive');
select t_raises($$select asset_register('{"name":"x","cost_fils":100,"salvage_fils":100,"purchased_on":"2027-06-01","life_months":12}')$$, 'INVALID_INPUT', 'salvage must be under cost');
select t_raises($$select asset_register('{"name":"x","cost_fils":100,"purchased_on":"2027-06-01","life_months":0}')$$, 'INVALID_INPUT', 'life is 1 to 600 months');
select t_raises($$select asset_register('{"name":"x","cost_fils":100,"purchased_on":"nope","life_months":5}')$$, 'INVALID_INPUT', 'a date is needed');
reset role;
select t_eq((select count(*) from journal_entry where source = 'asset_purchase' and source_id = (select v from ids where k = 'a1')), 1::bigint, 'buying the van is booked (bank)');
select t_eq((select count(*) from journal_entry where source = 'asset_purchase' and source_id = (select v from ids where k = 'a2')), 0::bigint, 'paid from "none": the register only');
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_eq(asset_depreciate('2027-08-10'), 3, 'June, July and August are booked, one entry each');
select t_eq(asset_depreciate('2027-08-31'), 0, 'running it again books nothing');
select t_eq((select accumulated_fils from fixed_asset_v where id = (select v from ids where k = 'a1')), 300000::bigint, 'van: 3 x 1,000.00');
select t_eq((select accumulated_fils from fixed_asset_v where id = (select v from ids where k = 'a2')), 749997::bigint, 'table: 3 x 2,499.99');
select asset_depreciate('2027-09-01');
select t_eq((select accumulated_fils from fixed_asset_v where id = (select v from ids where k = 'a2')), 999999::bigint, 'table is fully depreciated to its salvage value');
select t_eq(asset_depreciate('2028-01-31'), 4, 'the van carries on; the table has stopped');
select t_eq((select accumulated_fils from fixed_asset_v where id = (select v from ids where k = 'a2')), 999999::bigint, 'the table never goes below salvage');
reset role;
select t_eq((select sum(debit_fils) - sum(credit_fils) from journal_line l join journal_entry e on e.id = l.entry_id where e.source in ('asset_purchase', 'depreciation', 'asset_disposal'))::bigint, 0::bigint, 'every asset entry balances');
set role authenticated; set request.jwt.claim.sub = :'admin';
select t_raises(format($$select asset_dispose('%s', '2028-06-30', 0, 'bank')$$, (select v from ids where k = 'a1')), 'DEPRECIATION_DUE', 'depreciation must be up to date before a disposal');
select asset_depreciate('2028-05-31');
select asset_dispose((select v from ids where k = 'a1'), '2028-06-30', 150000, 'bank');
select t_eq((select status from fixed_asset_v where id = (select v from ids where k = 'a1')), 'disposed', 'the van is disposed');
select t_raises(format($$select asset_dispose('%s', '2028-07-01', 0, 'bank')$$, (select v from ids where k = 'a1')), 'INVALID_STATE', 'only once');
reset role;
-- van: cost 1,200,000; 12 months of 100,000 = fully depreciated by 2028-05, book value 0, proceeds 150,000 -> gain 150,000
select t_eq((select sum(l.credit_fils - l.debit_fils)::bigint from journal_line l join ledger_account a on a.id = l.account_id join journal_entry e on e.id = l.entry_id where a.system_key = 'asset_disposal' and e.source_id = (select v from ids where k = 'a1')), 150000::bigint, 'a fully depreciated van sold for 1,500.00 is a gain of 1,500.00');
select t_eq((select sum(l.debit_fils - l.credit_fils)::bigint from journal_line l join ledger_account a on a.id = l.account_id where a.system_key = 'fixed_assets' and a.company_id = (select company_id from fixed_asset where id = (select v from ids where k = 'a1')) and l.entry_id in (select id from journal_entry where source_id in (select v from ids where k in ('a1')))), 0::bigint, 'the van is off the asset account');
set role authenticated; set request.jwt.claim.sub = :'rep2';
select t_raises($$select asset_register('{"name":"x","cost_fils":100,"purchased_on":"2027-06-01","life_months":5}')$$, 'FORBIDDEN', 'a viewer cannot register');
select t_raises($$select asset_depreciate('2027-09-30')$$, 'FORBIDDEN', 'nor depreciate');
select t_eq((select count(*) from fixed_asset_v) >= 2, true, 'but can read the register');
set request.jwt.claim.sub = :'ro'; select t_eq((select count(*) from fixed_asset_v), 0::bigint, 'a person without the right sees nothing');
set request.jwt.claim.sub = :'badmin'; select t_eq((select count(*) from fixed_asset_v), 0::bigint, 'another company sees nothing');
reset role;
