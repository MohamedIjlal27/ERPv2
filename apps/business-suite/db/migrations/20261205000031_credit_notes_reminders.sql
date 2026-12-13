-- Credit notes against issued invoices (partial or full), and payment reminders for overdue invoices.
-- A credit note books the reverse of a sale for the amount credited: Dr sales, Dr output VAT, Cr receivable. A credit larger than what is still owed leaves the customer in credit (refund it outside the app).
-- Reminders: an invoice may carry a customer email; overdue ones get a reminder email through the outbox, at most once a week.
alter table journal_entry drop constraint journal_entry_source_check;
alter table journal_entry add constraint journal_entry_source_check check (source in ('manual', 'order', 'refund', 'receipt', 'supplier_payment', 'reversal', 'payroll', 'payroll_payment', 'asset_purchase', 'depreciation', 'asset_disposal', 'invoice', 'invoice_payment', 'credit_note'));
alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed', 'campaign', 'ticket_received', 'ticket_reply', 'invoice_reminder'));

alter table invoice add column customer_email text not null default '' check (customer_email = '' or (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(customer_email) <= 200)),
  add column credited_fils bigint not null default 0 check (credited_fils >= 0), add column last_reminded_on date;
create or replace view invoice_v as select i.* from invoice i where i.company_id = current_company() and has_perm('invoice', 'read');

create table credit_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table credit_note (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, invoice_id uuid not null references invoice(id) on delete restrict, number text not null,
  net_fils bigint not null check (net_fils > 0), vat_fils bigint not null check (vat_fils >= 0), total_fils bigint not null check (total_fils = net_fils + vat_fils), reason text not null check (length(btrim(reason)) between 1 and 300),
  issued_on date not null, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), unique (company_id, number)
);
create index on credit_note (invoice_id);
alter table credit_counter enable row level security; alter table credit_note enable row level security; revoke all on credit_counter, credit_note from anon, authenticated;
create trigger aud_credit_note after insert on credit_note for each row execute function audit_row('credit_note');
create view credit_note_v as select c.* from credit_note c where c.company_id = current_company() and has_perm('invoice', 'read');
grant select on credit_note_v to authenticated;

create or replace function invoice_set_email(p_id uuid, p_email text) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('invoice', 'edit') then raise exception 'FORBIDDEN'; end if;
  begin update invoice set customer_email = lower(btrim(coalesce(p_email, ''))) where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  exception when check_violation then perform err('INVALID_INPUT', 'email'); end;
end $$;

create or replace function credit_note_create(p_invoice uuid, p_net bigint, p_reason text) returns text language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_vat bigint; v_total bigint; v_today date := dubai_date(now()); v_year int; v_n int; v_num text; v_id uuid := gen_random_uuid();
begin
  if v_cid is null or not has_perm('invoice', 'issue') then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_reason, '')) = '' then perform err('REASON_REQUIRED'); end if;
  select * into i from invoice where id = p_invoice and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status not in ('issued', 'paid') then perform err('INVALID_STATE'); end if;
  if p_net is null or p_net <= 0 then perform err('INVALID_AMOUNT'); end if;
  v_vat := half_even(p_net * 500 / 10000.0); v_total := p_net + v_vat;
  if i.credited_fils + v_total > i.total_fils then perform err('INVALID_AMOUNT'); end if;
  v_year := extract(year from v_today)::int; insert into credit_counter (company_id, year, n) values (v_cid, v_year, 1) on conflict (company_id, year) do update set n = credit_counter.n + 1 returning n into v_n;
  v_num := format('CN-%s-%s', v_year, lpad(v_n::text, 6, '0'));
  insert into credit_note (id, company_id, invoice_id, number, net_fils, vat_fils, total_fils, reason, issued_on, created_by) values (v_id, v_cid, i.id, v_num, p_net, v_vat, v_total, left(btrim(p_reason), 300), v_today, current_profile_id());
  perform ledger_post(v_cid, v_today, 'Credit note ' || v_num || ' for ' || i.number, 'credit_note', v_id, 'credit_note:' || v_id, jsonb_build_array(
    jsonb_build_object('key', 'sales', 'debit_fils', p_net), jsonb_build_object('key', 'vat_output', 'debit_fils', v_vat), jsonb_build_object('key', 'receivable', 'credit_fils', v_total)), true);
  update invoice set credited_fils = credited_fils + v_total, status = case when paid_fils + credited_fils + v_total >= total_fils then 'paid' else status end, version = version + 1, updated_at = now() where id = i.id;
  return v_num;
end $$;

-- a receipt can be at most what is still owed after credits; an invoice is settled when paid plus credited covers the total
create or replace function invoice_pay(p_id uuid, p_amount bigint, p_method text, p_ref text default '', p_paid_on date default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_pid uuid; v_on date := coalesce(p_paid_on, dubai_date(now()));
begin
  if v_cid is null or not has_perm('invoice', 'pay') then raise exception 'FORBIDDEN'; end if;
  select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'issued' then perform err('INVALID_STATE'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > i.total_fils - i.paid_fils - i.credited_fils then perform err('INVALID_AMOUNT'); end if; if v_on > dubai_date(now()) or v_on < i.issue_date then perform err('INVALID_INPUT', 'date'); end if;
  begin insert into invoice_payment (invoice_id, company_id, amount_fils, method, ref, paid_on, by_user) values (i.id, v_cid, p_amount, p_method, coalesce(p_ref, ''), v_on, current_profile_id()) returning id into v_pid;
  exception when check_violation then perform err('INVALID_INPUT', 'method'); end;
  perform ledger_post(v_cid, v_on, 'Receipt ' || i.number, 'invoice_payment', v_pid, 'inv_pay:' || v_pid, jsonb_build_array(
    jsonb_build_object('key', case when p_method = 'cash' then 'cash' else 'bank' end, 'debit_fils', p_amount), jsonb_build_object('key', 'receivable', 'credit_fils', p_amount)), true);
  update invoice set paid_fils = paid_fils + p_amount, status = case when paid_fils + p_amount + credited_fils = total_fils then 'paid' else 'issued' end, version = version + 1, updated_at = now() where id = i.id;
  return v_pid;
end $$;
create or replace function invoice_void(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); i invoice; v_entry uuid; v_lines jsonb;
begin
  if v_cid is null or not has_perm('invoice', 'issue') then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_reason, '')) = '' then perform err('REASON_REQUIRED'); end if;
  select * into i from invoice where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if i.status <> 'issued' or i.paid_fils > 0 or i.credited_fils > 0 then perform err('INVALID_STATE'); end if;
  select id into v_entry from journal_entry where company_id = v_cid and source_key = 'invoice:' || i.id;
  select jsonb_agg(jsonb_build_object('account_id', l.account_id, 'debit_fils', l.credit_fils, 'credit_fils', l.debit_fils)) into v_lines from journal_line l where l.entry_id = v_entry;
  perform ledger_post(v_cid, dubai_date(now()), 'Void ' || i.number, 'reversal', i.id, null, v_lines, true, v_entry);
  update invoice set status = 'void', voided_reason = left(p_reason, 300), version = version + 1, updated_at = now() where id = i.id;
end $$;

-- reminders: one email per overdue invoice with a customer email, at most weekly; returns how many were queued
create or replace function invoice_remind(p_asof date default null) returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_asof date := coalesce(p_asof, dubai_date(now())); r record; n int := 0; v_co text;
begin
  if v_cid is null or not has_perm('invoice', 'pay') then raise exception 'FORBIDDEN'; end if;
  select name into v_co from company where id = v_cid;
  for r in select * from invoice where company_id = v_cid and status = 'issued' and due_date < v_asof and customer_email <> '' and (last_reminded_on is null or last_reminded_on <= v_asof - 7) order by due_date limit 200 for update loop
    insert into email_event (company_id, kind, to_email, payload) values (v_cid, 'invoice_reminder', r.customer_email, jsonb_build_object('number', r.number, 'customer', r.customer_name, 'due', r.due_date, 'balance_fils', r.total_fils - r.paid_fils - r.credited_fils, 'company', v_co));
    update invoice set last_reminded_on = v_asof where id = r.id; n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function invoice_set_email(uuid, text), credit_note_create(uuid, bigint, text), invoice_remind(date) from public, anon; grant execute on function invoice_set_email(uuid, text), credit_note_create(uuid, bigint, text), invoice_remind(date) to authenticated;
