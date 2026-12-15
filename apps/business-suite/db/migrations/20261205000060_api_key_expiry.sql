-- API keys can expire: an optional end date, checked on every call.
alter table api_key add column expires_at timestamptz;
create or replace view api_key_v as select q.* from (select id, name, prefix, scopes, last_used_at, revoked_at, created_at, expires_at from api_key where company_id = current_company() and is_admin()) q where not (select module_closed('crm'));
create or replace function api_key_set_expiry(p_id uuid, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_at is not null and p_at <= now() then perform err('INVALID_INPUT', 'expires_at'); end if;
  update api_key set expires_at = p_at where id = p_id and company_id = auto_admin() and revoked_at is null; if not found then perform err('NOT_FOUND'); end if;
end $$;
revoke all on function api_key_set_expiry(uuid, timestamptz) from public, anon; grant execute on function api_key_set_expiry(uuid, timestamptz) to authenticated;
create or replace function api_key_use(p_key text, p_scope text) returns api_key language plpgsql security definer set search_path = public as $$
declare k api_key; n int;
begin
  select * into k from api_key where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null and (expires_at is null or expires_at > now()) and p_scope = any(scopes);
  if not found or company_closed(k.company_id, case when p_scope in ('read_products', 'read_orders') then 'shop' else 'crm' end) then perform err('FORBIDDEN'); end if;   -- a closed module closes its API too
  delete from api_key_hit where at < now() - interval '10 minutes' and key_id = k.id;
  select count(*) into n from api_key_hit where key_id = k.id and at > now() - interval '1 minute'; if n >= 120 then perform err('RATE_LIMITED'); end if;
  insert into api_key_hit (key_id) values (k.id); update api_key set last_used_at = now() where id = k.id; return k;
end $$;

-- the two older read endpoints go through the same door (expiry and the per-key limit apply to them too)
create or replace function api_leads(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key := api_key_use(p_key, 'read_leads');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'first_name', l.first_name, 'last_name', l.last_name, 'company_name', l.company_name, 'status', l.status, 'created_at', l.created_at) order by l.created_at desc)
    from (select * from lead where company_id = k.company_id order by created_at desc limit 100) l), '[]');
end $$;
create or replace function api_contacts(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key := api_key_use(p_key, 'read_contacts');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'first_name', c.first_name, 'last_name', c.last_name, 'email', c.email, 'created_at', c.created_at) order by c.created_at desc)
    from (select * from contact where company_id = k.company_id order by created_at desc limit 100) c), '[]');
end $$;
