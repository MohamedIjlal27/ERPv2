-- Price books (named sets of prices a customer can be assigned to) and customer accounts (shoppers who sign in to see their orders, saved addresses and their price book).
-- Customers are NOT staff: they have no profile, so every staff rule (which starts from the company of a profile) gives them nothing. They reach only the customer_* functions below.

create table shop_price_book (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), active boolean not null default true, starts_on date, ends_on date, note text not null default '' check (length(note) <= 500),
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create unique index on shop_price_book (company_id, lower(btrim(name)));
create table shop_price_book_entry (
  book_id uuid not null references shop_price_book(id) on delete cascade, variant_id uuid not null references shop_variant(id) on delete cascade, company_id uuid not null references company(id) on delete cascade,
  price_fils bigint not null check (price_fils >= 0 and price_fils <= 100000000), primary key (book_id, variant_id)
);
alter table shop_customer add column price_book_id uuid references shop_price_book(id) on delete set null, add column auth_user_id uuid unique;
create table shop_customer_address (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, customer_id uuid not null references shop_customer(id) on delete cascade,
  label text not null default '' check (length(label) <= 40), emirate text not null check (emirate in ('abu_dhabi', 'dubai', 'sharjah', 'ajman', 'umm_al_quwain', 'ras_al_khaimah', 'fujairah')),
  area text not null default '' check (length(area) <= 100), line1 text not null check (length(btrim(line1)) between 1 and 200), phone text not null default '' check (phone = '' or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  is_default boolean not null default false, created_at timestamptz not null default now()
);
create index on shop_customer_address (customer_id);
alter table shop_price_book enable row level security; alter table shop_price_book_entry enable row level security; alter table shop_customer_address enable row level security;
revoke all on shop_price_book, shop_price_book_entry, shop_customer_address from anon, authenticated;
create trigger aud_price_book after insert or update or delete on shop_price_book for each row execute function audit_row('shop_price_book');

-- hide the new customer columns that staff must not see (the sign-in id) and add the price book at the end
create or replace view shop_customer_v as select c.id, c.company_id, c.name, c.email, c.phone, c.marketing_consent, c.crm_contact_id, c.anonymised_at, c.created_at, c.price_book_id
  from shop_customer c where c.company_id = current_company() and has_perm('shop_customer', 'read');
create view shop_price_book_v as select b.*, (select count(*) from shop_price_book_entry e where e.book_id = b.id) as entries, (select count(*) from shop_customer c where c.price_book_id = b.id and c.anonymised_at is null) as customers
  from shop_price_book b where b.company_id = current_company() and (is_admin() or has_perm('shop_catalog', 'read'));
create view shop_price_book_entry_v as select e.* from shop_price_book_entry e where e.company_id = current_company() and (is_admin() or has_perm('shop_catalog', 'read'));
grant select on shop_price_book_v, shop_price_book_entry_v to authenticated;

-- ---------------------------------------------------------------- staff: price books
create or replace function price_book_save(p_id uuid, p jsonb, p_entries jsonb default null) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id; e jsonb; n int;
begin
  if v_cid is null or not (is_admin() or has_perm('shop_catalog', 'edit')) then raise exception 'FORBIDDEN'; end if;
  begin
    if v_id is null then
      insert into shop_price_book (company_id, name, active, starts_on, ends_on, note) values (v_cid, coalesce(btrim(p ->> 'name'), ''), coalesce((p ->> 'active')::boolean, true), nullif(p ->> 'starts_on', '')::date, nullif(p ->> 'ends_on', '')::date, coalesce(p ->> 'note', '')) returning id into v_id;
    else
      update shop_price_book set name = coalesce(btrim(p ->> 'name'), name), active = coalesce((p ->> 'active')::boolean, active), starts_on = case when p ? 'starts_on' then nullif(p ->> 'starts_on', '')::date else starts_on end,
        ends_on = case when p ? 'ends_on' then nullif(p ->> 'ends_on', '')::date else ends_on end, note = coalesce(p ->> 'note', note), version = version + 1, updated_at = now() where id = v_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if;
    end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or invalid_datetime_format or datetime_field_overflow then perform err('INVALID_INPUT', 'values'); end;
  if p_entries is not null then
    if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 5000 then perform err('INVALID_INPUT', 'entries'); end if;
    delete from shop_price_book_entry where book_id = v_id;
    for e in select * from jsonb_array_elements(p_entries) loop
      if not exists (select 1 from shop_variant where id = (e ->> 'variant_id')::uuid and company_id = v_cid) then perform err('INVALID_INPUT', 'variant_id'); end if;
      begin insert into shop_price_book_entry (book_id, variant_id, company_id, price_fils) values (v_id, (e ->> 'variant_id')::uuid, v_cid, (e ->> 'price_fils')::bigint);
      exception when check_violation or unique_violation or invalid_text_representation then perform err('INVALID_INPUT', 'price'); end;
    end loop;
  end if;
  return v_id;
end $$;
create or replace function price_book_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('shop_catalog', 'edit')) then raise exception 'FORBIDDEN'; end if;
  delete from shop_price_book where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
create or replace function customer_set_book(p_customer uuid, p_book uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not (is_admin() or has_perm('shop_customer', 'edit')) then raise exception 'FORBIDDEN'; end if;
  if p_book is not null and not exists (select 1 from shop_price_book where id = p_book and company_id = current_company()) then perform err('NOT_FOUND'); end if;
  update shop_customer set price_book_id = p_book where id = p_customer and company_id = current_company() and anonymised_at is null; if not found then perform err('NOT_FOUND'); end if;
end $$;

-- ---------------------------------------------------------------- customers
-- the signed-in customer's own row (never anyone else's)
create or replace function customer_me(p_company uuid default null) returns shop_customer language sql stable security definer set search_path = public as $$
  select c.* from shop_customer c where c.auth_user_id = auth.uid() and auth.uid() is not null and c.anonymised_at is null and (p_company is null or c.company_id = p_company) limit 1
$$;
create or replace function customer_account_id(p_company uuid) returns uuid language sql stable security definer set search_path = public as $$ select (customer_me(p_company)).id $$;
create or replace function customer_unit_price(p_company uuid, p_variant uuid, p_base bigint) returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select e.price_fils from shop_customer c join shop_price_book b on b.id = c.price_book_id and b.active and (b.starts_on is null or b.starts_on <= current_date) and (b.ends_on is null or b.ends_on >= current_date)
    join shop_price_book_entry e on e.book_id = b.id and e.variant_id = p_variant where c.auth_user_id = auth.uid() and auth.uid() is not null and c.company_id = p_company and c.anonymised_at is null), p_base)
$$;
-- called by the server after it checked an emailed code: creates the customer if this is their first visit and gives the account its sign-in id
create or replace function customer_account_login(p_slug text, p_email text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_c uuid; v_cust shop_customer; v_auth uuid; v_email text := lower(btrim(p_email));
begin
  select company_id into v_c from shop_setting where slug = lower(coalesce(p_slug, '')) and enabled; if v_c is null then perform err('SHOP_CLOSED'); end if;
  select * into v_cust from shop_customer where company_id = v_c and lower(email) = v_email and anonymised_at is null;
  if not found then insert into shop_customer (company_id, name, email) values (v_c, split_part(v_email, '@', 1), v_email) returning * into v_cust; end if;
  v_auth := coalesce(v_cust.auth_user_id, gen_random_uuid());
  if v_cust.auth_user_id is null then insert into auth.users (id) values (v_auth); update shop_customer set auth_user_id = v_auth where id = v_cust.id; end if;
  return v_auth;
end $$;
create or replace function customer_profile() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin
  if c.id is null then return null; end if;
  return jsonb_build_object('id', c.id, 'name', c.name, 'email', c.email, 'phone', c.phone, 'marketing_consent', c.marketing_consent, 'shop', (select store_name from shop_setting where company_id = c.company_id), 'slug', (select slug from shop_setting where company_id = c.company_id));
end $$;
create or replace function customer_profile_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if p ? 'name' and btrim(coalesce(p ->> 'name', '')) = '' then perform err('INVALID_INPUT', 'name'); end if;
  if coalesce(p ->> 'phone', '') <> '' and (p ->> 'phone') !~ '^\+?[0-9 ()-]{7,20}$' then perform err('INVALID_INPUT', 'phone'); end if;
  update shop_customer set name = coalesce(left(btrim(p ->> 'name'), 100), name), phone = coalesce(p ->> 'phone', phone), marketing_consent = coalesce((p ->> 'marketing_consent')::boolean, marketing_consent) where id = c.id;
end $$;
create or replace function customer_orders() returns table (id uuid, number text, status text, payment_status text, total_fils bigint, refunded_fils bigint, placed_at timestamptz, carrier text, tracking text) language sql stable security definer set search_path = public as $$
  select o.id, o.number, o.status, o.payment_status, o.total_fils, o.refunded_fils, o.placed_at, f.carrier, f.tracking from shop_order o left join fulfilment f on f.order_id = o.id
  where o.customer_id = (customer_me()).id and (customer_me()).id is not null order by o.placed_at desc limit 200
$$;
create or replace function customer_order_lines(p_order uuid) returns table (sku text, name_en text, name_ar text, qty int, unit_price_fils bigint, line_net_fils bigint) language sql stable security definer set search_path = public as $$
  select l.sku, l.name_en, l.name_ar, l.qty, l.unit_price_fils, l.line_net_fils from shop_order_line l join shop_order o on o.id = l.order_id where o.id = p_order and o.customer_id = (customer_me()).id and (customer_me()).id is not null order by l.id
$$;
create or replace function customer_addresses() returns setof shop_customer_address language sql stable security definer set search_path = public as $$
  select a.* from shop_customer_address a where a.customer_id = (customer_me()).id and (customer_me()).id is not null order by a.is_default desc, a.created_at
$$;
create or replace function customer_address_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me(); v_id uuid := p_id; v_def boolean := coalesce((p ->> 'is_default')::boolean, false);
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if v_id is null and (select count(*) from shop_customer_address where customer_id = c.id) >= 10 then perform err('TOO_MANY_ADDRESSES'); end if;
  if v_def then update shop_customer_address set is_default = false where customer_id = c.id; end if;
  begin
    if v_id is null then insert into shop_customer_address (company_id, customer_id, label, emirate, area, line1, phone, is_default) values (c.company_id, c.id, coalesce(p ->> 'label', ''), coalesce(p ->> 'emirate', ''), coalesce(p ->> 'area', ''), coalesce(p ->> 'line1', ''), coalesce(p ->> 'phone', ''), v_def or not exists (select 1 from shop_customer_address where customer_id = c.id)) returning id into v_id;
    else update shop_customer_address set label = coalesce(p ->> 'label', label), emirate = coalesce(p ->> 'emirate', emirate), area = coalesce(p ->> 'area', area), line1 = coalesce(p ->> 'line1', line1), phone = coalesce(p ->> 'phone', phone), is_default = v_def or is_default where id = v_id and customer_id = c.id;
      if not found then perform err('NOT_FOUND'); end if; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function customer_address_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  delete from shop_customer_address where id = p_id and customer_id = c.id; if not found then perform err('NOT_FOUND'); end if;
end $$;
-- the customer erases their own account: refused while an order is open, then the same erasure staff would do
create or replace function customer_erase() returns void language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me(); v_pii text[] := array['name', 'email', 'phone', 'ship_to', 'crm_contact_id'];
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from shop_order where customer_id = c.id and status in ('pending_payment', 'paid', 'packed', 'shipped')) then perform err('OPEN_ORDERS'); end if;
  update shop_customer set name = 'Deleted customer', email = 'deleted-' || substr(id::text, 1, 8) || '@invalid.example', phone = '', marketing_consent = false, crm_contact_id = null, anonymised_at = now(), auth_user_id = null, price_book_id = null where id = c.id;
  delete from shop_customer_address where customer_id = c.id;
  update shop_order set ship_to = '{}', note = '' where customer_id = c.id;
  update audit_log set before = before - v_pii, after = after - v_pii where company_id = c.company_id and ((object = 'shop_customer' and record_id = c.id) or (object = 'shop_order' and record_id in (select id from shop_order where customer_id = c.id)));
  insert into audit_log (company_id, action, object, record_id, note) values (c.company_id, 'privacy', 'shop_customer', c.id, 'erased by the customer');
end $$;

revoke all on function price_book_save(uuid, jsonb, jsonb), price_book_delete(uuid), customer_set_book(uuid, uuid), customer_me(uuid), customer_account_id(uuid), customer_unit_price(uuid, uuid, bigint), customer_account_login(text, text),
  customer_profile(), customer_profile_save(jsonb), customer_orders(), customer_order_lines(uuid), customer_addresses(), customer_address_save(uuid, jsonb), customer_address_delete(uuid), customer_erase() from public, anon, authenticated;
grant execute on function price_book_save(uuid, jsonb, jsonb), price_book_delete(uuid), customer_set_book(uuid, uuid), customer_profile(), customer_profile_save(jsonb), customer_orders(), customer_order_lines(uuid), customer_addresses(),
  customer_address_save(uuid, jsonb), customer_address_delete(uuid), customer_erase() to authenticated;
