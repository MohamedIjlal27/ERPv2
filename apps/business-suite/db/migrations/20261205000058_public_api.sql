-- Public API v1: more key scopes, one door that checks the key and the scope and limits each key to 120 calls a minute,
-- a lead can be created by a key, products and orders can be read by a key.
alter table api_key drop constraint api_key_scopes_check;
alter table api_key add constraint api_key_scopes_check check (scopes <> '{}' and scopes <@ array['read_leads', 'read_contacts', 'write_leads', 'read_products', 'read_orders']);
create table api_key_hit (key_id uuid not null references api_key(id) on delete cascade, at timestamptz not null default now());
create index on api_key_hit (key_id, at);
alter table api_key_hit enable row level security; revoke all on api_key_hit from anon, authenticated;

create or replace function api_key_use(p_key text, p_scope text) returns api_key language plpgsql security definer set search_path = public as $$
declare k api_key; n int;
begin
  select * into k from api_key where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null and p_scope = any(scopes);
  if not found then perform err('FORBIDDEN'); end if;
  delete from api_key_hit where at < now() - interval '10 minutes' and key_id = k.id;
  select count(*) into n from api_key_hit where key_id = k.id and at > now() - interval '1 minute'; if n >= 120 then perform err('RATE_LIMITED'); end if;
  insert into api_key_hit (key_id) values (k.id); update api_key set last_used_at = now() where id = k.id; return k;
end $$;

create or replace function api_lead_create(p_key text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key := api_key_use(p_key, 'write_leads'); v_last text := btrim(coalesce(p ->> 'last_name', '')); v_email text := lower(btrim(coalesce(p ->> 'email', ''))); v_id uuid;
begin
  if v_last = '' or length(v_last) > 120 then perform err('INVALID_INPUT', 'last_name'); end if;
  if v_email <> '' and (v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(v_email) > 200) then perform err('INVALID_INPUT', 'email'); end if;
  if v_email <> '' then select id into v_id from lead where company_id = k.company_id and lower(email) = v_email and converted_at is null limit 1; if found then return jsonb_build_object('id', v_id, 'duplicate', true); end if; end if;
  insert into lead (company_id, first_name, last_name, company_name, email, mobile, source) values (k.company_id, left(btrim(coalesce(p ->> 'first_name', '')), 120), v_last, left(btrim(coalesce(p ->> 'company_name', '')), 200), v_email, left(btrim(coalesce(p ->> 'mobile', '')), 40), 'api') returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

create or replace function api_products(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key := api_key_use(p_key, 'read_products');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name_en', p.name_en, 'name_ar', p.name_ar, 'variants', coalesce((select jsonb_agg(jsonb_build_object('sku', v.sku, 'price_fils', v.price_fils, 'in_stock', coalesce(i.on_hand - i.reserved, 0)) order by v.sku) from shop_variant v left join inventory i on i.variant_id = v.id where v.product_id = p.id and v.active), '[]')) order by p.name_en)
    from (select * from shop_product where company_id = k.company_id and status = 'active' order by name_en limit 200) p), '[]');
end $$;

create or replace function api_orders(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key := api_key_use(p_key, 'read_orders');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('number', o.number, 'status', o.status, 'payment_status', o.payment_status, 'total_fils', o.total_fils, 'vat_fils', o.vat_fils, 'placed_at', o.placed_at) order by o.placed_at desc)
    from (select * from shop_order where company_id = k.company_id order by placed_at desc limit 100) o), '[]');
end $$;
revoke all on function api_key_use(text, text) from public, anon, authenticated;
revoke all on function api_lead_create(text, jsonb), api_products(text), api_orders(text) from public; grant execute on function api_lead_create(text, jsonb), api_products(text), api_orders(text) to anon, authenticated;
