-- Payslips: each person reads their own payslip once a pay sheet is final; payroll staff can read any (also while a sheet is a draft).
-- A payslip is the person's line of the pay sheet: basic + allowances - deductions = net pay (the same net the salary file uses).
-- Every read is logged. The emailed notice says only that a payslip is ready; it never contains an amount.

create or replace function payslip_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_label text := to_char(new.month, 'YYYY-MM');
begin
  if not (old.status = 'draft' and new.status = 'final') then return new; end if;
  for r in select l.id as line_id, e.user_id, coalesce(nullif(btrim(e.work_email), ''), up.email) as email from pay_sheet_line l join employee e on e.id = l.employee_id left join user_profile up on up.id = e.user_id
           where l.pay_sheet_id = new.id and e.anonymised_at is null and e.status <> 'left' loop
    if r.user_id is not null then insert into notification (company_id, user_id, kind, payload) values (new.company_id, r.user_id, 'hr_payslip', jsonb_build_object('month', v_label, 'line_id', r.line_id)); end if;
    if r.email is not null and r.email ~ '^[^[:space:]@]+@[^[:space:]@]+$' then insert into email_event (company_id, kind, to_email, payload) values (new.company_id, 'payslip_ready', r.email, jsonb_build_object('month', v_label)); end if;
  end loop;
  return new;
end $$;
create trigger pay_sheet_final_notify after update of status on pay_sheet for each row execute function payslip_notify();

-- the months in which I have a payslip (no amounts, so no read is logged)
create or replace function my_payslips() returns table (id uuid, month date) language sql stable security definer set search_path = public as $$
  select l.id, s.month from pay_sheet_line l join pay_sheet s on s.id = l.pay_sheet_id
  where s.company_id = current_company() and s.status = 'final' and l.employee_id = hr_me() and hr_me() is not null order by s.month desc
$$;
-- payroll staff: who is on a sheet, to open their payslips (names only)
create or replace function payslips_of_sheet(p_sheet uuid) returns table (id uuid, employee_id uuid, name text) language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('payroll', 'read')) then raise exception 'FORBIDDEN'; end if;
  return query select l.id, l.employee_id, e.name_en from pay_sheet_line l join pay_sheet s on s.id = l.pay_sheet_id join employee e on e.id = l.employee_id where s.id = p_sheet and s.company_id = current_company() order by e.name_en;
end $$;
create or replace function payslip_read(p_line uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); l pay_sheet_line; s pay_sheet; e employee; v_payroll boolean;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  v_payroll := is_admin() or has_perm('payroll', 'read');
  select * into l from pay_sheet_line where id = p_line and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  select * into s from pay_sheet where id = l.pay_sheet_id; select * into e from employee where id = l.employee_id;
  if not (v_payroll or (l.employee_id = hr_me() and s.status = 'final')) then perform err('NOT_FOUND'); end if;     -- nobody learns that someone else's payslip exists
  perform log_read('payslip', p_line, array['pay']);
  return jsonb_build_object('line_id', l.id, 'month', s.month, 'status', s.status, 'company', (select name from company where id = cid),
    'employee', jsonb_build_object('name_en', e.name_en, 'name_ar', e.name_ar, 'number', e.number, 'hire_date', e.hire_date, 'department', (select name_en from department where id = e.department_id), 'position', (select title_en from job_position where id = e.position_id)),
    'basic_fils', l.basic_fils, 'allowances_fils', l.allowances_fils, 'deductions_fils', l.deductions_fils, 'unpaid_days', l.unpaid_days, 'net_fils', l.basic_fils + l.allowances_fils - l.deductions_fils);
end $$;
revoke all on function payslip_notify(), my_payslips(), payslips_of_sheet(uuid), payslip_read(uuid) from public, anon, authenticated;
grant execute on function my_payslips(), payslips_of_sheet(uuid), payslip_read(uuid) to authenticated;
