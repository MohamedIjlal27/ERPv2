-- business-suite, migration 2: CRM (leads, accounts, contacts, opportunities, pipeline, products, quotes, activities, forecast, reports, AI suggestions).
set check_function_bodies = off;
-- Clients READ the *_v views (row visibility + field masking) and WRITE through the functions below; the base tables are closed to API roles.

-- ---------------------------------------------------------------- tables
create table stage_def (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  name_en text not null, name_ar text not null,
  position int not null, probability int not null check (probability between 0 and 100),
  category text not null check (category in ('pipeline', 'best_case', 'commit', 'closed', 'omitted')),
  is_closed boolean not null default false, is_won boolean not null default false,
  unique (company_id, position),
  check (not is_won or is_closed)
);
create index on stage_def (company_id);

create table lead (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  owner_id uuid references user_profile(id) on delete set null,
  first_name text not null default '', last_name text not null default '', company_name text not null default '', title text not null default '',
  email text not null default '', phone text not null default '', mobile text not null default '',
  source text not null default '', status text not null default 'new' check (status in ('new', 'working', 'nurturing', 'qualified', 'unqualified', 'converted')),
  rating text check (rating in ('hot', 'warm', 'cold')), industry text not null default '', employees int check (employees is null or employees >= 0),
  annual_revenue bigint check (annual_revenue is null or annual_revenue >= 0), country text not null default '', city text not null default '', description text not null default '',
  score int check (score is null or score between 0 and 100), do_not_call boolean not null default false, email_opt_out boolean not null default false,
  converted_at timestamptz, converted_account_id uuid, converted_contact_id uuid, converted_opportunity_id uuid,
  custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on lead (company_id, owner_id);
create index on lead (company_id, status);
create index on lead (company_id, lower(email));

create table account (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  owner_id uuid references user_profile(id) on delete set null,
  name text not null check (length(btrim(name)) >= 1), parent_id uuid references account(id) on delete set null,
  type text not null default '', industry text not null default '', employees int check (employees is null or employees >= 0),
  annual_revenue bigint check (annual_revenue is null or annual_revenue >= 0), website text not null default '', phone text not null default '',
  billing_city text not null default '', billing_country text not null default '', trn text not null default '' check (trn = '' or trn ~ '^[0-9]{15}$'),
  anonymised_at timestamptz, custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on account (company_id, owner_id);
create index on account (parent_id);

create table contact (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  owner_id uuid references user_profile(id) on delete set null,
  account_id uuid references account(id) on delete set null,
  first_name text not null default '', last_name text not null default '', title text not null default '',
  email text not null default '', phone text not null default '', mobile text not null default '',
  reports_to_id uuid references contact(id) on delete set null, do_not_call boolean not null default false, email_opt_out boolean not null default false,
  anonymised_at timestamptz, custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on contact (company_id, owner_id);
create index on contact (account_id);
create index on contact (company_id, lower(email));

create table opportunity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  owner_id uuid references user_profile(id) on delete set null,
  account_id uuid not null references account(id) on delete cascade,
  primary_contact_id uuid references contact(id) on delete set null,
  name text not null check (length(btrim(name)) >= 1),
  stage_id uuid not null references stage_def(id) on delete restrict,
  amount bigint not null default 0 check (amount >= 0), expected_revenue bigint not null default 0,
  close_date date not null, probability int not null default 0 check (probability between 0 and 100),
  forecast_category text not null default 'pipeline' check (forecast_category in ('pipeline', 'best_case', 'commit', 'closed', 'omitted')),
  type text not null default '', lead_source text not null default '', next_step text not null default '',
  is_closed boolean not null default false, is_won boolean not null default false, lost_reason text not null default '',
  last_stage_change_at timestamptz not null default now(), price_list_id uuid, synced_quote_id uuid,
  custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on opportunity (company_id, owner_id);
create index on opportunity (company_id, stage_id);
create index on opportunity (company_id, close_date);
create index on opportunity (account_id);

create table opportunity_stage_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade,
  opportunity_id uuid not null references opportunity(id) on delete cascade,
  from_stage_id uuid references stage_def(id) on delete set null, to_stage_id uuid not null references stage_def(id) on delete cascade,
  amount bigint not null, close_date date not null, at timestamptz not null default now(), by_user uuid
);
create index on opportunity_stage_history (opportunity_id, at);
create index on opportunity_stage_history (company_id);

create table product (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade, owner_id uuid references user_profile(id) on delete set null,
  sku text not null check (length(btrim(sku)) >= 1), name_en text not null, name_ar text not null default '', family text not null default '',
  unit_price bigint not null default 0 check (unit_price >= 0), cost bigint not null default 0 check (cost >= 0), active boolean not null default true,
  custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, sku)
);
create table price_list (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null, is_default boolean not null default false, active boolean not null default true,
  unique (company_id, name)
);
create table price_list_entry (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  price_list_id uuid not null references price_list(id) on delete cascade, product_id uuid not null references product(id) on delete cascade,
  unit_price bigint not null check (unit_price >= 0), unique (price_list_id, product_id)
);
create index on price_list_entry (product_id);
create table opportunity_line (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  opportunity_id uuid not null references opportunity(id) on delete cascade, product_id uuid references product(id) on delete set null,
  description text not null default '', qty int not null check (qty between 1 and 100000), unit_price bigint not null check (unit_price >= 0), discount_bp int not null default 0 check (discount_bp between 0 and 10000)
);
create index on opportunity_line (opportunity_id);
create index on opportunity_line (company_id);

create table quote_counter (company_id uuid not null references company(id) on delete cascade, year int not null, last int not null default 0, primary key (company_id, year));
create table quote (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade, owner_id uuid references user_profile(id) on delete set null,
  opportunity_id uuid not null references opportunity(id) on delete cascade, account_id uuid not null references account(id) on delete cascade, contact_id uuid references contact(id) on delete set null,
  number text not null, status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'rejected', 'expired')),
  expires_on date not null, discount_bp int not null default 0 check (discount_bp between 0 and 10000), shipping_fils bigint not null default 0 check (shipping_fils >= 0),
  subtotal bigint not null default 0, discount_total bigint not null default 0, net bigint not null default 0, vat bigint not null default 0, grand_total bigint not null default 0,
  notes text not null default '', language text not null default 'both' check (language in ('en', 'ar', 'both')),
  custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (company_id, number),
  check (grand_total = net + vat)
);
create index on quote (company_id, owner_id);
create index on quote (opportunity_id);
create table quote_line (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  quote_id uuid not null references quote(id) on delete cascade, product_id uuid references product(id) on delete set null,
  description text not null default '', qty int not null check (qty between 1 and 100000), unit_price bigint not null check (unit_price >= 0),
  discount_bp int not null default 0 check (discount_bp between 0 and 10000), line_net bigint not null
);
create index on quote_line (quote_id);

create table activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company(id) on delete cascade, owner_id uuid references user_profile(id) on delete set null,
  kind text not null check (kind in ('task', 'call', 'meeting', 'email')), subject text not null check (length(btrim(subject)) >= 1),
  due_date date, done_at timestamptz, related_type text not null check (related_type in ('lead', 'account', 'contact', 'opportunity', 'quote')), related_id uuid not null,
  description text not null default '', idempotency_key text, custom jsonb not null default '{}', version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on activity (company_id, owner_id);
create index on activity (related_type, related_id);
create unique index on activity (company_id, idempotency_key) where idempotency_key is not null;
create table note (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  related_type text not null check (related_type in ('lead', 'account', 'contact', 'opportunity', 'quote')), related_id uuid not null,
  body text not null check (length(btrim(body)) >= 1 and length(body) <= 20000), author_id uuid, idempotency_key text, created_at timestamptz not null default now()
);
create index on note (related_type, related_id);
create unique index on note (company_id, idempotency_key) where idempotency_key is not null;
create table email_log (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  related_type text check (related_type in ('lead', 'account', 'contact', 'opportunity', 'quote')), related_id uuid,
  direction text not null check (direction in ('in', 'out')), from_addr text not null default '', to_addr text not null default '', subject text not null default '', body text not null default '',
  message_id text not null, at timestamptz not null default now(), matched boolean not null default false, unique (company_id, message_id)
);
create index on email_log (related_type, related_id);

create table forecast_quota (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  user_id uuid not null references user_profile(id) on delete cascade, period text not null check (period ~ '^\d{4}-(Q[1-4]|\d{2})$'), amount bigint not null check (amount >= 0),
  unique (user_id, period)
);
create table assignment_rule (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  position int not null, field text not null check (field in ('source', 'industry', 'country', 'city', '*')), equals text not null default '',
  owner_ids uuid[] not null check (array_length(owner_ids, 1) >= 1), active boolean not null default true, counter int not null default 0
);
create index on assignment_rule (company_id, position);
create table lead_score (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, lead_id uuid not null references lead(id) on delete cascade,
  score int not null check (score between 0 and 100), reasons jsonb not null default '[]', confidence numeric not null default 0, provider text not null, at timestamptz not null default now());
create index on lead_score (lead_id, at desc);
create table next_action (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, related_type text not null check (related_type in ('lead', 'opportunity')), related_id uuid not null,
  kind text not null, title jsonb not null, why jsonb not null, status text not null default 'new' check (status in ('new', 'accepted', 'dismissed')), created_at timestamptz not null default now());
create index on next_action (related_type, related_id);
create table ai_call_log (id bigint generated always as identity primary key, company_id uuid not null references company(id) on delete cascade, at timestamptz not null default now(), kind text not null, related_type text, related_id uuid, provider text not null, ok boolean not null);
create index on ai_call_log (company_id, at desc);
create table report (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, owner_id uuid references user_profile(id) on delete set null,
  name text not null, folder text not null default '', definition jsonb not null, shared boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on report (company_id);
create table dashboard (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, owner_id uuid references user_profile(id) on delete set null,
  name text not null, shared boolean not null default false, created_at timestamptz not null default now());
create table dashboard_widget (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, dashboard_id uuid not null references dashboard(id) on delete cascade,
  report_id uuid not null references report(id) on delete cascade, position int not null default 0, title text not null default '');
create index on dashboard_widget (dashboard_id);

-- updated_at, audit
do $$ declare t text; begin
  foreach t in array array['lead', 'account', 'contact', 'opportunity', 'product', 'quote', 'activity', 'report']
  loop
    execute format('create trigger trg_%1$s_updated before update on %1$I for each row execute function set_updated_at()', t);
  end loop;
  foreach t in array array['lead', 'account', 'contact', 'opportunity', 'product', 'quote', 'activity', 'stage_def', 'price_list', 'assignment_rule', 'forecast_quota']
  loop
    execute format('create trigger aud_%1$s after insert or update or delete on %1$I for each row execute function audit_row(%1$L)', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- closed to API roles; config tables get plain company policies
do $$ declare t text; begin
  foreach t in array array['stage_def', 'lead', 'account', 'contact', 'opportunity', 'opportunity_stage_history', 'product', 'price_list', 'price_list_entry', 'opportunity_line', 'quote_counter', 'quote', 'quote_line',
    'activity', 'note', 'email_log', 'forecast_quota', 'assignment_rule', 'lead_score', 'next_action', 'ai_call_log', 'report', 'dashboard', 'dashboard_widget']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;
-- small configuration tables the apps read directly (no field security needed); admins write them
grant select on stage_def, price_list, price_list_entry, assignment_rule, forecast_quota, report, dashboard, dashboard_widget to authenticated;
grant insert, update, delete on stage_def, price_list, price_list_entry, assignment_rule, forecast_quota to authenticated;
grant insert, update, delete on report, dashboard, dashboard_widget to authenticated;
create policy stage_read on stage_def for select using (company_id = current_company());
create policy stage_write on stage_def for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy pl_read on price_list for select using (company_id = current_company());
create policy pl_write on price_list for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy ple_read on price_list_entry for select using (company_id = current_company());
create policy ple_write on price_list_entry for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy ar_read on assignment_rule for select using (company_id = current_company() and is_admin());
create policy ar_write on assignment_rule for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy fq_read on forecast_quota for select using (company_id = current_company() and (is_admin() or user_id = current_profile_id()));
create policy fq_write on forecast_quota for all using (company_id = current_company() and is_admin()) with check (company_id = current_company() and is_admin());
create policy rep_read on report for select using (company_id = current_company() and (owner_id = current_profile_id() or shared or is_admin()));
create policy rep_write on report for all using (company_id = current_company() and (owner_id = current_profile_id() or is_admin())) with check (company_id = current_company() and (owner_id = current_profile_id() or is_admin()));
create policy dash_read on dashboard for select using (company_id = current_company() and (owner_id = current_profile_id() or shared or is_admin()));
create policy dash_write on dashboard for all using (company_id = current_company() and (owner_id = current_profile_id() or is_admin())) with check (company_id = current_company() and (owner_id = current_profile_id() or is_admin()));
create policy dw_read on dashboard_widget for select using (company_id = current_company() and exists (select 1 from dashboard d where d.id = dashboard_id and (d.owner_id = current_profile_id() or d.shared or is_admin())));
create policy dw_write on dashboard_widget for all using (company_id = current_company() and exists (select 1 from dashboard d where d.id = dashboard_id and (d.owner_id = current_profile_id() or is_admin())))
  with check (company_id = current_company() and exists (select 1 from dashboard d where d.id = dashboard_id and (d.owner_id = current_profile_id() or is_admin())));

-- ---------------------------------------------------------------- masking views (row visibility + field-level security)
create view lead_v as
select l.id, l.company_id, l.owner_id, l.first_name, l.last_name, l.company_name, l.title, l.email, l.phone, l.mobile, l.source, l.status,
  case when fls_can_read('lead', 'rating') then l.rating end as rating, l.industry, l.employees,
  case when fls_can_read('lead', 'annual_revenue') then l.annual_revenue end as annual_revenue, l.country, l.city, l.description,
  case when fls_can_read('lead', 'score') then l.score end as score, l.do_not_call, l.email_opt_out,
  l.converted_at, l.converted_account_id, l.converted_contact_id, l.converted_opportunity_id, mask_custom('lead', l.custom) as custom, l.version, l.created_at, l.updated_at
from lead l where l.company_id = current_company() and can_see('lead', l.owner_id);
create view account_v as
select a.id, a.company_id, a.owner_id, a.name, a.parent_id, a.type, a.industry, a.employees,
  case when fls_can_read('account', 'annual_revenue') then a.annual_revenue end as annual_revenue, a.website, a.phone, a.billing_city, a.billing_country,
  case when fls_can_read('account', 'trn') then a.trn end as trn, a.anonymised_at, mask_custom('account', a.custom) as custom, a.version, a.created_at, a.updated_at
from account a where a.company_id = current_company() and can_see('account', a.owner_id);
create view contact_v as
select c.id, c.company_id, c.owner_id, c.account_id, c.first_name, c.last_name, c.title, c.email, c.phone, c.mobile, c.reports_to_id, c.do_not_call, c.email_opt_out, c.anonymised_at,
  mask_custom('contact', c.custom) as custom, c.version, c.created_at, c.updated_at
from contact c where c.company_id = current_company() and can_see('contact', c.owner_id);
create view opportunity_v as
select o.id, o.company_id, o.owner_id, o.account_id, o.primary_contact_id, o.name, o.stage_id,
  case when fls_can_read('opportunity', 'amount') then o.amount end as amount,
  case when fls_can_read('opportunity', 'expected_revenue') then o.expected_revenue end as expected_revenue,
  o.close_date, o.probability, o.forecast_category, o.type, o.lead_source, o.next_step, o.is_closed, o.is_won, o.lost_reason, o.last_stage_change_at, o.price_list_id, o.synced_quote_id,
  mask_custom('opportunity', o.custom) as custom, o.version, o.created_at, o.updated_at
from opportunity o where o.company_id = current_company() and can_see('opportunity', o.owner_id);
create view product_v as
select p.id, p.company_id, p.owner_id, p.sku, p.name_en, p.name_ar, p.family, p.unit_price, case when fls_can_read('product', 'cost') then p.cost end as cost, p.active,
  mask_custom('product', p.custom) as custom, p.version, p.created_at, p.updated_at
from product p where p.company_id = current_company() and has_perm('product', 'read');
-- when the grand total is hidden, every total on the quote is hidden with it (the parts would give it away)
create view quote_v as
select q.id, q.company_id, q.owner_id, q.opportunity_id, q.account_id, q.contact_id, q.number, q.status, q.expires_on,
  case when fls_can_read('quote', 'discount_bp') then q.discount_bp end as discount_bp, q.shipping_fils,
  case when fls_can_read('quote', 'grand_total') then q.subtotal end as subtotal, case when fls_can_read('quote', 'grand_total') then q.discount_total end as discount_total,
  case when fls_can_read('quote', 'grand_total') then q.net end as net, case when fls_can_read('quote', 'grand_total') then q.vat end as vat, case when fls_can_read('quote', 'grand_total') then q.grand_total end as grand_total,
  q.notes, q.language, mask_custom('quote', q.custom) as custom, q.version, q.created_at, q.updated_at
from quote q where q.company_id = current_company() and can_see('quote', q.owner_id);
create view quote_line_v as
select l.id, l.company_id, l.quote_id, l.product_id, l.description, l.qty,
  case when fls_can_read('quote', 'grand_total') then l.unit_price end as unit_price, l.discount_bp, case when fls_can_read('quote', 'grand_total') then l.line_net end as line_net
from quote_line l join quote q on q.id = l.quote_id where l.company_id = current_company() and can_see('quote', q.owner_id);
create view opportunity_line_v as
select l.id, l.company_id, l.opportunity_id, l.product_id, l.description, l.qty, case when fls_can_read('opportunity', 'amount') then l.unit_price end as unit_price, l.discount_bp
from opportunity_line l join opportunity o on o.id = l.opportunity_id where l.company_id = current_company() and can_see('opportunity', o.owner_id);
create view opportunity_stage_history_v as
select h.id, h.company_id, h.opportunity_id, h.from_stage_id, h.to_stage_id, case when fls_can_read('opportunity', 'amount') then h.amount end as amount, h.close_date, h.at, h.by_user
from opportunity_stage_history h join opportunity o on o.id = h.opportunity_id where h.company_id = current_company() and can_see('opportunity', o.owner_id);
create view activity_v as
select a.id, a.company_id, a.owner_id, a.kind, a.subject, a.due_date, a.done_at, a.related_type, a.related_id, a.description, a.idempotency_key, mask_custom('activity', a.custom) as custom, a.version, a.created_at, a.updated_at
from activity a where a.company_id = current_company() and can_see('activity', a.owner_id);
create view note_v as
select n.id, n.company_id, n.related_type, n.related_id, n.body, n.author_id, n.created_at from note n
where n.company_id = current_company() and has_perm(n.related_type, 'read') and (
  (n.related_type = 'lead' and exists (select 1 from lead_v v where v.id = n.related_id)) or (n.related_type = 'account' and exists (select 1 from account_v v where v.id = n.related_id))
  or (n.related_type = 'contact' and exists (select 1 from contact_v v where v.id = n.related_id)) or (n.related_type = 'opportunity' and exists (select 1 from opportunity_v v where v.id = n.related_id))
  or (n.related_type = 'quote' and exists (select 1 from quote_v v where v.id = n.related_id)));
create view email_log_v as
select e.id, e.company_id, e.related_type, e.related_id, e.direction, e.from_addr, e.to_addr, e.subject, e.body, e.message_id, e.at, e.matched from email_log e
where e.company_id = current_company() and (is_admin() or (e.related_type is not null and has_perm(e.related_type, 'read') and (
  (e.related_type = 'lead' and exists (select 1 from lead_v v where v.id = e.related_id)) or (e.related_type = 'contact' and exists (select 1 from contact_v v where v.id = e.related_id))
  or (e.related_type = 'account' and exists (select 1 from account_v v where v.id = e.related_id)) or (e.related_type = 'opportunity' and exists (select 1 from opportunity_v v where v.id = e.related_id)))));
create view lead_score_v as select s.* from lead_score s where s.company_id = current_company() and exists (select 1 from lead_v v where v.id = s.lead_id) and fls_can_read('lead', 'score');
create view next_action_v as select n.* from next_action n where n.company_id = current_company() and (
  (n.related_type = 'lead' and exists (select 1 from lead_v v where v.id = n.related_id)) or (n.related_type = 'opportunity' and exists (select 1 from opportunity_v v where v.id = n.related_id)));
grant select on lead_v, account_v, contact_v, opportunity_v, product_v, quote_v, quote_line_v, opportunity_line_v, opportunity_stage_history_v, activity_v, note_v, email_log_v, lead_score_v, next_action_v to authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function can_assign_to(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_profile o where o.id = p_user and o.company_id = current_company() and o.active) and (
    is_admin() or p_user = current_profile_id() or exists (
      select 1 from user_profile me join role_closure rc on rc.ancestor_id = me.role_id join user_profile o on o.role_id = rc.descendant_id
      where me.id = current_profile_id() and rc.descendant_id <> me.role_id and o.id = p_user))
$$;
create or replace function err(p_code text, p_detail text default null) returns void language plpgsql as $$ begin raise exception '%', p_code using detail = coalesce(p_detail, ''); end $$;

-- first matching active rule picks the owner, round robin inside its list (same as assignOwner() in core/leads.ts)
create or replace function assign_owner(p_company uuid, p_source text, p_industry text, p_country text, p_city text, p_fallback uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r assignment_rule; v text; hit boolean; owner uuid;
begin
  for r in select * from assignment_rule where company_id = p_company and active order by position for update loop
    v := case r.field when 'source' then p_source when 'industry' then p_industry when 'country' then p_country when 'city' then p_city else null end;
    hit := r.field = '*' or lower(coalesce(v, '')) = lower(r.equals);
    if hit then
      owner := r.owner_ids[(r.counter % array_length(r.owner_ids, 1)) + 1];
      update assignment_rule set counter = counter + 1 where id = r.id;
      return owner;
    end if;
  end loop;
  return p_fallback;
end $$;

create or replace function table_of(p_object text) returns text language sql immutable as $$
  select case p_object when 'lead' then 'lead' when 'account' then 'account' when 'contact' then 'contact' when 'opportunity' then 'opportunity' when 'product' then 'product' when 'activity' then 'activity' end
$$;
create or replace function protected_columns(p_object text) returns text[] language sql immutable as $$
  select array['id', 'company_id', 'created_at', 'updated_at', 'version'] || case p_object
    when 'lead' then array['converted_at', 'converted_account_id', 'converted_contact_id', 'converted_opportunity_id', 'score']
    when 'account' then array['anonymised_at'] when 'contact' then array['anonymised_at']
    when 'opportunity' then array['stage_id', 'probability', 'forecast_category', 'is_closed', 'is_won', 'lost_reason', 'last_stage_change_at', 'expected_revenue', 'synced_quote_id']
    else array[]::text[] end
$$;

-- shared checks for create and update: unknown or protected keys, field-level security, custom fields
create or replace function check_values(p_object text, p_values jsonb, p_custom_merged jsonb) returns void language plpgsql stable security definer set search_path = public as $$
declare k text; cols text[]; bad text[] := '{}'; tbl text := table_of(p_object); ck text;
begin
  select array_agg(column_name::text) into cols from information_schema.columns where table_schema = 'public' and table_name = tbl;
  for k in select jsonb_object_keys(p_values) loop
    if k = 'owner_id' then continue; end if;
    if k = any(protected_columns(p_object)) then bad := array_append(bad, 'protected:' || k);
    elsif not (k = any(cols)) then bad := array_append(bad, 'unknown:' || k);
    elsif is_securable(p_object, k) and not fls_can_edit(p_object, k) then raise exception 'FORBIDDEN_FIELD' using detail = k; end if;
  end loop;
  if array_length(bad, 1) is not null then raise exception 'INVALID_INPUT' using detail = array_to_string(bad, ','); end if;
  if p_values ? 'custom' then
    for ck in select jsonb_object_keys(p_values -> 'custom') loop
      if is_securable(p_object, 'custom.' || ck) and not fls_can_edit(p_object, 'custom.' || ck) then raise exception 'FORBIDDEN_FIELD' using detail = 'custom.' || ck; end if;
    end loop;
    perform validate_custom(p_object, p_custom_merged);
  end if;
end $$;

-- ---------------------------------------------------------------- generic create / update / delete
create or replace function record_create(p_object text, p_values jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare tbl text := table_of(p_object); cid uuid := current_company(); me uuid := current_profile_id(); owner uuid; vals jsonb := coalesce(p_values, '{}'); cols text; rid uuid; st stage_def; l record;
begin
  if tbl is null then raise exception 'INVALID_INPUT' using detail = 'object'; end if;
  if cid is null or not has_perm(p_object, 'create') then raise exception 'FORBIDDEN'; end if;
  perform check_values(p_object, vals, coalesce(vals -> 'custom', '{}'));
  owner := coalesce((vals ->> 'owner_id')::uuid, me);
  if owner is null then raise exception 'FORBIDDEN'; end if;
  if owner <> me and not can_assign_to(owner) then raise exception 'FORBIDDEN_OWNER'; end if;
  if p_object = 'lead' and not (vals ? 'owner_id') then
    owner := assign_owner(cid, vals ->> 'source', vals ->> 'industry', vals ->> 'country', vals ->> 'city', me);
  end if;
  if p_object = 'opportunity' then
    if not exists (select 1 from account where id = (vals ->> 'account_id')::uuid and company_id = cid) then raise exception 'INVALID_INPUT' using detail = 'account_id'; end if;
    if not (vals ? 'close_date') then raise exception 'INVALID_INPUT' using detail = 'close_date'; end if;
    if (vals ? 'stage_id') then select * into st from stage_def where id = (vals ->> 'stage_id')::uuid and company_id = cid; else select * into st from stage_def where company_id = cid and not is_closed order by position limit 1; end if;
    if st.id is null then raise exception 'UNKNOWN_STAGE'; end if;
    vals := (vals - 'stage_id') || jsonb_build_object('stage_id', st.id, 'probability', st.probability, 'forecast_category', st.category, 'is_closed', st.is_closed, 'is_won', st.is_won,
      'expected_revenue', half_even(coalesce((vals ->> 'amount')::numeric, 0) * st.probability / 100.0));
  end if;
  vals := (vals - 'owner_id') || jsonb_build_object('company_id', cid, 'owner_id', owner);
  select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(vals) k where k = any(select column_name::text from information_schema.columns where table_schema = 'public' and table_name = tbl);
  begin
    execute format('insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1) returning id', tbl, cols, cols, tbl) using vals into rid;
  exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then
    raise exception 'INVALID_INPUT' using detail = 'value';
  end;
  if p_object = 'opportunity' then
    insert into opportunity_stage_history (company_id, opportunity_id, from_stage_id, to_stage_id, amount, close_date, by_user)
    select cid, id, null, stage_id, amount, close_date, me from opportunity where id = rid;
  end if;
  return rid;
end $$;

create or replace function record_update(p_object text, p_id uuid, p_patch jsonb, p_version int) returns int language plpgsql security definer set search_path = public as $$
declare tbl text := table_of(p_object); cid uuid := current_company(); r record; patch jsonb := coalesce(p_patch, '{}'); sets text; merged jsonb; newv int; owner_now uuid;
begin
  if tbl is null then raise exception 'INVALID_INPUT' using detail = 'object'; end if;
  if cid is null then raise exception 'FORBIDDEN'; end if;
  execute format('select owner_id, version, custom from %I where id = $1 and company_id = $2 for update', tbl) using p_id, cid into r;
  if r.version is null then raise exception 'NOT_FOUND'; end if;
  if not has_perm(p_object, 'edit') or not (has_perm(p_object, 'modify_all') or can_see(p_object, r.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if r.version <> p_version then raise exception 'STALE_VERSION'; end if;
  merged := coalesce(r.custom, '{}') || coalesce(patch -> 'custom', '{}');
  perform check_values(p_object, patch, merged);
  if patch ? 'owner_id' then
    if (patch ->> 'owner_id')::uuid is distinct from r.owner_id and not can_assign_to((patch ->> 'owner_id')::uuid) then raise exception 'FORBIDDEN_OWNER'; end if;
  end if;
  if patch ? 'custom' then patch := jsonb_set(patch, '{custom}', merged); end if;
  select string_agg(format('%I', k), ', ') into sets from jsonb_object_keys(patch) k where k = any(select column_name::text from information_schema.columns where table_schema = 'public' and table_name = tbl);
  if sets is null then return p_version; end if;
  begin
    execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)), version = version + 1 where id = $2 returning version', tbl, sets, sets, tbl) using patch, p_id into newv;
  exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then
    raise exception 'INVALID_INPUT' using detail = 'value';
  end;
  if p_object = 'opportunity' and patch ? 'amount' then
    update opportunity set expected_revenue = half_even(amount * probability / 100.0) where id = p_id;
  end if;
  return newv;
end $$;

create or replace function record_delete(p_object text, p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare tbl text := table_of(p_object); owner uuid; n int;
begin
  if tbl is null or current_company() is null then raise exception 'FORBIDDEN'; end if;
  execute format('select owner_id from %I where id = $1 and company_id = $2', tbl) using p_id, current_company() into owner;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'NOT_FOUND'; end if;
  if not has_perm(p_object, 'delete') or not (has_perm(p_object, 'modify_all') or can_see(p_object, owner)) then raise exception 'FORBIDDEN'; end if;
  execute format('delete from %I where id = $1', tbl) using p_id;
end $$;

-- ---------------------------------------------------------------- lead conversion (once, atomically)
create or replace function lead_convert(p_lead uuid, p_opts jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); l lead; acc uuid; con uuid; opp uuid; owner uuid; st stage_def; opp_name text := btrim(coalesce(p_opts ->> 'opportunity_name', ''));
  make_opp boolean := coalesce((p_opts ->> 'create_opportunity')::boolean, true);
begin
  select * into l from lead where id = p_lead and company_id = cid for update;
  if l.id is null then raise exception 'NOT_FOUND'; end if;
  if not has_perm('lead', 'edit') or not (has_perm('lead', 'modify_all') or can_see('lead', l.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if l.converted_at is not null or l.status = 'converted' then raise exception 'ALREADY_CONVERTED'; end if;
  if btrim(l.last_name) = '' then raise exception 'MISSING_LAST_NAME'; end if;
  owner := coalesce((p_opts ->> 'owner_id')::uuid, l.owner_id, me);
  if owner <> me and not can_assign_to(owner) then raise exception 'FORBIDDEN_OWNER'; end if;
  acc := (p_opts ->> 'account_id')::uuid; con := (p_opts ->> 'contact_id')::uuid;
  if acc is not null and not exists (select 1 from account where id = acc and company_id = cid) then raise exception 'ACCOUNT_NOT_FOUND'; end if;
  if con is not null and not exists (select 1 from contact where id = con and company_id = cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
  if acc is null and btrim(l.company_name) = '' then raise exception 'MISSING_COMPANY'; end if;
  if make_opp and opp_name = '' then raise exception 'OPPORTUNITY_NAME_REQUIRED'; end if;
  if acc is null then
    if not has_perm('account', 'create') then raise exception 'FORBIDDEN'; end if;
    insert into account (company_id, owner_id, name, industry, employees, annual_revenue, phone, billing_city, billing_country)
    values (cid, owner, btrim(l.company_name), l.industry, l.employees, l.annual_revenue, l.phone, l.city, l.country) returning id into acc;
  end if;
  if con is null then
    if not has_perm('contact', 'create') then raise exception 'FORBIDDEN'; end if;
    insert into contact (company_id, owner_id, account_id, first_name, last_name, title, email, phone, mobile, do_not_call, email_opt_out)
    values (cid, owner, acc, l.first_name, l.last_name, l.title, l.email, l.phone, l.mobile, l.do_not_call, l.email_opt_out) returning id into con;
  end if;
  if make_opp then
    if not has_perm('opportunity', 'create') then raise exception 'FORBIDDEN'; end if;
    select * into st from stage_def where company_id = cid and not is_closed order by position limit 1;
    insert into opportunity (company_id, owner_id, account_id, primary_contact_id, name, stage_id, amount, expected_revenue, close_date, probability, forecast_category, lead_source)
    values (cid, owner, acc, con, opp_name, st.id, 0, 0, (now() at time zone 'Asia/Dubai')::date + 30, st.probability, st.category, l.source) returning id into opp;
    insert into opportunity_stage_history (company_id, opportunity_id, to_stage_id, amount, close_date, by_user) values (cid, opp, st.id, 0, (now() at time zone 'Asia/Dubai')::date + 30, me);
  end if;
  -- history follows the person: activities, notes and emails move to the contact
  update activity set related_type = 'contact', related_id = con where related_type = 'lead' and related_id = l.id and company_id = cid;
  update note set related_type = 'contact', related_id = con where related_type = 'lead' and related_id = l.id and company_id = cid;
  update email_log set related_type = 'contact', related_id = con where related_type = 'lead' and related_id = l.id and company_id = cid;
  update lead set status = 'converted', converted_at = now(), converted_account_id = acc, converted_contact_id = con, converted_opportunity_id = opp, version = version + 1 where id = l.id;
  insert into audit_log (company_id, actor_id, action, object, record_id, after) values (cid, me, 'convert', 'lead', l.id, jsonb_build_object('account_id', acc, 'contact_id', con, 'opportunity_id', opp));
  return jsonb_build_object('account_id', acc, 'contact_id', con, 'opportunity_id', opp);
end $$;

-- ---------------------------------------------------------------- pipeline: one function moves a deal
create or replace function move_stage(p_opp uuid, p_stage uuid, p_version int, p_lost_reason text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); o opportunity; st stage_def; lost boolean; today date := (now() at time zone 'Asia/Dubai')::date; newclose date; nv int;
begin
  select * into o from opportunity where id = p_opp and company_id = cid for update;
  if o.id is null then raise exception 'NOT_FOUND'; end if;
  if not has_perm('opportunity', 'edit') or not (has_perm('opportunity', 'modify_all') or can_see('opportunity', o.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if o.version <> p_version then raise exception 'STALE_VERSION'; end if;
  select * into st from stage_def where id = p_stage and company_id = cid;
  if st.id is null then raise exception 'UNKNOWN_STAGE'; end if;
  if st.id = o.stage_id then raise exception 'SAME_STAGE'; end if;
  lost := st.is_closed and not st.is_won;
  if lost and btrim(coalesce(p_lost_reason, '')) = '' then raise exception 'LOST_REASON_REQUIRED'; end if;
  newclose := case when st.is_closed then today else o.close_date end;
  update opportunity set stage_id = st.id, probability = st.probability, forecast_category = st.category, is_closed = st.is_closed, is_won = st.is_won,
    lost_reason = case when lost then btrim(p_lost_reason) else '' end, last_stage_change_at = now(), close_date = newclose,
    expected_revenue = half_even(amount * st.probability / 100.0), version = version + 1 where id = o.id returning version into nv;
  insert into opportunity_stage_history (company_id, opportunity_id, from_stage_id, to_stage_id, amount, close_date, by_user) values (cid, o.id, o.stage_id, st.id, o.amount, newclose, me);
  insert into audit_log (company_id, actor_id, action, object, record_id, before, after) values (cid, me, 'move_stage', 'opportunity', o.id, jsonb_build_object('stage_id', o.stage_id), jsonb_build_object('stage_id', st.id));
  return jsonb_build_object('version', nv, 'probability', st.probability, 'forecast_category', st.category, 'is_closed', st.is_closed, 'is_won', st.is_won, 'close_date', newclose);
end $$;

-- ---------------------------------------------------------------- quotes (totals are computed here, never trusted from the client)
-- same steps and rounding as quoteTotals() in core/quote.ts
create or replace function quote_totals(p_lines jsonb, p_discount_bp int, p_shipping bigint, p_vat_bp int default 500) returns jsonb language plpgsql immutable as $$
declare l jsonb; sub bigint := 0; disc bigint; net bigint; vat bigint; nets bigint[] := '{}'; n bigint;
begin
  for l in select * from jsonb_array_elements(p_lines) loop
    n := half_even(((l ->> 'qty')::numeric * (l ->> 'unit_price')::numeric * (10000 - (l ->> 'discount_bp')::numeric)) / 10000);
    nets := array_append(nets, n); sub := sub + n;
  end loop;
  disc := half_even(sub * p_discount_bp / 10000.0);
  net := sub - disc + p_shipping;
  vat := half_even(net * p_vat_bp / 10000.0);
  return jsonb_build_object('line_nets', to_jsonb(nets), 'subtotal', sub, 'discount_total', disc, 'net', net, 'vat', vat, 'grand_total', net + vat);
end $$;

create or replace function quote_save(p_id uuid, p_header jsonb, p_lines jsonb, p_version int) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); q quote; o opportunity; qid uuid; l jsonb; t jsonb; i int := 0; yr int := extract(year from now() at time zone 'Asia/Dubai')::int; seq int;
  disc int := coalesce((p_header ->> 'discount_bp')::int, 0); ship bigint := coalesce((p_header ->> 'shipping_fils')::bigint, 0); exp date;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'NO_LINES'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l ->> 'qty') !~ '^\d+$' or (l ->> 'qty')::int not between 1 and 100000 then raise exception 'BAD_QTY'; end if;
    if (l ->> 'unit_price') !~ '^\d+$' then raise exception 'BAD_PRICE'; end if;
    if (l ->> 'discount_bp') !~ '^\d+$' or (l ->> 'discount_bp')::int > 10000 then raise exception 'BAD_DISCOUNT'; end if;
  end loop;
  if disc not between 0 and 10000 then raise exception 'BAD_DISCOUNT'; end if;
  if p_id is null then
    if not has_perm('quote', 'create') then raise exception 'FORBIDDEN'; end if;
    select * into o from opportunity where id = (p_header ->> 'opportunity_id')::uuid and company_id = cid;
    if o.id is null or not can_see('opportunity', o.owner_id) then raise exception 'NOT_FOUND'; end if;
    exp := coalesce((p_header ->> 'expires_on')::date, (now() at time zone 'Asia/Dubai')::date + 30);
    insert into quote_counter (company_id, year, last) values (cid, yr, 1) on conflict (company_id, year) do update set last = quote_counter.last + 1 returning last into seq;
    insert into quote (company_id, owner_id, opportunity_id, account_id, contact_id, number, expires_on, discount_bp, shipping_fils, notes, language)
    values (cid, me, o.id, o.account_id, coalesce((p_header ->> 'contact_id')::uuid, o.primary_contact_id), 'Q-' || yr || '-' || lpad(seq::text, 6, '0'), exp, disc, ship,
      coalesce(p_header ->> 'notes', ''), coalesce(p_header ->> 'language', 'both')) returning id into qid;
  else
    select * into q from quote where id = p_id and company_id = cid for update;
    if q.id is null then raise exception 'NOT_FOUND'; end if;
    if not has_perm('quote', 'edit') or not (has_perm('quote', 'modify_all') or can_see('quote', q.owner_id)) then raise exception 'FORBIDDEN'; end if;
    if q.version <> p_version then raise exception 'STALE_VERSION'; end if;
    if q.status <> 'draft' then raise exception 'QUOTE_LOCKED'; end if;
    qid := q.id;
    update quote set discount_bp = disc, shipping_fils = ship, notes = coalesce(p_header ->> 'notes', notes), language = coalesce(p_header ->> 'language', language),
      expires_on = coalesce((p_header ->> 'expires_on')::date, expires_on), contact_id = coalesce((p_header ->> 'contact_id')::uuid, contact_id) where id = qid;
  end if;
  delete from quote_line where quote_id = qid;
  t := quote_totals(p_lines, disc, ship);
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into quote_line (company_id, quote_id, product_id, description, qty, unit_price, discount_bp, line_net)
    values (cid, qid, (l ->> 'product_id')::uuid, coalesce(l ->> 'description', ''), (l ->> 'qty')::int, (l ->> 'unit_price')::bigint, (l ->> 'discount_bp')::int, (t -> 'line_nets' ->> i)::bigint);
    i := i + 1;
  end loop;
  update quote set subtotal = (t ->> 'subtotal')::bigint, discount_total = (t ->> 'discount_total')::bigint, net = (t ->> 'net')::bigint, vat = (t ->> 'vat')::bigint,
    grand_total = (t ->> 'grand_total')::bigint, version = version + 1 where id = qid;
  return qid;
end $$;

create or replace function quote_set_status(p_id uuid, p_to text, p_version int) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); q quote; nv int; ok boolean;
begin
  select * into q from quote where id = p_id and company_id = cid for update;
  if q.id is null then raise exception 'NOT_FOUND'; end if;
  if not has_perm('quote', 'edit') or not (has_perm('quote', 'modify_all') or can_see('quote', q.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if q.version <> p_version then raise exception 'STALE_VERSION'; end if;
  ok := (q.status = 'draft' and p_to in ('sent', 'rejected')) or (q.status = 'sent' and p_to in ('accepted', 'rejected', 'expired', 'draft')) or (q.status in ('rejected', 'expired') and p_to = 'draft');
  if not ok then raise exception 'BAD_TRANSITION'; end if;
  if p_to = 'sent' and not exists (select 1 from quote_line where quote_id = q.id) then raise exception 'NO_LINES'; end if;
  update quote set status = p_to, version = version + 1 where id = q.id returning version into nv;
  if p_to = 'accepted' then
    update opportunity set amount = q.net, synced_quote_id = q.id, expected_revenue = half_even(q.net * probability / 100.0), version = version + 1 where id = q.opportunity_id;
  end if;
  return nv;
end $$;

-- ---------------------------------------------------------------- activities and notes (safe to replay: idempotency key)
create or replace function activity_log(p_values jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); id uuid; key text := p_values ->> 'idempotency_key'; rt text := p_values ->> 'related_type'; rid uuid := (p_values ->> 'related_id')::uuid; vis boolean;
begin
  if cid is null or not has_perm('activity', 'create') then raise exception 'FORBIDDEN'; end if;
  if key is not null then select a.id into id from activity a where a.company_id = cid and a.idempotency_key = key; if id is not null then return id; end if; end if;
  execute format('select exists (select 1 from %I_v where id = $1)', rt) using rid into vis;
  if not vis then raise exception 'NOT_FOUND'; end if;
  insert into activity (company_id, owner_id, kind, subject, due_date, done_at, related_type, related_id, description, idempotency_key)
  values (cid, me, p_values ->> 'kind', p_values ->> 'subject', (p_values ->> 'due_date')::date, (p_values ->> 'done_at')::timestamptz, rt, rid, coalesce(p_values ->> 'description', ''), key) returning activity.id into id;
  return id;
end $$;
create or replace function note_add(p_related_type text, p_related_id uuid, p_body text, p_key text default null) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); id uuid; vis boolean;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if p_key is not null then select n.id into id from note n where n.company_id = cid and n.idempotency_key = p_key; if id is not null then return id; end if; end if;
  execute format('select exists (select 1 from %I_v where id = $1)', p_related_type) using p_related_id into vis;
  if not vis then raise exception 'NOT_FOUND'; end if;
  insert into note (company_id, related_type, related_id, body, author_id, idempotency_key) values (cid, p_related_type, p_related_id, p_body, current_profile_id(), p_key) returning note.id into id;
  return id;
end $$;

-- ---------------------------------------------------------------- forecast (roll-up through the hierarchy)
create or replace function forecast(p_period text) returns table (user_id uuid, own_closed bigint, own_commit bigint, own_best_case bigint, own_pipeline bigint, team_closed bigint, team_commit bigint, team_best_case bigint, team_pipeline bigint, quota bigint, team_quota bigint, attainment_bp int)
language plpgsql stable security definer set search_path = public as $$
declare cid uuid := current_company(); d_from date; d_to date; q int; me user_profile;
begin
  if cid is null or not has_perm('opportunity', 'read') then raise exception 'FORBIDDEN'; end if;
  if not fls_can_read('opportunity', 'amount') then raise exception 'FORBIDDEN_FIELD' using detail = 'amount'; end if;
  if p_period ~ '^\d{4}-Q[1-4]$' then q := substr(p_period, 7)::int; d_from := make_date(substr(p_period, 1, 4)::int, (q - 1) * 3 + 1, 1); d_to := (d_from + interval '3 months' - interval '1 day')::date;
  elsif p_period ~ '^\d{4}-(0[1-9]|1[0-2])$' then d_from := (p_period || '-01')::date; d_to := (d_from + interval '1 month' - interval '1 day')::date;
  else raise exception 'INVALID_PERIOD'; end if;
  select * into me from user_profile where id = current_profile_id();
  return query
  with vis as (
    select p.id, p.role_id from user_profile p where p.company_id = cid and p.active and (is_admin() or has_perm('opportunity', 'view_all') or p.id = me.id
      or exists (select 1 from role_closure rc where rc.ancestor_id = me.role_id and rc.descendant_id = p.role_id and rc.descendant_id <> me.role_id))),
  own as (
    select o.owner_id as uid, coalesce(sum(o.amount) filter (where o.forecast_category = 'closed'), 0)::bigint closed, coalesce(sum(o.amount) filter (where o.forecast_category = 'commit'), 0)::bigint commit_,
           coalesce(sum(o.amount) filter (where o.forecast_category = 'best_case'), 0)::bigint best, coalesce(sum(o.amount) filter (where o.forecast_category = 'pipeline'), 0)::bigint pipe
    from opportunity o where o.company_id = cid and o.close_date between d_from and d_to and o.forecast_category <> 'omitted' group by o.owner_id),
  per as (select v.id, v.role_id, coalesce(w.closed, 0) closed, coalesce(w.commit_, 0) commit_, coalesce(w.best, 0) best, coalesce(w.pipe, 0) pipe,
                 coalesce((select fq.amount from forecast_quota fq where fq.user_id = v.id and fq.period = p_period), 0) quota from vis v left join own w on w.uid = v.id)
  select a.id, a.closed, a.commit_, a.best, a.pipe,
    t.closed, t.commit_, t.best, t.pipe, a.quota, t.quota,
    case when t.quota > 0 then round(t.closed * 10000.0 / t.quota)::int end
  from per a cross join lateral (
    select coalesce(sum(m.closed), 0)::bigint closed, coalesce(sum(m.commit_), 0)::bigint commit_, coalesce(sum(m.best), 0)::bigint best, coalesce(sum(m.pipe), 0)::bigint pipe, coalesce(sum(m.quota), 0)::bigint quota
    from per m where m.id = a.id or (m.role_id is not null and a.role_id is not null and m.role_id <> a.role_id and exists (select 1 from role_closure rc where rc.ancestor_id = a.role_id and rc.descendant_id = m.role_id))) t;
end $$;

-- ---------------------------------------------------------------- reports: whitelist-built SQL on the masking views, so the caller's rules always apply
create or replace function run_report(p_def jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare obj text := p_def ->> 'object'; view_name text; allowed text[]; cols text[]; f jsonb; fld text; sql text; wh text[] := '{}'; res jsonb; grp text := p_def ->> 'group_by'; agg jsonb := p_def -> 'aggregate'; lim int := least(coalesce((p_def ->> 'limit')::int, 5000), 5000);
  op text; val jsonb; col text; sel text; ob text; agg_expr text;
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  allowed := case obj
    when 'lead' then array['first_name', 'last_name', 'company_name', 'email', 'source', 'status', 'rating', 'industry', 'city', 'employees', 'annual_revenue', 'score', 'owner_id', 'created_at']
    when 'account' then array['name', 'type', 'industry', 'employees', 'annual_revenue', 'billing_city', 'owner_id', 'created_at']
    when 'contact' then array['first_name', 'last_name', 'email', 'title', 'account_id', 'owner_id', 'created_at']
    when 'opportunity' then array['name', 'account_id', 'stage_id', 'amount', 'expected_revenue', 'probability', 'close_date', 'forecast_category', 'type', 'lead_source', 'is_closed', 'is_won', 'owner_id', 'created_at']
    when 'quote' then array['number', 'status', 'account_id', 'net', 'vat', 'grand_total', 'expires_on', 'owner_id', 'created_at']
    when 'activity' then array['kind', 'subject', 'due_date', 'done_at', 'owner_id', 'related_type'] end;
  if allowed is null then raise exception 'UNKNOWN_OBJECT'; end if;
  view_name := obj || '_v';
  cols := array(select jsonb_array_elements_text(coalesce(p_def -> 'columns', '[]')));
  -- every field that appears anywhere must be on the whitelist AND readable by the caller
  for fld in select unnest(cols) union select x ->> 'field' from jsonb_array_elements(coalesce(p_def -> 'filters', '[]')) x
      union select split_part(grp, ':', 1) where grp is not null union select agg ->> 'field' where agg ->> 'field' is not null union select p_def ->> 'sort_by' where p_def ->> 'sort_by' is not null loop
    if not (split_part(fld, ':', 1) = any(allowed)) then raise exception 'UNKNOWN_FIELD' using detail = fld; end if;
    if not fls_can_read(obj, split_part(fld, ':', 1)) then raise exception 'FIELD_NOT_ALLOWED' using detail = fld; end if;
  end loop;
  for f in select * from jsonb_array_elements(coalesce(p_def -> 'filters', '[]')) loop
    col := format('%I', f ->> 'field'); op := f ->> 'op'; val := f -> 'value';
    wh := array_append(wh, case op
      when 'eq' then format('%s::text = %L', col, val #>> '{}') when 'neq' then format('%s::text <> %L', col, val #>> '{}')
      when 'gt' then format('%s > %L', col, val #>> '{}') when 'gte' then format('%s >= %L', col, val #>> '{}') when 'lt' then format('%s < %L', col, val #>> '{}') when 'lte' then format('%s <= %L', col, val #>> '{}')
      when 'contains' then format('%s ilike %L', col, '%' || replace(replace(val #>> '{}', '%', '\%'), '_', '\_') || '%')
      when 'in' then format('%s::text in (%s)', col, (select string_agg(quote_literal(v), ', ') from jsonb_array_elements_text(val) v))
      when 'empty' then format('(%s is null or %s::text = %L)', col, col, '') when 'notempty' then format('(%s is not null and %s::text <> %L)', col, col, '')
      else null end);
    if wh[array_upper(wh, 1)] is null then raise exception 'BAD_OP' using detail = f ->> 'field'; end if;
  end loop;
  if agg is not null and agg ->> 'fn' <> 'count' then
    if not (agg ->> 'fn' in ('sum', 'avg', 'min', 'max')) then raise exception 'BAD_AGGREGATE'; end if;
    if not ((agg ->> 'field') = any(array['employees', 'annual_revenue', 'score', 'amount', 'expected_revenue', 'probability', 'net', 'vat', 'grand_total'])) then raise exception 'BAD_AGGREGATE' using detail = agg ->> 'field'; end if;
  end if;
  if grp is not null then
    sel := case split_part(grp, ':', 2) when 'month' then format('to_char(%I, %L)', split_part(grp, ':', 1), 'YYYY-MM')
      when 'quarter' then format('to_char(%I, %L) || %L || to_char(%I, %L)', split_part(grp, ':', 1), 'YYYY', '-Q', split_part(grp, ':', 1), 'Q')
      else format('coalesce(%I::text, %L)', split_part(grp, ':', 1), '') end;
    agg_expr := case when agg is null or agg ->> 'fn' = 'count' then 'count(*)'
      when agg ->> 'fn' = 'sum' then format('coalesce(sum(%I), 0)::bigint', agg ->> 'field')
      when agg ->> 'fn' = 'avg' then format('coalesce(round(avg(%I)), 0)::bigint', agg ->> 'field')
      when agg ->> 'fn' = 'min' then format('coalesce(min(%I), 0)::bigint', agg ->> 'field')
      else format('coalesce(max(%I), 0)::bigint', agg ->> 'field') end;
    sql := format('select coalesce(jsonb_agg(jsonb_build_object(%L, g.k, %L, g.n, %L, g.v) order by g.k), %L::jsonb) from (select %s as k, count(*) as n, %s as v from %I %s group by 1) g',
      'key', 'count', 'value', '[]', sel, agg_expr, view_name, case when array_length(wh, 1) is null then '' else 'where ' || array_to_string(wh, ' and ') end);
    execute sql into res;
    return jsonb_build_object('groups', res);
  end if;
  ob := case when p_def ->> 'sort_by' is null then '' else format('order by %I %s nulls last', p_def ->> 'sort_by', case when p_def ->> 'sort_dir' = 'desc' then 'desc' else 'asc' end) end;
  sql := format('select coalesce(jsonb_agg(to_jsonb(r)), %L::jsonb) from (select %s from %I %s %s limit %s) r', '[]', (select string_agg(format('%I', c), ', ') from unnest(cols) c), view_name,
    case when array_length(wh, 1) is null then '' else 'where ' || array_to_string(wh, ' and ') end, ob, lim);
  execute sql into res;
  return jsonb_build_object('rows', res);
end $$;

-- ---------------------------------------------------------------- consent and PDPL
create or replace function consent_set(p_subject_type text, p_subject_id uuid, p_purpose text, p_granted boolean, p_proof text) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); id uuid; vis boolean;
begin
  execute format('select exists (select 1 from %I_v where id = $1)', p_subject_type) using p_subject_id into vis;
  if cid is null or not vis then raise exception 'NOT_FOUND'; end if;
  if p_granted and btrim(coalesce(p_proof, '')) = '' then raise exception 'PROOF_REQUIRED'; end if;
  update consent set withdrawn_at = now() where company_id = cid and subject_type = p_subject_type and subject_id = p_subject_id and purpose = p_purpose and withdrawn_at is null;
  insert into consent (company_id, subject_type, subject_id, purpose, granted, proof, withdrawn_at) values (cid, p_subject_type, p_subject_id, p_purpose, p_granted, coalesce(p_proof, ''), case when p_granted then null else now() end) returning consent.id into id;
  return id;
end $$;
create or replace function has_marketing_consent(p_subject_type text, p_subject_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from consent c where c.company_id = current_company() and c.subject_type = p_subject_type and c.subject_id = p_subject_id and c.purpose = 'marketing' and c.granted and c.withdrawn_at is null)
$$;

-- PDPL erasure: anonymise the person everywhere, keep deal and quote numbers, and scrub their identity out of old audit entries (the one sanctioned edit of the log)
create or replace function request_deletion(p_subject_type text, p_subject_id uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); req uuid; pii text[] := array['first_name', 'last_name', 'title', 'email', 'phone', 'mobile', 'description', 'reports_to_id'];
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_subject_type not in ('lead', 'contact') then raise exception 'INVALID_INPUT' using detail = 'subject_type'; end if;
  if not exists (select 1 from (select id from lead where company_id = cid and id = p_subject_id and p_subject_type = 'lead' union all select id from contact where company_id = cid and id = p_subject_id and p_subject_type = 'contact') s) then raise exception 'NOT_FOUND'; end if;
  insert into deletion_request (company_id, subject_type, subject_id, requested_by) values (cid, p_subject_type, p_subject_id, current_profile_id()) returning id into req;
  if p_subject_type = 'contact' then
    update contact set first_name = '', last_name = 'Deleted person', title = '', email = '', phone = '', mobile = '', reports_to_id = null, custom = '{}', anonymised_at = now(), version = version + 1 where id = p_subject_id;
  else
    update lead set first_name = '', last_name = 'Deleted person', title = '', email = '', phone = '', mobile = '', description = '', custom = '{}', version = version + 1 where id = p_subject_id;
  end if;
  update note set body = '[removed on request]' where company_id = cid and related_type = p_subject_type and related_id = p_subject_id;
  update email_log set from_addr = '', to_addr = '', subject = '[removed]', body = '' where company_id = cid and related_type = p_subject_type and related_id = p_subject_id;
  update activity set description = '' where company_id = cid and related_type = p_subject_type and related_id = p_subject_id;
  update consent set withdrawn_at = coalesce(withdrawn_at, now()) where company_id = cid and subject_type = p_subject_type and subject_id = p_subject_id;
  update audit_log set before = before - pii, after = after - pii where company_id = cid and object = p_subject_type and record_id = p_subject_id;
  update deletion_request set status = 'done', done_at = now() where id = req;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'privacy', p_subject_type, p_subject_id, 'erasure completed');
  return req;
end $$;

create or replace function export_subject(p_subject_type text, p_subject_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); subj jsonb;
begin
  if cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  subj := case p_subject_type when 'lead' then (select to_jsonb(l) - 'company_id' from lead l where l.id = p_subject_id and l.company_id = cid) when 'contact' then (select to_jsonb(c) - 'company_id' from contact c where c.id = p_subject_id and c.company_id = cid) end;
  if subj is null then raise exception 'NOT_FOUND'; end if;
  insert into audit_log (company_id, actor_id, action, object, record_id, note) values (cid, current_profile_id(), 'export', p_subject_type, p_subject_id, 'subject access export');
  return jsonb_build_object('subject', subj,
    'activities', coalesce((select jsonb_agg(to_jsonb(a) - 'company_id') from activity a where a.company_id = cid and a.related_type = p_subject_type and a.related_id = p_subject_id), '[]'),
    'notes', coalesce((select jsonb_agg(to_jsonb(n) - 'company_id') from note n where n.company_id = cid and n.related_type = p_subject_type and n.related_id = p_subject_id), '[]'),
    'emails', coalesce((select jsonb_agg(to_jsonb(e) - 'company_id') from email_log e where e.company_id = cid and e.related_type = p_subject_type and e.related_id = p_subject_id), '[]'),
    'consents', coalesce((select jsonb_agg(to_jsonb(c) - 'company_id') from consent c where c.company_id = cid and c.subject_type = p_subject_type and c.subject_id = p_subject_id), '[]'));
end $$;

-- ---------------------------------------------------------------- custom field guard: no unsafe type change once records hold values
create or replace function cfd_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare used boolean; tbl text;
begin
  if tg_op = 'UPDATE' and (new.type <> old.type or new.key <> old.key or new.object <> old.object) then
    tbl := table_of(old.object);
    execute format('select exists (select 1 from %I where company_id = $1 and custom ? $2)', tbl) using old.company_id, old.key into used;
    if used and not (new.key = old.key and new.object = old.object and ((old.type = 'number' and new.type = 'text') or (old.type = 'picklist' and new.type = 'text') or (old.type = 'date' and new.type = 'text'))) then
      raise exception 'FIELD_IN_USE' using detail = old.key;
    end if;
  end if;
  if tg_op = 'DELETE' then
    tbl := table_of(old.object);
    execute format('select exists (select 1 from %I where company_id = $1 and custom ? $2)', tbl) using old.company_id, old.key into used;
    if used then raise exception 'FIELD_IN_USE' using detail = old.key; end if;
  end if;
  if tg_op <> 'DELETE' and new.type = 'picklist' and (new.options is null or jsonb_typeof(new.options) <> 'array' or jsonb_array_length(new.options) = 0) then raise exception 'INVALID_INPUT' using detail = 'options'; end if;
  return coalesce(new, old);
end $$;
create trigger trg_cfd_guard before update or delete or insert on custom_field_def for each row execute function cfd_guard();

-- ---------------------------------------------------------------- demo / test bootstrap (service role only)
create or replace function bootstrap_company(p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid; ceo uuid; mgr uuid; rep uuid; s_rep uuid; s_mgr uuid; s_ro uuid; stage_row record;
  rep_grants jsonb := '{"lead":{"read":true,"create":true,"edit":true},"account":{"read":true,"create":true,"edit":true},"contact":{"read":true,"create":true,"edit":true},"opportunity":{"read":true,"create":true,"edit":true},"quote":{"read":true,"create":true,"edit":true},"product":{"read":true},"activity":{"read":true,"create":true,"edit":true,"delete":true}}';
  mgr_grants jsonb := '{"lead":{"read":true,"create":true,"edit":true,"delete":true},"account":{"read":true,"create":true,"edit":true,"delete":true},"contact":{"read":true,"create":true,"edit":true,"delete":true},"opportunity":{"read":true,"create":true,"edit":true,"delete":true},"quote":{"read":true,"create":true,"edit":true,"delete":true},"product":{"read":true,"create":true,"edit":true},"activity":{"read":true,"create":true,"edit":true,"delete":true}}';
begin
  insert into company (name) values (p_name) returning id into cid;
  insert into app_role (company_id, name) values (cid, 'CEO') returning id into ceo;
  insert into app_role (company_id, name, parent_id) values (cid, 'Sales manager', ceo) returning id into mgr;
  insert into app_role (company_id, name, parent_id) values (cid, 'Sales rep', mgr) returning id into rep;
  insert into permission_set (company_id, name, grants) values (cid, 'Sales rep', rep_grants) returning id into s_rep;
  insert into permission_set (company_id, name, grants) values (cid, 'Sales manager', mgr_grants) returning id into s_mgr;
  insert into permission_set (company_id, name, grants) values (cid, 'Read only', '{"lead":{"read":true,"view_all":true},"account":{"read":true,"view_all":true},"contact":{"read":true,"view_all":true},"opportunity":{"read":true,"view_all":true},"quote":{"read":true,"view_all":true},"product":{"read":true},"activity":{"read":true,"view_all":true}}') returning id into s_ro;
  -- reps and managers may see and edit money fields (not the account TRN for reps); "Read only" sees none of them (it demonstrates field-level security)
  insert into field_permission (set_id, company_id, object, field, can_read, can_edit)
  select s, cid, f.object, f.field, true, true from (values (s_rep), (s_mgr)) x(s) cross join securable_field f where f.object in ('lead', 'account', 'opportunity', 'quote') and not (s = s_rep and f.field = 'trn');
  insert into field_permission (set_id, company_id, object, field, can_read, can_edit) values (s_mgr, cid, 'product', 'cost', true, true);
  for stage_row in select * from (values (1, 'Prospecting', 'استكشاف', 10, 'pipeline', false, false), (2, 'Qualification', 'تأهيل', 25, 'pipeline', false, false), (3, 'Proposal', 'عرض', 50, 'best_case', false, false),
    (4, 'Negotiation', 'تفاوض', 75, 'commit', false, false), (5, 'Closed won', 'مغلقة بنجاح', 100, 'closed', true, true), (6, 'Closed lost', 'مغلقة بخسارة', 0, 'omitted', true, false)) v(pos, en, ar, prob, cat, closed, won) loop
    insert into stage_def (company_id, name_en, name_ar, position, probability, category, is_closed, is_won) values (cid, stage_row.en, stage_row.ar, stage_row.pos, stage_row.prob, stage_row.cat, stage_row.closed, stage_row.won);
  end loop;
  insert into price_list (company_id, name, is_default) values (cid, 'Standard (AED)', true);
  return cid;
end $$;
create or replace function bootstrap_user(p_company uuid, p_auth uuid, p_name text, p_email text, p_role text, p_admin boolean, p_sets text[]) returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  insert into user_profile (company_id, auth_user_id, name, email, role_id, is_admin) values (p_company, p_auth, p_name, p_email, (select id from app_role where company_id = p_company and name = p_role), p_admin) returning id into uid;
  insert into permission_set_assignment (user_id, set_id, company_id) select uid, id, p_company from permission_set where company_id = p_company and name = any(p_sets);
  return uid;
end $$;

-- ---------------------------------------------------------------- who may call what (signed-in users; each function checks the caller's rights itself)
revoke all on function bootstrap_company(text), bootstrap_user(uuid, uuid, text, text, text, boolean, text[]), assign_owner(uuid, text, text, text, text, uuid), rebuild_role_closure(uuid) from public, anon, authenticated;
revoke all on function record_create(text, jsonb), record_update(text, uuid, jsonb, int), record_delete(text, uuid), lead_convert(uuid, jsonb), move_stage(uuid, uuid, int, text), quote_save(uuid, jsonb, jsonb, int),
  quote_set_status(uuid, text, int), activity_log(jsonb), note_add(text, uuid, text, text), forecast(text), run_report(jsonb), consent_set(text, uuid, text, boolean, text), has_marketing_consent(text, uuid),
  request_deletion(text, uuid), export_subject(text, uuid), log_read(text, uuid, text[]) from public, anon;
grant execute on function record_create(text, jsonb), record_update(text, uuid, jsonb, int), record_delete(text, uuid), lead_convert(uuid, jsonb), move_stage(uuid, uuid, int, text), quote_save(uuid, jsonb, jsonb, int),
  quote_set_status(uuid, text, int), activity_log(jsonb), note_add(text, uuid, text, text), forecast(text), run_report(jsonb), consent_set(text, uuid, text, boolean, text), has_marketing_consent(text, uuid),
  request_deletion(text, uuid), export_subject(text, uuid), log_read(text, uuid, text[]) to authenticated;
