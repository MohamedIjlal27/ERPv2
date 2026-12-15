-- A self-check an administrator can run any time (and the server runs daily): things that should never be true, and queues that are stuck.
create or replace function system_check() returns table (name text, ok boolean, n int, detail text) language plpgsql stable security definer set search_path = public as $$
declare v uuid := current_company(); x int;
begin
  if v is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select count(*) into x from (select e.id from journal_entry e join journal_line l on l.entry_id = e.id where e.company_id = v group by e.id having sum(l.debit_fils) <> sum(l.credit_fils)) q;
  return query select 'ledger_balanced', x = 0, x, 'Ledger entries whose debits and credits differ';
  select count(*) into x from email_event where company_id = v and ((status = 'queued' and next_try_at < now() - interval '1 hour') or (status = 'failed' and created_at > now() - interval '1 day'));
  return query select 'emails_flowing', x = 0, x, 'Emails stuck in the queue or failed in the last day';
  select count(*) into x from webhook_delivery where company_id = v and status = 'failed' and created_at > now() - interval '1 day';
  return query select 'webhooks_delivering', x = 0, x, 'Webhook deliveries that failed in the last day';
  select count(*) into x from integration_event where company_id = v and (status = 'failed' or (status = 'queued' and created_at < now() - interval '1 hour'));
  return query select 'integrations_flowing', x = 0, x, 'Integration events that failed or are waiting more than an hour';
  select count(*) into x from inventory i where i.company_id = v and i.on_hand < coalesce((select sum(s.qty) from stock_location s where s.variant_id = i.variant_id), 0);
  return query select 'stock_split_valid', x = 0, x, 'Items whose extra warehouses hold more than the company owns';
  select count(*) into x from shop_order where company_id = v and status = 'paid' and stock_state = 'released';
  return query select 'paid_orders_have_stock', x = 0, x, 'Paid orders whose stock was released';
end $$;
revoke all on function system_check() from public, anon; grant execute on function system_check() to authenticated;
