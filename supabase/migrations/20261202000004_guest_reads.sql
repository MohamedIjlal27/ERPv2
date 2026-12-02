-- Guest-safe reads. Guests (anonymous auth users) cannot select venues/menus/links directly;
-- these SECURITY DEFINER functions return only public fields, and only what the guest may see.

-- Venue + table context for a table the caller is bound to (via guest-session).
create or replace function guest_context(p_table uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not guest_can_see_table(p_table) then raise exception 'FORBIDDEN'; end if;
  select jsonb_build_object(
    'venue', jsonb_build_object('id', v.id, 'slug', v.slug, 'name', jsonb_build_object('en', v.name_en, 'ar', v.name_ar),
      'legalName', o.name, 'trn', coalesce(o.trn, ''), 'currency', v.currency, 'vatRateBp', v.vat_rate_bp, 'pricesIncludeVat', v.prices_include_vat,
      'tipPresetsBp', to_jsonb(v.tip_presets_bp), 'tipMode', coalesce(v.branding->>'tip_mode', 'individual'), 'minPaymentMinor', v.min_payment_minor,
      'reviewUrl', v.review_url, 'reviewThreshold', v.review_threshold, 'acceptingPayments', v.status = 'active', 'charges', v.charges),
    'table', jsonb_build_object('id', t.id, 'label', t.label, 'serverFirstName', split_part(s.display_name, ' ', 1)))
  into r
  from tables t join venues v on v.id = t.venue_id join organizations o on o.id = v.org_id
  left join staff_members s on s.id = t.assigned_staff_id
  where t.id = p_table;
  return r;
end $$;

-- Public menu of an active venue (menus are public information; no prices hidden).
create or replace function public_menu(p_venue uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('venueId', p_venue, 'version', coalesce(max(m.version), 0), 'categories', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name_i18n, 'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name_i18n, 'description', i.desc_i18n, 'priceMinor', i.price_minor,
        'allergens', to_jsonb(i.allergens), 'tags', to_jsonb(i.tags), 'available', i.available, 'groups', coalesce((
          select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name_i18n, 'min', g.min_select, 'max', g.max_select, 'modifiers', coalesce((
            select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name_i18n, 'priceDeltaMinor', x.price_delta_minor, 'available', x.available) order by x.sort)
            from modifiers x where x.group_id = g.id), '[]'::jsonb)) order by g.sort)
          from modifier_groups g where g.item_id = i.id), '[]'::jsonb)) order by i.sort)
      from menu_items i where i.category_id = c.id), '[]'::jsonb)) order by c.sort)
    from menu_categories c join menus m2 on m2.id = c.menu_id
    where m2.venue_id = p_venue and m2.active and c.visible), '[]'::jsonb))
  from menus m join venues v on v.id = m.venue_id
  where m.venue_id = p_venue and m.active and v.status = 'active'
$$;

-- Public view of a payment link by its unguessable code. Expiry is applied on read.
create or replace function public_link(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('code', l.code, 'title', l.title, 'description', l.description, 'amountMinor', l.amount_minor,
    'minAmountMinor', l.min_amount_minor, 'expiresAt', l.expires_at,
    'status', case when l.status = 'active' and l.expires_at <= now() then 'expired' else l.status::text end,
    'venue', jsonb_build_object('id', v.id, 'slug', v.slug, 'name', jsonb_build_object('en', v.name_en, 'ar', v.name_ar), 'legalName', o.name,
      'trn', coalesce(o.trn, ''), 'currency', v.currency, 'vatRateBp', v.vat_rate_bp, 'pricesIncludeVat', v.prices_include_vat,
      'tipPresetsBp', to_jsonb(v.tip_presets_bp), 'tipMode', 'individual', 'minPaymentMinor', v.min_payment_minor,
      'reviewUrl', v.review_url, 'reviewThreshold', v.review_threshold, 'acceptingPayments', v.status = 'active'))
  from payment_links l join venues v on v.id = l.venue_id join organizations o on o.id = v.org_id
  where l.code = p_code
$$;

-- Review after a captured payment, by the payer only. High ratings get the venue's external link;
-- low ratings stay private (the guest is never blocked from posting publicly elsewhere).
create or replace function submit_review(p_attempt uuid, p_rating int, p_comment text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a payment_attempts; v venues; routed text;
begin
  select * into a from payment_attempts where id = p_attempt;
  if a.id is null or a.payer_user_id is distinct from auth.uid() then raise exception 'NOT_FOUND'; end if;
  if a.status <> 'captured' then raise exception 'BILL_NOT_PAYABLE'; end if;
  if p_rating not between 1 and 5 then raise exception 'INVALID_INPUT'; end if;
  select * into v from venues where id = a.venue_id;
  routed := case when p_rating >= v.review_threshold and v.review_url is not null then 'external' else 'private' end;
  insert into reviews(org_id, venue_id, attempt_id, staff_id, rating, comment, routed_to)
  values (a.org_id, a.venue_id, a.id, a.tip_staff_id, p_rating, nullif(left(coalesce(p_comment, ''), 1000), ''), routed)
  on conflict (attempt_id) do nothing;
  return jsonb_build_object('externalUrl', case when routed = 'external' then v.review_url end);
end $$;

-- Guest cancels their own live reservation (Back from checkout). Frees the amount for others.
create or replace function cancel_my_attempt(p_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from payment_attempts where id = p_attempt and payer_user_id = auth.uid() and status in ('reserved','pending')) then return; end if;
  perform release_reservation(p_attempt, 'cancelled', 'GUEST_CANCELLED');
end $$;

revoke all on function guest_context(uuid), public_menu(uuid), public_link(text), submit_review(uuid,int,text), cancel_my_attempt(uuid) from public;
grant execute on function guest_context(uuid), submit_review(uuid,int,text), cancel_my_attempt(uuid) to authenticated;
grant execute on function public_menu(uuid), public_link(text) to anon, authenticated;

-- Guests read the receipt number of their own payment.
create policy receipts_own_read on receipts for select to authenticated using (
  exists (select 1 from payment_attempts a where a.id = attempt_id and a.payer_user_id = auth.uid()));

-- Per-table topic so a guest waiting on an empty table hears when a bill opens.
create or replace function broadcast_bill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(
    jsonb_build_object('id', new.id, 'version', new.version, 'status', new.status,
      'total_minor', new.total_minor, 'paid_minor', new.paid_minor, 'reserved_minor', new.reserved_minor),
    'bill_updated', 'bill:' || new.id::text, true);
  perform realtime.send(jsonb_build_object('table_id', new.table_id, 'status', new.status),
    'table_updated', 'venue:' || new.venue_id::text, true);
  if new.table_id is not null then
    perform realtime.send(jsonb_build_object('bill_id', new.id, 'version', new.version, 'status', new.status),
      'bill_updated', 'table:' || new.table_id::text, true);
  end if;
  return new;
end $$;
create policy "table topics" on realtime.messages for select to authenticated using (
  realtime.topic() like 'table:%' and guest_can_see_table(substring(realtime.topic() from 7)::uuid));

-- Guest is bound to this table (used by card-machine so nobody can page another table's server).
create or replace function guest_bound(p_user uuid, p_table uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from guest_sessions where user_id = p_user and table_id = p_table and expires_at > now())
$$;
revoke all on function guest_bound(uuid, uuid) from public;
