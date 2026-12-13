-- Approval processes: rules say when a quote needs a person's approval (a big discount or a big total); the request locks the quote while pending, an approver who is not the requester decides,
-- and a quote that needs approval cannot be sent until an approval for its current version exists. Changing a quote after approval needs a new approval.
create table approval_rule (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, name text not null check (length(btrim(name)) between 1 and 80), object text not null default 'quote' check (object = 'quote'),
  min_discount_bp int check (min_discount_bp between 1 and 10000), min_total_fils bigint check (min_total_fils > 0), approver_kind text not null check (approver_kind in ('manager', 'admin', 'user')),
  approver_user_id uuid references user_profile(id) on delete set null, active boolean not null default true, version int not null default 1, created_at timestamptz not null default now(),
  check (min_discount_bp is not null or min_total_fils is not null), check (approver_kind <> 'user' or approver_user_id is not null)
);
create unique index approval_rule_name_ci on approval_rule (company_id, lower(btrim(name)));
create table approval_request (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, rule_id uuid references approval_rule(id) on delete set null, object text not null check (object = 'quote'), record_id uuid not null,
  quote_version int not null, requested_by uuid not null references user_profile(id) on delete cascade, reason text not null default '' check (length(reason) <= 500), status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'recalled')),
  decided_by uuid references user_profile(id) on delete set null, decided_at timestamptz, decision_note text not null default '' check (length(decision_note) <= 500), created_at timestamptz not null default now()
);
create index on approval_request (company_id, status); create index on approval_request (object, record_id);
alter table approval_rule enable row level security; alter table approval_request enable row level security; revoke all on approval_rule, approval_request from anon, authenticated;
create trigger aud_approval_rule after insert or update or delete on approval_rule for each row execute function audit_row('approval_rule');
create trigger aud_approval_request after insert or update on approval_request for each row execute function audit_row('approval_request');
create view approval_rule_v as select r.id, r.company_id, r.name, r.object, r.min_discount_bp, r.min_total_fils, r.approver_kind, r.approver_user_id, r.active, r.version from approval_rule r where r.company_id = current_company() and (is_admin() or has_perm('quote', 'read'));

create or replace function quote_needs_approval(p_quote uuid) returns uuid language sql stable security definer set search_path = public as $$
  select r.id from approval_rule r join quote q on q.company_id = r.company_id where q.id = p_quote and r.active and (
    (r.min_discount_bp is not null and greatest(q.discount_bp, coalesce((select max(discount_bp) from quote_line l where l.quote_id = q.id), 0)) >= r.min_discount_bp)
    or (r.min_total_fils is not null and q.grand_total >= r.min_total_fils))
  order by r.min_discount_bp desc nulls last, r.created_at limit 1
$$;
-- may the signed-in person decide this request: an administrator, the named person, or someone above the requester in the role tree; never the requester
create or replace function approval_can_decide(p_rule uuid, p_requester uuid) returns boolean language sql stable security definer set search_path = public as $$
  select current_profile_id() is distinct from p_requester and (is_admin() or exists (
    select 1 from approval_rule r where r.id = p_rule and ((r.approver_kind = 'user' and r.approver_user_id = current_profile_id()) or (r.approver_kind = 'manager' and exists (
      select 1 from user_profile me join role_closure rc on rc.ancestor_id = me.role_id join user_profile rq on rq.role_id = rc.descendant_id
      where me.id = current_profile_id() and rq.id = p_requester and rc.descendant_id <> me.role_id)))))
$$;
create view approval_request_v as select a.id, a.company_id, a.rule_id, a.object, a.record_id, a.quote_version, a.requested_by, a.reason, a.status, a.decided_by, a.decided_at, a.decision_note, a.created_at,
  q.number as record_label, q.grand_total as amount_fils, greatest(q.discount_bp, coalesce((select max(l.discount_bp) from quote_line l where l.quote_id = q.id), 0)) as discount_bp, r.name as rule_name,
  (a.status = 'pending' and approval_can_decide(a.rule_id, a.requested_by)) as can_decide
  from approval_request a join quote q on q.id = a.record_id left join approval_rule r on r.id = a.rule_id
  where a.company_id = current_company() and (a.requested_by = current_profile_id() or is_admin() or approval_can_decide(a.rule_id, a.requested_by));
grant select on approval_rule_v, approval_request_v to authenticated;

create or replace function approval_rule_save(p_id uuid, p_name text, p_min_discount_bp int, p_min_total bigint, p_kind text, p_user uuid, p_active boolean) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); v_id uuid := p_id;
begin
  if v_cid is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  if btrim(coalesce(p_name, '')) = '' or length(btrim(p_name)) > 80 then perform err('INVALID_INPUT', 'name'); end if;
  if p_min_discount_bp is null and p_min_total is null then perform err('INVALID_INPUT', 'threshold'); end if;
  if p_min_discount_bp is not null and p_min_discount_bp not between 1 and 10000 then perform err('INVALID_INPUT', 'discount'); end if;
  if p_min_total is not null and p_min_total <= 0 then perform err('INVALID_INPUT', 'total'); end if;
  if p_kind not in ('manager', 'admin', 'user') or (p_kind = 'user' and not exists (select 1 from user_profile where id = p_user and company_id = v_cid and active)) then perform err('INVALID_INPUT', 'approver'); end if;
  begin
    if p_id is null then insert into approval_rule (company_id, name, min_discount_bp, min_total_fils, approver_kind, approver_user_id, active) values (v_cid, btrim(p_name), p_min_discount_bp, p_min_total, p_kind, case when p_kind = 'user' then p_user end, coalesce(p_active, true)) returning id into v_id;
    else update approval_rule set name = btrim(p_name), min_discount_bp = p_min_discount_bp, min_total_fils = p_min_total, approver_kind = p_kind, approver_user_id = case when p_kind = 'user' then p_user end, active = coalesce(p_active, active), version = version + 1 where id = p_id and company_id = v_cid;
      if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); end;
  return v_id;
end $$;
create or replace function approval_rule_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  delete from approval_rule where id = p_id and company_id = current_company(); if not found then perform err('NOT_FOUND'); end if;
end $$;

create or replace function quote_approval_request(p_quote uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); q quote; v_rule uuid; v_id uuid;
begin
  select * into q from quote where id = p_quote and company_id = v_cid for update; if not found then perform err('NOT_FOUND'); end if;
  if not has_perm('quote', 'edit') or not (has_perm('quote', 'modify_all') or can_see('quote', q.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if q.status <> 'draft' then perform err('INVALID_STATE'); end if;
  v_rule := quote_needs_approval(q.id); if v_rule is null then perform err('APPROVAL_NOT_NEEDED'); end if;
  if exists (select 1 from approval_request where object = 'quote' and record_id = q.id and ((status = 'pending') or (status = 'approved' and quote_version = q.version))) then perform err('INVALID_STATE'); end if;
  if length(coalesce(p_reason, '')) > 500 then perform err('INVALID_INPUT', 'reason'); end if;
  insert into approval_request (company_id, rule_id, object, record_id, quote_version, requested_by, reason) values (v_cid, v_rule, 'quote', q.id, q.version, current_profile_id(), coalesce(p_reason, '')) returning id into v_id;
  return v_id;
end $$;
create or replace function approval_decide(p_id uuid, p_approve boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a approval_request; q quote;
begin
  select * into a from approval_request where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  if not (a.requested_by = current_profile_id() or is_admin() or approval_can_decide(a.rule_id, a.requested_by)) then perform err('NOT_FOUND'); end if;
  if a.status <> 'pending' then perform err('INVALID_STATE'); end if;
  if not approval_can_decide(a.rule_id, a.requested_by) then raise exception 'FORBIDDEN'; end if;
  if length(coalesce(p_note, '')) > 500 then perform err('INVALID_INPUT', 'note'); end if;
  if not coalesce(p_approve, false) and btrim(coalesce(p_note, '')) = '' then perform err('NOTE_REQUIRED'); end if;
  select * into q from quote where id = a.record_id; if q.version <> a.quote_version then perform err('INVALID_STATE'); end if;
  update approval_request set status = case when p_approve then 'approved' else 'rejected' end, decided_by = current_profile_id(), decided_at = now(), decision_note = coalesce(p_note, '') where id = p_id;
end $$;
create or replace function approval_recall(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update approval_request set status = 'recalled', decided_at = now() where id = p_id and company_id = current_company() and requested_by = current_profile_id() and status = 'pending';
  if not found then perform err('NOT_FOUND'); end if;
end $$;
-- what the quote screen needs: does this quote need approval, and where does it stand for its current version
create or replace function quote_approval_state(p_quote uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q quote; v_rule uuid; r approval_request; v_name text;
begin
  select * into q from quote where id = p_quote and company_id = current_company(); if not found or not can_see('quote', q.owner_id) then return null; end if;
  v_rule := quote_needs_approval(q.id); select name into v_name from approval_rule where id = v_rule;
  select * into r from approval_request where object = 'quote' and record_id = q.id order by created_at desc limit 1;
  return jsonb_build_object('needed', v_rule is not null, 'rule_name', v_name, 'request_id', r.id, 'status', r.status, 'note', r.decision_note,
    'approved', coalesce(r.status = 'approved' and r.quote_version = q.version, false), 'pending', coalesce(r.status = 'pending', false));
end $$;
revoke all on function quote_needs_approval(uuid), approval_can_decide(uuid, uuid), approval_rule_save(uuid, text, int, bigint, text, uuid, boolean), approval_rule_delete(uuid), quote_approval_request(uuid, text), approval_decide(uuid, boolean, text), approval_recall(uuid), quote_approval_state(uuid) from public, anon;
grant execute on function approval_rule_save(uuid, text, int, bigint, text, uuid, boolean), approval_rule_delete(uuid), quote_approval_request(uuid, text), approval_decide(uuid, boolean, text), approval_recall(uuid), quote_approval_state(uuid) to authenticated;
grant execute on function quote_needs_approval(uuid), approval_can_decide(uuid, uuid) to authenticated;

create or replace function quote_save(p_id uuid, p_header jsonb, p_lines jsonb, p_version int) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); q quote; o opportunity; qid uuid; l jsonb; t jsonb; i int := 0; yr int := extract(year from now() at time zone 'Asia/Dubai')::int; seq int;
  disc int := coalesce((p_header ->> 'discount_bp')::int, 0); ship bigint := coalesce((p_header ->> 'shipping_fils')::bigint, 0); exp date;
begin
  if cid is null then raise exception 'FORBIDDEN'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'NO_LINES'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    if (l ->> 'qty') !~ '^\d+$' or (l ->> 'qty')::int not between 1 and 100000 then raise exception 'BAD_QTY'; end if;
    if (l ->> 'unit_price') !~ '^\d+$' then raise exception 'BAD_PRICE'; end if;
    if (l ->> 'discount_bp') !~ '^\d+$' or (l ->> 'discount_bp')::int > 10000 then raise exception 'BAD_DISCOUNT'; end if;
  end loop;
  if disc not between 0 and 10000 then raise exception 'BAD_DISCOUNT'; end if;
  if p_id is null then
    if not has_perm('quote', 'create') then raise exception 'FORBIDDEN'; end if;
    select * into o from opportunity where id = (p_header ->> 'opportunity_id')::uuid and company_id = cid;
    if o.id is null or not can_see('opportunity', o.owner_id) then raise exception 'NOT_FOUND'; end if;
    exp := coalesce((p_header ->> 'expires_on')::date, (now() at time zone 'Asia/Dubai')::date + 30);
    insert into quote_counter (company_id, year, last) values (cid, yr, 1) on conflict (company_id, year) do update set last = quote_counter.last + 1 returning last into seq;
    insert into quote (company_id, owner_id, opportunity_id, account_id, contact_id, number, expires_on, discount_bp, shipping_fils, notes, language)
    values (cid, me, o.id, o.account_id, coalesce((p_header ->> 'contact_id')::uuid, o.primary_contact_id), 'Q-' || yr || '-' || lpad(seq::text, 6, '0'), exp, disc, ship,
      coalesce(p_header ->> 'notes', ''), coalesce(p_header ->> 'language', 'both')) returning id into qid;
  else
    select * into q from quote where id = p_id and company_id = cid for update;
    if q.id is null then raise exception 'NOT_FOUND'; end if;
    if not has_perm('quote', 'edit') or not (has_perm('quote', 'modify_all') or can_see('quote', q.owner_id)) then raise exception 'FORBIDDEN'; end if;
    if q.version <> p_version then raise exception 'STALE_VERSION'; end if;
    if q.status <> 'draft' then raise exception 'QUOTE_LOCKED'; end if;
    if exists (select 1 from approval_request where object = 'quote' and record_id = q.id and status = 'pending') then raise exception 'APPROVAL_PENDING'; end if;
    qid := q.id;
    update quote set discount_bp = disc, shipping_fils = ship, notes = coalesce(p_header ->> 'notes', notes), language = coalesce(p_header ->> 'language', language),
      expires_on = coalesce((p_header ->> 'expires_on')::date, expires_on), contact_id = coalesce((p_header ->> 'contact_id')::uuid, contact_id) where id = qid;
  end if;
  delete from quote_line where quote_id = qid;
  t := quote_totals(p_lines, disc, ship);
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into quote_line (company_id, quote_id, product_id, description, qty, unit_price, discount_bp, line_net)
    values (cid, qid, (l ->> 'product_id')::uuid, coalesce(l ->> 'description', ''), (l ->> 'qty')::int, (l ->> 'unit_price')::bigint, (l ->> 'discount_bp')::int, (t -> 'line_nets' ->> i)::bigint);
    i := i + 1;
  end loop;
  update quote set subtotal = (t ->> 'subtotal')::bigint, discount_total = (t ->> 'discount_total')::bigint, net = (t ->> 'net')::bigint, vat = (t ->> 'vat')::bigint,
    grand_total = (t ->> 'grand_total')::bigint, version = version + 1 where id = qid;
  return qid;
end $$;

create or replace function quote_set_status(p_id uuid, p_to text, p_version int) returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); q quote; nv int; ok boolean;
begin
  select * into q from quote where id = p_id and company_id = cid for update;
  if q.id is null then raise exception 'NOT_FOUND'; end if;
  if not has_perm('quote', 'edit') or not (has_perm('quote', 'modify_all') or can_see('quote', q.owner_id)) then raise exception 'FORBIDDEN'; end if;
  if q.version <> p_version then raise exception 'STALE_VERSION'; end if;
  ok := (q.status = 'draft' and p_to in ('sent', 'rejected')) or (q.status = 'sent' and p_to in ('accepted', 'rejected', 'expired', 'draft')) or (q.status in ('rejected', 'expired') and p_to = 'draft');
  if not ok then raise exception 'BAD_TRANSITION'; end if;
  if p_to = 'sent' and not exists (select 1 from quote_line where quote_id = q.id) then raise exception 'NO_LINES'; end if;
  if p_to = 'sent' and quote_needs_approval(q.id) is not null and not exists (select 1 from approval_request where object = 'quote' and record_id = q.id and status = 'approved' and quote_version = q.version) then raise exception 'APPROVAL_REQUIRED'; end if;
  update quote set status = p_to, version = version + 1 where id = q.id returning version into nv;
  if p_to = 'accepted' then
    update opportunity set amount = q.net, synced_quote_id = q.id, expected_revenue = half_even(q.net * probability / 100.0), version = version + 1 where id = q.opportunity_id;
  end if;
  return nv;
end $$;


revoke all on function quote_save(uuid, jsonb, jsonb, int), quote_set_status(uuid, text, int) from public, anon; grant execute on function quote_save(uuid, jsonb, jsonb, int), quote_set_status(uuid, text, int) to authenticated;
