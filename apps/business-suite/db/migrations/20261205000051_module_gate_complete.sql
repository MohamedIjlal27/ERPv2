-- Completes the module gate (050). A module off on every channel is now closed everywhere data is reached:
--  1. every view of that module's data (so administrator-only screens too),
--  2. every staff function that let administrators through on their role alone,
--  3. the public pages and token links of that module (shop storefront and customer login, booking page, help portal, forms, review links, e-signature links, API key reads),
--     decided by the company switch (nobody is signed in there). The marketing unsubscribe link keeps working on purpose: an opt-out must never be blocked.
create or replace function company_closed(p_company uuid, p_module text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select not c.web_on and not c.mobile_on and not c.desktop_on from company_module c where c.company_id = p_company and c.module = p_module), false)
$$;
create or replace function fn_module(p_name text) returns text language sql immutable as $$
  select case
    when p_name ~ '^(approval_|automation_rule_|booking_|brand_kit_|call_log_|design_|auto_|collab_|inbox_|loyalty_|meeting_|membership_plan_|outreach_|sandbox_|segment_|signal_|tag_|territory_)|^forecast$' then 'crm'
    when p_name ~ '^(attendance_|employee_|expiry_sweep|hr_|leave_|pay_sheet_|payslip|wps_)' then 'hr'
    when p_name ~ '^(customer_set_book|price_book_|shop_)' then 'shop'
    when p_name ~ '^desk_' then 'desk'
  end
$$;
create or replace function view_module(p_view text) returns text language sql immutable as $$
  select case
    when n ~ '^(account|activity|approval_|automation_|bot_flow|brand_kit|booking_|cadence|call_log|chat_|contact|customer_membership|customer_package|design|duplicate_dismissed|email_|esign_|form_submission|integration|lead|loyalty_|meeting|membership_plan|merge_log|msg_|next_action|note|opportunity|outreach_|product|quote|record_tag|report_subscription|review_request|segment|signal|sms_message|tag|territory|wallet_tx|webhook|api_key|backup)(_|$)' then 'crm'
    when n ~ '^(accounting_setting|bank_line|credit_note|fixed_asset|invoice|journal|ledger_account|subscription)(_|$)' then 'books'
    when n ~ '^(application|attendance|candidate|department|employee|expense|hr_|job_|leave_|public_holiday|recruitment_stage)(_|$)' then 'hr'
    when n ~ '^(fulfilment|inventory|order_event|payment_attempt|promotion|shipping_zone|shop_|stock_transfer|warehouse)(_|$)' then 'shop'
    when n ~ '^(purchase_|supplier)' then 'buy'
    when n ~ '^(bom|production_order)(_|$)' then 'make'
    when n ~ '^(project|time_entry)(_|$)' then 'projects'
    when n ~ '^campaign(_|$)' then 'marketing'
    when n ~ '^(kb_article|ticket)(_|$)' then 'desk'
  end from (select regexp_replace(p_view, '_v$', '') as n) x
$$;

do $$
declare r record; d text; m text; n int := 0; v int := 0;
begin
  -- 2. staff functions: the administrator shortcut no longer works while the module is closed
  for r in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and fn_module(p.proname) is not null and pg_get_functiondef(p.oid) like '%is_admin()%' loop
    m := fn_module(r.proname); d := replace(pg_get_functiondef(r.oid), 'is_admin()', format('(is_admin() and not module_closed(%L))', m)); execute d; n := n + 1;
  end loop;
  -- 1. views
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and view_module(c.relname) is not null loop
    m := view_module(r.relname); d := rtrim(btrim(pg_get_viewdef(r.oid, true)), ';');
    execute format('create or replace view public.%I as select q.* from (%s) q where not (select module_closed(%L))', r.relname, d, m); v := v + 1;
  end loop;
  raise notice 'module gate: % functions, % views', n, v;
end $$;

-- 3. public pages and links
do $$
declare d text; n text; p text;
begin
  for n, p in select * from (values
    ('shop_company', 'and enabled;|and enabled and not company_closed(company_id, ''shop'');'),
    ('booking_page_company', 'and enabled;|and enabled and not company_closed(company_id, ''crm'');'),
    ('portal_company', 'lower\(coalesce\(p_slug, ''''\)\);|lower(coalesce(p_slug, '''')) and not company_closed(company_id, ''desk'');'),
    ('customer_me', 'c.anonymised_at is null|c.anonymised_at is null and not company_closed(c.company_id, ''shop'')'),
    ('booking_by_token', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(b.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('booking_offer_view', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(o.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('booking_offer_accept', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(o.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('esign_view', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(r.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('esign_sign', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(r.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('esign_decline', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(r.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('form_public_view', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(f.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('form_public_submit', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(f.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('review_public_view', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(r.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('review_public_submit', 'if not found then perform err\(''NOT_FOUND''\); end if;|if not found or company_closed(r.company_id, ''crm'') then perform err(''NOT_FOUND''); end if;'),
    ('api_leads', 'if not found then perform err\(''FORBIDDEN''\); end if;|if not found or company_closed(k.company_id, ''crm'') then perform err(''FORBIDDEN''); end if;'),
    ('api_contacts', 'if not found then perform err\(''FORBIDDEN''\); end if;|if not found or company_closed(k.company_id, ''crm'') then perform err(''FORBIDDEN''); end if;')
  ) as t(f, x) loop
    d := (select pg_get_functiondef(o.oid) from pg_proc o where o.pronamespace = 'public'::regnamespace and o.proname = n limit 1);
    if d is null then raise exception 'missing function %', n; end if;
    if d !~ split_part(p, '|', 1) then raise exception 'pattern not found in %', n; end if;
    execute regexp_replace(d, split_part(p, '|', 1), split_part(p, '|', 2));
  end loop;
end $$;
revoke all on function company_closed(uuid, text), fn_module(text), view_module(text) from public, anon, authenticated;
-- the view definitions call it, so signed-in people need to be able to run it (it only reveals their own switch state)
grant execute on function module_closed(text) to authenticated;
