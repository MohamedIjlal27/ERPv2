-- S65 POS connection settings per venue. Credentials stay in Supabase Vault (vault_secret_id); connecting
-- verifies them with the partner, so it happens in an Edge Function with the service role, not from clients.
alter table pos_connections
  add column if not exists location_ref text check (location_ref ~ '^[A-Za-z0-9._-]{3,64}$'),
  add column if not exists connected_at timestamptz,
  add column if not exists options jsonb not null default '{"autoCloseWhenPaid": true, "postTipsToPos": true, "syncMenu": false}',
  add constraint pos_provider_known check (provider in ('fake','foodics','oracle_simphony','toast','lightspeed','revel'));

create table if not exists pos_sync_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  level text not null check (level in ('info','error')),
  message text not null check (length(message) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists pos_sync_log_venue on pos_sync_log (venue_id, created_at desc);
alter table pos_sync_log enable row level security;
create policy pos_log_read on pos_sync_log for select using (has_venue_role(venue_id, '{owner,manager}'));

-- Owners and managers change what syncs. Only known keys, only booleans.
create or replace function pos_set_options(p_venue uuid, p_options jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o jsonb;
begin
  if not has_venue_role(p_venue, '{owner,manager}') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(p_options) <> 'object'
     or exists (select 1 from jsonb_each(p_options) e where e.key not in ('autoCloseWhenPaid','postTipsToPos','syncMenu') or jsonb_typeof(e.value) <> 'boolean')
  then raise exception 'INVALID_INPUT'; end if;
  update pos_connections set options = options || p_options, updated_at = now() where venue_id = p_venue returning options into o;
  if o is null then raise exception 'POS_NOT_CONNECTED'; end if;
  return o;
end $$;

-- Only owners disconnect (it changes where bills come from).
create or replace function pos_disconnect(p_venue uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_venue_role(p_venue, '{owner}') then raise exception 'FORBIDDEN'; end if;
  update pos_connections set status = 'disconnected', vault_secret_id = null, connected_at = null, updated_at = now() where venue_id = p_venue;
  insert into pos_sync_log(org_id, venue_id, level, message)
  select org_id, id, 'info', 'Disconnected; bills are built in the staff app' from venues where id = p_venue;
  update venues set pos_mode = 'standalone' where id = p_venue;
end $$;

revoke all on function pos_set_options(uuid, jsonb), pos_disconnect(uuid) from public;
grant execute on function pos_set_options(uuid, jsonb), pos_disconnect(uuid) to authenticated;
