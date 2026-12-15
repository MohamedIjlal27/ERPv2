-- Files that arrive with a customer's email join the ticket the email created or answered (the server checks type and size and stores the bytes).
create or replace function email_inbound_ticket(p_company uuid, p_message_id text) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select id from ticket where company_id = p_company and source_message_id = p_message_id),
                  (select c.ticket_id from ticket_comment c where c.company_id = p_company and c.source_message_id = p_message_id limit 1))
$$;
create or replace function inbound_attachment_add(p_company uuid, p_ticket uuid, p_name text, p_mime text, p_size int, p_sha text, p_key text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from ticket where id = p_ticket and company_id = p_company) then perform err('NOT_FOUND'); end if;
  if (select count(*) from attachment where parent_type = 'ticket' and parent_id = p_ticket) >= 50 then perform err('TOO_MANY_FILES'); end if;
  begin insert into attachment (company_id, parent_type, parent_id, name, mime, size_bytes, sha256, storage_key, uploaded_by) values (p_company, 'ticket', p_ticket, left(btrim(p_name), 200), p_mime, p_size, p_sha, p_key, null) returning id into v_id;
  exception when check_violation or unique_violation then perform err('INVALID_INPUT', 'file'); end;
  return v_id;
end $$;
revoke all on function email_inbound_ticket(uuid, text), inbound_attachment_add(uuid, uuid, text, text, int, text, text) from public, anon, authenticated;
grant execute on function email_inbound_ticket(uuid, text), inbound_attachment_add(uuid, uuid, text, text, int, text, text) to service_role;
