-- UAE e-invoices (PINT AE) for business customers. B2C guest receipts stay outside the mandate for now.
create table if not exists e_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null references payment_attempts(id) on delete restrict,
  number text not null,
  buyer jsonb not null check (buyer->>'trn' ~ '^[0-9]{15}$' and length(buyer->>'legalName') >= 2),
  total_minor bigint not null,
  currency char(3) not null,
  xml text not null,
  asp text not null,
  asp_status text not null check (asp_status in ('accepted','submitted','rejected')),
  asp_ref text,
  asp_message text,
  issued_at timestamptz not null default now(),
  unique (org_id, number)
);
-- one live invoice per payment (a rejected one can be reissued)
create unique index if not exists one_einvoice_per_payment on e_invoices (attempt_id) where asp_status <> 'rejected';
alter table e_invoices enable row level security;
create policy einvoices_read on e_invoices for select using (has_venue_role(venue_id, '{owner,manager}'));

-- Unique per supplier and financial year: INV-2027-000001 (counter row locked per org and year)
create table if not exists einvoice_counters (org_id uuid not null references organizations(id) on delete cascade, year int not null, last bigint not null default 0, primary key (org_id, year));
alter table einvoice_counters enable row level security;
create or replace function next_einvoice_number(p_org uuid) returns text
language plpgsql security definer set search_path = public as $$
declare n bigint; y int := extract(year from now() at time zone 'Asia/Dubai');
begin
  insert into einvoice_counters(org_id, year, last) values (p_org, y, 1)
    on conflict (org_id, year) do update set last = einvoice_counters.last + 1 returning last into n;
  return 'INV-' || y || '-' || lpad(n::text, 6, '0');
end $$;
revoke all on function next_einvoice_number(uuid) from public, anon, authenticated;

-- seller address on tax invoices
alter table venues add column if not exists emirate text not null default 'DXB' check (emirate in ('AUH','DXB','SHJ','AJM','UAQ','RAK','FUJ'));
alter table venues add column if not exists city text not null default 'Dubai';
