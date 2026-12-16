-- Customers can attach files to their request on the public help page (using their private link). The server checks the type and size and stores the bytes;
-- the database checks the link, that the ticket is still open and that the customer has not sent too many files today.
create or replace function portal_ticket_file_target(p_slug text, p_number int, p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug); t ticket;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into t from ticket where company_id = v_c and number = p_number and portal_token = p_token; if not found then perform err('NOT_FOUND'); end if;
  if t.status = 'closed' then perform err('TICKET_CLOSED'); end if;
  if (select count(*) from attachment where parent_type = 'ticket' and parent_id = t.id and uploaded_by is null and created_at > now() - interval '1 day') >= 10 then perform err('RATE_LIMITED'); end if;
  return jsonb_build_object('company_id', v_c, 'ticket_id', t.id);
end $$;
revoke all on function portal_ticket_file_target(text, int, text) from public, anon, authenticated; grant execute on function portal_ticket_file_target(text, int, text) to service_role;

-- the customer sees the names of the files they (or their emails) added, never staff files
create or replace function portal_ticket_status(p_slug text, p_number int, p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_c uuid := portal_company(p_slug); t ticket;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform err('NOT_FOUND'); end if;
  select * into t from ticket where company_id = v_c and number = p_number and portal_token = p_token; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('number', t.number, 'subject', t.subject, 'status', t.status, 'created_at', t.created_at, 'message', t.description,
    'replies', coalesce((select jsonb_agg(jsonb_build_object('from_customer', c.from_customer, 'body', c.body, 'created_at', c.created_at) order by c.created_at) from ticket_comment c where c.ticket_id = t.id and not c.internal), '[]'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('name', a.name, 'size', a.size_bytes, 'created_at', a.created_at) order by a.created_at) from attachment a where a.parent_type = 'ticket' and a.parent_id = t.id and a.uploaded_by is null), '[]'));
end $$;
