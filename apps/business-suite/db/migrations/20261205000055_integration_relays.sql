-- Outbound integrations as a queue: when a connection is switched to live mode, business events (new lead, deal won, paid order, paid invoice) are queued for the Node server,
-- which posts them to the relay you configured (Slack incoming webhook, a WhatsApp or accounting gateway, a calendar gateway). Off by default; nothing is queued for a connection that is not live.
create table integration_event (id bigint generated always as identity primary key, company_id uuid not null references company(id) on delete cascade, provider text not null check (provider in ('sms', 'whatsapp', 'email', 'calendar', 'payments', 'slack', 'accounting', 'ads')),
  event text not null check (length(event) between 1 and 60), payload jsonb not null default '{}', status text not null default 'queued' check (status in ('queued', 'sent', 'failed')), attempts int not null default 0, last_error text,
  created_at timestamptz not null default now(), sent_at timestamptz);
create index on integration_event (status, id);
alter table integration_event enable row level security; revoke all on integration_event from anon, authenticated;
create view integration_event_v as select id, provider, event, status, attempts, last_error, created_at, sent_at from integration_event where company_id = current_company() and is_admin();
grant select on integration_event_v to authenticated;
create or replace function integration_emit(p_company uuid, p_event text, p_payload jsonb) returns void language sql security definer set search_path = public as $$
  insert into integration_event (company_id, provider, event, payload) select c.company_id, c.provider, p_event, p_payload from integration_conn c where c.company_id = p_company and c.live
    and ((c.provider = 'slack' and p_event in ('lead.created', 'opportunity.won', 'order.paid', 'invoice.paid')) or (c.provider = 'accounting' and p_event in ('invoice.paid', 'order.paid')) or (c.provider = 'ads' and p_event = 'lead.created'))
$$;
create or replace function webhook_queue(p_company uuid, p_event text, p_payload jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into webhook_delivery (company_id, webhook_id, event, payload, signature) select w.company_id, w.id, p_event, p_payload, encode(sha256(convert_to(w.secret || p_payload::text, 'UTF8')), 'hex') from webhook w where w.company_id = p_company and w.active and p_event = any(w.events);
  perform integration_emit(p_company, p_event, p_payload);
end $$;
create or replace function integration_order_paid() returns trigger language plpgsql security definer set search_path = public as $$
declare o shop_order;
begin if new.kind = 'paid' then select * into o from shop_order where id = new.order_id; perform integration_emit(new.company_id, 'order.paid', jsonb_build_object('id', o.id, 'number', o.number, 'total_fils', o.total_fils)); end if; return new; end $$;
create trigger order_event_integration after insert on order_event for each row execute function integration_order_paid();
create or replace function integration_invoice_paid() returns trigger language plpgsql security definer set search_path = public as $$
begin if new.status = 'paid' and old.status is distinct from 'paid' then perform integration_emit(new.company_id, 'invoice.paid', jsonb_build_object('id', new.id, 'number', new.number, 'total_fils', new.total_fils)); end if; return new; end $$;
create trigger invoice_integration after update of status on invoice for each row execute function integration_invoice_paid();
revoke all on function integration_emit(uuid, text, jsonb), integration_order_paid(), integration_invoice_paid() from public, anon, authenticated;
create or replace function integration_claim(p_limit int default 20) returns table (id bigint, company_id uuid, provider text, event text, payload jsonb, attempts int) language sql security definer set search_path = public as $$
  update integration_event m set attempts = attempts + 1 where m.id in (select s.id from integration_event s where s.status = 'queued' and s.attempts < 5 order by s.id limit least(p_limit, 50) for update skip locked) returning m.id, m.company_id, m.provider, m.event, m.payload, m.attempts
$$;
create or replace function integration_done(p_id bigint, p_ok boolean, p_error text default null) returns void language sql security definer set search_path = public as $$
  update integration_event set status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'queued' end, last_error = left(p_error, 200), sent_at = case when p_ok then now() end where id = p_id
$$;
revoke all on function integration_claim(int), integration_done(bigint, boolean, text) from public, anon, authenticated; grant execute on function integration_claim(int), integration_done(bigint, boolean, text) to service_role;
