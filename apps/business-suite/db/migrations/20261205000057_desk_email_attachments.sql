-- Help desk, back end: customers can open and answer tickets by email, and staff can attach files to a ticket.
alter table ticket add column source_message_id text; alter table ticket_comment add column source_message_id text;
create unique index ticket_source_msg on ticket (company_id, source_message_id) where source_message_id is not null;
create unique index ticket_comment_source_msg on ticket_comment (ticket_id, source_message_id) where source_message_id is not null;

alter table attachment drop constraint attachment_parent_type_check;
alter table attachment add constraint attachment_parent_type_check check (parent_type in ('lead', 'account', 'contact', 'opportunity', 'quote', 'hr_document', 'shop_product', 'hr_expense', 'ticket'));
create or replace function attachment_visible(p_type text, p_id uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null then return false; end if;
  return case p_type
    when 'lead' then exists (select 1 from lead_v where id = p_id) when 'account' then exists (select 1 from account_v where id = p_id)
    when 'contact' then exists (select 1 from contact_v where id = p_id) when 'opportunity' then exists (select 1 from opportunity_v where id = p_id)
    when 'quote' then exists (select 1 from quote_v where id = p_id) when 'hr_document' then exists (select 1 from hr_document_v where id = p_id)
    when 'hr_expense' then exists (select 1 from expense_claim_v where id = p_id) when 'ticket' then exists (select 1 from ticket_v where id = p_id)
    when 'shop_product' then (is_admin() or has_perm('shop_catalog', 'read')) and exists (select 1 from shop_product where id = p_id and company_id = current_company())
    else false end;
end $$;

-- inbound mail: help+<company id>@ opens a ticket; a subject with [Ticket #n] from the person who opened it is added to that ticket as their reply; anything else is logged on the CRM record as before
create or replace function email_inbound(p_company uuid, p_from text, p_to text, p_subject text, p_body text, p_message_id text) returns text language plpgsql security definer set search_path = public as $$
declare f text := lower(btrim(regexp_replace(coalesce(p_from, ''), '^.*<([^>]+)>.*$', '\1'))); nm text := btrim(regexp_replace(coalesce(p_from, ''), '\s*<[^>]*>\s*$', '')); t text; i uuid; mid text := left(btrim(coalesce(p_message_id, '')), 250);
  tk ticket; v_n int; v_cnt int; v_contact uuid; v_account uuid; v_subj text := left(btrim(coalesce(p_subject, '')), 200); v_body text := left(btrim(coalesce(p_body, '')), 5000); v_num int := nullif((regexp_match(coalesce(p_subject, ''), '\[Ticket #([0-9]{1,9})\]', 'i'))[1], '')::int;
begin
  if not exists (select 1 from company where id = p_company) or mid = '' then perform err('INVALID_INPUT', 'values'); end if;
  if v_num is not null then
    select * into tk from ticket where company_id = p_company and number = v_num and requester_email = f for update;
    if found and tk.status <> 'closed' and v_body <> '' then
      insert into ticket_comment (ticket_id, company_id, author_id, body, internal, from_customer, source_message_id) values (tk.id, p_company, null, v_body, false, true, mid) on conflict do nothing;
      if found then
        update ticket set status = case when status in ('resolved', 'pending') then 'open' else status end, resolved_at = case when status in ('resolved', 'pending') then null else resolved_at end, updated_at = now() where id = tk.id;
        if tk.owner_id is not null then insert into notification (company_id, user_id, kind, payload) values (p_company, tk.owner_id, 'ticket_reply', jsonb_build_object('ticket_id', tk.id, 'number', tk.number)); end if;
      end if;
      return 'ticket_reply';
    end if;
  end if;
  if coalesce(p_to, '') ~* 'help\+[0-9a-f-]{36}@' and v_subj <> '' and v_body <> '' and f ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    if exists (select 1 from ticket where company_id = p_company and source_message_id = mid) then return 'ticket'; end if;
    select count(*) into v_cnt from ticket where company_id = p_company and requester_email = f and created_at > now() - interval '1 day'; if v_cnt >= 5 then return 'ignored'; end if;
    select count(*), min(id::text)::uuid, min(account_id::text)::uuid into v_cnt, v_contact, v_account from contact where company_id = p_company and lower(email) = f and anonymised_at is null; if v_cnt <> 1 then v_contact := null; v_account := null; end if;
    insert into desk_setting (company_id, next_number) values (p_company, 2) on conflict (company_id) do update set next_number = desk_setting.next_number + 1 returning next_number - 1 into v_n;
    insert into ticket (company_id, number, subject, description, priority, category, account_id, contact_id, due_at, requester_name, requester_email, portal_token, source_message_id)
      values (p_company, v_n, v_subj, v_body, 'normal', 'Email', v_account, v_contact, now() + desk_sla(p_company, 'normal'), left(coalesce(nullif(nm, ''), f), 120), f, replace(gen_random_uuid()::text, '-', ''), mid);
    insert into email_event (company_id, kind, to_email, payload) values (p_company, 'ticket_received', f, jsonb_build_object('slug', coalesce((select portal_slug from desk_setting where company_id = p_company and portal_enabled), ''), 'number', v_n, 'token', (select portal_token from ticket where company_id = p_company and number = v_n), 'subject', v_subj));
    return 'ticket';
  end if;
  select 'contact', c.id into t, i from contact c where c.company_id = p_company and lower(c.email) = f limit 1;
  if i is null then select 'lead', l.id into t, i from lead l where l.company_id = p_company and lower(l.email) = f and l.converted_at is null limit 1; end if;
  insert into email_log (company_id, related_type, related_id, direction, from_addr, to_addr, subject, body, message_id, matched) values (p_company, t, i, 'in', left(f, 254), left(coalesce(p_to, ''), 254), left(coalesce(p_subject, ''), 250), left(coalesce(p_body, ''), 20000), mid, i is not null)
  on conflict (company_id, message_id) do nothing;
  return case when i is not null then 'matched' else 'unmatched' end;
end $$;
revoke all on function email_inbound(uuid, text, text, text, text, text) from public, anon, authenticated; grant execute on function email_inbound(uuid, text, text, text, text, text) to service_role;
