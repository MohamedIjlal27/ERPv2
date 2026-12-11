-- Customer help portal: people open and follow support requests without signing in. The company turns it on with a public handle (a slug); every request gets a private link (a long random token) to follow it and reply.
-- Abuse limits live in the database: 5 requests per email address a day, 200 a hour per company, 20 replies a day per request. Emails tell the customer when we received the request and when we reply.

alter table desk_setting add column portal_enabled boolean not null default false, add column portal_slug text unique check (portal_slug is null or portal_slug ~ '^[a-z0-9-]{3,40}$');
alter table ticket add column requester_name text not null default '' check (length(requester_name) <= 120), add column requester_email text not null default '' check (requester_email = '' or requester_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  add column portal_token text unique check (portal_token is null or portal_token ~ '^[0-9a-f]{32}$');
alter table ticket_comment add column from_customer boolean not null default false;
alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed', 'campaign', 'ticket_received', 'ticket_reply'));

create or replace view ticket_v as select t.id, t.company_id, t.number, t.subject, t.description, t.status, t.priority, t.category, t.account_id, t.contact_id, t.owner_id, t.due_at, t.first_response_at, t.resolved_at, t.version, t.created_by, t.created_at, t.updated_at, t.requester_name, t.requester_email
  from ticket t where t.company_id = current_company() and ticket_can_see(t.owner_id);
create or replace view ticket_comment_v as select c.id, c.ticket_id, c.author_id, c.body, c.internal, c.created_at, c.from_customer
  from ticket_comment c join ticket t on t.id = c.ticket_id where c.company_id = current_company() and ticket_can_see(t.owner_id);

create or replace function desk_portal() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('ticket', 'read') then raise exception 'FORBIDDEN'; end if;
  return coalesce((select jsonb_build_object('enabled', portal_enabled, 'slug', portal_slug) from desk_setting where company_id = current_company()), jsonb_build_object('enabled', false, 'slug', null));
end $$;
create or replace function desk_portal_save(p_enabled boolean, p_slug text) returns void language plpgsql security definer set search_path = public as $$
declare v_slug text := nullif(lower(btrim(coalesce(p_slug, ''))), '');
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_enabled and v_slug is null then perform err('INVALID_INPUT', 'slug'); end if;
  begin
    insert into desk_setting (company_id, portal_enabled, portal_slug) values (current_company(), coalesce(p_enabled, false), v_slug) on conflict (company_id) do update set portal_enabled = excluded.portal_enabled, portal_slug = excluded.portal_slug;
  exception when unique_violation then perform err('DUPLICATE_SLUG'); when check_violation then perform err('INVALID_INPUT', 'slug'); end;
end $$;

create or replace function portal_company(p_slug text) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_c uuid;
begin
  select company_id into v_c from desk_setting where portal_enabled and portal_slug = lower(coalesce(p_slug, ''));
  if v_c is null then perform err('PORTAL_CLOSED'); end if; return v_c;
end $$;
create or replace function portal_ticket_create(p_slug text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug); v_name text := btrim(coalesce(p ->> 'name', '')); v_email text := lower(btrim(coalesce(p ->> 'email', ''))); v_subject text := btrim(coalesce(p ->> 'subject', '')); v_msg text := btrim(coalesce(p ->> 'message', ''));
  v_n int; v_id uuid; v_tok text := replace(gen_random_uuid()::text, '-', ''); v_contact uuid; v_account uuid; v_cnt int;
begin
  if v_name = '' or length(v_name) > 120 then perform err('INVALID_INPUT', 'name'); end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(v_email) > 200 then perform err('INVALID_INPUT', 'email'); end if;
  if v_subject = '' or length(v_subject) > 200 then perform err('INVALID_INPUT', 'subject'); end if;
  if v_msg = '' or length(v_msg) > 5000 then perform err('INVALID_INPUT', 'message'); end if;
  select count(*) into v_cnt from ticket where company_id = v_c and portal_token is not null and created_at > now() - interval '1 hour'; if v_cnt >= 200 then perform err('RATE_LIMITED'); end if;
  select count(*) into v_cnt from ticket where company_id = v_c and requester_email = v_email and portal_token is not null and created_at > now() - interval '1 day'; if v_cnt >= 5 then perform err('RATE_LIMITED'); end if;
  select count(*), min(id::text)::uuid, min(account_id::text)::uuid into v_cnt, v_contact, v_account from contact where company_id = v_c and lower(email) = v_email and anonymised_at is null; if v_cnt <> 1 then v_contact := null; v_account := null; end if;
  insert into desk_setting (company_id, next_number) values (v_c, 2) on conflict (company_id) do update set next_number = desk_setting.next_number + 1 returning next_number - 1 into v_n;
  insert into ticket (company_id, number, subject, description, priority, category, account_id, contact_id, due_at, requester_name, requester_email, portal_token)
    values (v_c, v_n, v_subject, v_msg, 'normal', 'Portal', v_account, v_contact, now() + desk_sla(v_c, 'normal'), v_name, v_email, v_tok) returning id into v_id;
  insert into email_event (company_id, kind, to_email, payload) values (v_c, 'ticket_received', v_email, jsonb_build_object('slug', lower(p_slug), 'number', v_n, 'token', v_tok, 'subject', v_subject));
  return jsonb_build_object('number', v_n, 'token', v_tok);
end $$;
create or replace function portal_ticket_status(p_slug text, p_number int, p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug); t ticket;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into t from ticket where company_id = v_c and number = p_number and portal_token = p_token; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('number', t.number, 'subject', t.subject, 'status', t.status, 'created_at', t.created_at, 'message', t.description,
    'replies', coalesce((select jsonb_agg(jsonb_build_object('from_customer', c.from_customer, 'body', c.body, 'created_at', c.created_at) order by c.created_at) from ticket_comment c where c.ticket_id = t.id and not c.internal), '[]'));
end $$;
create or replace function portal_ticket_reply(p_slug text, p_number int, p_token text, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug); t ticket; v_body text := btrim(coalesce(p_body, '')); v_cnt int;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into t from ticket where company_id = v_c and number = p_number and portal_token = p_token for update; if not found then perform err('NOT_FOUND'); end if;
  if t.status = 'closed' then perform err('TICKET_CLOSED'); end if;
  if v_body = '' or length(v_body) > 5000 then perform err('INVALID_INPUT', 'body'); end if;
  select count(*) into v_cnt from ticket_comment where ticket_id = t.id and from_customer and created_at > now() - interval '1 day'; if v_cnt >= 20 then perform err('RATE_LIMITED'); end if;
  insert into ticket_comment (ticket_id, company_id, author_id, body, internal, from_customer) values (t.id, v_c, null, v_body, false, true);
  update ticket set status = case when status in ('resolved', 'pending') then 'open' else status end, resolved_at = case when status in ('resolved', 'pending') then null else resolved_at end, updated_at = now() where id = t.id;
  if t.owner_id is not null then insert into notification (company_id, user_id, kind, payload) values (v_c, t.owner_id, 'ticket_reply', jsonb_build_object('ticket_id', t.id, 'number', t.number)); end if;
end $$;
-- when staff answer in public, the customer is told (with their private link)
create or replace function ticket_reply_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare t ticket; v_slug text;
begin
  if new.internal or new.from_customer or new.author_id is null then return new; end if;
  select * into t from ticket where id = new.ticket_id; if t.requester_email = '' or t.portal_token is null then return new; end if;
  select portal_slug into v_slug from desk_setting where company_id = new.company_id and portal_enabled; if v_slug is null then return new; end if;
  insert into email_event (company_id, kind, to_email, payload) values (new.company_id, 'ticket_reply', t.requester_email, jsonb_build_object('slug', v_slug, 'number', t.number, 'token', t.portal_token, 'subject', t.subject, 'body', left(new.body, 1500)));
  return new;
end $$;
create trigger ticket_comment_notify after insert on ticket_comment for each row execute function ticket_reply_notify();
revoke all on function portal_company(text), ticket_reply_notify() from public, anon, authenticated;
revoke all on function desk_portal(), desk_portal_save(boolean, text), portal_ticket_create(text, jsonb), portal_ticket_status(text, int, text), portal_ticket_reply(text, int, text, text) from public;
grant execute on function desk_portal(), desk_portal_save(boolean, text) to authenticated;
grant execute on function portal_ticket_create(text, jsonb), portal_ticket_status(text, int, text), portal_ticket_reply(text, int, text, text) to anon, authenticated;
