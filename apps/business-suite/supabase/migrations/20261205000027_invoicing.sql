-- Customer invoicing: a tax invoice made by hand or from an accepted CRM quote, issued with a number, paid by receipts, or voided.
-- Permission object "invoice": read, create, edit (drafts), issue (number it, book it, void it), pay (record receipts).
-- Issuing books receivable against sales and output VAT; a receipt books bank or cash against receivable; a void books the reverse. Needs the company TRN.
-- A customer's name and TRN are copied onto the invoice when it is made, as a document must not change if the account later does.

alter table journal_entry drop constraint journal_entry_source_check;
alter table journal_entry add constraint journal_entry_source_check check (source in ('manual', 'order', 'refund', 'receipt', 'supplier_payment', 'reversal', 'payroll', 'payroll_payment', 'asset_purchase', 'depreciation', 'asset_disposal', 'invoice', 'invoice_payment'));

create table invoice_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table invoice (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text, status text not null default 'draft' check (status in ('draft', 'issued', 'paid', 'void')),
  account_id uuid references account(id) on delete set null, quote_id uuid references quote(id) on delete set null, customer_name text not null check (length(btrim(customer_name)) between 1 and 200), customer_trn text not null default '' check (customer_trn = '' or customer_trn ~ '^[0-9]{15}$'),
  customer_address text not null default '' check (length(customer_address) <= 300), issue_date date, due_date date, subtotal_fils bigint not null default 0, vat_fils bigint not null default 0, total_fils bigint not null default 0, paid_fils bigint not null default 0,
  notes text not null default '' check (length(notes) <= 1000), voided_reason text, created_by uuid references user_profile(id) on delete set null, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (total_fils = subtotal_fils + vat_fils), check (paid_fils between 0 and total_fils), check ((status = 'draft') = (number is null))
);
create unique index on invoice (company_id, number) where number is not null;
create unique index on invoice (quote_id) where quote_id is not null and status <> 'void';
create index on invoice (company_id, status, issue_date);
create table invoice_line (id uuid primary key default gen_random_uuid(), invoice_id uuid not null references invoice(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 300), qty int not null check (qty between 1 and 100000), unit_price_fils bigint not null check (unit_price_fils >= 0), discount_bp int not null default 0 check (discount_bp between 0 and 10000), line_net_fils bigint not null);
create index on invoice_line (invoice_id);
create table invoice_payment (id uuid primary key default gen_random_uuid(), invoice_id uuid not null references invoice(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  amount_fils bigint not null check (amount_fils > 0), method text not null check (method in ('bank', 'cash', 'card', 'cheque')), ref text not null default '' check (length(ref) <= 80), paid_on date not null, by_user uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on invoice_payment (invoice_id);
alter table invoice_counter enable row level security; alter table invoice enable row level security; alter table invoice_line enable row level security; alter table invoice_payment enable row level security;
revoke all on invoice_counter, invoice, invoice_line, invoice_payment from anon, authenticated;
create trigger aud_invoice after insert or update on invoice for each row execute function audit_row('invoice');
create trigger aud_invoice_payment after insert on invoice_payment for each row execute function audit_row('invoice_payment');
create view invoice_v as select i.* from invoice i where i.company_id = current_company() and has_perm('invoice', 'read');
create view invoice_line_v as select l.* from invoice_line l where l.company_id = current_company() and has_perm('invoice', 'read');
create view invoice_payment_v as select p.* from invoice_payment p where p.company_id = current_company() and has_perm('invoice', 'read');
grant select on invoice_v, invoice_line_v, invoice_payment_v to authenticated;

create or replace function invoice_write_lines(p_id uuid, p_cid uuid, p_lines jsonb) returns void language plpgsql security definer set search_path = public as $$
declare t jsonb; e jsonb; i int := 0; v_n bigint; v_sub bigint;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then perform err('INVALID_INPUT', 'lines'); end if;
  begin
    t := quote_totals((select jsonb_agg(jsonb_build_object('qty', (x ->> 'qty')::int, 'unit_price', (x ->> 'unit_price_fils')::bigint, 'discount_bp', coalesce((x ->> 'discount_bp')::int, 0))) from jsonb_array_elements(p_lines) x), 0, 0);
  exception when others then perform err('INVALID_INPUT', 'lines'); end;
  delete from invoice_line where invoice_id = p_id;
  for e in select * from jsonb_array_elements(p_lines) loop
    v_n := (t -> 'line_nets' ->> i)::bigint; i := i + 1;
    begin insert into invoice_line (invoice_id, company_id, description, qty, unit_price_fils, discount_bp, line_net_fils) values (p_id, p_cid, coalesce(e ->> 'description', ''), (e ->> 'qty')::int, (e ->> 'unit_price_fils')::bigint, coalesce((e ->> 'discount_bp')::int, 0), v_n);
    exception when check_violation or not_null_violation or invalid_text_representation then perform err('INVALID_INPUT', 'lines'); end;
  end loop;
  update invoice set subtotal_fils = (t ->> 'net')::bigint, vat_fils = (t ->> 'vat')::bigint, total_fils = (t ->> 'grand_total')::bigint where id = p_id;
end $$;

create or replace function invoice_save(p_id uuid, p jsonb, p_version int default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; i invoice; a account;
begin
  if v_cid is null or not has_perm('invoice', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  if p_id is not null then
    select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'draft' then perform err('LOCKED'); end if;
    if p_version is not null and p_version <> i.version then perform err('STALE_VERSION'); end if;
  end if;
  if nullif(p ->> 'account_id', '') is not null and not has_perm('account', 'read') then perform err('INVALID_INPUT', 'account_id'); end if;
  if nullif(p ->> 'account_id', '') is not null then select * into a from account where id = (p ->> 'account_id')::uuid and company_id = v_cid and anonymised_at is null; if not found then perform err('INVALID_INPUT', 'account_id'); end if; end if;
  begin
    if p_id is null then
      insert into invoice (company_id, account_id, customer_name, customer_trn, customer_address, due_date, notes, created_by)
        values (v_cid, a.id, coalesce(nullif(btrim(p ->> 'customer_name'), ''), a.name), coalesce(p ->> 'customer_trn', a.trn, ''), coalesce(p ->> 'customer_address', ''), nullif(p ->> 'due_date', '')::date, coalesce(p ->> 'notes', ''), current_profile_id()) returning id into v_id;
    else
      update invoice set account_id = case when p ? 'account_id' then a.id else account_id end, customer_name = coalesce(nullif(btrim(p ->> 'customer_name'), ''), case when p ? 'account_id' then a.name end, customer_name), customer_trn = coalesce(p ->> 'customer_trn', case when p ? 'account_id' then a.trn end, customer_trn),
        customer_address = coalesce(p ->> 'customer_address', customer_address), due_date = case when p ? 'due_date' then nullif(p ->> 'due_date', '')::date else due_date end, notes = coalesce(p ->> 'notes', notes), version = version + 1, updated_at = now() where id = p_id;
    end if;
  exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format then perform err('INVALID_INPUT', 'values'); end;
  if p ? 'lines' then perform invoice_write_lines(v_id, v_cid, p -> 'lines'); elsif p_id is null then perform err('INVALID_INPUT', 'lines'); end if;
  return v_id;
end $$;

create or replace function invoice_from_quote(p_quote uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); q quote; a account; v_id uuid;
begin
  if v_cid is null or not has_perm('invoice', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into q from quote where id = p_quote and company_id = v_cid; if not found or not can_see('quote', q.owner_id) then perform err('NOT_FOUND'); end if;
  if q.status <> 'accepted' then perform err('INVALID_STATE', 'quote must be accepted'); end if;
  if exists (select 1 from invoice where quote_id = q.id and status <> 'void') then perform err('ALREADY_INVOICED'); end if;
  select * into a from account where id = q.account_id;
  insert into invoice (company_id, account_id, quote_id, customer_name, customer_trn, notes, created_by) values (v_cid, a.id, q.id, a.name, a.trn, 'Quote ' || q.number, current_profile_id()) returning id into v_id;
  -- the quote's header discount is folded into each line's discount and shipping becomes a line, so the invoice total is the accepted total or the call fails
  perform invoice_write_lines(v_id, v_cid, (select jsonb_agg(x) from (
      select jsonb_build_object('description', coalesce(nullif(btrim(l.description), ''), 'Item'), 'qty', l.qty, 'unit_price_fils', l.unit_price, 'discount_bp', 10000 - round((10000 - l.discount_bp)::numeric * (10000 - q.discount_bp) / 10000)::int) x from quote_line l where l.quote_id = q.id
      union all select jsonb_build_object('description', 'Shipping', 'qty', 1, 'unit_price_fils', q.shipping_fils, 'discount_bp', 0) where q.shipping_fils > 0) t));
  if (select total_fils from invoice where id = v_id) <> q.grand_total then perform err('QUOTE_TOTAL_MISMATCH'); end if;
  return v_id;
end $$;

create or replace function invoice_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('invoice', 'edit') then raise exception 'FORBIDDEN'; end if;
  delete from invoice where id = p_id and company_id = current_company() and status = 'draft'; if not found then perform err('INVALID_STATE'); end if;
end $$;

create or replace function invoice_issue(p_id uuid, p_version int default null) returns text language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_n int; v_year int; v_today date := dubai_date(now()); v_due date; v_num text;
begin
  if v_cid is null or not has_perm('invoice', 'issue') then raise exception 'FORBIDDEN'; end if;
  select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'draft' then perform err('INVALID_STATE'); end if;
  if p_version is not null and p_version <> i.version then perform err('STALE_VERSION'); end if;
  if i.total_fils <= 0 or not exists (select 1 from invoice_line where invoice_id = i.id) then perform err('INVALID_INPUT', 'lines'); end if;
  if (select trn from company where id = v_cid) is null then perform err('TRN_REQUIRED'); end if;
  v_year := extract(year from v_today)::int; insert into invoice_counter (company_id, year, n) values (v_cid, v_year, 1) on conflict (company_id, year) do update set n = invoice_counter.n + 1 returning n into v_n;
  v_num := format('INV-%s-%s', v_year, lpad(v_n::text, 6, '0')); v_due := coalesce(i.due_date, v_today + 30); if v_due < v_today then perform err('INVALID_INPUT', 'due_date'); end if;
  perform ledger_post(v_cid, v_today, 'Invoice ' || v_num || ' ' || i.customer_name, 'invoice', i.id, 'invoice:' || i.id, jsonb_build_array(
    jsonb_build_object('key', 'receivable', 'debit_fils', i.total_fils), jsonb_build_object('key', 'sales', 'credit_fils', i.subtotal_fils), jsonb_build_object('key', 'vat_output', 'credit_fils', i.vat_fils)), true);
  update invoice set status = 'issued', number = v_num, issue_date = v_today, due_date = v_due, version = version + 1, updated_at = now() where id = i.id;
  return v_num;
end $$;

create or replace function invoice_pay(p_id uuid, p_amount bigint, p_method text, p_ref text default '', p_paid_on date default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_pid uuid; v_on date := coalesce(p_paid_on, dubai_date(now()));
begin
  if v_cid is null or not has_perm('invoice', 'pay') then raise exception 'FORBIDDEN'; end if;
  select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'issued' then perform err('INVALID_STATE'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > i.total_fils - i.paid_fils then perform err('INVALID_AMOUNT'); end if; if v_on > dubai_date(now()) or v_on < i.issue_date then perform err('INVALID_INPUT', 'date'); end if;
  begin insert into invoice_payment (invoice_id, company_id, amount_fils, method, ref, paid_on, by_user) values (i.id, v_cid, p_amount, p_method, coalesce(p_ref, ''), v_on, current_profile_id()) returning id into v_pid;
  exception when check_violation then perform err('INVALID_INPUT', 'method'); end;
  perform ledger_post(v_cid, v_on, 'Receipt ' || i.number, 'invoice_payment', v_pid, 'inv_pay:' || v_pid, jsonb_build_array(
    jsonb_build_object('key', case when p_method = 'cash' then 'cash' else 'bank' end, 'debit_fils', p_amount), jsonb_build_object('key', 'receivable', 'credit_fils', p_amount)), true);
  update invoice set paid_fils = paid_fils + p_amount, status = case when paid_fils + p_amount = total_fils then 'paid' else 'issued' end, version = version + 1, updated_at = now() where id = i.id;
  return v_pid;
end $$;

create or replace function invoice_void(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_entry uuid; v_lines jsonb;
begin
  if v_cid is null or not has_perm('invoice', 'issue') then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_reason, '')) = '' then perform err('REASON_REQUIRED'); end if;
  select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'issued' or i.paid_fils > 0 then perform err('INVALID_STATE'); end if;
  select id into v_entry from journal_entry where company_id = v_cid and source_key = 'invoice:' || i.id;
  select jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit_fils', l.credit_fils, 'credit_fils', l.debit_fils)) into v_lines from journal_line l where l.entry_id = v_entry;
  perform ledger_post(v_cid, dubai_date(now()), 'Void ' || i.number, 'reversal', i.id, null, v_lines, true, v_entry);
  update invoice set status = 'void', voided_reason = left(p_reason, 300), version = version + 1, updated_at = now() where id = i.id;
end $$;

create or replace function bootstrap_invoicing(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Billing', '{"invoice":{"read":true,"create":true,"edit":true,"issue":true,"pay":true},"account":{"read":true},"quote":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Billing viewer', '{"invoice":{"read":true}}') on conflict do nothing;
  update permission_set set grants = grants || '{"invoice":{"read":true,"create":true,"edit":true,"issue":true,"pay":true}}'::jsonb where company_id = p_company and name = 'Accountant' and not (grants ? 'invoice');
end $$;
create or replace function company_invoicing_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_invoicing(new.id); return new; end $$;
create trigger trg_company_invoicing after insert on company for each row execute function company_invoicing_bootstrap();
select bootstrap_invoicing(id) from company;
revoke all on function invoice_write_lines(uuid, uuid, jsonb), bootstrap_invoicing(uuid), company_invoicing_bootstrap() from public, anon, authenticated;
revoke all on function invoice_save(uuid, jsonb, int), invoice_from_quote(uuid), invoice_delete(uuid), invoice_issue(uuid, int), invoice_pay(uuid, bigint, text, text, date), invoice_void(uuid, text) from public, anon;
grant execute on function invoice_save(uuid, jsonb, int), invoice_from_quote(uuid), invoice_delete(uuid), invoice_issue(uuid, int), invoice_pay(uuid, bigint, text, text, date), invoice_void(uuid, text) to authenticated;
