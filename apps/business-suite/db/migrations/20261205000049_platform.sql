-- Platform: SMS (stand-in carrier), integrations hub (stand-in connections), backups with restore, sandbox sample data, read-only contact API for assistants (MCP).
-- Nothing leaves the system: the SMS carrier and every integration are simulated until real accounts are connected. Uses permission object "automation"; connections, backups and sandbox are administrator-only.
create table integration_conn (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  provider text not null check (provider in ('sms', 'whatsapp', 'email', 'calendar', 'payments', 'slack', 'accounting', 'ads')), account text not null check (length(btrim(account)) between 1 and 80),
  connected_at timestamptz not null default now(), last_sync_at timestamptz, synced int not null default 0, unique (company_id, provider));
create table sms_message (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, to_phone text not null, body text not null check (length(body) between 1 and 480),
  status text not null check (status in ('sent', 'failed')), error text, ref_type text check (ref_type in ('lead', 'contact')), ref_id uuid, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on sms_message (company_id, created_at desc);
create table backup_snapshot (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, label text not null check (length(btrim(label)) between 1 and 80),
  kind text not null default 'manual' check (kind in ('manual', 'auto')), counts jsonb not null, data jsonb not null, created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now());
create index on backup_snapshot (company_id, created_at desc);
alter table integration_conn enable row level security; alter table sms_message enable row level security; alter table backup_snapshot enable row level security;
revoke all on integration_conn, sms_message, backup_snapshot from anon, authenticated;
create trigger aud_integration after insert or update or delete on integration_conn for each row execute function audit_row('integration_conn');
create view integration_v as select provider, account, connected_at, last_sync_at, synced from integration_conn where company_id = current_company() and auto_can_read();
create view sms_message_v as select id, to_phone, body, status, error, ref_type, ref_id, created_by, created_at from sms_message where company_id = current_company() and auto_can_read() and (is_admin() or created_by = current_profile_id());
create view backup_v as select id, label, kind, counts, created_at from backup_snapshot where company_id = current_company() and is_admin();
grant select on integration_v, sms_message_v, backup_v to authenticated;

-- integrations hub (stand-in): connecting records the account label only; no secret is ever stored here
create or replace function integration_connect(p_provider text, p_account text) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin();
begin
  begin insert into integration_conn (company_id, provider, account) values (v, coalesce(p_provider, ''), btrim(coalesce(p_account, ''))) on conflict (company_id, provider) do update set account = excluded.account;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
end $$;
create or replace function integration_disconnect(p_provider text) returns void language plpgsql security definer set search_path = public as $$
begin delete from integration_conn where company_id = auto_admin() and provider = p_provider; if not found then perform err('NOT_FOUND'); end if; end $$;
-- stand-in sync: counts the records that would be exchanged (leads and contacts) and stamps the time
create or replace function integration_sync(p_provider text) returns int language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); n int;
begin
  perform 1 from integration_conn where company_id = v and provider = p_provider; if not found then perform err('NOT_CONNECTED'); end if;
  n := (select count(*) from lead where company_id = v) + (select count(*) from contact where company_id = v);
  update integration_conn set last_sync_at = now(), synced = synced + n where company_id = v and provider = p_provider; return n;
end $$;

-- SMS: needs the "sms" connection. A number ending 0000 is refused by the stand-in carrier so failures can be tried.
create or replace function sms_send(p_to text, p_body text, p_ref_type text, p_ref_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create'); ph text := regexp_replace(coalesce(p_to, ''), '[\s-]', '', 'g'); b text := btrim(coalesce(p_body, '')); ok boolean;
begin
  if ph !~ '^\+?[0-9]{8,15}$' or length(b) not between 1 and 480 or (p_ref_type is not null and p_ref_type not in ('lead', 'contact')) then perform err('INVALID_INPUT', 'values'); end if;
  perform 1 from integration_conn where company_id = v and provider = 'sms'; if not found then perform err('NOT_CONNECTED'); end if;
  ok := ph !~ '0000$';
  insert into sms_message (company_id, to_phone, body, status, error, ref_type, ref_id, created_by) values (v, ph, b, case when ok then 'sent' else 'failed' end, case when ok then null else 'carrier refused the number' end, p_ref_type, p_ref_id, current_profile_id());
  return case when ok then 'sent' else 'failed' end;
end $$;

-- backups: a snapshot holds leads, contacts and accounts. Restore puts back records that were deleted since; it never overwrites a record that still exists.
create or replace function backup_create(p_label text, p_kind text default 'manual') returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); d jsonb; r uuid; k text := case when p_kind = 'auto' then 'auto' else 'manual' end;
begin
  d := jsonb_build_object('lead', coalesce((select jsonb_agg(to_jsonb(x)) from lead x where company_id = v), '[]'), 'contact', coalesce((select jsonb_agg(to_jsonb(x)) from contact x where company_id = v), '[]'), 'account', coalesce((select jsonb_agg(to_jsonb(x)) from account x where company_id = v), '[]'));
  begin insert into backup_snapshot (company_id, label, kind, counts, data, created_by) values (v, btrim(coalesce(p_label, '')), k, jsonb_build_object('lead', jsonb_array_length(d -> 'lead'), 'contact', jsonb_array_length(d -> 'contact'), 'account', jsonb_array_length(d -> 'account')), d, current_profile_id()) returning id into r;
  exception when check_violation then perform err('INVALID_INPUT', 'label'); end;
  delete from backup_snapshot where company_id = v and kind = 'auto' and id not in (select id from backup_snapshot where company_id = v and kind = 'auto' order by created_at desc limit 14);
  return r;
end $$;
create or replace function backup_restore(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); s backup_snapshot; n int; res jsonb := '{}';
begin
  select * into s from backup_snapshot where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if;
  -- accounts first, then contacts and leads that may point at them; a record that cannot be put back (for example its owner left) is skipped
  begin insert into account select * from jsonb_populate_recordset(null::account, s.data -> 'account') r where r.company_id = v and not exists (select 1 from account a where a.id = r.id); get diagnostics n = row_count; exception when others then n := 0; end; res := res || jsonb_build_object('account', n);
  begin insert into contact select * from jsonb_populate_recordset(null::contact, s.data -> 'contact') r where r.company_id = v and not exists (select 1 from contact a where a.id = r.id); get diagnostics n = row_count; exception when others then n := 0; end; res := res || jsonb_build_object('contact', n);
  begin insert into lead select * from jsonb_populate_recordset(null::lead, s.data -> 'lead') r where r.company_id = v and not exists (select 1 from lead a where a.id = r.id); get diagnostics n = row_count; exception when others then n := 0; end; res := res || jsonb_build_object('lead', n);
  return res;
end $$;
create or replace function backup_export(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare s backup_snapshot;
begin select * into s from backup_snapshot where id = p_id and company_id = auto_admin(); if not found then perform err('NOT_FOUND'); end if; return jsonb_build_object('label', s.label, 'taken_at', s.created_at, 'data', s.data); end $$;
create or replace function backup_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from backup_snapshot where id = p_id and company_id = auto_admin(); if not found then perform err('NOT_FOUND'); end if; end $$;

-- sandbox: clearly marked sample leads (source = 'sandbox') to learn and test with; clearing removes only those
create or replace function sandbox_load() returns int language plpgsql security definer set search_path = public as $$
declare v uuid := auto_admin(); n int := 0; r record;
begin
  for r in select * from (values ('Layla', 'Hassan', 'Palm Trading', 'Dubai', 'Retail', 'hot'), ('Omar', 'Khalid', 'Gulf Logistics', 'Abu Dhabi', 'Logistics', 'warm'), ('Sara', 'Nasser', 'Oasis Clinic', 'Sharjah', 'Healthcare', 'cold'),
    ('Yusuf', 'Rahman', 'Marina Cafe', 'Dubai', 'Food', 'warm'), ('Mina', 'Farid', 'Desert Build', 'Ajman', 'Construction', 'hot')) as t(f, l, c, city, ind, rt) loop
    if not exists (select 1 from lead where company_id = v and source = 'sandbox' and last_name = r.l and first_name = r.f) then
      insert into lead (company_id, first_name, last_name, company_name, city, industry, rating, source, email) values (v, r.f, r.l, r.c, r.city, r.ind, r.rt, 'sandbox', lower(r.f) || '@sandbox.example'); n := n + 1; end if;
  end loop; return n;
end $$;
create or replace function sandbox_clear() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin delete from lead where company_id = auto_admin() and source = 'sandbox'; get diagnostics n = row_count; return n; end $$;
create or replace function sandbox_count() returns int language sql stable security definer set search_path = public as $$ select case when is_admin() then (select count(*)::int from lead where company_id = current_company() and source = 'sandbox') else 0 end $$;

-- read-only contact list for assistants and other systems; needs the read_contacts scope (same key rules as api_leads)
create or replace function api_contacts(p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k api_key;
begin
  select * into k from api_key where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') and revoked_at is null and 'read_contacts' = any(scopes);
  if not found then perform err('FORBIDDEN'); end if; update api_key set last_used_at = now() where id = k.id;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'first_name', c.first_name, 'last_name', c.last_name, 'email', c.email, 'created_at', c.created_at) order by c.created_at desc)
    from (select * from contact where company_id = k.company_id order by created_at desc limit 100) c), '[]');
end $$;
revoke all on function integration_connect(text, text), integration_disconnect(text), integration_sync(text), sms_send(text, text, text, uuid), backup_create(text, text), backup_restore(uuid), backup_export(uuid), backup_delete(uuid), sandbox_load(), sandbox_clear(), sandbox_count() from public, anon;
grant execute on function integration_connect(text, text), integration_disconnect(text), integration_sync(text), sms_send(text, text, text, uuid), backup_create(text, text), backup_restore(uuid), backup_export(uuid), backup_delete(uuid), sandbox_load(), sandbox_clear(), sandbox_count() to authenticated;
revoke all on function api_contacts(text) from public; grant execute on function api_contacts(text) to anon, authenticated;
