-- Subscriptions: a customer billed the same lines every month, quarter or year. A run makes one invoice per due period (a draft, or issued at once if auto_issue).
-- Uses the invoice rights: read, create (save and run), edit (pause/resume/end); auto-issue also needs "issue".
-- shortcut: the next date is the old one plus one month/quarter/year, so a start on the 31st drifts to the 28th/30th after a short month.
alter table invoice add column subscription_id uuid;
create or replace view invoice_v as select i.* from invoice i where i.company_id = current_company() and has_perm('invoice', 'read'); -- picks up the new column
create table subscription (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, account_id uuid references account(id) on delete set null,
  customer_name text not null check (length(btrim(customer_name)) between 1 and 200), customer_trn text not null default '' check (customer_trn = '' or customer_trn ~ '^[0-9]{15}$'),
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 100), period text not null check (period in ('monthly', 'quarterly', 'yearly')),
  next_run date not null, end_date date, auto_issue boolean not null default false, status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  runs int not null default 0, last_invoice_id uuid, notes text not null default '' check (length(notes) <= 500), created_by uuid references user_profile(id) on delete set null, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on subscription (company_id, status, next_run);
alter table invoice add constraint invoice_subscription_fk foreign key (subscription_id) references subscription(id) on delete set null;
alter table subscription enable row level security; revoke all on subscription from anon, authenticated;
create trigger aud_subscription after insert or update on subscription for each row execute function audit_row('subscription');
create view subscription_v as select s.* from subscription s where s.company_id = current_company() and has_perm('invoice', 'read');
grant select on subscription_v to authenticated;

create or replace function subscription_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); s subscription; a account; v_id uuid := p_id; v_t jsonb;
begin
  if v_cid is null or not has_perm('invoice', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then select * into s from subscription where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if p_version is not null and p_version <> s.version then perform err('STALE_VERSION'); end if; end if;
  if nullif(p ->> 'account_id', '') is not null then
    if not has_perm('account', 'read') then perform err('INVALID_INPUT', 'account_id'); end if;
    select * into a from account where id = (p ->> 'account_id')::uuid and company_id = v_cid and anonymised_at is null; if not found then perform err('INVALID_INPUT', 'account_id'); end if;
  end if;
  if p ? 'lines' then -- same checks as an invoice, so a bad line fails now and not at the first run
    begin perform quote_totals((select jsonb_agg(jsonb_build_object('qty', (x ->> 'qty')::int, 'unit_price', (x ->> 'unit_price_fils')::bigint, 'discount_bp', coalesce((x ->> 'discount_bp')::int, 0))) from jsonb_array_elements(p -> 'lines') x), 0, 0);
      if exists (select 1 from jsonb_array_elements(p -> 'lines') x where btrim(coalesce(x ->> 'description', '')) = '' or (x ->> 'qty')::int not between 1 and 100000 or (x ->> 'unit_price_fils')::bigint < 0) then perform err('INVALID_INPUT', 'lines'); end if;
    exception when others then perform err('INVALID_INPUT', 'lines'); end;
  end if;
  begin
    if p_id is null then
      if not (p ? 'lines') or nullif(p ->> 'next_run', '') is null then perform err('INVALID_INPUT', 'values'); end if;
      insert into subscription (company_id, account_id, customer_name, customer_trn, lines, period, next_run, end_date, auto_issue, notes, created_by)
        values (v_cid, a.id, coalesce(nullif(btrim(p ->> 'customer_name'), ''), a.name), coalesce(p ->> 'customer_trn', a.trn, ''), p -> 'lines', p ->> 'period', (p ->> 'next_run')::date, nullif(p ->> 'end_date', '')::date, coalesce((p ->> 'auto_issue')::boolean, false), coalesce(p ->> 'notes', ''), current_profile_id()) returning id into v_id;
    else
      update subscription set account_id = case when p ? 'account_id' then a.id else account_id end, customer_name = coalesce(nullif(btrim(p ->> 'customer_name'), ''), case when p ? 'account_id' then a.name end, customer_name), customer_trn = coalesce(p ->> 'customer_trn', case when p ? 'account_id' then a.trn end, customer_trn),
        lines = coalesce(p -> 'lines', lines), period = coalesce(p ->> 'period', period), next_run = coalesce(nullif(p ->> 'next_run', '')::date, next_run), end_date = case when p ? 'end_date' then nullif(p ->> 'end_date', '')::date else end_date end,
        auto_issue = coalesce((p ->> 'auto_issue')::boolean, auto_issue), notes = coalesce(p ->> 'notes', notes), version = version + 1, updated_at = now() where id = p_id;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

create or replace function subscription_set_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare s subscription;
begin
  if current_company() is null or not has_perm('invoice', 'edit') then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('active', 'paused', 'ended') then perform err('INVALID_INPUT', 'status'); end if;
  select * into s from subscription where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if; if s.status = 'ended' then perform err('INVALID_STATE'); end if;
  update subscription set status = p_status, version = version + 1, updated_at = now() where id = p_id;
end $$;

-- one invoice per due period; a period is billed once because next_run moves in the same transaction as the invoice
create or replace function subscription_run(p_asof date default null) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_asof date := coalesce(p_asof, dubai_date(now())); s subscription; v_inv uuid; v_n int := 0; v_loop int; v_step interval;
begin
  if v_cid is null or not has_perm('invoice', 'create') then raise exception 'FORBIDDEN'; end if;
  for s in select * from subscription where company_id = v_cid and status = 'active' and next_run <= v_asof order by next_run for update loop
    v_step := case s.period when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' else interval '1 year' end; v_loop := 0;
    while s.status = 'active' and s.next_run <= v_asof and v_loop < 12 loop
      if s.end_date is not null and s.next_run > s.end_date then s.status := 'ended'; exit; end if;
      v_inv := invoice_save(null, jsonb_build_object('account_id', s.account_id, 'customer_name', s.customer_name, 'customer_trn', s.customer_trn, 'notes', 'Subscription ' || to_char(s.next_run, 'YYYY-MM-DD') || case when s.notes <> '' then ' · ' || s.notes else '' end, 'lines', s.lines));
      update invoice set subscription_id = s.id where id = v_inv;
      if s.auto_issue then perform invoice_issue(v_inv); end if;
      s.next_run := (s.next_run + v_step)::date; s.runs := s.runs + 1; s.last_invoice_id := v_inv; v_n := v_n + 1; v_loop := v_loop + 1;
      if s.end_date is not null and s.next_run > s.end_date then s.status := 'ended'; end if;
    end loop;
    update subscription set next_run = s.next_run, runs = s.runs, last_invoice_id = s.last_invoice_id, status = s.status, version = version + 1, updated_at = now() where id = s.id;
  end loop;
  return v_n;
end $$;
revoke all on function subscription_save(uuid, jsonb, int), subscription_set_status(uuid, text), subscription_run(date) from public, anon;
grant execute on function subscription_save(uuid, jsonb, int), subscription_set_status(uuid, text), subscription_run(date) to authenticated;
