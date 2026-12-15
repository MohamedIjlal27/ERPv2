-- Help desk: when a ticket passes its reply-by time without being resolved, its owner (or every administrator, if it has no owner) gets one in-app notice and one email.
alter table ticket add column breach_notified_at timestamptz;
create or replace function ticket_reset_breach() returns trigger language plpgsql as $$
begin if new.due_at is distinct from old.due_at then new.breach_notified_at := null; end if; return new; end $$;
create trigger ticket_breach_reset before update of due_at on ticket for each row execute function ticket_reset_breach();
create or replace function desk_breach_sweep() returns int language plpgsql security definer set search_path = public as $$
declare t ticket; u record; n int := 0;
begin
  for t in select * from ticket where status in ('open', 'pending') and due_at < now() and breach_notified_at is null and not company_closed(company_id, 'desk') order by due_at limit 200 for update skip locked loop
    for u in select id, email from user_profile where company_id = t.company_id and active and ((t.owner_id is not null and id = t.owner_id) or (t.owner_id is null and is_admin)) loop
      insert into notification (company_id, user_id, kind, payload) values (t.company_id, u.id, 'ticket_breach', jsonb_build_object('ticket_id', t.id, 'number', t.number));
      if u.email ~ '^[^[:space:]@]+@[^[:space:]@]+$' then
        insert into email_event (company_id, kind, to_email, payload) values (t.company_id, 'automation', u.email, jsonb_build_object('subject', format('Ticket #%s is past its reply-by time / تجاوزت التذكرة #%s وقت الرد', t.number, t.number),
          'body', format(E'Ticket #%s "%s" (%s priority) was due %s and is still %s.\nالتذكرة #%s "%s" تجاوزت وقت الرد وما زالت مفتوحة.', t.number, left(t.subject, 120), t.priority, to_char(t.due_at at time zone 'Asia/Dubai', 'YYYY-MM-DD HH24:MI'), t.status, t.number, left(t.subject, 120))));
      end if;
    end loop;
    update ticket set breach_notified_at = now() where id = t.id; n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function desk_breach_sweep(), ticket_reset_breach() from public, anon, authenticated; grant execute on function desk_breach_sweep() to service_role;
