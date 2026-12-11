-- E-signature (simple electronic signature): staff ask a person to sign a quote or a text document through a private link; the person opens it without signing in,
-- reads the exact text, types their name, agrees, and signs. The record keeps the text, its SHA-256, the typed name and the time. Permission object "esign": read, create (also cancel).
-- Not a qualified or trust-service signature: whether it binds in a given case needs a lawyer's view. Signing a quote does not change the quote's status; staff accept it as before.
create table esign_request (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, kind text not null check (kind in ('quote', 'document')), quote_id uuid references quote(id) on delete set null,
  title text not null check (length(btrim(title)) between 1 and 200), body text not null check (length(btrim(body)) between 1 and 20000), body_sha256 text not null,
  signer_name text not null check (length(btrim(signer_name)) between 1 and 120), signer_email text not null check (signer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(signer_email) <= 200),
  token text not null unique check (token ~ '^[0-9a-f]{32}$'), status text not null default 'pending' check (status in ('pending', 'signed', 'declined', 'cancelled')), expires_at timestamptz not null,
  signed_name text, signed_at timestamptz, decline_reason text check (decline_reason is null or length(decline_reason) <= 500), created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(),
  check ((status = 'signed') = (signed_at is not null))
);
create index on esign_request (company_id, status, created_at desc); create index on esign_request (quote_id);
alter table esign_request enable row level security; revoke all on esign_request from anon, authenticated;
create trigger aud_esign_request after insert or update on esign_request for each row execute function audit_row('esign_request');
create view esign_request_v as select r.id, r.company_id, r.kind, r.quote_id, r.title, r.body, r.body_sha256, r.signer_name, r.signer_email, r.token, r.status, r.expires_at, r.signed_name, r.signed_at, r.decline_reason, r.created_at,
  (r.status = 'pending' and r.expires_at < now()) as expired from esign_request r where r.company_id = current_company() and has_perm('esign', 'read');
grant select on esign_request_v to authenticated;

create or replace function esign_amount(p bigint) returns text language sql immutable as $$ select 'AED ' || to_char(p / 100.0, 'FM999G999G999G990D00') $$;

create or replace function esign_request_create(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_kind text := coalesce(p ->> 'kind', 'document'); q quote; v_title text; v_body text; v_id uuid; v_days int := coalesce((p ->> 'days')::int, 14);
begin
  if v_cid is null or not has_perm('esign', 'create') then raise exception 'FORBIDDEN'; end if;
  if v_days not between 1 and 90 then perform err('INVALID_INPUT', 'days'); end if;
  if v_kind = 'quote' then
    select * into q from quote where id = (p ->> 'quote_id')::uuid and company_id = v_cid; if not found or not can_see('quote', q.owner_id) then perform err('NOT_FOUND'); end if;
    if q.status not in ('draft', 'sent', 'accepted') then perform err('INVALID_STATE'); end if;
    v_title := 'Quote ' || coalesce(q.number, '');
    v_body := 'Quote ' || coalesce(q.number, '') || ' for ' || coalesce((select name from account where id = q.account_id), '') || E'\nValid until ' || coalesce(q.expires_on::text, '-') || E'\n\n'
      || coalesce((select string_agg(l.qty || ' x ' || l.description || ' @ ' || esign_amount(l.unit_price) || ' = ' || esign_amount(l.line_net), E'\n' order by l.id) from quote_line l where l.quote_id = q.id), '')
      || E'\n\nBefore VAT ' || esign_amount(q.net) || E'\nVAT 5% ' || esign_amount(q.vat) || E'\nTotal ' || esign_amount(q.grand_total) || case when coalesce(q.notes, '') <> '' then E'\n\n' || q.notes else '' end;
  elsif v_kind = 'document' then v_title := btrim(coalesce(p ->> 'title', '')); v_body := coalesce(p ->> 'body', ''); q := null;
  else perform err('INVALID_INPUT', 'kind'); end if;
  begin
    insert into esign_request (company_id, kind, quote_id, title, body, body_sha256, signer_name, signer_email, token, expires_at, created_by)
      values (v_cid, v_kind, q.id, v_title, v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), coalesce(p ->> 'signer_name', ''), lower(btrim(coalesce(p ->> 'signer_email', ''))), replace(gen_random_uuid()::text, '-', ''), now() + make_interval(days => v_days), current_profile_id()) returning id into v_id;
  exception when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return v_id;
end $$;
create or replace function esign_request_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('esign', 'create') then raise exception 'FORBIDDEN'; end if;
  update esign_request set status = 'cancelled' where id = p_id and company_id = current_company() and status = 'pending'; if not found then perform err('INVALID_STATE'); end if;
end $$;

-- the signer's side: no sign-in, only the private token
create or replace function esign_view(p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r esign_request;
begin
  if p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if; select * into r from esign_request where token = p_token; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('title', r.title, 'body', r.body, 'sha256', r.body_sha256, 'signer_name', r.signer_name, 'status', case when r.status = 'pending' and r.expires_at < now() then 'expired' else r.status end, 'signed_name', r.signed_name, 'signed_at', r.signed_at, 'expires_at', r.expires_at,
    'company', (select name from company where id = r.company_id));
end $$;
create or replace function esign_sign(p_token text, p_name text, p_agree boolean) returns void language plpgsql security definer set search_path = public as $$
declare r esign_request;
begin
  if p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if; select * into r from esign_request where token = p_token for update; if not found then perform err('NOT_FOUND'); end if;
  if r.status = 'signed' then perform err('ALREADY_SIGNED'); end if; if r.status <> 'pending' then perform err('INVALID_STATE'); end if; if r.expires_at < now() then perform err('EXPIRED'); end if;
  if p_agree is not true then perform err('CONSENT_REQUIRED'); end if; if btrim(coalesce(p_name, '')) = '' or length(p_name) > 120 then perform err('INVALID_INPUT', 'name'); end if;
  -- the typed name must be the one the sender asked for, ignoring case and spacing, so a forwarded link cannot be signed as someone else by accident
  if lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')) <> lower(regexp_replace(btrim(r.signer_name), '\s+', ' ', 'g')) then perform err('NAME_MISMATCH'); end if;
  update esign_request set status = 'signed', signed_name = regexp_replace(btrim(p_name), '\s+', ' ', 'g'), signed_at = now() where id = r.id;
end $$;
create or replace function esign_decline(p_token text, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare r esign_request;
begin
  if p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if; select * into r from esign_request where token = p_token for update; if not found then perform err('NOT_FOUND'); end if;
  if r.status <> 'pending' or r.expires_at < now() then perform err('INVALID_STATE'); end if;
  update esign_request set status = 'declined', decline_reason = left(btrim(coalesce(p_reason, '')), 500) where id = r.id;
end $$;

create or replace function bootstrap_esign(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'E-signature', '{"esign":{"read":true,"create":true},"quote":{"read":true}}') on conflict do nothing;
end $$;
create or replace function company_esign_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_esign(new.id); return new; end $$;
create trigger trg_company_esign after insert on company for each row execute function company_esign_bootstrap();
select bootstrap_esign(id) from company;
revoke all on function bootstrap_esign(uuid), company_esign_bootstrap(), esign_amount(bigint) from public, anon, authenticated;
revoke all on function esign_request_create(jsonb), esign_request_cancel(uuid) from public, anon; grant execute on function esign_request_create(jsonb), esign_request_cancel(uuid) to authenticated;
revoke all on function esign_view(text), esign_sign(text, text, boolean), esign_decline(text, text) from public; grant execute on function esign_view(text), esign_sign(text, text, boolean), esign_decline(text, text) to anon, authenticated;
