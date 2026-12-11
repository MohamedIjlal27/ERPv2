-- Bank reconciliation: statement lines (typed or imported from a CSV by the app) are matched to ledger lines on the bank account.
-- Rights come from accounting: read to see, post to import, match and book. A positive statement amount is money in (a debit on the bank account).
-- A ledger line can be matched to one statement line only. Importing the same line twice (same date, amount and text) is skipped.

create table bank_line (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, line_date date not null, description text not null default '' check (length(description) <= 200),
  reference text not null default '' check (length(reference) <= 80), amount_fils bigint not null check (amount_fils <> 0), status text not null default 'unmatched' check (status in ('unmatched', 'matched', 'ignored')),
  journal_line_id uuid references journal_line(id) on delete set null, dedupe_key text not null, imported_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(),
  check ((status = 'matched') = (journal_line_id is not null)), unique (company_id, dedupe_key)
);
create unique index on bank_line (journal_line_id) where journal_line_id is not null;
create index on bank_line (company_id, status, line_date);
alter table bank_line enable row level security; revoke all on bank_line from anon, authenticated;
create trigger aud_bank_line after insert or update on bank_line for each row execute function audit_row('bank_line');
create view bank_line_v as select b.* from bank_line b where b.company_id = current_company() and has_perm('accounting', 'read');
grant select on bank_line_v to authenticated;

create or replace function bank_import(p_lines jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); e jsonb; v_added int := 0; v_skipped int := 0; v_date date; v_amt bigint; v_desc text; v_ref text; v_key text; v_seen jsonb := '{}'; v_base text; v_occ int;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 2000 then perform err('INVALID_INPUT', 'lines'); end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    begin v_date := (e ->> 'date')::date; v_amt := (e ->> 'amount_fils')::bigint; exception when others then perform err('INVALID_INPUT', 'lines'); end;
    v_desc := left(coalesce(e ->> 'description', ''), 200); v_ref := left(coalesce(e ->> 'reference', ''), 80);
    if v_date is null or v_amt is null or v_amt = 0 then perform err('INVALID_INPUT', 'lines'); end if;
    -- the same date, amount and text can legitimately occur twice in one file: the key counts the repeats
    v_base := md5(v_date::text || '|' || v_amt || '|' || lower(btrim(v_desc)) || '|' || lower(btrim(v_ref))); v_occ := coalesce((v_seen ->> v_base)::int, 0) + 1; v_seen := jsonb_set(v_seen, array[v_base], to_jsonb(v_occ)); v_key := v_base || ':' || v_occ;
    insert into bank_line (company_id, line_date, description, reference, amount_fils, dedupe_key, imported_by) values (v_cid, v_date, v_desc, v_ref, v_amt, v_key, current_profile_id()) on conflict (company_id, dedupe_key) do nothing;
    if found then v_added := v_added + 1; else v_skipped := v_skipped + 1; end if;
  end loop;
  return jsonb_build_object('added', v_added, 'skipped', v_skipped);
end $$;

-- ledger lines on the bank account that could be the other half of this statement line
create or replace function bank_candidates(p_line uuid) returns table (journal_line_id uuid, entry_id uuid, number text, entry_date date, memo text, net_fils bigint) language plpgsql stable security definer set search_path = public as $$
declare b bank_line;
begin
  if current_company() is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  select * into b from bank_line where id = p_line and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
  return query select l.id, e.id, e.number, e.entry_date, e.memo, l.debit_fils - l.credit_fils from journal_line l join journal_entry e on e.id = l.entry_id join ledger_account a on a.id = l.account_id
    where l.company_id = b.company_id and a.system_key = 'bank' and l.debit_fils - l.credit_fils = b.amount_fils and not exists (select 1 from bank_line x where x.journal_line_id = l.id)
    order by abs(e.entry_date - b.line_date), e.entry_date limit 20;
end $$;

create or replace function bank_match(p_line uuid, p_journal_line uuid) returns void language plpgsql security definer set search_path = public as $$
declare b bank_line; l journal_line;
begin
  if current_company() is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  select * into b from bank_line where id = p_line and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if; if b.status <> 'unmatched' then perform err('INVALID_STATE'); end if;
  select jl.* into l from journal_line jl join ledger_account a on a.id = jl.account_id where jl.id = p_journal_line and jl.company_id = b.company_id and a.system_key = 'bank'; if not found then perform err('NOT_FOUND'); end if;
  if l.debit_fils - l.credit_fils <> b.amount_fils then perform err('AMOUNT_MISMATCH'); end if;
  if exists (select 1 from bank_line where journal_line_id = l.id) then perform err('ALREADY_MATCHED'); end if;
  update bank_line set status = 'matched', journal_line_id = l.id where id = b.id;
end $$;
create or replace function bank_unmatch(p_line uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  update bank_line set status = 'unmatched', journal_line_id = null where id = p_line and company_id = current_company() and status in ('matched', 'ignored'); if not found then perform err('INVALID_STATE'); end if;
end $$;
create or replace function bank_ignore(p_line uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  update bank_line set status = 'ignored' where id = p_line and company_id = current_company() and status = 'unmatched'; if not found then perform err('INVALID_STATE'); end if;
end $$;

-- matches every statement line that has exactly one ledger line of the same amount within 5 days, and that ledger line wants no other statement line
create or replace function bank_auto_match() returns int language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); r record; v_n int := 0; v_cand uuid;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  for r in select * from bank_line where company_id = v_cid and status = 'unmatched' order by line_date, created_at loop
    select (array_agg(c.journal_line_id))[1] into v_cand from bank_candidates(r.id) c where abs(c.entry_date - r.line_date) <= 5 having count(*) = 1;
    continue when v_cand is null;
    continue when (select count(*) from bank_line x where x.company_id = v_cid and x.status = 'unmatched' and x.amount_fils = r.amount_fils and abs(x.line_date - (select e.entry_date from journal_line l join journal_entry e on e.id = l.entry_id where l.id = v_cand)) <= 5) > 1;
    update bank_line set status = 'matched', journal_line_id = v_cand where id = r.id; v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- books the other side of a statement line (bank charges, interest) against an account and matches it in one step
create or replace function bank_book(p_line uuid, p_account uuid, p_memo text default '') returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); b bank_line; v_entry uuid; v_jl uuid; v_bank uuid;
begin
  if v_cid is null or not has_perm('accounting', 'post') then raise exception 'FORBIDDEN'; end if;
  select * into b from bank_line where id = p_line and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if; if b.status <> 'unmatched' then perform err('INVALID_STATE'); end if;
  select id into v_bank from ledger_account where company_id = v_cid and system_key = 'bank'; if v_bank is null then perform err('NO_CHART'); end if;
  if p_account is null or p_account = v_bank or not exists (select 1 from ledger_account where id = p_account and company_id = v_cid and active) then perform err('INVALID_INPUT', 'account'); end if;
  v_entry := ledger_post(v_cid, b.line_date, coalesce(nullif(btrim(p_memo), ''), nullif(b.description, ''), 'Bank statement line'), 'manual', null, null, jsonb_build_array(
    jsonb_build_object('key', 'bank', 'debit_fils', greatest(b.amount_fils, 0), 'credit_fils', greatest(-b.amount_fils, 0)),
    jsonb_build_object('account_id', p_account, 'debit_fils', greatest(-b.amount_fils, 0), 'credit_fils', greatest(b.amount_fils, 0))), true);
  select l.id into v_jl from journal_line l where l.entry_id = v_entry and l.account_id = v_bank;
  update bank_line set status = 'matched', journal_line_id = v_jl where id = b.id;
  return v_entry;
end $$;

-- where the books and the statement stand on a date
create or replace function bank_reconciliation(p_asof date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_ledger bigint; v_stmt bigint; v_unm_stmt bigint; v_unm_ledger bigint; v_n_stmt int; v_n_ledger int;
begin
  if v_cid is null or not has_perm('accounting', 'read') then raise exception 'FORBIDDEN'; end if;
  select coalesce(sum(l.debit_fils - l.credit_fils), 0) into v_ledger from journal_line l join journal_entry e on e.id = l.entry_id join ledger_account a on a.id = l.account_id where l.company_id = v_cid and a.system_key = 'bank' and e.entry_date <= p_asof;
  select coalesce(sum(amount_fils), 0) into v_stmt from bank_line where company_id = v_cid and line_date <= p_asof and status <> 'ignored';
  select coalesce(sum(amount_fils), 0), count(*) into v_unm_stmt, v_n_stmt from bank_line where company_id = v_cid and line_date <= p_asof and status = 'unmatched';
  select coalesce(sum(l.debit_fils - l.credit_fils), 0), count(*) into v_unm_ledger, v_n_ledger from journal_line l join journal_entry e on e.id = l.entry_id join ledger_account a on a.id = l.account_id
    where l.company_id = v_cid and a.system_key = 'bank' and e.entry_date <= p_asof and not exists (select 1 from bank_line x where x.journal_line_id = l.id);
  return jsonb_build_object('as_of', p_asof, 'ledger_balance_fils', v_ledger, 'statement_total_fils', v_stmt, 'unmatched_statement_fils', v_unm_stmt, 'unmatched_statement_count', v_n_stmt, 'unmatched_ledger_fils', v_unm_ledger, 'unmatched_ledger_count', v_n_ledger,
    'reconciled', v_n_stmt = 0 and v_n_ledger = 0);
end $$;
revoke all on function bank_import(jsonb), bank_candidates(uuid), bank_match(uuid, uuid), bank_unmatch(uuid), bank_ignore(uuid), bank_auto_match(), bank_book(uuid, uuid, text), bank_reconciliation(date) from public, anon;
grant execute on function bank_import(jsonb), bank_candidates(uuid), bank_match(uuid, uuid), bank_unmatch(uuid), bank_ignore(uuid), bank_auto_match(), bank_book(uuid, uuid, text), bank_reconciliation(date) to authenticated;
