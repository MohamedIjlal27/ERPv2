-- 1) An outbox of emails to send (order updates, automation). The database decides WHEN a message is due, in the same transaction as the change;
--    the server renders and delivers it, retrying on failure. 2) Automation rules: "when this happens to a record and these conditions hold, do this".

create table email_event (
  id bigint generated always as identity primary key, company_id uuid not null references company(id) on delete cascade,
  kind text not null check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready')),
  to_email text not null check (to_email ~ '^[^[:space:]@]+@[^[:space:]@]+$' and length(to_email) <= 254), payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')), attempts int not null default 0, next_try_at timestamptz not null default now(),
  last_error text, created_at timestamptz not null default now(), sent_at timestamptz
);
create index email_event_due on email_event (next_try_at) where status = 'queued';
alter table email_event enable row level security;
revoke all on email_event from anon, authenticated;
-- administrators see the log (not the message text), nobody edits it
create view email_event_v as select id, kind, to_email, status, attempts, last_error, created_at, sent_at from email_event where company_id = current_company() and is_admin();
grant select on email_event_v to authenticated;

-- customer emails when an order moves (the customer's address is only used for their own order; erased customers get nothing)
create or replace function order_email_enqueue() returns trigger language plpgsql security definer set search_path = public as $$
declare v_email text; v_kind text;
begin
  v_kind := case new.kind when 'paid' then 'order_paid' when 'shipped' then 'order_shipped' when 'delivered' then 'order_delivered' when 'cancelled' then 'order_cancelled'
    when 'refunded' then 'order_refunded' when 'partial_refund' then 'order_partial_refund' else null end;
  if v_kind is null then return new; end if;
  select c.email into v_email from shop_order o join shop_customer c on c.id = o.customer_id where o.id = new.order_id and c.anonymised_at is null;
  if v_email is null or v_email like '%@invalid.example' then return new; end if;
  insert into email_event (company_id, kind, to_email, payload) values (new.company_id, v_kind, v_email, jsonb_build_object('order_id', new.order_id, 'note', new.note));
  return new;
end $$;
create trigger order_event_email after insert on order_event for each row execute function order_email_enqueue();

-- ---------------------------------------------------------------- automation
create table automation_rule (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100), active boolean not null default true,
  trigger text not null check (trigger in ('lead_created', 'opportunity_created', 'opportunity_stage_changed')),
  conditions jsonb not null default '[]' check (jsonb_typeof(conditions) = 'array' and jsonb_array_length(conditions) <= 10),
  action text not null check (action in ('create_task', 'set_field', 'send_email')), params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  version int not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on automation_rule (company_id, trigger) where active;
create table automation_run (id bigint generated always as identity primary key, company_id uuid not null, rule_id uuid, rule_name text not null, record_type text not null, record_id uuid not null, ok boolean not null, detail text not null default '', at timestamptz not null default now());
create index on automation_run (company_id, at desc);
alter table automation_rule enable row level security; alter table automation_run enable row level security;
revoke all on automation_rule, automation_run from anon, authenticated;
create view automation_rule_v as select * from automation_rule where company_id = current_company() and is_admin();
create view automation_run_v as select * from automation_run where company_id = current_company() and is_admin();
grant select on automation_rule_v, automation_run_v to authenticated;
create trigger aud_automation after insert or update or delete on automation_rule for each row execute function audit_row('automation_rule');

create or replace function automation_cond_ok(p_row jsonb, p_conds jsonb) returns boolean language plpgsql immutable as $$
declare c jsonb; v text; w text; ok boolean;
begin
  for c in select * from jsonb_array_elements(p_conds) loop
    v := p_row ->> (c ->> 'field'); w := c ->> 'value';
    ok := case c ->> 'op'
      when 'eq' then lower(coalesce(v, '')) = lower(coalesce(w, '')) when 'neq' then lower(coalesce(v, '')) <> lower(coalesce(w, ''))
      when 'contains' then position(lower(coalesce(w, '')) in lower(coalesce(v, ''))) > 0
      when 'gt' then v ~ '^-?[0-9.]+$' and w ~ '^-?[0-9.]+$' and v::numeric > w::numeric when 'lt' then v ~ '^-?[0-9.]+$' and w ~ '^-?[0-9.]+$' and v::numeric < w::numeric
      when 'empty' then coalesce(v, '') = '' when 'not_empty' then coalesce(v, '') <> '' else false end;
    if not coalesce(ok, false) then return false; end if;
  end loop;
  return true;
end $$;
create or replace function automation_render(p_text text, p_row jsonb) returns text language plpgsql immutable as $$
declare k text; out text := p_text;
begin
  for k in select jsonb_object_keys(p_row) loop
    if jsonb_typeof(p_row -> k) in ('string', 'number') then out := replace(out, '{{' || k || '}}', left(coalesce(p_row ->> k, ''), 200)); end if;
  end loop;
  return regexp_replace(out, '\{\{[a-z_]+\}\}', '', 'g');
end $$;

create or replace function automation_fire(p_trigger text, p_company uuid, p_type text, p_row jsonb) returns void language plpgsql security definer set search_path = public as $$
declare r automation_rule; v_id uuid := (p_row ->> 'id')::uuid; v_detail text; v_to text; v_owner uuid := nullif(p_row ->> 'owner_id', '')::uuid;
begin
  if current_setting('suite.automation', true) = 'on' then return; end if;     -- an automation never starts another
  for r in select * from automation_rule where company_id = p_company and active and trigger = p_trigger order by created_at loop
    if not automation_cond_ok(p_row, r.conditions) then continue; end if;
    begin
      if r.action = 'create_task' then
        insert into activity (company_id, owner_id, kind, subject, due_date, related_type, related_id, description, idempotency_key)
          values (p_company, v_owner, coalesce(nullif(r.params ->> 'kind', ''), 'task'), left(automation_render(r.params ->> 'subject', p_row), 200), current_date + coalesce((r.params ->> 'due_in_days')::int, 0),
                  p_type, v_id, 'Created by the rule: ' || r.name, 'auto:' || r.id || ':' || v_id || ':' || coalesce(p_row ->> 'stage_id', ''));
        v_detail := 'task created';
      elsif r.action = 'set_field' then
        perform set_config('suite.automation', 'on', true);
        execute format('update %I set %I = $1 where id = $2 and company_id = $3', p_type, r.params ->> 'field') using r.params ->> 'value', v_id, p_company;
        perform set_config('suite.automation', 'off', true); v_detail := format('%s set to %s', r.params ->> 'field', r.params ->> 'value');
      else
        v_to := case when r.params ->> 'to' = 'owner' then (select email from user_profile where id = v_owner and active) else r.params ->> 'address' end;
        if v_to is null then raise exception 'no recipient'; end if;
        insert into email_event (company_id, kind, to_email, payload) values (p_company, 'automation', v_to, jsonb_build_object('subject', left(automation_render(r.params ->> 'subject', p_row), 200), 'body', left(automation_render(r.params ->> 'body', p_row), 4000)));
        v_detail := 'email queued';
      end if;
      insert into automation_run (company_id, rule_id, rule_name, record_type, record_id, ok, detail) values (p_company, r.id, r.name, p_type, v_id, true, v_detail);
    exception when others then
      perform set_config('suite.automation', 'off', true);
      insert into automation_run (company_id, rule_id, rule_name, record_type, record_id, ok, detail) values (p_company, r.id, r.name, p_type, v_id, false, left(sqlerrm, 200));
    end;
  end loop;
end $$;

create or replace function trg_lead_automation() returns trigger language plpgsql security definer set search_path = public as $$
begin perform automation_fire('lead_created', new.company_id, 'lead', to_jsonb(new)); return new; end $$;
create or replace function trg_opp_automation() returns trigger language plpgsql security definer set search_path = public as $$
declare v_row jsonb;
begin
  if tg_op = 'UPDATE' and new.stage_id is not distinct from old.stage_id then return new; end if;
  v_row := to_jsonb(new) || jsonb_build_object('stage_name', (select name_en from stage_def where id = new.stage_id));
  perform automation_fire(case when tg_op = 'INSERT' then 'opportunity_created' else 'opportunity_stage_changed' end, new.company_id, 'opportunity', v_row); return new;
end $$;
create trigger lead_automation after insert on lead for each row execute function trg_lead_automation();
create trigger opp_automation after insert or update of stage_id on opportunity for each row execute function trg_opp_automation();

-- administrators only
create or replace function automation_rule_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v automation_rule; c jsonb; v_obj text; v_field text;
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_id is null then v := row(gen_random_uuid(), current_company(), '', true, 'lead_created', '[]', 'create_task', '{}', 1, now(), now())::automation_rule;
  else select * into v from automation_rule where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if; end if;
  v.name := coalesce(btrim(p ->> 'name'), v.name); v.active := coalesce((p ->> 'active')::boolean, v.active); v.trigger := coalesce(p ->> 'trigger', v.trigger);
  v.conditions := coalesce(p -> 'conditions', v.conditions); v.action := coalesce(p ->> 'action', v.action); v.params := coalesce(p -> 'params', v.params);
  if p_id is null and (select count(*) from automation_rule where company_id = current_company()) >= 50 then perform err('TOO_MANY_RULES'); end if;
  v_obj := case when v.trigger = 'lead_created' then 'lead' else 'opportunity' end;
  for c in select * from jsonb_array_elements(v.conditions) loop
    if (c ->> 'field') !~ '^[a-z_]{1,40}$' or (c ->> 'op') not in ('eq', 'neq', 'contains', 'gt', 'lt', 'empty', 'not_empty') then perform err('INVALID_INPUT', 'conditions'); end if;
  end loop;
  if v.action = 'create_task' then
    if btrim(coalesce(v.params ->> 'subject', '')) = '' or coalesce((v.params ->> 'due_in_days')::int, 0) not between 0 and 365 or coalesce(v.params ->> 'kind', 'task') not in ('task', 'call') then perform err('INVALID_INPUT', 'params'); end if;
  elsif v.action = 'set_field' then
    v_field := v.params ->> 'field';
    if not ((v_obj = 'lead' and v_field in ('status', 'rating', 'source')) or (v_obj = 'opportunity' and v_field in ('next_step', 'type'))) or v.params ->> 'value' is null then perform err('INVALID_INPUT', 'params'); end if;
  else
    if btrim(coalesce(v.params ->> 'subject', '')) = '' or length(coalesce(v.params ->> 'body', '')) > 4000 or coalesce(v.params ->> 'to', '') not in ('owner', 'address')
       or (v.params ->> 'to' = 'address' and coalesce(v.params ->> 'address', '') !~ '^[^[:space:]@]+@[^[:space:]@]+$') then perform err('INVALID_INPUT', 'params'); end if;
  end if;
  begin
    if p_id is null then insert into automation_rule (id, company_id, name, active, trigger, conditions, action, params) values (v.id, v.company_id, v.name, v.active, v.trigger, v.conditions, v.action, v.params);
    else update automation_rule set name = v.name, active = v.active, trigger = v.trigger, conditions = v.conditions, action = v.action, params = v.params, version = version + 1, updated_at = now() where id = p_id; end if;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return v.id;
end $$;
create or replace function automation_rule_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from automation_rule where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;
revoke all on function order_email_enqueue(), automation_cond_ok(jsonb, jsonb), automation_render(text, jsonb), automation_fire(text, uuid, text, jsonb), trg_lead_automation(), trg_opp_automation(), automation_rule_save(uuid, jsonb), automation_rule_delete(uuid) from public, anon, authenticated;
grant execute on function automation_rule_save(uuid, jsonb), automation_rule_delete(uuid) to authenticated;
