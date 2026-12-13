-- Fixes and completes the module gate (051): view families named with a trailing underscore (booking_, shop_, leave_, msg_ ...) were missed by the first pattern,
-- and the shared setup screens (pipeline stages, assignment rules, teams, page layouts, custom fields, reports, dashboards, quotas, price lists, import jobs)
-- now close with the module they configure. Roles, permission sets, people, audit, privacy and the module switches themselves stay reachable so an administrator can always switch a module back on.
create or replace function view_module(p_view text) returns text language sql immutable as $$
  select case
    when n ~ '^(account|activity|automation|bot_flow|brand_kit|cadence|call_log|chat|contact|customer_membership|customer_package|design|duplicate_dismissed|form_submission|integration|lead|meeting|membership_plan|merge_log|next_action|note|opportunity|product|quote|record_tag|report_subscription|review_request|segment|signal|sms_message|tag|team|territory|wallet_tx|webhook|api_key|backup)(_|$)|^(approval_|booking_|email_|esign_|loyalty_|msg_|outreach_)' then 'crm'
    when n ~ '^(accounting_setting|bank_line|credit_note|fixed_asset|invoice|journal|ledger_account|subscription)(_|$)' then 'books'
    when n ~ '^(application|attendance|candidate|department|employee|expense|public_holiday|recruitment_stage)(_|$)|^(hr_|job_|leave_)' then 'hr'
    when n ~ '^(fulfilment|inventory|order_event|payment_attempt|promotion|shipping_zone|stock_transfer|warehouse)(_|$)|^shop_' then 'shop'
    when n ~ '^(purchase_|supplier)' then 'buy'
    when n ~ '^(bom|production_order)(_|$)' then 'make'
    when n ~ '^(project|time_entry)(_|$)' then 'projects'
    when n ~ '^campaign(_|$)' then 'marketing'
    when n ~ '^(kb_article|ticket)(_|$)' then 'desk'
  end from (select regexp_replace(p_view, '_v$', '') as n) x
$$;
create or replace function fn_module(p_name text) returns text language sql immutable as $$
  select case
    when p_name ~ '^(approval_|automation_rule_|booking_|brand_kit_|call_log_|design_|auto_|collab_|inbox_|loyalty_|meeting_|membership_plan_|outreach_|sandbox_|segment_|signal_|tag_|territory_|stage_|assignment_rule_|team_)|^forecast$' then 'crm'
    when p_name ~ '^(attendance_|employee_|expiry_sweep|hr_|leave_|pay_sheet_|payslip|wps_)' then 'hr'
    when p_name ~ '^(customer_set_book|price_book_|shop_)' then 'shop'
    when p_name ~ '^desk_' then 'desk'
  end
$$;
do $$
declare r record; d text; m text; n int := 0; v int := 0; pol record; t text; q text;
begin
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and fn_module(p.proname) is not null and pg_get_functiondef(p.oid) like '%is_admin()%' and pg_get_functiondef(p.oid) not like '%module_closed%' loop
    m := fn_module(r.proname); d := replace(pg_get_functiondef(r.oid), 'is_admin()', format('(is_admin() and not module_closed(%L))', m)); execute d; n := n + 1;
  end loop;
  -- page layouts belong to the module of their object
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('page_layout_save', 'page_layout_delete') loop
    execute replace(pg_get_functiondef(r.oid), 'is_admin()', '(is_admin() and not module_closed(obj_module(p_object)))'); n := n + 1;
  end loop;
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and view_module(c.relname) is not null and pg_get_viewdef(c.oid) not like '%module_closed%' loop
    m := view_module(r.relname); d := rtrim(btrim(pg_get_viewdef(r.oid, true)), ';');
    execute format('create or replace view public.%I as select q.* from (%s) q where not (select module_closed(%L))', r.relname, d, m); v := v + 1;
  end loop;
  d := rtrim(btrim(pg_get_viewdef('public.page_layout_v'::regclass, true)), ';');
  execute format('create or replace view public.page_layout_v as select q.* from (%s) q where not module_closed(obj_module(q.object))', d); v := v + 1;
  -- row policies of the setup tables
  for t, q in select * from (values ('stage_def', 'crm'), ('assignment_rule', 'crm'), ('report', 'crm'), ('dashboard', 'crm'), ('forecast_quota', 'crm'), ('price_list', 'crm'), ('price_list_entry', 'crm'), ('import_job', 'crm'), ('custom_field_def', 'obj')) as x(a, b) loop
    for pol in select policyname, qual, with_check from pg_policies where schemaname = 'public' and tablename = t loop
      m := case when q = 'obj' then 'not module_closed(obj_module(object))' else format('not (select module_closed(%L))', q) end;
      if pol.qual is not null then execute format('alter policy %I on public.%I using ((%s) and %s)', pol.policyname, t, pol.qual, m); end if;
      if pol.with_check is not null then execute format('alter policy %I on public.%I with check ((%s) and %s)', pol.policyname, t, pol.with_check, m); end if;
    end loop;
  end loop;
  raise notice 'module gate setup: % functions, % views', n, v;
end $$;
grant execute on function obj_module(text) to authenticated;
