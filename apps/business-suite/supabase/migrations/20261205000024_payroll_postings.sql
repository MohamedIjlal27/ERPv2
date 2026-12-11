-- Payroll in the ledger. Finalising a pay sheet books the month: salaries expense (basic + allowances) against salaries payable (net pay) and employee deductions payable.
-- Exporting the salary file for a sheet books the payment once: salaries payable against the bank. Only totals reach the ledger, never a person's amount.
-- The accounts are added to the chart (2200, 2210, 6200, or the next free code) with system keys; the entry date is the last day of the month (the payment, the day of the export).

alter table journal_entry drop constraint journal_entry_source_check;
alter table journal_entry add constraint journal_entry_source_check check (source in ('manual', 'order', 'refund', 'receipt', 'supplier_payment', 'reversal', 'payroll', 'payroll_payment'));

create or replace function bootstrap_payroll_accounts(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
declare r record; v_code int;
begin
  if not exists (select 1 from ledger_account where company_id = p_company) then return; end if;
  -- a company may already use one of these codes for its own account: take the next free one
  for r in select * from (values (2200, 'Salaries payable', 'الرواتب المستحقة', 'liability', 'salaries_payable'), (2210, 'Employee deductions payable', 'خصومات الموظفين المستحقة', 'liability', 'deductions_payable'), (6200, 'Salaries and wages', 'الرواتب والأجور', 'expense', 'salaries')) t(code, name_en, name_ar, type, system_key) loop
    continue when exists (select 1 from ledger_account where company_id = p_company and system_key = r.system_key);
    v_code := r.code; while exists (select 1 from ledger_account where company_id = p_company and code = v_code::text) loop v_code := v_code + 1; end loop;
    insert into ledger_account (company_id, code, name_en, name_ar, type, system_key) values (p_company, v_code::text, r.name_en, r.name_ar, r.type, r.system_key);
  end loop;
end $$;
create or replace function company_payroll_accounts_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_payroll_accounts(new.id); return new; end $$;
create trigger trg_company_payroll_accounts after insert on company for each row execute function company_payroll_accounts_bootstrap();
select bootstrap_payroll_accounts(id) from company;

create or replace function post_pay_sheet() returns trigger language plpgsql security definer set search_path = public as $$
declare v_gross bigint; v_ded bigint;
begin
  if new.status = 'final' and old.status is distinct from 'final' then
    select coalesce(sum(basic_fils + allowances_fils), 0), coalesce(sum(deductions_fils), 0) into v_gross, v_ded from pay_sheet_line where pay_sheet_id = new.id;
    if v_gross > 0 then
      perform ledger_post(new.company_id, (new.month + interval '1 month - 1 day')::date, 'Payroll ' || to_char(new.month, 'YYYY-MM'), 'payroll', new.id, 'payroll:' || new.id,
        jsonb_build_array(jsonb_build_object('key', 'salaries', 'debit_fils', v_gross), jsonb_build_object('key', 'salaries_payable', 'credit_fils', v_gross - v_ded), jsonb_build_object('key', 'deductions_payable', 'credit_fils', v_ded)));
    end if;
  end if;
  return new;
end $$;
create trigger trg_post_pay_sheet after update of status on pay_sheet for each row execute function post_pay_sheet();

create or replace function post_wps_export() returns trigger language plpgsql security definer set search_path = public as $$
declare v_net bigint; v_month date;
begin
  select s.month, coalesce(sum(l.basic_fils + l.allowances_fils - l.deductions_fils), 0) into v_month, v_net from pay_sheet s left join pay_sheet_line l on l.pay_sheet_id = s.id where s.id = new.pay_sheet_id group by s.month;
  if v_net > 0 then
    perform ledger_post(new.company_id, dubai_date(new.at), 'Salaries paid ' || to_char(v_month, 'YYYY-MM'), 'payroll_payment', new.pay_sheet_id, 'payroll_pay:' || new.pay_sheet_id,
      jsonb_build_array(jsonb_build_object('key', 'salaries_payable', 'debit_fils', v_net), jsonb_build_object('key', 'bank', 'credit_fils', v_net)));
  end if;
  return new;
end $$;
create trigger trg_post_wps_export after insert on wps_export for each row execute function post_wps_export();
revoke all on function bootstrap_payroll_accounts(uuid), company_payroll_accounts_bootstrap(), post_pay_sheet(), post_wps_export() from public, anon, authenticated;
