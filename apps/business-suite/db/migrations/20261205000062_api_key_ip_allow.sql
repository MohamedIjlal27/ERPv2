-- An API key can be limited to some addresses. Empty means anywhere. The server tells the database the caller's address for each request.
alter table api_key add column allowed_ips text[] not null default '{}' check (cardinality(allowed_ips) <= 20);
create or replace view api_key_v as select q.* from (select id, name, prefix, scopes, last_used_at, revoked_at, created_at, expires_at, allowed_ips from api_key where company_id = current_company() and is_admin()) q where not (select module_closed('crm'));
create or replace function api_key_set_ips(p_id uuid, p_ips text[]) returns void language plpgsql security definer set search_path = public as $$
declare i text;
begin
  foreach i in array coalesce(p_ips, '{}') loop
    begin perform i::inet; exception when others then perform err('INVALID_INPUT', 'ip'); end;
  end loop;
  begin update api_key set allowed_ips = coalesce(p_ips, '{}') where id = p_id and company_id = auto_admin() and revoked_at is null;
  exception when check_violation then perform err('INVALID_INPUT', 'ip'); end;
  if not found then perform err('NOT_FOUND'); end if;
end $$;
revoke all on function api_key_set_ips(uuid, text[]) from public, anon; grant execute on function api_key_set_ips(uuid, text[]) to authenticated;
create or replace function api_key_use(p_key text, p_scope text) returns api_key language plpgsql security definer set search_path = public as $$
declare k api_key; n int; v_ip text := nullif(current_setting('request.client_ip', true), '');
begin
  select * into k from api_key where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null and (expires_at is null or expires_at > now()) and p_scope = any(scopes);
  if not found or company_closed(k.company_id, case when p_scope in ('read_products', 'read_orders') then 'shop' else 'crm' end) then perform err('FORBIDDEN'); end if;
  if cardinality(k.allowed_ips) > 0 and (v_ip is null or not exists (select 1 from unnest(k.allowed_ips) a where v_ip::inet <<= a::inet)) then perform err('FORBIDDEN'); end if;
  delete from api_key_hit where at < now() - interval '10 minutes' and key_id = k.id;
  select count(*) into n from api_key_hit where key_id = k.id and at > now() - interval '1 minute'; if n >= 120 then perform err('RATE_LIMITED'); end if;
  insert into api_key_hit (key_id) values (k.id); update api_key set last_used_at = now() where id = k.id; return k;
end $$;
