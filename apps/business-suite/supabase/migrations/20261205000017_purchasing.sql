-- Purchasing: suppliers, purchase orders, goods receiving (which adds to shop stock), and supplier payments.
-- Permission object "purchasing": read, create, edit, receive, pay. VAT on purchases is 5% of the goods value (input VAT, recoverable).
-- Receiving and paying are separate rights so the person who orders is not the person who pays.

create table supplier (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120), trn text not null default '' check (trn = '' or trn ~ '^[0-9]{15}$'),
  email text not null default '' check (email = '' or email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'), phone text not null default '' check (phone = '' or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  address text not null default '' check (length(address) <= 300), payment_days int not null default 30 check (payment_days between 0 and 365), note text not null default '' check (length(note) <= 1000),
  active boolean not null default true, version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index on supplier (company_id, lower(btrim(name)));
create table po_counter (company_id uuid not null references company(id) on delete cascade, year int not null, n int not null default 0, primary key (company_id, year));
create table purchase_order (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, number text not null,
  supplier_id uuid not null references supplier(id) on delete restrict, status text not null default 'draft' check (status in ('draft', 'sent', 'partial', 'received', 'cancelled')),
  expected_on date, note text not null default '' check (length(note) <= 1000), subtotal_fils bigint not null default 0, vat_fils bigint not null default 0, total_fils bigint not null default 0,
  received_value_fils bigint not null default 0, paid_fils bigint not null default 0 check (paid_fils >= 0),
  version int not null default 1, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (company_id, number)
);
create index on purchase_order (company_id, status); create index on purchase_order (supplier_id);
create table purchase_line (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null references purchase_order(id) on delete cascade,
  variant_id uuid not null references shop_variant(id) on delete restrict, sku text not null, name text not null, qty int not null check (qty between 1 and 100000),
  unit_cost_fils bigint not null check (unit_cost_fils between 0 and 1000000000), received int not null default 0 check (received >= 0 and received <= qty)
);
create index on purchase_line (order_id);
create table purchase_receipt (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null references purchase_order(id) on delete cascade,
  received_by uuid references user_profile(id) on delete set null, received_at timestamptz not null default now(), value_fils bigint not null check (value_fils >= 0), vat_fils bigint not null check (vat_fils >= 0), lines jsonb not null
);
create index on purchase_receipt (order_id);
create table supplier_payment (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, order_id uuid not null references purchase_order(id) on delete cascade,
  amount_fils bigint not null check (amount_fils > 0), paid_on date not null default current_date, method text not null default 'bank' check (method in ('bank', 'cash', 'cheque')), ref text not null default '' check (length(ref) <= 100),
  paid_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now()
);
create index on supplier_payment (order_id);
alter table supplier enable row level security; alter table po_counter enable row level security; alter table purchase_order enable row level security; alter table purchase_line enable row level security; alter table purchase_receipt enable row level security; alter table supplier_payment enable row level security;
revoke all on supplier, po_counter, purchase_order, purchase_line, purchase_receipt, supplier_payment from anon, authenticated;
create trigger aud_supplier after insert or update or delete on supplier for each row execute function audit_row('supplier');
create trigger aud_po after insert or update or delete on purchase_order for each row execute function audit_row('purchase_order');
create trigger aud_supplier_payment after insert on supplier_payment for each row execute function audit_row('supplier_payment');

create view supplier_v as select s.* from supplier s where s.company_id = current_company() and has_perm('purchasing', 'read');
create view purchase_order_v as select o.* from purchase_order o where o.company_id = current_company() and has_perm('purchasing', 'read');
create view purchase_line_v as select l.* from purchase_line l where l.company_id = current_company() and has_perm('purchasing', 'read');
create view purchase_receipt_v as select r.* from purchase_receipt r where r.company_id = current_company() and has_perm('purchasing', 'read');
create view supplier_payment_v as select p.* from supplier_payment p where p.company_id = current_company() and has_perm('purchasing', 'read');
grant select on supplier_v, purchase_order_v, purchase_line_v, purchase_receipt_v, supplier_payment_v to authenticated;

create or replace function supplier_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not has_perm('purchasing', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  begin
    if p_id is null then
      insert into supplier (company_id, name, trn, email, phone, address, payment_days, note, active) values (v_cid, coalesce(btrim(p ->> 'name'), ''), coalesce(p ->> 'trn', ''), coalesce(p ->> 'email', ''), coalesce(p ->> 'phone', ''), coalesce(p ->> 'address', ''),
        coalesce((p ->> 'payment_days')::int, 30), coalesce(p ->> 'note', ''), coalesce((p ->> 'active')::boolean, true)) returning id into v_id;
    else
      update supplier set name = coalesce(nullif(btrim(p ->> 'name'), ''), name), trn = coalesce(p ->> 'trn', trn), email = coalesce(p ->> 'email', email), phone = coalesce(p ->> 'phone', phone), address = coalesce(p ->> 'address', address),
        payment_days = coalesce((p ->> 'payment_days')::int, payment_days), note = coalesce(p ->> 'note', note), active = coalesce((p ->> 'active')::boolean, active), version = version + 1, updated_at = now() where id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;

-- a draft order with its lines (replaced as a whole); totals are worked out here: VAT is 5% of the goods value
create or replace function po_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; o purchase_order; e jsonb; v_sub bigint := 0; v_n int; v_year int := extract(year from now())::int; v_v record; v_supplier uuid;
begin
  if v_cid is null or not has_perm('purchasing', case when p_id is null then 'create' else 'edit' end) then raise exception 'FORBIDDEN'; end if;
  v_supplier := nullif(p ->> 'supplier_id', '')::uuid;
  if p_id is not null then
    select * into o from purchase_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
    if o.status <> 'draft' then perform err('LOCKED'); end if;
    if (p ? 'version') and (p ->> 'version')::int <> o.version then perform err('STALE_VERSION'); end if;
  end if;
  if p_id is null and v_supplier is null then perform err('INVALID_INPUT', 'supplier_id'); end if;
  if v_supplier is not null and not exists (select 1 from supplier where id = v_supplier and company_id = v_cid and active) then perform err('INVALID_INPUT', 'supplier_id'); end if;
  if p ? 'lines' and (jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') not between 1 and 100) then perform err('INVALID_INPUT', 'lines'); end if;
  if p_id is null then
    insert into po_counter (company_id, year, n) values (v_cid, v_year, 1) on conflict (company_id, year) do update set n = po_counter.n + 1 returning n into v_n;
    insert into purchase_order (company_id, number, supplier_id, expected_on, note, created_by) values (v_cid, format('PO-%s-%s', v_year, lpad(v_n::text, 6, '0')), v_supplier, nullif(p ->> 'expected_on', '')::date, coalesce(p ->> 'note', ''), current_profile_id()) returning id into v_id;
  else
    update purchase_order set supplier_id = coalesce(v_supplier, supplier_id), expected_on = case when p ? 'expected_on' then nullif(p ->> 'expected_on', '')::date else expected_on end, note = coalesce(p ->> 'note', note) where id = p_id;
  end if;
  if p ? 'lines' then
    delete from purchase_line where order_id = v_id;
    for e in select * from jsonb_array_elements(p -> 'lines') loop
      select v.id, v.sku, pr.name_en into v_v from shop_variant v join shop_product pr on pr.id = v.product_id where v.id = (e ->> 'variant_id')::uuid and v.company_id = v_cid;
      if not found then perform err('INVALID_INPUT', 'variant_id'); end if;
      begin insert into purchase_line (company_id, order_id, variant_id, sku, name, qty, unit_cost_fils) values (v_cid, v_id, v_v.id, v_v.sku, v_v.name_en, (e ->> 'qty')::int, (e ->> 'unit_cost_fils')::bigint);
      exception when check_violation or invalid_text_representation or not_null_violation or unique_violation then perform err('INVALID_INPUT', 'lines'); end;
      v_sub := v_sub + (e ->> 'qty')::int * (e ->> 'unit_cost_fils')::bigint;
    end loop;
    update purchase_order set subtotal_fils = v_sub, vat_fils = half_even(v_sub::numeric * 5 / 100), total_fils = v_sub + half_even(v_sub::numeric * 5 / 100) where id = v_id;
  end if;
  update purchase_order set version = version + 1, updated_at = now() where id = v_id;
  return v_id;
exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then perform err('INVALID_INPUT', 'values');
end $$;

create or replace function po_set_status(p_id uuid, p_to text, p_version int) returns void language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); o purchase_order;
begin
  if v_cid is null or not has_perm('purchasing', 'edit') then raise exception 'FORBIDDEN'; end if;
  select * into o from purchase_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if o.version <> p_version then perform err('STALE_VERSION'); end if;
  if not ((o.status = 'draft' and p_to in ('sent', 'cancelled')) or (o.status = 'sent' and p_to = 'cancelled')) then perform err('INVALID_TRANSITION', o.status || '->' || p_to); end if;
  if p_to = 'sent' and not exists (select 1 from purchase_line where order_id = p_id) then perform err('NO_LINES'); end if;
  update purchase_order set status = p_to, version = version + 1, updated_at = now() where id = p_id;
end $$;

-- goods arrive: each line may be received up to what is still due; the stock goes up now and the cost of the variant is updated to the last price paid
create or replace function po_receive(p_id uuid, p_lines jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); o purchase_order; e jsonb; l purchase_line; v_qty int; v_val bigint := 0; v_vat bigint; v_rid uuid; v_done boolean; v_log jsonb := '[]';
begin
  if v_cid is null or not has_perm('purchasing', 'receive') then raise exception 'FORBIDDEN'; end if;
  select * into o from purchase_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if o.status not in ('sent', 'partial') then perform err('INVALID_STATE', o.status); end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then perform err('INVALID_INPUT', 'lines'); end if;
  for e in select * from jsonb_array_elements(p_lines) loop
    select * into l from purchase_line where id = (e ->> 'line_id')::uuid and order_id = p_id for update; if not found then perform err('INVALID_INPUT', 'line_id'); end if;
    v_qty := (e ->> 'qty')::int; if v_qty is null or v_qty < 1 or v_qty > l.qty - l.received then perform err('INVALID_INPUT', 'qty'); end if;
    update purchase_line set received = received + v_qty where id = l.id;
    update inventory set on_hand = on_hand + v_qty where variant_id = l.variant_id;
    insert into inventory_move (company_id, variant_id, delta, kind, ref, note, by_user) values (v_cid, l.variant_id, v_qty, 'receive', o.number, 'purchase order', current_profile_id());
    update shop_variant set cost_fils = l.unit_cost_fils where id = l.variant_id;
    v_val := v_val + v_qty * l.unit_cost_fils; v_log := v_log || jsonb_build_object('line_id', l.id, 'sku', l.sku, 'qty', v_qty, 'unit_cost_fils', l.unit_cost_fils);
  end loop;
  v_vat := half_even(v_val::numeric * 5 / 100);
  insert into purchase_receipt (company_id, order_id, received_by, value_fils, vat_fils, lines) values (v_cid, p_id, current_profile_id(), v_val, v_vat, v_log) returning id into v_rid;
  select bool_and(received = qty) into v_done from purchase_line where order_id = p_id;
  update purchase_order set status = case when v_done then 'received' else 'partial' end, received_value_fils = received_value_fils + v_val + v_vat, version = version + 1, updated_at = now() where id = p_id;
  return v_rid;
end $$;

-- pay a supplier: only for goods already received, never more than is owed
create or replace function po_pay(p_id uuid, p_amount bigint, p_method text default 'bank', p_ref text default '', p_paid_on date default current_date) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); o purchase_order; v_id uuid;
begin
  if v_cid is null or not has_perm('purchasing', 'pay') then raise exception 'FORBIDDEN'; end if;
  select * into o from purchase_order where id = p_id and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if o.received_value_fils = 0 then perform err('NOTHING_RECEIVED'); end if;
  if p_amount is null or p_amount < 1 or p_amount > o.received_value_fils - o.paid_fils then perform err('INVALID_AMOUNT', (o.received_value_fils - o.paid_fils)::text); end if;
  begin insert into supplier_payment (company_id, order_id, amount_fils, paid_on, method, ref, paid_by) values (v_cid, p_id, p_amount, coalesce(p_paid_on, current_date), coalesce(p_method, 'bank'), coalesce(p_ref, ''), current_profile_id()) returning id into v_id;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  update purchase_order set paid_fils = paid_fils + p_amount, version = version + 1, updated_at = now() where id = p_id;
  return v_id;
end $$;

create or replace function bootstrap_purchasing(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Buyer', '{"purchasing":{"read":true,"create":true,"edit":true},"shop_catalog":{"read":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Stores', '{"purchasing":{"read":true,"receive":true},"shop_catalog":{"read":true},"shop_inventory":{"edit":true}}') on conflict do nothing;
  insert into permission_set (company_id, name, grants) values (p_company, 'Purchasing manager', '{"purchasing":{"read":true,"create":true,"edit":true,"receive":true,"pay":true},"shop_catalog":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_purchasing_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_purchasing(new.id); return new; end $$;
create trigger trg_company_purchasing after insert on company for each row execute function company_purchasing_bootstrap();
select bootstrap_purchasing(id) from company;
revoke all on function bootstrap_purchasing(uuid), company_purchasing_bootstrap() from public, anon, authenticated;
revoke all on function supplier_save(uuid, jsonb), po_save(uuid, jsonb), po_set_status(uuid, text, int), po_receive(uuid, jsonb), po_pay(uuid, bigint, text, text, date) from public, anon;
grant execute on function supplier_save(uuid, jsonb), po_save(uuid, jsonb), po_set_status(uuid, text, int), po_receive(uuid, jsonb), po_pay(uuid, bigint, text, text, date) to authenticated;
