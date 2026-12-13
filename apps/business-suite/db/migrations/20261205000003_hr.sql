-- HR: employees, org, leave (ledger), attendance, recruitment, expenses, documents, expiry reminders, pay-sheet records for a WPS export.
-- Sensitive values (Emirates ID, passport, visa, IBAN, salary) arrive already encrypted by the application layer (@kit/crypto): this database never sees them in clear.
-- Payroll runs, tax rules and the gratuity rule are NOT implemented as authority: gratuity is an estimate stub that needs legal review.
set check_function_bodies = off;

-- ---------------------------------------------------------------- tables
create table hr_setting (company_id uuid primary key references company(id) on delete cascade, establishment_id text not null default '', bank_routing text not null default '',
  retention_months int not null default 24 check (retention_months >= 0), weekend_days int[] not null default '{6,0}', geo_logging boolean not null default false);

create table department (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name_en text not null check (length(btrim(name_en)) > 0), name_ar text not null default '',
  parent_id uuid references department(id) on delete set null, headcount_target int check (headcount_target is null or headcount_target >= 0), created_at timestamptz not null default now(), unique (company_id, name_en));
create table job_position (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, department_id uuid references department(id) on delete set null,
  title_en text not null check (length(btrim(title_en)) > 0), title_ar text not null default '', headcount_target int check (headcount_target is null or headcount_target >= 0), created_at timestamptz not null default now());
create index on department (company_id); create index on job_position (company_id); create index on job_position (department_id);

create table employee (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  user_id uuid unique references user_profile(id) on delete set null, manager_id uuid references employee(id) on delete set null,
  department_id uuid references department(id) on delete set null, position_id uuid references job_position(id) on delete set null,
  number text not null default '', name_en text not null check (length(btrim(name_en)) > 0), name_ar text not null default '',
  work_email text not null default '', work_phone text not null default '', mobile text not null default '', nationality text not null default '',
  status text not null default 'active' check (status in ('active', 'probation', 'on_leave', 'left')),
  hire_date date, end_date date, contract_type text not null default 'unlimited' check (contract_type in ('unlimited', 'limited', 'part_time')), probation_end date,
  emergency_name text not null default '', emergency_phone text not null default '', anonymised_at timestamptz,
  custom jsonb not null default '{}', version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_date is null or hire_date is null or end_date >= hire_date), check (manager_id is null or manager_id <> id)
);
create unique index on employee (company_id, number) where number <> '';
create index on employee (company_id); create index on employee (manager_id); create index on employee (department_id);

-- encrypted values only; expiry dates are not secret and drive reminders
create table employee_private (
  employee_id uuid primary key references employee(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  emirates_id_enc text, passport_enc text, visa_enc text, iban_enc text, salary_enc text, labour_card_enc text,
  emirates_id_expiry date, passport_expiry date, visa_expiry date, labour_card_expiry date, updated_by uuid, updated_at timestamptz not null default now()
);
create index on employee_private (company_id);

create table leave_type (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, code text not null, name_en text not null, name_ar text not null default '',
  annual_days numeric(5, 2) not null default 0 check (annual_days >= 0), paid boolean not null default true, carry_cap numeric(5, 2) not null default 0 check (carry_cap >= 0),
  allow_half boolean not null default true, requires_doc boolean not null default false, active boolean not null default true, unique (company_id, code));
create table public_holiday (company_id uuid not null references company(id) on delete cascade, day date not null, name_en text not null, name_ar text not null default '', primary key (company_id, day));
create table leave_ledger (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  leave_type_id uuid not null references leave_type(id) on delete restrict, days numeric(6, 2) not null check (days <> 0), kind text not null check (kind in ('accrual', 'usage', 'adjustment', 'carry_forward', 'expiry', 'reversal')),
  ref text not null default '', at date not null default current_date, created_by uuid, note text not null default '');
create unique index on leave_ledger (employee_id, leave_type_id, ref) where ref <> '';
create index on leave_ledger (company_id); create index on leave_ledger (employee_id, leave_type_id);
create table leave_request (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  leave_type_id uuid not null references leave_type(id) on delete restrict, start_date date not null, end_date date not null, half text check (half in ('am', 'pm')), days numeric(5, 2) not null check (days > 0),
  reason text not null default '', status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')), approver_id uuid references employee(id) on delete set null,
  decided_by uuid, decided_at timestamptz, decision_note text not null default '', version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_date >= start_date), check (half is null or start_date = end_date));
create index on leave_request (company_id); create index on leave_request (employee_id, start_date);

create table attendance (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  check_in timestamptz not null default now(), check_out timestamptz, source text not null default 'web' check (source in ('web', 'mobile', 'kiosk', 'manual')), note text not null default '',
  check (check_out is null or check_out >= check_in));
create unique index on attendance (employee_id) where check_out is null;
create index on attendance (company_id, check_in); create index on attendance (employee_id, check_in);

create table recruitment_stage (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name_en text not null, name_ar text not null default '',
  position int not null, kind text not null default 'open' check (kind in ('open', 'hired', 'rejected')));
create table job_opening (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, title_en text not null check (length(btrim(title_en)) > 0), title_ar text not null default '',
  department_id uuid references department(id) on delete set null, headcount int not null default 1 check (headcount > 0), status text not null default 'open' check (status in ('draft', 'open', 'closed')),
  description text not null default '', created_at timestamptz not null default now());
create table candidate (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) > 0), email text not null default '', phone text not null default '',
  source text not null default '', consent_at timestamptz not null, anonymised_at timestamptz, created_at timestamptz not null default now());
create table application (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, opening_id uuid not null references job_opening(id) on delete cascade,
  candidate_id uuid not null references candidate(id) on delete cascade, stage_id uuid not null references recruitment_stage(id), rating int check (rating between 1 and 5), notes text not null default '',
  rejected_reason text not null default '', hired_employee_id uuid references employee(id) on delete set null, version int not null default 1, applied_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (opening_id, candidate_id));
create index on recruitment_stage (company_id); create index on job_opening (company_id); create index on candidate (company_id); create index on application (company_id); create index on application (opening_id);

create table expense_category (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name_en text not null, name_ar text not null default '');
create table expense_claim (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  title text not null check (length(btrim(title)) > 0), status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'rejected', 'paid')),
  total_fils bigint not null default 0 check (total_fils >= 0), decided_by uuid, decided_at timestamptz, decision_note text not null default '', paid_at timestamptz,
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table expense_line (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, claim_id uuid not null references expense_claim(id) on delete cascade,
  category_id uuid references expense_category(id) on delete set null, spent_on date not null, description text not null default '', amount_fils bigint not null check (amount_fils > 0), vat_fils bigint not null default 0 check (vat_fils >= 0),
  receipt_path text not null default '');
create index on expense_claim (company_id); create index on expense_claim (employee_id); create index on expense_line (claim_id);

create table hr_document (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, employee_id uuid not null references employee(id) on delete cascade,
  type text not null check (type in ('contract', 'id', 'visa', 'passport', 'certificate', 'other')), name text not null, storage_path text not null default '', expires_on date, restricted boolean not null default true,
  uploaded_by uuid, created_at timestamptz not null default now());
create index on hr_document (company_id); create index on hr_document (employee_id);

create table pay_sheet (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, month date not null check (month = date_trunc('month', month)::date),
  status text not null default 'draft' check (status in ('draft', 'final')), created_by uuid, created_at timestamptz not null default now(), unique (company_id, month));
create table pay_sheet_line (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, pay_sheet_id uuid not null references pay_sheet(id) on delete cascade,
  employee_id uuid not null references employee(id) on delete restrict, basic_fils bigint not null check (basic_fils >= 0), allowances_fils bigint not null default 0 check (allowances_fils >= 0),
  deductions_fils bigint not null default 0 check (deductions_fils >= 0), unpaid_days numeric(4, 1) not null default 0 check (unpaid_days >= 0), bank_routing text not null default '', unique (pay_sheet_id, employee_id));
create table wps_export (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, pay_sheet_id uuid not null references pay_sheet(id) on delete cascade,
  at timestamptz not null default now(), by_user uuid, line_count int not null, total_fils bigint not null, file_hash text not null);
create index on pay_sheet (company_id); create index on pay_sheet_line (pay_sheet_id); create index on wps_export (company_id);

-- one reminder per user, kind and key
create unique index notification_hr_once on notification (user_id, kind, (payload ->> 'key')) where kind like 'hr_%';

-- updated_at and audit (sensitive tables carry no audit_row: it would copy values into the log)
do $$ declare t text; begin
  foreach t in array array['employee', 'leave_request', 'application', 'expense_claim'] loop
    execute format('create trigger trg_%1$s_updated before update on %1$I for each row execute function set_updated_at()', t);
  end loop;
  foreach t in array array['employee', 'department', 'job_position', 'leave_type', 'leave_request', 'job_opening', 'application', 'expense_claim', 'hr_document', 'pay_sheet'] loop
    execute format('create trigger aud_%1$s after insert or update or delete on %1$I for each row execute function audit_row(%1$L)', t);
  end loop;
  foreach t in array array['hr_setting', 'department', 'job_position', 'employee', 'employee_private', 'leave_type', 'public_holiday', 'leave_ledger', 'leave_request', 'attendance', 'recruitment_stage', 'job_opening',
    'candidate', 'application', 'expense_category', 'expense_claim', 'expense_line', 'hr_document', 'pay_sheet', 'pay_sheet_line', 'wps_export'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;
-- audit_row reads a column called company_id; hr_setting has one, pay_sheet_line and employee_private are deliberately not audited

-- ---------------------------------------------------------------- who is who
create or replace function hr_me() returns uuid language sql stable security definer set search_path = public as $$
  select id from employee where user_id = current_profile_id() and company_id = current_company() limit 1
$$;
create or replace function hr_is(p_object text) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or has_perm(p_object, 'view_all')
$$;
create or replace function hr_below_me(p_emp uuid) returns boolean language sql stable security definer set search_path = public as $$
  with recursive up as (select id, manager_id, 1 as d from employee where id = p_emp union all select e.id, e.manager_id, up.d + 1 from employee e join up on e.id = up.manager_id where up.d < 20)
  select exists (select 1 from up where up.id <> p_emp and up.id = hr_me())
$$;
create or replace function hr_can_see(p_emp uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from employee e where e.id = p_emp and e.company_id = current_company())
    and (hr_is('employee') or p_emp = hr_me() or hr_below_me(p_emp))
$$;
-- the manager who approves: nearest manager, else HR
create or replace function hr_approver_ok(p_emp uuid) returns boolean language sql stable security definer set search_path = public as $$
  select p_emp <> hr_me() and (hr_is('employee') or hr_below_me(p_emp))
$$;

-- ---------------------------------------------------------------- views (row visibility + no sensitive columns)
create view directory_v as
select e.id, e.company_id, e.name_en, e.name_ar, e.work_email, e.work_phone, e.manager_id, e.department_id, e.position_id, e.status, e.number
from employee e where e.company_id = current_company() and e.status <> 'left' and (hr_me() is not null or hr_is('employee'));
create view employee_v as
select e.id, e.company_id, e.user_id, e.manager_id, e.department_id, e.position_id, e.number, e.name_en, e.name_ar, e.work_email, e.work_phone, e.mobile, e.nationality, e.status, e.hire_date, e.end_date,
  e.contract_type, e.probation_end, e.emergency_name, e.emergency_phone, e.anonymised_at, e.custom, e.version, e.created_at, e.updated_at
from employee e where e.company_id = current_company() and hr_can_see(e.id);
create view department_v as select d.* from department d where d.company_id = current_company() and (hr_me() is not null or hr_is('employee'));
create view job_position_v as select p.* from job_position p where p.company_id = current_company() and (hr_me() is not null or hr_is('employee'));
create view leave_type_v as select t.* from leave_type t where t.company_id = current_company() and (hr_me() is not null or hr_is('employee'));
create view public_holiday_v as select h.* from public_holiday h where h.company_id = current_company();
create view leave_request_v as select r.* from leave_request r where r.company_id = current_company() and hr_can_see(r.employee_id);
create view leave_balance_v as
select l.employee_id, l.company_id, l.leave_type_id, sum(l.days)::numeric(8, 2) as balance from leave_ledger l where l.company_id = current_company() and hr_can_see(l.employee_id) group by l.employee_id, l.company_id, l.leave_type_id;
create view leave_ledger_v as select l.* from leave_ledger l where l.company_id = current_company() and hr_can_see(l.employee_id);
create view attendance_v as select a.* from attendance a where a.company_id = current_company() and hr_can_see(a.employee_id);
create view expense_claim_v as select c.* from expense_claim c where c.company_id = current_company() and hr_can_see(c.employee_id);
create view expense_line_v as select l.* from expense_line l where l.company_id = current_company() and exists (select 1 from expense_claim c where c.id = l.claim_id and hr_can_see(c.employee_id));
create view expense_category_v as select c.* from expense_category c where c.company_id = current_company();
create view hr_document_v as select d.* from hr_document d where d.company_id = current_company() and hr_can_see(d.employee_id) and (not d.restricted or hr_is('employee') or d.employee_id = hr_me());
-- recruitment: only people with the recruitment permission
create view recruitment_stage_v as select s.* from recruitment_stage s where s.company_id = current_company() and has_perm('recruitment', 'read');
create view job_opening_v as select o.* from job_opening o where o.company_id = current_company() and has_perm('recruitment', 'read');
create view candidate_v as select c.* from candidate c where c.company_id = current_company() and has_perm('recruitment', 'read');
create view application_v as select a.* from application a where a.company_id = current_company() and has_perm('recruitment', 'read');
-- expiry dates (not the numbers) for HR, the person and their managers
create view employee_expiry_v as
select p.employee_id, p.company_id, p.emirates_id_expiry, p.passport_expiry, p.visa_expiry, p.labour_card_expiry from employee_private p where p.company_id = current_company() and hr_can_see(p.employee_id);

-- ---------------------------------------------------------------- helpers
create or replace function hr_json_date(p jsonb, k text) returns date language plpgsql immutable as $$
begin return nullif(p ->> k, '')::date; exception when others then perform err('INVALID_INPUT', k); end $$;
create or replace function hr_enc_ok(p text) returns boolean language sql immutable as $$ select p is null or p = '' or p like 'enc:v1.%' $$;

-- working days between two dates for this company (weekend days and public holidays removed); half day = 0.5
create or replace function leave_days(p_start date, p_end date, p_half text default null) returns numeric language plpgsql stable security definer set search_path = public as $$
declare cid uuid := current_company(); we int[]; n numeric := 0; d date;
begin
  if p_end < p_start then perform err('INVALID_INPUT', 'dates'); end if;
  select coalesce((select weekend_days from hr_setting where company_id = cid), '{6,0}') into we;
  d := p_start;
  while d <= p_end loop
    if not (extract(dow from d)::int = any(we)) and not exists (select 1 from public_holiday where company_id = cid and day = d) then n := n + 1; end if;
    d := d + 1;
  end loop;
  if p_half is not null and n >= 1 then n := n - 0.5; end if;
  return n;
end $$;

create or replace function leave_balance(p_emp uuid, p_type uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(days), 0) from leave_ledger where employee_id = p_emp and leave_type_id = p_type and company_id = current_company()
$$;

-- ---------------------------------------------------------------- employees
create or replace function employee_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); eid uuid := p_id; k text; allowed text[] := array['user_id', 'manager_id', 'department_id', 'position_id', 'number', 'name_en', 'name_ar', 'work_email', 'work_phone', 'mobile', 'nationality',
  'status', 'hire_date', 'end_date', 'contract_type', 'probation_end', 'emergency_name', 'emergency_phone']; row_ employee; mgr uuid; hops int := 0; n int;
begin
  if cid is null or not has_perm('employee', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  for k in select jsonb_object_keys(p) loop if not (k = any(allowed)) then perform err('INVALID_INPUT', k); end if; end loop;
  mgr := nullif(p ->> 'manager_id', '')::uuid;
  if mgr is not null then
    if not exists (select 1 from employee where id = mgr and company_id = cid) then perform err('INVALID_INPUT', 'manager_id'); end if;
    if p_id is not null then  -- no cycles: walk up from the proposed manager
      if mgr = p_id then perform err('MANAGER_CYCLE'); end if;
      n := 0; while mgr is not null and n < 50 loop select manager_id into mgr from employee where id = mgr; if mgr = p_id then perform err('MANAGER_CYCLE'); end if; n := n + 1; end loop;
    end if;
  end if;
  if p_id is null then
    insert into employee (company_id, name_en) values (cid, coalesce(nullif(btrim(p ->> 'name_en'), ''), '?')) returning id into eid;
    if nullif(btrim(p ->> 'name_en'), '') is null then perform err('INVALID_INPUT', 'name_en'); end if;
  else
    select * into row_ from employee where id = p_id and company_id = cid for update;
    if not found then perform err('NOT_FOUND'); end if;
    if p_version is not null and row_.version <> p_version then perform err('STALE_VERSION'); end if;
  end if;
  update employee set
    user_id = case when p ? 'user_id' then nullif(p ->> 'user_id', '')::uuid else user_id end,
    manager_id = case when p ? 'manager_id' then nullif(p ->> 'manager_id', '')::uuid else manager_id end,
    department_id = case when p ? 'department_id' then nullif(p ->> 'department_id', '')::uuid else department_id end,
    position_id = case when p ? 'position_id' then nullif(p ->> 'position_id', '')::uuid else position_id end,
    number = coalesce(p ->> 'number', number), name_en = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en), name_ar = coalesce(p ->> 'name_ar', name_ar),
    work_email = coalesce(p ->> 'work_email', work_email), work_phone = coalesce(p ->> 'work_phone', work_phone), mobile = coalesce(p ->> 'mobile', mobile), nationality = coalesce(p ->> 'nationality', nationality),
    status = coalesce(p ->> 'status', status), hire_date = case when p ? 'hire_date' then hr_json_date(p, 'hire_date') else hire_date end, end_date = case when p ? 'end_date' then hr_json_date(p, 'end_date') else end_date end,
    contract_type = coalesce(p ->> 'contract_type', contract_type), probation_end = case when p ? 'probation_end' then hr_json_date(p, 'probation_end') else probation_end end,
    emergency_name = coalesce(p ->> 'emergency_name', emergency_name), emergency_phone = coalesce(p ->> 'emergency_phone', emergency_phone), version = version + 1
  where id = eid;
  return eid;
exception when check_violation or unique_violation or invalid_text_representation or foreign_key_violation then
  get stacked diagnostics k = constraint_name; raise exception 'INVALID_INPUT' using detail = coalesce(k, sqlstate);
end $$;

create or replace function employee_private_save(p_emp uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); k text; enc text[] := array['emirates_id_enc', 'passport_enc', 'visa_enc', 'iban_enc', 'salary_enc', 'labour_card_enc'];
  dts text[] := array['emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry']; touched text[] := '{}';
begin
  if cid is null or not (is_admin() or has_perm('hr_private', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) then perform err('NOT_FOUND'); end if;
  for k in select jsonb_object_keys(p) loop
    if k = any(enc) then if not hr_enc_ok(p ->> k) then perform err('NOT_ENCRYPTED', k); end if;
    elsif not (k = any(dts)) then perform err('INVALID_INPUT', k); end if;
    touched := touched || k;
  end loop;
  insert into employee_private (employee_id, company_id) values (p_emp, cid) on conflict do nothing;
  update employee_private set
    emirates_id_enc = case when p ? 'emirates_id_enc' then nullif(p ->> 'emirates_id_enc', '') else emirates_id_enc end, passport_enc = case when p ? 'passport_enc' then nullif(p ->> 'passport_enc', '') else passport_enc end,
    visa_enc = case when p ? 'visa_enc' then nullif(p ->> 'visa_enc', '') else visa_enc end, iban_enc = case when p ? 'iban_enc' then nullif(p ->> 'iban_enc', '') else iban_enc end,
    salary_enc = case when p ? 'salary_enc' then nullif(p ->> 'salary_enc', '') else salary_enc end, labour_card_enc = case when p ? 'labour_card_enc' then nullif(p ->> 'labour_card_enc', '') else labour_card_enc end,
    emirates_id_expiry = case when p ? 'emirates_id_expiry' then hr_json_date(p, 'emirates_id_expiry') else emirates_id_expiry end, passport_expiry = case when p ? 'passport_expiry' then hr_json_date(p, 'passport_expiry') else passport_expiry end,
    visa_expiry = case when p ? 'visa_expiry' then hr_json_date(p, 'visa_expiry') else visa_expiry end, labour_card_expiry = case when p ? 'labour_card_expiry' then hr_json_date(p, 'labour_card_expiry') else labour_card_expiry end,
    updated_by = current_profile_id(), updated_at = now()
  where employee_id = p_emp;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'update', 'employee_private', p_emp, 'fields: ' || array_to_string(touched, ','));
end $$;

-- the only way to read the encrypted values: HR with the right, or the person themselves; every call is logged before data is returned
create or replace function employee_private_read(p_emp uuid, p_fields text[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); r employee_private; out jsonb := '{}'; f text;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if not (is_admin() or has_perm('hr_private', 'read') or p_emp = hr_me()) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) then perform err('NOT_FOUND'); end if;
  perform log_read('employee_private', p_emp, p_fields);
  select * into r from employee_private where employee_id = p_emp;
  if not found then return '{}'::jsonb; end if;
  foreach f in array p_fields loop
    if f not in ('emirates_id_enc', 'passport_enc', 'visa_enc', 'iban_enc', 'salary_enc', 'labour_card_enc', 'emirates_id_expiry', 'passport_expiry', 'visa_expiry', 'labour_card_expiry') then perform err('INVALID_INPUT', f); end if;
    out := out || jsonb_build_object(f, to_jsonb(r) -> f);
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------- leave
create or replace function leave_request_create(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); emp uuid; lt leave_type; s date; e date; hf text; d numeric; bal numeric; rid uuid; mgr uuid;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  emp := coalesce(nullif(p ->> 'employee_id', '')::uuid, hr_me());
  if emp is null then raise exception 'FORBIDDEN'; end if;
  if emp <> hr_me() and not has_perm('employee', 'edit') then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = emp and company_id = cid and status <> 'left') then perform err('NOT_FOUND'); end if;
  select * into lt from leave_type where id = nullif(p ->> 'leave_type_id', '')::uuid and company_id = cid and active;
  if not found then perform err('INVALID_INPUT', 'leave_type_id'); end if;
  s := hr_json_date(p, 'start_date'); e := coalesce(hr_json_date(p, 'end_date'), s); hf := nullif(p ->> 'half', '');
  if s is null then perform err('INVALID_INPUT', 'start_date'); end if;
  if hf is not null and (s <> e or not lt.allow_half or hf not in ('am', 'pm')) then perform err('INVALID_INPUT', 'half'); end if;
  d := leave_days(s, e, hf);
  if d <= 0 then perform err('NO_WORKING_DAYS'); end if;
  if exists (select 1 from leave_request r where r.employee_id = emp and r.status in ('pending', 'approved') and r.start_date <= e and r.end_date >= s
      and not (r.half is not null and hf is not null and r.half <> hf)) then perform err('OVERLAP'); end if;
  if lt.paid and lt.annual_days > 0 then
    bal := leave_balance(emp, lt.id) - coalesce((select sum(days) from leave_request where employee_id = emp and leave_type_id = lt.id and status = 'pending'), 0);
    if d > bal then perform err('INSUFFICIENT_BALANCE', bal::text); end if;
  end if;
  select manager_id into mgr from employee where id = emp;
  insert into leave_request (company_id, employee_id, leave_type_id, start_date, end_date, half, days, reason, approver_id)
  values (cid, emp, lt.id, s, e, hf, d, coalesce(p ->> 'reason', ''), mgr) returning leave_request.id into rid;
  insert into notification (company_id, user_id, kind, payload)
    select cid, u.id, 'hr_leave_request', jsonb_build_object('key', 'req:' || rid, 'request_id', rid) from user_profile u where u.id = (select user_id from employee where id = mgr);
  return rid;
end $$;

create or replace function leave_decide(p_id uuid, p_decision text, p_note text default '', p_version int default null) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); r leave_request; lt leave_type; bal numeric;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  select * into r from leave_request where id = p_id and company_id = cid for update;
  if not found or not hr_can_see(r.employee_id) then perform err('NOT_FOUND'); end if;
  if p_version is not null and r.version <> p_version then perform err('STALE_VERSION'); end if;
  select * into lt from leave_type where id = r.leave_type_id;
  if p_decision = 'cancel' then
    if r.employee_id <> hr_me() and not hr_is('employee') then raise exception 'FORBIDDEN'; end if;
    if r.status not in ('pending', 'approved') then perform err('INVALID_STATE', r.status); end if;
    if r.status = 'approved' then
      insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, ref, created_by, note) values (cid, r.employee_id, r.leave_type_id, r.days, 'reversal', 'rev:' || r.id, current_profile_id(), 'cancelled leave') on conflict do nothing;
    end if;
    update leave_request set status = 'cancelled', decided_by = current_profile_id(), decided_at = now(), version = version + 1 where id = p_id;
    return;
  end if;
  if p_decision not in ('approve', 'reject') then perform err('INVALID_INPUT', 'decision'); end if;
  if not hr_approver_ok(r.employee_id) then raise exception 'FORBIDDEN'; end if;
  if r.status <> 'pending' then perform err('INVALID_STATE', r.status); end if;
  if p_decision = 'reject' and btrim(coalesce(p_note, '')) = '' then perform err('REASON_REQUIRED'); end if;
  if p_decision = 'approve' then
    if lt.paid and lt.annual_days > 0 then
      bal := leave_balance(r.employee_id, r.leave_type_id);
      if r.days > bal then perform err('INSUFFICIENT_BALANCE', bal::text); end if;
    end if;
    if lt.paid and lt.annual_days > 0 then
      insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, ref, created_by, note) values (cid, r.employee_id, r.leave_type_id, -r.days, 'usage', 'req:' || r.id, current_profile_id(), 'approved leave') on conflict do nothing;
    end if;
  end if;
  update leave_request set status = case p_decision when 'approve' then 'approved' else 'rejected' end, decided_by = current_profile_id(), decided_at = now(), decision_note = coalesce(p_note, ''), version = version + 1 where id = p_id;
  insert into notification (company_id, user_id, kind, payload)
    select cid, e.user_id, 'hr_leave_decision', jsonb_build_object('key', 'dec:' || p_id || ':' || p_decision, 'request_id', p_id, 'decision', p_decision) from employee e where e.id = r.employee_id and e.user_id is not null;
end $$;

-- monthly accrual: annual_days / 12 per active employee and paid type; safe to run twice (ledger ref is unique). Eligibility rules (service length) are NOT applied: needs legal review.
create or replace function leave_accrue(p_month date) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); m date := date_trunc('month', p_month)::date; n int := 0; t record; e record; c int;
begin
  if cid is null or not (is_admin() or has_perm('employee', 'edit')) then raise exception 'FORBIDDEN'; end if;
  for t in select * from leave_type where company_id = cid and active and paid and annual_days > 0 loop
    for e in select id from employee where company_id = cid and status in ('active', 'probation', 'on_leave') and (hire_date is null or hire_date <= (m + interval '1 month - 1 day')::date) loop
      insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, ref, at, created_by) values (cid, e.id, t.id, round(t.annual_days / 12, 2), 'accrual', 'acc:' || to_char(m, 'YYYY-MM'), m, current_profile_id()) on conflict do nothing;
      get diagnostics c = row_count; n := n + c;
    end loop;
  end loop;
  return n;
end $$;

create or replace function leave_adjust(p_emp uuid, p_type uuid, p_days numeric, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company();
begin
  if cid is null or not (is_admin() or has_perm('employee', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if p_days = 0 or btrim(coalesce(p_note, '')) = '' then perform err('INVALID_INPUT', 'adjustment'); end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) or not exists (select 1 from leave_type where id = p_type and company_id = cid) then perform err('NOT_FOUND'); end if;
  insert into leave_ledger (company_id, employee_id, leave_type_id, days, kind, created_by, note) values (cid, p_emp, p_type, p_days, 'adjustment', current_profile_id(), p_note);
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'update', 'leave_ledger', p_emp, format('adjustment %s days: %s', p_days, p_note));
end $$;

-- ---------------------------------------------------------------- attendance
create or replace function attendance_check_in(p_source text default 'web', p_note text default '') returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); emp uuid := hr_me(); rid uuid;
begin
  if cid is null or emp is null then raise exception 'FORBIDDEN'; end if;
  begin insert into attendance (company_id, employee_id, source, note) values (cid, emp, p_source, coalesce(p_note, '')) returning attendance.id into rid;
  exception when unique_violation then perform err('ALREADY_CHECKED_IN'); when check_violation then perform err('INVALID_INPUT', 'source'); end;
  return rid;
end $$;
create or replace function attendance_check_out() returns uuid language plpgsql security definer set search_path = public as $$
declare emp uuid := hr_me(); rid uuid;
begin
  if current_company() is null or emp is null then raise exception 'FORBIDDEN'; end if;
  update attendance set check_out = now() where employee_id = emp and check_out is null returning attendance.id into rid;
  if rid is null then perform err('NOT_CHECKED_IN'); end if;
  return rid;
end $$;
-- closes forgotten check-ins after p_hours with an 8 hour day and a note; HR only
create or replace function attendance_autoclose(p_hours int default 16) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if current_company() is null or not (is_admin() or has_perm('employee', 'edit')) then raise exception 'FORBIDDEN'; end if;
  update attendance set check_out = check_in + interval '8 hours', note = trim(note || ' auto-closed (forgot to check out)')
    where company_id = current_company() and check_out is null and check_in < now() - make_interval(hours => p_hours);
  get diagnostics n = row_count; return n;
end $$;

-- ---------------------------------------------------------------- recruitment
create or replace function candidate_add(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); rid uuid;
begin
  if cid is null or not has_perm('recruitment', 'edit') then raise exception 'FORBIDDEN'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true then perform err('CONSENT_REQUIRED'); end if;
  if btrim(coalesce(p ->> 'name', '')) = '' then perform err('INVALID_INPUT', 'name'); end if;
  insert into candidate (company_id, name, email, phone, source, consent_at) values (cid, btrim(p ->> 'name'), coalesce(p ->> 'email', ''), coalesce(p ->> 'phone', ''), coalesce(p ->> 'source', ''), now()) returning candidate.id into rid;
  return rid;
end $$;
create or replace function application_create(p_opening uuid, p_candidate uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); rid uuid; st uuid;
begin
  if cid is null or not has_perm('recruitment', 'edit') then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from job_opening where id = p_opening and company_id = cid and status = 'open') or not exists (select 1 from candidate where id = p_candidate and company_id = cid and anonymised_at is null) then perform err('NOT_FOUND'); end if;
  select s.id into st from recruitment_stage s where s.company_id = cid order by s.position limit 1;
  begin insert into application (company_id, opening_id, candidate_id, stage_id) values (cid, p_opening, p_candidate, st) returning application.id into rid;
  exception when unique_violation then perform err('DUPLICATE_APPLICATION'); end;
  return rid;
end $$;
create or replace function application_move(p_id uuid, p_stage uuid, p_version int, p_reason text default '') returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); a application; s recruitment_stage;
begin
  if cid is null or not has_perm('recruitment', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into a from application where id = p_id and company_id = cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if a.version <> p_version then perform err('STALE_VERSION'); end if;
  select * into s from recruitment_stage where id = p_stage and company_id = cid;
  if not found then perform err('INVALID_INPUT', 'stage'); end if;
  if a.hired_employee_id is not null then perform err('INVALID_STATE', 'hired'); end if;
  if s.kind = 'hired' then perform err('USE_HIRE'); end if;
  if s.kind = 'rejected' and btrim(coalesce(p_reason, '')) = '' then perform err('REASON_REQUIRED'); end if;
  update application set stage_id = p_stage, rejected_reason = case when s.kind = 'rejected' then p_reason else '' end, version = version + 1 where id = p_id;
end $$;
-- hiring creates the employee record (on probation) from the candidate and closes the application as hired
create or replace function application_hire(p_id uuid, p_hire_date date, p_department uuid default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); a application; c candidate; hs uuid; eid uuid;
begin
  if cid is null or not (has_perm('recruitment', 'edit') and has_perm('employee', 'create')) then raise exception 'FORBIDDEN'; end if;
  select * into a from application where id = p_id and company_id = cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  if a.hired_employee_id is not null then perform err('INVALID_STATE', 'hired'); end if;
  select * into c from candidate where id = a.candidate_id;
  select s.id into hs from recruitment_stage s where s.company_id = cid and s.kind = 'hired' limit 1;
  if hs is null then perform err('INVALID_INPUT', 'stage'); end if;
  insert into employee (company_id, name_en, work_email, mobile, status, hire_date, department_id, probation_end)
    values (cid, c.name, '', c.phone, 'probation', p_hire_date, coalesce(p_department, (select department_id from job_opening where id = a.opening_id)), (p_hire_date + interval '6 months')::date) returning id into eid;
  update application set stage_id = hs, hired_employee_id = eid, version = version + 1 where id = p_id;
  return eid;
end $$;

-- ---------------------------------------------------------------- expenses
create or replace function expense_save(p_id uuid, p_title text, p_lines jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); emp uuid := hr_me(); c expense_claim; l jsonb; tot bigint := 0; cl uuid := p_id;
begin
  if cid is null or emp is null then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_title, '')) = '' then perform err('INVALID_INPUT', 'title'); end if;
  if jsonb_typeof(p_lines) <> 'array' then perform err('INVALID_INPUT', 'lines'); end if;
  if p_id is null then insert into expense_claim (company_id, employee_id, title) values (cid, emp, btrim(p_title)) returning expense_claim.id into cl;
  else
    select * into c from expense_claim where expense_claim.id = p_id and company_id = cid and employee_id = emp for update;
    if not found then perform err('NOT_FOUND'); end if;
    if c.status <> 'draft' then perform err('LOCKED', c.status); end if;
    if p_version is not null and c.version <> p_version then perform err('STALE_VERSION'); end if;
    delete from expense_line where claim_id = cl;
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if coalesce((l ->> 'amount_fils')::bigint, 0) <= 0 or coalesce((l ->> 'vat_fils')::bigint, 0) < 0 then perform err('INVALID_INPUT', 'amount'); end if;
    insert into expense_line (company_id, claim_id, category_id, spent_on, description, amount_fils, vat_fils, receipt_path)
      values (cid, cl, nullif(l ->> 'category_id', '')::uuid, coalesce(hr_json_date(l, 'spent_on'), current_date), coalesce(l ->> 'description', ''), (l ->> 'amount_fils')::bigint, coalesce((l ->> 'vat_fils')::bigint, 0), coalesce(l ->> 'receipt_path', ''));
    tot := tot + (l ->> 'amount_fils')::bigint;
  end loop;
  update expense_claim set title = btrim(p_title), total_fils = tot, version = version + 1 where expense_claim.id = cl;
  return cl;
end $$;
create or replace function expense_submit(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c expense_claim;
begin
  select * into c from expense_claim where id = p_id and company_id = current_company() and employee_id = hr_me() for update;
  if not found then perform err('NOT_FOUND'); end if;
  if c.status <> 'draft' then perform err('INVALID_STATE', c.status); end if;
  if not exists (select 1 from expense_line where claim_id = p_id) then perform err('NO_LINES'); end if;
  update expense_claim set status = 'submitted', version = version + 1 where id = p_id;
end $$;
create or replace function expense_decide(p_id uuid, p_decision text, p_note text default '', p_version int default null) returns void language plpgsql security definer set search_path = public as $$
declare c expense_claim;
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  select * into c from expense_claim where id = p_id and company_id = current_company() for update;
  if not found or not hr_can_see(c.employee_id) then perform err('NOT_FOUND'); end if;
  if not hr_approver_ok(c.employee_id) then raise exception 'FORBIDDEN'; end if;
  if p_version is not null and c.version <> p_version then perform err('STALE_VERSION'); end if;
  if c.status <> 'submitted' then perform err('INVALID_STATE', c.status); end if;
  if p_decision not in ('approve', 'reject') then perform err('INVALID_INPUT', 'decision'); end if;
  if p_decision = 'reject' and btrim(coalesce(p_note, '')) = '' then perform err('REASON_REQUIRED'); end if;
  update expense_claim set status = case p_decision when 'approve' then 'approved' else 'rejected' end, decided_by = current_profile_id(), decided_at = now(), decision_note = coalesce(p_note, ''), version = version + 1 where id = p_id;
end $$;
-- marks a claim as reimbursed; no bank payment is made by this app
create or replace function expense_mark_paid(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c expense_claim;
begin
  if current_company() is null or not hr_is('employee') then raise exception 'FORBIDDEN'; end if;
  select * into c from expense_claim where id = p_id and company_id = current_company() for update;
  if not found then perform err('NOT_FOUND'); end if;
  if c.status <> 'approved' then perform err('INVALID_STATE', c.status); end if;
  update expense_claim set status = 'paid', paid_at = now(), version = version + 1 where id = p_id;
end $$;

-- ---------------------------------------------------------------- expiry reminders (90, 60, 30, 7 days, and expired); once per person, document, threshold
create or replace function expiry_sweep(p_today date default current_date) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); n int := 0; r record; doc text; exp date; left_ int; thr int; hr_user uuid; c int;
begin
  if cid is null or not (is_admin() or has_perm('employee', 'edit')) then raise exception 'FORBIDDEN'; end if;
  for r in select p.*, e.user_id as emp_user, e.name_en from employee_private p join employee e on e.id = p.employee_id where p.company_id = cid and e.status <> 'left' loop
    foreach doc in array array['emirates_id', 'passport', 'visa', 'labour_card'] loop
      exp := (to_jsonb(r) ->> (doc || '_expiry'))::date;
      continue when exp is null;
      left_ := exp - p_today;
      thr := case when left_ < 0 then -1 when left_ <= 7 then 7 when left_ <= 30 then 30 when left_ <= 60 then 60 when left_ <= 90 then 90 else null end;
      continue when thr is null;
      for hr_user in select distinct u.id from user_profile u where u.company_id = cid and u.active and (u.is_admin or exists (
          select 1 from permission_set_assignment a join permission_set s on s.id = a.set_id where a.user_id = u.id and (s.grants -> 'employee' ->> 'view_all') = 'true'))
        union select r.emp_user where r.emp_user is not null loop
        insert into notification (company_id, user_id, kind, payload) values (cid, hr_user, 'hr_expiry', jsonb_build_object('key', r.employee_id || ':' || doc || ':' || thr, 'employee_id', r.employee_id, 'document', doc, 'expires_on', exp, 'days_left', left_, 'name', r.name_en))
          on conflict do nothing;
        get diagnostics c = row_count; n := n + c;
      end loop;
    end loop;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- gratuity: an ESTIMATE STUB. needs legal review. Not advice, not used for payment.
-- 21 days of basic pay per year for the first 5 years, 30 days per year after, pro rata for part years, nothing under 1 year, capped at 2 years of basic pay.
create or replace function gratuity_stub(p_hire date, p_end date, p_basic_monthly_fils bigint) returns jsonb language plpgsql immutable as $$
declare yrs numeric; first5 numeric; rest numeric; daily numeric; amt numeric; cap numeric;
begin
  if p_end < p_hire or p_basic_monthly_fils < 0 then raise exception 'INVALID_INPUT'; end if;
  yrs := (p_end - p_hire) / 365.0;
  if yrs < 1 then return jsonb_build_object('years', round(yrs, 2), 'amount_fils', 0, 'status', 'needs legal review', 'note', 'under one year: no gratuity in this estimate'); end if;
  first5 := least(yrs, 5); rest := greatest(yrs - 5, 0); daily := p_basic_monthly_fils / 30.0;
  amt := daily * (21 * first5 + 30 * rest); cap := p_basic_monthly_fils * 24;
  return jsonb_build_object('years', round(yrs, 2), 'amount_fils', half_even(least(amt, cap)), 'capped', amt > cap, 'status', 'needs legal review', 'note', 'estimate only; check the rule, limited contracts and resignation cases with a lawyer');
end $$;

-- ---------------------------------------------------------------- pay sheet (a monthly record entered by hand; this is not a payroll run)
create or replace function pay_sheet_save(p_month date, p_lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); sid uuid; l jsonb; m date := date_trunc('month', p_month)::date; st text;
begin
  if cid is null or not (is_admin() or has_perm('payroll', 'edit')) then raise exception 'FORBIDDEN'; end if;
  select ps.id, ps.status into sid, st from pay_sheet ps where ps.company_id = cid and ps.month = m;
  if sid is null then insert into pay_sheet (company_id, month, created_by) values (cid, m, current_profile_id()) returning id into sid;
  elsif st = 'final' then perform err('LOCKED', 'final'); end if;
  delete from pay_sheet_line where pay_sheet_id = sid;
  for l in select * from jsonb_array_elements(p_lines) loop
    if not exists (select 1 from employee where id = (l ->> 'employee_id')::uuid and company_id = cid) then perform err('NOT_FOUND', 'employee'); end if;
    insert into pay_sheet_line (company_id, pay_sheet_id, employee_id, basic_fils, allowances_fils, deductions_fils, unpaid_days, bank_routing)
      values (cid, sid, (l ->> 'employee_id')::uuid, (l ->> 'basic_fils')::bigint, coalesce((l ->> 'allowances_fils')::bigint, 0), coalesce((l ->> 'deductions_fils')::bigint, 0), coalesce((l ->> 'unpaid_days')::numeric, 0), coalesce(l ->> 'bank_routing', ''));
  end loop;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'update', 'pay_sheet', sid, 'lines saved (amounts not logged)');
  return sid;
end $$;
create or replace function pay_sheet_finalize(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('payroll', 'edit')) then raise exception 'FORBIDDEN'; end if;
  update pay_sheet set status = 'final' where id = p_id and company_id = current_company() and status = 'draft';
  if not found then perform err('INVALID_STATE'); end if;
end $$;
-- returns the lines (read is logged); the file itself is built by the application so encrypted IBAN and card numbers are decrypted outside the database
create or replace function pay_sheet_read(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); out jsonb;
begin
  if cid is null or not (is_admin() or has_perm('payroll', 'read')) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from pay_sheet where id = p_id and company_id = cid) then perform err('NOT_FOUND'); end if;
  perform log_read('pay_sheet', p_id, array['lines']);
  select jsonb_build_object('month', s.month, 'status', s.status, 'establishment_id', coalesce(h.establishment_id, ''), 'bank_routing', coalesce(h.bank_routing, ''),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('employee_id', l.employee_id, 'name', e.name_en, 'basic_fils', l.basic_fils, 'allowances_fils', l.allowances_fils, 'deductions_fils', l.deductions_fils, 'unpaid_days', l.unpaid_days, 'bank_routing', l.bank_routing,
      'labour_card_enc', p.labour_card_enc, 'iban_enc', p.iban_enc) order by e.name_en) from pay_sheet_line l join employee e on e.id = l.employee_id left join employee_private p on p.employee_id = l.employee_id where l.pay_sheet_id = s.id), '[]'))
  into out from pay_sheet s left join hr_setting h on h.company_id = s.company_id where s.id = p_id;
  return out;
end $$;
create or replace function wps_export_log(p_id uuid, p_lines int, p_total bigint, p_hash text) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('payroll', 'read')) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from pay_sheet where id = p_id and company_id = current_company() and status = 'final') then perform err('INVALID_STATE', 'sheet must be final'); end if;
  insert into wps_export (company_id, pay_sheet_id, by_user, line_count, total_fils, file_hash) values (current_company(), p_id, current_profile_id(), p_lines, p_total, p_hash);
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (current_company(), current_profile_id(), 'export', 'pay_sheet', p_id, format('WPS file, %s lines', p_lines));
end $$;

-- ---------------------------------------------------------------- PDPL: subject access and leaver anonymisation
create or replace function employee_export(p_emp uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); out jsonb;
begin
  if cid is null or not (is_admin() or p_emp = hr_me()) then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from employee where id = p_emp and company_id = cid) then perform err('NOT_FOUND'); end if;
  select jsonb_build_object('employee', (select to_jsonb(e) - 'company_id' from employee e where e.id = p_emp),
    'leave_requests', coalesce((select jsonb_agg(to_jsonb(r) - 'company_id') from leave_request r where r.employee_id = p_emp), '[]'),
    'leave_ledger', coalesce((select jsonb_agg(to_jsonb(l) - 'company_id') from leave_ledger l where l.employee_id = p_emp), '[]'),
    'attendance', coalesce((select jsonb_agg(to_jsonb(a) - 'company_id') from attendance a where a.employee_id = p_emp), '[]'),
    'expense_claims', coalesce((select jsonb_agg(to_jsonb(c) - 'company_id') from expense_claim c where c.employee_id = p_emp), '[]'),
    'documents', coalesce((select jsonb_agg(jsonb_build_object('type', d.type, 'name', d.name, 'expires_on', d.expires_on)) from hr_document d where d.employee_id = p_emp), '[]'),
    'private_fields_held', coalesce((select array_remove(array[case when emirates_id_enc is not null then 'emirates_id' end, case when passport_enc is not null then 'passport' end, case when visa_enc is not null then 'visa' end,
      case when iban_enc is not null then 'iban' end, case when salary_enc is not null then 'salary' end], null) from employee_private where employee_id = p_emp), '{}')) into out;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'export', 'employee', p_emp, 'subject access export');
  return out;
end $$;

-- leavers only, after the retention period in hr_setting. Keeps hire and end dates, leave, attendance totals and pay sheet lines (records the company may have to keep); removes the person's details.
create or replace function employee_anonymise(p_emp uuid) returns void language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); e employee; ret int;
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into e from employee where id = p_emp and company_id = cid for update;
  if not found then perform err('NOT_FOUND'); end if;
  select coalesce((select retention_months from hr_setting where company_id = cid), 24) into ret;
  if e.status <> 'left' or e.end_date is null then perform err('NOT_A_LEAVER'); end if;
  if e.end_date > (current_date - make_interval(months => ret))::date then perform err('RETENTION_NOT_REACHED', ret::text); end if;
  update employee set name_en = 'Former employee', name_ar = '', work_email = '', work_phone = '', mobile = '', nationality = '', emergency_name = '', emergency_phone = '', custom = '{}', user_id = null, anonymised_at = now(), version = version + 1 where id = p_emp;
  delete from employee_private where employee_id = p_emp;
  delete from hr_document where employee_id = p_emp;
  update leave_request set reason = '', decision_note = '' where employee_id = p_emp;
  update audit_log set before = before - array['name_en', 'name_ar', 'work_email', 'work_phone', 'mobile', 'nationality', 'emergency_name', 'emergency_phone'], after = after - array['name_en', 'name_ar', 'work_email', 'work_phone', 'mobile', 'nationality', 'emergency_name', 'emergency_phone']
    where company_id = cid and object = 'employee' and record_id = p_emp;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'privacy', 'employee', p_emp, 'leaver anonymised after retention period');
end $$;

-- ---------------------------------------------------------------- default HR sets, stages, leave types for every company
create or replace function bootstrap_hr(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
declare s_hr uuid; s_pay uuid; s_emp uuid;
begin
  insert into hr_setting (company_id) values (p_company) on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'HR admin', '{"employee":{"read":true,"create":true,"edit":true,"delete":true,"view_all":true},"hr_private":{"read":true,"edit":true},"recruitment":{"read":true,"edit":true},"leave":{"view_all":true},"payroll":{"read":false}}')
    on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Payroll', '{"payroll":{"read":true,"edit":true},"hr_private":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Recruiter', '{"recruitment":{"read":true,"edit":true}}') on conflict do nothing;
  insert into recruitment_stage (company_id, name_en, name_ar, position, kind)
    select p_company, v.en, v.ar, v.pos, v.k from (values ('New', 'جديد', 1, 'open'), ('Screening', 'فرز', 2, 'open'), ('Interview 1', 'مقابلة أولى', 3, 'open'), ('Interview 2', 'مقابلة ثانية', 4, 'open'), ('Offer', 'عرض', 5, 'open'),
      ('Hired', 'تم التعيين', 6, 'hired'), ('Rejected', 'مرفوض', 7, 'rejected')) v(en, ar, pos, k) where not exists (select 1 from recruitment_stage where company_id = p_company);
  insert into leave_type (company_id, code, name_en, name_ar, annual_days, paid, carry_cap, allow_half, requires_doc)
    values (p_company, 'annual', 'Annual leave', 'إجازة سنوية', 30, true, 5, true, false), (p_company, 'sick', 'Sick leave', 'إجازة مرضية', 15, true, 0, false, true),
      (p_company, 'unpaid', 'Unpaid leave', 'إجازة بدون راتب', 0, false, 0, true, false), (p_company, 'maternity', 'Maternity leave', 'إجازة وضع', 0, true, 0, false, true), (p_company, 'hajj', 'Hajj leave', 'إجازة حج', 0, false, 0, false, true)
    on conflict do nothing;
  insert into expense_category (company_id, name_en, name_ar) select p_company, v.en, v.ar from (values ('Travel', 'سفر'), ('Meals', 'وجبات'), ('Supplies', 'مستلزمات'), ('Other', 'أخرى')) v(en, ar) where not exists (select 1 from expense_category where company_id = p_company);
end $$;
create or replace function company_hr_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_hr(new.id); return new; end $$;
create trigger trg_company_hr after insert on company for each row execute function company_hr_bootstrap();
select bootstrap_hr(id) from company;

-- ---------------------------------------------------------------- grants
grant select on directory_v, employee_v, department_v, job_position_v, leave_type_v, public_holiday_v, leave_request_v, leave_balance_v, leave_ledger_v, attendance_v, expense_claim_v, expense_line_v, expense_category_v,
  hr_document_v, recruitment_stage_v, job_opening_v, candidate_v, application_v, employee_expiry_v to authenticated;
revoke all on function bootstrap_hr(uuid), company_hr_bootstrap() from public, anon, authenticated;
revoke all on function employee_save(uuid, jsonb, int), employee_private_save(uuid, jsonb), employee_private_read(uuid, text[]), leave_request_create(jsonb), leave_decide(uuid, text, text, int), leave_accrue(date), leave_adjust(uuid, uuid, numeric, text),
  attendance_check_in(text, text), attendance_check_out(), attendance_autoclose(int), candidate_add(jsonb), application_create(uuid, uuid), application_move(uuid, uuid, int, text), application_hire(uuid, date, uuid),
  expense_save(uuid, text, jsonb, int), expense_submit(uuid), expense_decide(uuid, text, text, int), expense_mark_paid(uuid), expiry_sweep(date), gratuity_stub(date, date, bigint), pay_sheet_save(date, jsonb), pay_sheet_finalize(uuid),
  pay_sheet_read(uuid), wps_export_log(uuid, int, bigint, text), employee_export(uuid), employee_anonymise(uuid), leave_days(date, date, text), leave_balance(uuid, uuid) from public, anon;
grant execute on function employee_save(uuid, jsonb, int), employee_private_save(uuid, jsonb), employee_private_read(uuid, text[]), leave_request_create(jsonb), leave_decide(uuid, text, text, int), leave_accrue(date), leave_adjust(uuid, uuid, numeric, text),
  attendance_check_in(text, text), attendance_check_out(), attendance_autoclose(int), candidate_add(jsonb), application_create(uuid, uuid), application_move(uuid, uuid, int, text), application_hire(uuid, date, uuid),
  expense_save(uuid, text, jsonb, int), expense_submit(uuid), expense_decide(uuid, text, text, int), expense_mark_paid(uuid), expiry_sweep(date), gratuity_stub(date, date, bigint), pay_sheet_save(date, jsonb), pay_sheet_finalize(uuid),
  pay_sheet_read(uuid), wps_export_log(uuid, int, bigint, text), employee_export(uuid), employee_anonymise(uuid), leave_days(date, date, text), leave_balance(uuid, uuid) to authenticated;
