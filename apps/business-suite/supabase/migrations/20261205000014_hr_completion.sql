-- HR completion: expiry reminders also go by email, check-in can record a location (only when the company switches it on), and a kiosk page checks people in and out by employee number.

alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder'));

-- same sweep as before; each NEW notification also queues one email (names, document type and date only: never a document number)
create or replace function expiry_sweep(p_today date default current_date) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); n int := 0; r record; doc text; exp date; left_ int; thr int; hr_user uuid; c int; v_mail text;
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
        if c > 0 then
          select email into v_mail from user_profile where id = hr_user;
          if v_mail is not null and v_mail ~ '^[^[:space:]@]+@[^[:space:]@]+$' then
            insert into email_event (company_id, kind, to_email, payload) values (cid, 'expiry_reminder', v_mail, jsonb_build_object('name', r.name_en, 'document', doc, 'expires_on', exp, 'days_left', left_));
          end if;
        end if;
      end loop;
    end loop;
  end loop;
  return n;
end $$;

alter table attendance add column lat numeric(9, 6) check (lat between -90 and 90), add column lng numeric(9, 6) check (lng between -180 and 180);
create or replace view attendance_v as select a.* from attendance a where a.company_id = current_company() and hr_can_see(a.employee_id);

drop function attendance_check_in(text, text);
create or replace function attendance_check_in(p_source text default 'web', p_note text default '', p_lat numeric default null, p_lng numeric default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); emp uuid := hr_me(); rid uuid; geo boolean;
begin
  if cid is null or emp is null then raise exception 'FORBIDDEN'; end if;
  if p_source = 'kiosk' then raise exception 'FORBIDDEN'; end if;      -- the kiosk page has its own function
  select coalesce((select geo_logging from hr_setting where company_id = cid), false) into geo;
  begin insert into attendance (company_id, employee_id, source, note, lat, lng) values (cid, emp, p_source, coalesce(p_note, ''), case when geo then p_lat end, case when geo then p_lng end) returning attendance.id into rid;
  exception when unique_violation then perform err('ALREADY_CHECKED_IN'); when check_violation or numeric_value_out_of_range then perform err('INVALID_INPUT', 'source'); end;
  return rid;
end $$;

-- the kiosk: a signed-in HR person (or the shared kiosk account with the employee edit right) checks someone in, or out when they are already in
create or replace function attendance_kiosk(p_number text) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); e employee; open_id uuid;
begin
  if cid is null or not (is_admin() or has_perm('employee', 'edit')) then raise exception 'FORBIDDEN'; end if;
  select * into e from employee where company_id = cid and number = btrim(coalesce(p_number, '')) and number <> '' and status <> 'left' and anonymised_at is null;
  if not found then perform err('NOT_FOUND'); end if;
  select id into open_id from attendance where employee_id = e.id and check_out is null;
  if open_id is null then
    insert into attendance (company_id, employee_id, source) values (cid, e.id, 'kiosk');
    return jsonb_build_object('name_en', e.name_en, 'name_ar', e.name_ar, 'action', 'in');
  end if;
  update attendance set check_out = now() where id = open_id;
  return jsonb_build_object('name_en', e.name_en, 'name_ar', e.name_ar, 'action', 'out');
end $$;
revoke all on function attendance_check_in(text, text, numeric, numeric), attendance_kiosk(text) from public, anon;
grant execute on function attendance_check_in(text, text, numeric, numeric), attendance_kiosk(text) to authenticated;
