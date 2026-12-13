-- Back-end completion: shared saved list views, forecast overrides with history, CRM email sending and inbound logging, shopper wishlist and recently viewed,
-- product reviews with moderation, abandoned-cart reminders, per-warehouse reorder levels and pick lists, merchant push alerts, live-mode SMS queue.
-- Everything that leaves the system goes through a queue the Node server drains with an adapter (stand-in until you connect an account).

-- ---------------------------------------------------------------- saved list views (personal or shared with the company)
create table saved_view (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, owner_id uuid not null references user_profile(id) on delete cascade,
  object text not null check (object ~ '^[a-z_]{2,40}$'), name text not null check (length(btrim(name)) between 1 and 40), config jsonb not null check (jsonb_typeof(config) = 'object' and length(config::text) <= 2000),
  shared boolean not null default false, created_at timestamptz not null default now(), unique (owner_id, object, name));
alter table saved_view enable row level security; revoke all on saved_view from anon, authenticated;
create view saved_view_v as select v.* from saved_view v where v.company_id = current_company() and (v.owner_id = current_profile_id() or v.shared);
grant select on saved_view_v to authenticated;
create or replace function saved_view_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); me uuid := current_profile_id(); r uuid; n text := btrim(coalesce(p ->> 'name', ''));
begin
  if cid is null or me is null then raise exception 'FORBIDDEN'; end if;
  if (p ->> 'shared')::boolean is true and not is_admin() then raise exception 'FORBIDDEN'; end if;
  if (select count(*) from saved_view where owner_id = me) >= 100 then perform err('LIMIT'); end if;
  begin
    insert into saved_view (company_id, owner_id, object, name, config, shared) values (cid, me, p ->> 'object', n, coalesce(p -> 'config', '{}'), coalesce((p ->> 'shared')::boolean, false))
    on conflict (owner_id, object, name) do update set config = excluded.config, shared = excluded.shared returning id into r;
  exception when check_violation or invalid_text_representation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function saved_view_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin delete from saved_view where id = p_id and company_id = current_company() and (owner_id = current_profile_id() or is_admin()); if not found then perform err('NOT_FOUND'); end if; end $$;

-- ---------------------------------------------------------------- forecast overrides: a manager moves a person's projected number, with the reason kept
create table forecast_adjustment (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade,
  period text not null check (period ~ '^\d{4}-(Q[1-4]|(0[1-9]|1[0-2]))$'), delta_fils bigint not null check (delta_fils <> 0 and abs(delta_fils) <= 100000000000), reason text not null check (length(btrim(reason)) between 3 and 300),
  by_user uuid references user_profile(id) on delete set null, at timestamptz not null default now());
create index on forecast_adjustment (company_id, period);
alter table forecast_adjustment enable row level security; revoke all on forecast_adjustment from anon, authenticated;
create trigger aud_forecast_adjustment after insert or update or delete on forecast_adjustment for each row execute function audit_row('forecast_adjustment');
-- visible to the person themself, their managers (role hierarchy) and administrators
create or replace function forecast_can_manage(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select current_company() is not null and has_perm('opportunity', 'read') and exists (select 1 from user_profile t where t.id = p_user and t.company_id = current_company() and t.active)
    and (is_admin() or has_perm('opportunity', 'view_all') or exists (select 1 from user_profile me join user_profile t on t.id = p_user join role_closure rc on rc.ancestor_id = me.role_id and rc.descendant_id = t.role_id
      where me.id = current_profile_id() and rc.descendant_id <> me.role_id))
$$;
create view forecast_adjustment_v as select a.id, a.user_id, a.period, a.delta_fils, a.reason, a.by_user, a.at from forecast_adjustment a
  where a.company_id = current_company() and has_perm('opportunity', 'read') and (a.user_id = current_profile_id() or forecast_can_manage(a.user_id));
grant select on forecast_adjustment_v to authenticated;
create or replace function forecast_adjust(p_user uuid, p_period text, p_delta_fils bigint, p_reason text) returns uuid language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  if not forecast_can_manage(p_user) or p_user = current_profile_id() and not is_admin() then raise exception 'FORBIDDEN'; end if;
  begin insert into forecast_adjustment (company_id, user_id, period, delta_fils, reason, by_user) values (current_company(), p_user, p_period, p_delta_fils, btrim(p_reason), current_profile_id()) returning id into r;
  exception when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
-- the total override per person for a period (what to add to the forecast row)
create or replace function forecast_adjusted(p_period text) returns table (user_id uuid, delta_fils bigint, changes int) language sql stable security definer set search_path = public as $$
  select a.user_id, sum(a.delta_fils)::bigint, count(*)::int from forecast_adjustment_v a where a.period = p_period group by a.user_id
$$;

-- ---------------------------------------------------------------- CRM email: sending (queued for the Node mailer) and inbound logging (called by the server with a shared secret)
alter table email_event drop constraint email_event_kind_check;
alter table email_event add constraint email_event_kind_check check (kind in ('order_paid', 'order_shipped', 'order_delivered', 'order_cancelled', 'order_refunded', 'order_partial_refund', 'automation', 'report_digest', 'payslip_ready', 'expiry_reminder', 'low_stock', 'order_confirmed', 'campaign', 'ticket_received', 'ticket_reply', 'invoice_reminder', 'booking_confirmed', 'booking_reminder', 'booking_offer', 'crm_email', 'abandoned_cart'));
create or replace function crm_email_send(p_type text, p_id uuid, p_to text, p_subject text, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); e text := lower(btrim(coalesce(p_to, ''))); s text := btrim(coalesce(p_subject, '')); r uuid; opted boolean := false; mid text := gen_random_uuid()::text;
begin
  if cid is null or p_type not in ('lead', 'contact', 'account', 'opportunity') or not has_perm(p_type, 'edit') then raise exception 'FORBIDDEN'; end if;
  if e !~ '^[^[:space:]@]+@[^[:space:]@]+$' or length(e) > 254 or length(s) not between 1 and 250 or length(coalesce(p_body, '')) not between 1 and 10000 then perform err('INVALID_INPUT', 'values'); end if;
  if p_type = 'lead' then select coalesce(email_opt_out, false) into opted from lead where id = p_id and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  elsif p_type = 'contact' then select coalesce(email_opt_out, false) into opted from contact where id = p_id and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  elsif p_type = 'account' then perform 1 from account where id = p_id and company_id = cid; if not found then perform err('NOT_FOUND'); end if;
  else perform 1 from opportunity where id = p_id and company_id = cid; if not found then perform err('NOT_FOUND'); end if; end if;
  if opted then perform err('EMAIL_OPT_OUT'); end if;
  insert into email_log (company_id, related_type, related_id, direction, from_addr, to_addr, subject, body, message_id, matched) values (cid, p_type, p_id, 'out', (select u.email from user_profile u where u.id = current_profile_id()), e, s, p_body, mid, true) returning id into r;
  insert into email_event (company_id, kind, to_email, payload) values (cid, 'crm_email', e, jsonb_build_object('subject', s, 'body', p_body, 'log_id', r));
  return r;
end $$;
create or replace function email_inbound(p_company uuid, p_from text, p_to text, p_subject text, p_body text, p_message_id text) returns text language plpgsql security definer set search_path = public as $$
declare f text := lower(btrim(regexp_replace(coalesce(p_from, ''), '^.*<([^>]+)>.*$', '\1'))); t text; i uuid; r text; mid text := left(btrim(coalesce(p_message_id, '')), 250);
begin
  if not exists (select 1 from company where id = p_company) or mid = '' then perform err('INVALID_INPUT', 'values'); end if;
  select 'contact', c.id into t, i from contact c where c.company_id = p_company and lower(c.email) = f limit 1;
  if i is null then select 'lead', l.id into t, i from lead l where l.company_id = p_company and lower(l.email) = f and l.converted_at is null limit 1; end if;
  insert into email_log (company_id, related_type, related_id, direction, from_addr, to_addr, subject, body, message_id, matched) values (p_company, t, i, 'in', left(f, 254), left(coalesce(p_to, ''), 254), left(coalesce(p_subject, ''), 250), left(coalesce(p_body, ''), 20000), mid, i is not null)
  on conflict (company_id, message_id) do nothing;
  return case when i is not null then 'matched' else 'unmatched' end;
end $$;
revoke all on function email_inbound(uuid, text, text, text, text, text) from public, anon, authenticated; grant execute on function email_inbound(uuid, text, text, text, text, text) to service_role;

-- ---------------------------------------------------------------- shopper wishlist and recently viewed (signed-in shoppers only)
create table shop_wishlist (customer_id uuid not null references shop_customer(id) on delete cascade, product_id uuid not null references shop_product(id) on delete cascade, company_id uuid not null references company(id) on delete cascade, added_at timestamptz not null default now(), primary key (customer_id, product_id));
create table shop_recent (customer_id uuid not null references shop_customer(id) on delete cascade, product_id uuid not null references shop_product(id) on delete cascade, company_id uuid not null references company(id) on delete cascade, at timestamptz not null default now(), primary key (customer_id, product_id));
alter table shop_wishlist enable row level security; alter table shop_recent enable row level security; revoke all on shop_wishlist, shop_recent from anon, authenticated;
create or replace function customer_wishlist_toggle(p_product uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_product where id = p_product and company_id = c.company_id and status = 'active') then perform err('NOT_FOUND'); end if;
  delete from shop_wishlist where customer_id = c.id and product_id = p_product; if found then return false; end if;
  if (select count(*) from shop_wishlist where customer_id = c.id) >= 200 then perform err('LIMIT'); end if;
  insert into shop_wishlist (customer_id, product_id, company_id) values (c.id, p_product, c.company_id); return true;
end $$;
create or replace function customer_wishlist_get() returns table (product_id uuid, name_en text, name_ar text, added_at timestamptz) language plpgsql stable security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin if c.id is null then raise exception 'FORBIDDEN'; end if;
  return query select p.id, p.name_en, p.name_ar, w.added_at from shop_wishlist w join shop_product p on p.id = w.product_id and p.status = 'active' where w.customer_id = c.id order by w.added_at desc; end $$;
create or replace function customer_recent_add(p_product uuid) returns void language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_product where id = p_product and company_id = c.company_id and status = 'active') then return; end if;
  insert into shop_recent (customer_id, product_id, company_id) values (c.id, p_product, c.company_id) on conflict (customer_id, product_id) do update set at = now();
  delete from shop_recent where customer_id = c.id and product_id not in (select product_id from shop_recent where customer_id = c.id order by at desc limit 20);
end $$;
create or replace function customer_recent_get() returns table (product_id uuid, name_en text, name_ar text, at timestamptz) language plpgsql stable security definer set search_path = public as $$
declare c shop_customer := customer_me();
begin if c.id is null then raise exception 'FORBIDDEN'; end if;
  return query select p.id, p.name_en, p.name_ar, r.at from shop_recent r join shop_product p on p.id = r.product_id and p.status = 'active' where r.customer_id = c.id order by r.at desc limit 12; end $$;
revoke all on function customer_wishlist_toggle(uuid), customer_wishlist_get(), customer_recent_add(uuid), customer_recent_get() from public, anon;
grant execute on function customer_wishlist_toggle(uuid), customer_wishlist_get(), customer_recent_add(uuid), customer_recent_get() to authenticated;

-- ---------------------------------------------------------------- product reviews: a signed-in shopper writes one per product; staff approve before it shows
create table shop_review (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, product_id uuid not null references shop_product(id) on delete cascade,
  customer_id uuid references shop_customer(id) on delete set null, author text not null check (length(btrim(author)) between 1 and 60), rating int not null check (rating between 1 and 5), title text not null default '' check (length(title) <= 80),
  body text not null default '' check (length(body) <= 1000), verified boolean not null default false, status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')), note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(), decided_by uuid references user_profile(id) on delete set null, unique (product_id, customer_id));
create index on shop_review (company_id, status);
alter table shop_review enable row level security; revoke all on shop_review from anon, authenticated;
create view shop_review_v as select r.id, r.product_id, r.author, r.rating, r.title, r.body, r.verified, r.status, r.note, r.created_at from shop_review r where r.company_id = current_company() and has_perm('shop_catalog', 'read');
grant select on shop_review_v to authenticated;
create or replace function customer_review_add(p_product uuid, p_rating int, p_title text, p_body text) returns uuid language plpgsql security definer set search_path = public as $$
declare c shop_customer := customer_me(); r uuid; v boolean;
begin
  if c.id is null then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_product where id = p_product and company_id = c.company_id and status = 'active') then perform err('NOT_FOUND'); end if;
  v := exists (select 1 from shop_order_line l join shop_order o on o.id = l.order_id join shop_variant sv on sv.id = l.variant_id where o.customer_id = c.id and sv.product_id = p_product and o.status in ('paid', 'packed', 'shipped', 'delivered'));
  begin insert into shop_review (company_id, product_id, customer_id, author, rating, title, body, verified) values (c.company_id, p_product, c.id, left(split_part(c.name, ' ', 1), 60), p_rating, btrim(coalesce(p_title, '')), btrim(coalesce(p_body, '')), v) returning id into r;
  exception when unique_violation then perform err('ALREADY_REVIEWED'); when check_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function shop_review_moderate(p_id uuid, p_status text, p_note text default '') returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('approved', 'rejected') then perform err('INVALID_INPUT', 'status'); end if;
  update shop_review set status = p_status, note = left(coalesce(p_note, ''), 200), decided_by = current_profile_id() where id = p_id and company_id = current_company() and has_perm('shop_catalog', 'edit'); if not found then perform err('NOT_FOUND'); end if;
end $$;
-- public: approved reviews and the average for one product of an open shop
create or replace function shop_public_reviews(p_shop text, p_product uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v uuid := shop_company(p_shop);
begin
  return jsonb_build_object('count', (select count(*) from shop_review where company_id = v and product_id = p_product and status = 'approved'),
    'average', (select round(avg(rating)::numeric, 1) from shop_review where company_id = v and product_id = p_product and status = 'approved'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('author', author, 'rating', rating, 'title', title, 'body', body, 'verified', verified, 'at', created_at) order by created_at desc) from (select * from shop_review where company_id = v and product_id = p_product and status = 'approved' order by created_at desc limit 20) x), '[]'));
end $$;
revoke all on function customer_review_add(uuid, int, text, text) from public, anon; grant execute on function customer_review_add(uuid, int, text, text) to authenticated;
grant execute on function shop_public_reviews(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- abandoned carts: one reminder to a consenting shopper who left items in the cart
alter table shop_cart add column reminded_at timestamptz;
create or replace function shop_abandoned_cart_run() returns int language plpgsql security definer set search_path = public as $$
declare cid uuid := current_company(); n int := 0; r record;
begin
  if cid is null or not has_perm('shop_settings', 'edit') then raise exception 'FORBIDDEN'; end if;
  for r in select k.customer_id, c.email, c.name, k.lines from shop_cart k join shop_customer c on c.id = k.customer_id where k.company_id = cid and c.anonymised_at is null and c.marketing_consent and k.reminded_at is null
      and jsonb_array_length(k.lines) > 0 and k.updated_at < now() - interval '2 hours' and k.updated_at > now() - interval '7 days' and c.email !~ '@invalid\.example$'
      and not exists (select 1 from shop_order o where o.customer_id = k.customer_id and o.placed_at > k.updated_at) limit 100 loop
    insert into email_event (company_id, kind, to_email, payload) values (cid, 'abandoned_cart', r.email, jsonb_build_object('name', r.name, 'items', coalesce((select jsonb_agg(sv.sku) from jsonb_array_elements(r.lines) e join shop_variant sv on sv.id = (e ->> 'variant_id')::uuid), '[]')));
    update shop_cart set reminded_at = now() where customer_id = r.customer_id; n := n + 1;
  end loop;
  return n;
end $$;
create or replace function shop_cart_touch() returns trigger language plpgsql as $$ begin if new.lines is distinct from old.lines then new.reminded_at := null; end if; return new; end $$;
create trigger shop_cart_reset_reminder before update on shop_cart for each row execute function shop_cart_touch();

-- ---------------------------------------------------------------- per-warehouse reorder levels and pick lists
alter table stock_location add column reorder_at int not null default 0 check (reorder_at >= 0);
create or replace function warehouse_reorder_set(p_warehouse uuid, p_variant uuid, p_reorder int) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or not has_perm('shop_inventory', 'edit') then raise exception 'FORBIDDEN'; end if;
  if p_reorder is null or p_reorder < 0 or p_reorder > 1000000 then perform err('INVALID_INPUT', 'reorder'); end if;
  if not exists (select 1 from warehouse where id = p_warehouse and company_id = current_company() and not is_main) then perform err('NOT_FOUND'); end if;
  insert into stock_location (warehouse_id, variant_id, company_id, qty, reorder_at) select p_warehouse, p_variant, current_company(), 0, p_reorder where exists (select 1 from shop_variant where id = p_variant and company_id = current_company())
    on conflict (warehouse_id, variant_id) do update set reorder_at = excluded.reorder_at;
  if not found then perform err('NOT_FOUND'); end if;
end $$;
create view warehouse_reorder_v as select s.warehouse_id, s.variant_id, s.qty, s.reorder_at, v.sku from stock_location s join shop_variant v on v.id = s.variant_id where s.company_id = current_company() and can_see_stock() and s.reorder_at > 0 and s.qty <= s.reorder_at;
grant select on warehouse_reorder_v to authenticated;
-- where to pick an order from: the extra warehouse with most stock first, the rest from the main warehouse
create or replace function order_pick_list(p_order uuid) returns table (sku text, name text, warehouse text, qty int) language plpgsql stable security definer set search_path = public as $$
declare cid uuid := current_company(); l record; need int; take int; w record;
begin
  if cid is null or not has_perm('shop_order', 'read') or not can_see_stock() then raise exception 'FORBIDDEN'; end if;
  if not exists (select 1 from shop_order where id = p_order and company_id = cid) then perform err('NOT_FOUND'); end if;
  for l in select ol.sku, ol.name_en, ol.qty, ol.variant_id from shop_order_line ol where ol.order_id = p_order and ol.company_id = cid order by ol.id loop
    need := l.qty;
    for w in select wh.id, wh.name_en, s.qty as have from stock_location s join warehouse wh on wh.id = s.warehouse_id where s.variant_id = l.variant_id and s.company_id = cid and wh.active and not wh.is_main and s.qty > 0 order by s.qty desc loop
      exit when need = 0; take := least(need, w.have); sku := l.sku; name := l.name_en; warehouse := w.name_en; qty := take; return next; need := need - take;
    end loop;
    if need > 0 then sku := l.sku; name := l.name_en; warehouse := coalesce((select name_en from warehouse where company_id = cid and is_main limit 1), 'Main'); qty := need; return next; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- merchant push alerts: devices register a token; a new paid order queues one message per device
create table push_token (token text primary key check (length(token) between 10 and 300), company_id uuid not null references company(id) on delete cascade, user_id uuid not null references user_profile(id) on delete cascade, platform text not null check (platform in ('ios', 'android', 'web')), seen_at timestamptz not null default now());
create index on push_token (user_id);
create table push_message (id bigint generated always as identity primary key, company_id uuid not null references company(id) on delete cascade, token text not null, title text not null, body text not null, data jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')), attempts int not null default 0, last_error text, created_at timestamptz not null default now(), sent_at timestamptz);
create index on push_message (status, id);
alter table push_token enable row level security; alter table push_message enable row level security; revoke all on push_token, push_message from anon, authenticated;
create or replace function push_register(p_token text, p_platform text) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or current_profile_id() is null then raise exception 'FORBIDDEN'; end if;
  begin insert into push_token (token, company_id, user_id, platform) values (btrim(p_token), current_company(), current_profile_id(), p_platform)
    on conflict (token) do update set company_id = excluded.company_id, user_id = excluded.user_id, platform = excluded.platform, seen_at = now();
  exception when check_violation then perform err('INVALID_INPUT', 'token'); end;
end $$;
create or replace function push_unregister(p_token text) returns void language sql security definer set search_path = public as $$ delete from push_token where token = p_token and user_id = current_profile_id() $$;
create or replace function push_order_alert() returns trigger language plpgsql security definer set search_path = public as $$
declare o shop_order;
begin
  if new.kind not in ('placed', 'paid') then return new; end if;
  if new.kind = 'placed' then return new; end if;   -- the shop owner is told once the money is in
  select * into o from shop_order where id = new.order_id;
  insert into push_message (company_id, token, title, body, data) select t.company_id, t.token, 'New order ' || o.number, 'A paid order is waiting to be packed.', jsonb_build_object('order_id', o.id, 'screen', 'orders')
    from push_token t join user_profile u on u.id = t.user_id and u.active where t.company_id = new.company_id
      and (u.is_admin or exists (select 1 from permission_set_assignment a join permission_set s on s.id = a.set_id where a.user_id = u.id and (s.grants -> 'shop_order' ->> 'read') = 'true'));
  return new;
end $$;
create trigger order_event_push after insert on order_event for each row execute function push_order_alert();

-- ---------------------------------------------------------------- SMS in live mode: queued for the Node server's SMS adapter instead of the built-in stand-in
alter table integration_conn add column live boolean not null default false;
alter table sms_message drop constraint sms_message_status_check; alter table sms_message add constraint sms_message_status_check check (status in ('queued', 'sent', 'failed'));
create or replace function integration_set_live(p_provider text, p_live boolean) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'FORBIDDEN'; end if; update integration_conn set live = coalesce(p_live, false) where company_id = current_company() and provider = p_provider; if not found then perform err('NOT_CONNECTED'); end if; end $$;
create or replace function sms_send(p_to text, p_body text, p_ref_type text, p_ref_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare v uuid := auto_need('create'); ph text := regexp_replace(coalesce(p_to, ''), '[\s-]', '', 'g'); b text := btrim(coalesce(p_body, '')); ok boolean; lv boolean; st text;
begin
  if ph !~ '^\+?[0-9]{8,15}$' or length(b) not between 1 and 480 or (p_ref_type is not null and p_ref_type not in ('lead', 'contact')) then perform err('INVALID_INPUT', 'values'); end if;
  select live into lv from integration_conn where company_id = v and provider = 'sms'; if not found then perform err('NOT_CONNECTED'); end if;
  ok := ph !~ '0000$'; st := case when lv then 'queued' when ok then 'sent' else 'failed' end;
  insert into sms_message (company_id, to_phone, body, status, error, ref_type, ref_id, created_by) values (v, ph, b, st, case when st = 'failed' then 'carrier refused the number' end, p_ref_type, p_ref_id, current_profile_id());
  return st;
end $$;
-- the server sends queued texts and queued push messages as the service role
create or replace function provider_claim(p_channel text, p_limit int default 20) returns table (id text, company_id uuid, target text, title text, body text, data jsonb) language plpgsql security definer set search_path = public as $$
begin
  if p_channel = 'sms' then return query update sms_message m set status = 'queued' where m.id in (select s.id from sms_message s where s.status = 'queued' order by s.created_at limit least(p_limit, 50) for update skip locked) returning m.id::text, m.company_id, m.to_phone, ''::text, m.body, '{}'::jsonb;
  elsif p_channel = 'push' then return query update push_message m set attempts = attempts + 1 where m.id in (select s.id from push_message s where s.status = 'queued' and s.attempts < 5 order by s.id limit least(p_limit, 100) for update skip locked) returning m.id::text, m.company_id, m.token, m.title, m.body, m.data;
  else perform err('INVALID_INPUT', 'channel'); end if;
end $$;
create or replace function provider_done(p_channel text, p_id text, p_ok boolean, p_error text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_channel = 'sms' then update sms_message set status = case when p_ok then 'sent' else 'failed' end, error = case when p_ok then null else left(p_error, 200) end where id = p_id::uuid and status = 'queued';
  elsif p_channel = 'push' then update push_message set status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'queued' end, last_error = left(p_error, 200), sent_at = case when p_ok then now() end where id = p_id::bigint;
  else perform err('INVALID_INPUT', 'channel'); end if;
end $$;
revoke all on function provider_claim(text, int), provider_done(text, text, boolean, text) from public, anon, authenticated; grant execute on function provider_claim(text, int), provider_done(text, text, boolean, text) to service_role;
grant execute on function saved_view_save(jsonb), saved_view_delete(uuid), forecast_adjust(uuid, text, bigint, text), forecast_adjusted(text), forecast_can_manage(uuid), crm_email_send(text, uuid, text, text, text), shop_review_moderate(uuid, text, text),
  shop_abandoned_cart_run(), warehouse_reorder_set(uuid, uuid, int), order_pick_list(uuid), push_register(text, text), push_unregister(text), integration_set_live(text, boolean) to authenticated;
