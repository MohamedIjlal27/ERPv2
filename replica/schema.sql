-- =====================================================================
-- Schema v0 for the restaurant payments platform (clean-room clone).
-- Target: Supabase Postgres 15+. Becomes supabase/migrations/0001_init.sql.
--
-- Conventions
--   * uuid ids, created_at/updated_at timestamptz (UTC).
--   * Money = bigint minor units (fils; 100 fils = 1 AED) + currency char(3).
--   * Every tenant row carries org_id; venue-scoped rows also carry venue_id.
--   * Access = Postgres RLS. Clients use the anon/auth key; Edge Functions use
--     the service role only for PSP/POS/webhook work and guest RPCs.
--   * Guests never read tables directly by id: they get an anonymous Supabase
--     session, then a guest_sessions row binds that session to ONE table.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_cron;     -- jobs (enable in dashboard)
create extension if not exists citext;

-- ---------- helpers ---------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- ---------- enums ------------------------------------------------------
create type staff_role as enum ('owner','manager','cashier','waiter');
create type bill_status as enum ('open','part_paid','paid','closed','void','needs_attention');
create type attempt_status as enum (
  'reserved',     -- amount held against the bill, no PSP call yet
  'pending',      -- PSP session/intent created, guest is paying
  'authorized',   -- PSP authorised, capture pending (wallets usually skip this)
  'captured',     -- money taken; counts toward bill.paid
  'failed',       -- PSP declined / error
  'cancelled',    -- guest backed out, or superseded by a bill change
  'expired',      -- reservation TTL passed without a result
  'unknown'       -- PSP timed out; resolved by webhook or poll
);
create type split_mode as enum ('full','equal','items','custom','link','terminal','order');
create type pay_channel as enum ('qr','terminal','link','order','app');
create type refund_status as enum ('requested','pending','succeeded','failed');
create type order_status as enum ('placed','accepted','rejected','preparing','served','cancelled');
create type link_status as enum ('active','paid','expired','cancelled');
create type sub_status as enum ('trialing','active','past_due','cancelled','expired');
create type offer_type as enum ('pct_off_bill','voucher','bank_offer');
create type consent_purpose as enum ('service','marketing','analytics','partner_sharing');

-- =====================================================================
-- Tenancy
-- =====================================================================
create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  trn text,                                  -- UAE VAT registration number
  country char(2) not null default 'AE',
  default_locale text not null default 'en' check (default_locale in ('en','ar')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table venues (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  slug citext not null unique,
  name_en text not null,
  name_ar text,
  address text,
  timezone text not null default 'Asia/Dubai',
  currency char(3) not null default 'AED',
  vat_rate_bp int not null default 500 check (vat_rate_bp between 0 and 10000),   -- basis points
  prices_include_vat boolean not null default true,                                -- UAE consumer prices are VAT-inclusive
  charges jsonb not null default '[]',      -- [{code:'service',label_i18n:{},rate_bp:1000,vatable:true}]
  tip_presets_bp int[] not null default '{1000,1500,2000}',
  min_payment_minor bigint not null default 100,
  review_url text,
  review_threshold smallint not null default 4 check (review_threshold between 1 and 5),
  branding jsonb not null default '{}',
  pos_mode text not null default 'standalone' check (pos_mode in ('standalone','integrated')),
  status text not null default 'active' check (status in ('active','paused','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on venues (org_id);

create table areas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  name_i18n jsonb not null,                 -- {"en":"Terrace","ar":"..."}
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on areas (venue_id);

create table staff_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index on staff_members (user_id);

create table staff_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  staff_id uuid not null references staff_members(id) on delete cascade,
  venue_id uuid references venues(id) on delete cascade,   -- null = all venues in org (owner)
  role staff_role not null,
  created_at timestamptz not null default now(),
  unique (staff_id, venue_id, role)
);
create index on staff_roles (venue_id);
create index on staff_roles (staff_id);

create table tables (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  area_id uuid references areas(id) on delete set null,
  label text not null,
  qr_token text not null unique default translate(encode(gen_random_bytes(12),'base64'),'+/=','-_'),  -- unguessable
  nfc_uid text unique,
  assigned_staff_id uuid references staff_members(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, label)
);
create index on tables (venue_id);
create index on tables (assigned_staff_id);

-- ---------- authorisation helpers (security definer, stable) ----------
create or replace function my_staff_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from staff_members where user_id = auth.uid() and active
$$;

create or replace function has_org_role(p_org uuid, p_roles staff_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff_roles r join staff_members s on s.id = r.staff_id
    where s.user_id = auth.uid() and s.active and r.org_id = p_org
      and r.venue_id is null and r.role = any(p_roles))
$$;

create or replace function has_venue_role(p_venue uuid, p_roles staff_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff_roles r
    join staff_members s on s.id = r.staff_id
    join venues v on v.id = p_venue
    where s.user_id = auth.uid() and s.active and r.org_id = v.org_id
      and (r.venue_id = p_venue or r.venue_id is null)
      and r.role = any(p_roles))
$$;

-- =====================================================================
-- Guests (anonymous Supabase auth session bound to one table)
-- =====================================================================
create table guest_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,   -- anon user
  venue_id uuid not null references venues(id) on delete cascade,
  table_id uuid references tables(id) on delete cascade,
  locale text not null default 'en',
  diner_id uuid,                                  -- set if signed-in member
  expires_at timestamptz not null default now() + interval '6 hours',
  created_at timestamptz not null default now()
);
create index on guest_sessions (user_id, expires_at);
create index on guest_sessions (table_id);

create or replace function guest_can_see_table(p_table uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from guest_sessions
                 where user_id = auth.uid() and table_id = p_table and expires_at > now())
$$;

-- =====================================================================
-- Bills (the money core)
-- =====================================================================
create table bills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  table_id uuid references tables(id) on delete set null,
  pos_ref text,                                      -- id in the POS
  version int not null default 1,                    -- bumps on every item/charge change
  status bill_status not null default 'open',
  currency char(3) not null default 'AED',
  subtotal_minor bigint not null default 0,          -- items (VAT-inclusive if venue says so)
  charges_minor bigint not null default 0,           -- service charge / municipality fee etc.
  discount_minor bigint not null default 0,
  vat_minor bigint not null default 0,               -- VAT component (informational if inclusive)
  total_minor bigint not null default 0,             -- what guests owe
  paid_minor bigint not null default 0,              -- sum of captured shares (excl. tips)
  reserved_minor bigint not null default 0,          -- sum of live reservations
  refunded_minor bigint not null default 0,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint money_nonneg check (subtotal_minor >= 0 and charges_minor >= 0 and discount_minor >= 0
    and vat_minor >= 0 and total_minor >= 0 and paid_minor >= 0 and reserved_minor >= 0 and refunded_minor >= 0),
  -- THE invariant: nobody can reserve or pay past the total. A POS change that
  -- breaks it must flip status to needs_attention in the same transaction.
  constraint no_overpay check (paid_minor + reserved_minor <= total_minor or status = 'needs_attention')
);
create unique index bills_pos_ref on bills (venue_id, pos_ref) where pos_ref is not null;
create unique index one_open_bill_per_table on bills (table_id)
  where status in ('open','part_paid','needs_attention');
create index on bills (venue_id, opened_at desc);
create index on bills (org_id);

create table bill_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  bill_id uuid not null references bills(id) on delete cascade,
  pos_line_ref text,
  name text not null,
  name_ar text,
  qty numeric(10,3) not null check (qty > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  modifiers jsonb not null default '[]',
  voided boolean not null default false,
  claimed_qty numeric(10,3) not null default 0 check (claimed_qty >= 0),   -- reserved+paid by item-splitters
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint claim_le_qty check (claimed_qty <= qty)
);
create index on bill_items (bill_id);

-- =====================================================================
-- Payments
-- =====================================================================
create table payment_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  bill_id uuid references bills(id) on delete restrict,
  link_id uuid,                                    -- fk added below
  order_id uuid,                                   -- fk added below
  channel pay_channel not null,
  split_mode split_mode not null,
  idempotency_key text not null,                   -- client-generated per "Pay" tap
  payer_user_id uuid references auth.users(id) on delete set null,  -- anon or member
  diner_id uuid,
  bill_version int,                                -- version the guest saw
  currency char(3) not null default 'AED',
  share_minor bigint not null check (share_minor >= 0),    -- toward the bill
  tip_minor bigint not null default 0 check (tip_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),  -- rewards discount funded by venue
  amount_minor bigint generated always as (share_minor + tip_minor - discount_minor) stored,
  tip_staff_id uuid references staff_members(id) on delete set null,
  status attempt_status not null default 'reserved',
  reserved_until timestamptz,
  psp text not null default 'fake',                -- 'fake' | 'stripe' | 'network_intl' | 'checkout'
  psp_session_ref text,
  psp_payment_ref text,
  method text,                                     -- 'apple_pay' | 'google_pay' | 'card' | 'tap'
  card_brand text, card_last4 text,                -- from PSP only; never PAN
  failure_code text,
  receipt_email citext,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint amount_positive check (share_minor + tip_minor - discount_minor > 0),
  constraint one_target check (num_nonnulls(bill_id, link_id, order_id) <= 1),
  unique (venue_id, idempotency_key)
);
create unique index on payment_attempts (psp, psp_payment_ref) where psp_payment_ref is not null;
create index on payment_attempts (bill_id, status);
create index on payment_attempts (venue_id, created_at desc);
create index on payment_attempts (status, reserved_until) where status in ('reserved','pending');
create index on payment_attempts (tip_staff_id);
create index on payment_attempts (payer_user_id);

create table payment_item_claims (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references payment_attempts(id) on delete cascade,
  bill_item_id uuid not null references bill_items(id) on delete cascade,
  qty numeric(10,3) not null check (qty > 0),
  amount_minor bigint not null check (amount_minor >= 0),
  unique (attempt_id, bill_item_id)
);
create index on payment_item_claims (bill_item_id);

create table refunds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null references payment_attempts(id) on delete restrict,
  idempotency_key text not null,
  amount_minor bigint not null check (amount_minor > 0),
  tip_part_minor bigint not null default 0 check (tip_part_minor >= 0),
  reason text not null,
  status refund_status not null default 'requested',
  psp_refund_ref text,
  requested_by uuid not null references staff_members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, idempotency_key)
);
create index on refunds (attempt_id);
create index on refunds (venue_id, created_at desc);

-- Webhook ledger: every PSP/POS event lands here exactly once.
create table provider_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,                   -- 'fake' | 'stripe' | ... | 'pos:fake'
  event_id text not null,                   -- provider's own id
  type text not null,
  payload jsonb not null,
  signature_ok boolean not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  attempts int not null default 0,
  last_error text,
  unique (provider, event_id)               -- dedupe: second delivery is a no-op
);
create index on provider_events (processed_at) where processed_at is null;

create table receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null unique references payment_attempts(id) on delete cascade,
  number text not null,                     -- per-venue sequence, e.g. V12-000123
  public_token text not null unique default translate(encode(gen_random_bytes(12),'base64'),'+/=','-_'),
  pdf_path text,
  sent_to text, sent_channel text check (sent_channel in ('email','sms','whatsapp')),
  created_at timestamptz not null default now(),
  unique (venue_id, number)
);

create table tip_pool_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null unique references venues(id) on delete cascade,
  mode text not null default 'individual' check (mode in ('individual','pooled_equal','pooled_weighted')),
  weights jsonb not null default '{}',      -- {"waiter":1,"runner":0.5}
  updated_at timestamptz not null default now()
);

create table tip_allocations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid not null references payment_attempts(id) on delete cascade,
  staff_id uuid references staff_members(id) on delete set null,   -- null = pool
  amount_minor bigint not null,             -- negative rows for refunds
  created_at timestamptz not null default now()
);
create index on tip_allocations (venue_id, staff_id, created_at);
create index on tip_allocations (attempt_id);

create table settlements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  business_date date not null,              -- in venue timezone
  gross_minor bigint not null default 0,
  tips_minor bigint not null default 0,
  refunds_minor bigint not null default 0,
  fees_minor bigint not null default 0,
  net_minor bigint not null default 0,
  pos_total_minor bigint,                   -- from POS end-of-day, if integrated
  psp_payout_ref text,
  psp_payout_minor bigint,
  status text not null default 'open' check (status in ('open','matched','mismatch','closed')),
  computed_at timestamptz,
  unique (venue_id, business_date)
);

-- =====================================================================
-- Menu + orders
-- =====================================================================
create table menus (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  name_i18n jsonb not null,
  active boolean not null default true,
  version int not null default 1,           -- bumps on any change -> cache key for guest web
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on menus (venue_id);

create table menu_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  menu_id uuid not null references menus(id) on delete cascade,
  name_i18n jsonb not null,
  sort int not null default 0,
  visible boolean not null default true,
  schedule jsonb,                           -- [{"days":[1,2,3],"from":"07:00","to":"11:30"}] venue tz
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on menu_categories (menu_id, sort);

create table menu_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  category_id uuid not null references menu_categories(id) on delete cascade,
  name_i18n jsonb not null,
  desc_i18n jsonb not null default '{}',
  price_minor bigint not null check (price_minor >= 0),
  image_path text,
  allergens text[] not null default '{}',
  tags text[] not null default '{}',        -- vegan, spicy, new...
  available boolean not null default true,  -- 86 switch
  schedule jsonb,
  pos_ref text,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on menu_items (category_id, sort);

create table modifier_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  item_id uuid not null references menu_items(id) on delete cascade,
  name_i18n jsonb not null,
  min_select int not null default 0,
  max_select int not null default 1,
  sort int not null default 0,
  constraint min_le_max check (min_select >= 0 and max_select >= min_select)
);
create index on modifier_groups (item_id);

create table modifiers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  group_id uuid not null references modifier_groups(id) on delete cascade,
  name_i18n jsonb not null,
  price_delta_minor bigint not null default 0,
  available boolean not null default true,
  sort int not null default 0
);
create index on modifiers (group_id);

create table orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  table_id uuid references tables(id) on delete set null,
  bill_id uuid references bills(id) on delete set null,
  guest_user_id uuid references auth.users(id) on delete set null,
  idempotency_key text not null,
  status order_status not null default 'placed',
  pay_mode text not null check (pay_mode in ('now','later')),
  total_minor bigint not null check (total_minor >= 0),
  pos_push_status text not null default 'pending' check (pos_push_status in ('pending','sent','failed','n/a')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, idempotency_key)
);
create index on orders (venue_id, created_at desc);
create index on orders (bill_id);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  menu_item_id uuid references menu_items(id) on delete set null,
  name_snapshot jsonb not null,             -- i18n name at order time
  qty int not null check (qty > 0),
  unit_price_minor bigint not null,
  modifiers jsonb not null default '[]',    -- snapshot [{id,name,price_delta_minor}]
  note text
);
create index on order_items (order_id);

-- =====================================================================
-- Payment links
-- =====================================================================
create table payment_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  code text not null unique default translate(encode(gen_random_bytes(9),'base64'),'+/=','-_'),
  title text not null,
  description text,
  currency char(3) not null default 'AED',
  amount_minor bigint check (amount_minor is null or amount_minor > 0),   -- null = payer chooses
  min_amount_minor bigint,
  allow_partial boolean not null default false,
  paid_minor bigint not null default 0,
  expires_at timestamptz not null,
  status link_status not null default 'active',
  payer_fields jsonb not null default '["name","phone"]',
  created_by uuid not null references staff_members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint link_not_overpaid check (amount_minor is null or paid_minor <= amount_minor)
);
create index on payment_links (venue_id, created_at desc);
create index on payment_links (status, expires_at) where status = 'active';

alter table payment_attempts
  add constraint pa_link_fk foreign key (link_id) references payment_links(id) on delete restrict,
  add constraint pa_order_fk foreign key (order_id) references orders(id) on delete restrict;
create index on payment_attempts (link_id);
create index on payment_attempts (order_id);

-- =====================================================================
-- Terminal (SoftPOS) - adapter-agnostic
-- =====================================================================
create table terminal_devices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  staff_id uuid references staff_members(id) on delete set null,
  platform text not null check (platform in ('ios','android')),
  adapter text not null default 'fake',
  adapter_device_ref text,
  status text not null default 'active' check (status in ('active','disabled')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index on terminal_devices (venue_id);

-- =====================================================================
-- Reviews, notifications, announcements, missions
-- =====================================================================
create table reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  attempt_id uuid unique references payment_attempts(id) on delete set null,
  staff_id uuid references staff_members(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  routed_to text not null check (routed_to in ('external','private')),
  created_at timestamptz not null default now()
);
create index on reviews (venue_id, created_at desc);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid references venues(id) on delete cascade,
  recipient_staff_id uuid not null references staff_members(id) on delete cascade,
  type text not null check (type in ('payment','order','review_low','refund','announcement','link_paid')),
  payload jsonb not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notifications (recipient_staff_id, created_at desc);

create table push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  platform text not null,
  created_at timestamptz not null default now()
);
create index on push_tokens (user_id);

create table announcements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid references venues(id) on delete cascade,
  title text not null, body text not null,
  created_by uuid references staff_members(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on announcements (org_id, created_at desc);

create table missions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  metric text not null check (metric in ('reviews','tips_minor','payments')),
  target bigint not null check (target > 0),
  period_start date not null, period_end date not null,
  created_at timestamptz not null default now()
);
create index on missions (venue_id, period_start);

-- =====================================================================
-- Diners + rewards
-- =====================================================================
create table diners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  phone text,
  name text,
  email citext,
  locale text not null default 'en',
  deleted_at timestamptz,                   -- soft delete, then purge job
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table consents (
  id uuid primary key default gen_random_uuid(),
  diner_id uuid not null references diners(id) on delete cascade,
  purpose consent_purpose not null,
  granted boolean not null,
  policy_version text not null,
  source text not null,                     -- 'app_onboarding' | 'settings' | 'guest_web'
  created_at timestamptz not null default now()   -- append-only history; latest row wins
);
create index on consents (diner_id, purpose, created_at desc);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  diner_id uuid not null references diners(id) on delete cascade,
  plan text not null,
  status sub_status not null,
  trial_end timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  psp text not null default 'fake',
  psp_subscription_ref text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index one_live_sub on subscriptions (diner_id) where status in ('trialing','active','past_due');

create table trial_redemptions (            -- one free trial per phone, ever
  phone_hash text primary key,
  diner_id uuid references diners(id) on delete set null,
  created_at timestamptz not null default now()
);

create table offers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null references venues(id) on delete cascade,
  type offer_type not null,
  title_i18n jsonb not null,
  terms_i18n jsonb not null default '{}',
  pct_bp int check (pct_bp between 0 and 10000),
  max_discount_minor bigint,
  member_only boolean not null default true,
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  schedule jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on offers (venue_id, active);

create table voucher_claims (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references offers(id) on delete cascade,
  diner_id uuid not null references diners(id) on delete cascade,
  redeemed_attempt_id uuid references payment_attempts(id) on delete set null,
  claimed_at timestamptz not null default now(),
  redeemed_at timestamptz,
  unique (offer_id, diner_id)
);
create index on voucher_claims (diner_id);

create table points_ledger (
  id uuid primary key default gen_random_uuid(),
  diner_id uuid not null references diners(id) on delete cascade,
  venue_id uuid references venues(id) on delete set null,
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('earn_payment','redeem','refund_reversal','adjustment','expiry')),
  attempt_id uuid references payment_attempts(id) on delete set null,
  idempotency_key text not null unique,     -- e.g. 'earn:'||attempt_id
  created_at timestamptz not null default now()
);
create index on points_ledger (diner_id, created_at desc);

-- =====================================================================
-- POS integration + leads + audit
-- =====================================================================
create table pos_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  venue_id uuid not null unique references venues(id) on delete cascade,
  provider text not null default 'fake',
  status text not null default 'disconnected' check (status in ('connected','disconnected','error')),
  vault_secret_id uuid,                     -- Supabase Vault reference, never plaintext
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  venue_name text,
  phone text not null,
  email citext,
  tables_bucket text not null check (tables_bucket in ('none','0-10','11-20','21-40','40+')),
  products text[] not null default '{}',
  pos_system text,
  consent_contact boolean not null,
  source text,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  org_id uuid,
  venue_id uuid,
  actor_user_id uuid,
  actor_kind text not null check (actor_kind in ('staff','guest','diner','system','webhook')),
  action text not null,                     -- 'refund.create', 'role.grant', 'menu_item.update' ...
  entity text not null,
  entity_id uuid,
  before jsonb, after jsonb,
  at timestamptz not null default now()
);
create index on audit_log (org_id, at desc);
create index on audit_log (entity, entity_id);
-- append-only: no update/delete for anyone, enforced by RLS (no policies) + revoke
revoke update, delete on audit_log from authenticated, anon;

-- ---------- updated_at triggers ---------------------------------------
do $$ declare t text; begin
  foreach t in array array['organizations','venues','areas','staff_members','tables','bills','bill_items',
    'payment_attempts','refunds','menus','menu_categories','menu_items','orders','payment_links',
    'diners','subscriptions','offers','pos_connections']
  loop execute format('create trigger trg_%1$s_updated before update on %1$s
                       for each row execute function set_updated_at()', t); end loop;
end $$;

-- =====================================================================
-- Money functions (the only way to change bill money columns)
-- =====================================================================

-- Reserve an amount against a bill. Locks the bill row for milliseconds.
-- Returns the attempt (existing one if the idempotency key was seen before).
create or replace function reserve_bill_share(
  p_bill uuid, p_bill_version int, p_mode split_mode, p_share bigint, p_tip bigint,
  p_idem text, p_items jsonb default '[]', p_ttl interval default interval '10 minutes'
) returns payment_attempts
language plpgsql security definer set search_path = public as $$
declare b bills; a payment_attempts; it jsonb; bi bill_items; v venues;
begin
  -- idempotent replay
  select pa.* into a from payment_attempts pa
   join bills bb on bb.id = p_bill
   where pa.venue_id = bb.venue_id and pa.idempotency_key = p_idem;
  if found then return a; end if;

  select * into b from bills where id = p_bill for update;           -- row lock
  if not found then raise exception 'BILL_NOT_FOUND'; end if;
  if not (guest_can_see_table(b.table_id) or has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}'))
    then raise exception 'FORBIDDEN'; end if;
  if b.status not in ('open','part_paid') then raise exception 'BILL_NOT_PAYABLE:%', b.status; end if;
  if b.version <> p_bill_version then raise exception 'BILL_CHANGED:%', b.version; end if;
  select * into v from venues where id = b.venue_id;
  if p_share < least(v.min_payment_minor, b.total_minor - b.paid_minor - b.reserved_minor)
    then raise exception 'BELOW_MINIMUM'; end if;
  if b.paid_minor + b.reserved_minor + p_share > b.total_minor then
    raise exception 'EXCEEDS_REMAINING:%', b.total_minor - b.paid_minor - b.reserved_minor; end if;

  insert into payment_attempts (org_id, venue_id, bill_id, channel, split_mode, idempotency_key,
    payer_user_id, bill_version, currency, share_minor, tip_minor, tip_staff_id, status, reserved_until)
  values (b.org_id, b.venue_id, b.id, 'qr', p_mode, p_idem, auth.uid(), b.version, b.currency,
         p_share, p_tip, (select assigned_staff_id from tables where id = b.table_id),
         'reserved', now() + p_ttl)
  returning * into a;

  if p_mode = 'items' then
    for it in select * from jsonb_array_elements(p_items) loop
      update bill_items set claimed_qty = claimed_qty + (it->>'qty')::numeric
       where id = (it->>'bill_item_id')::uuid and bill_id = b.id and not voided
       returning * into bi;                    -- claim_le_qty check rejects double claims
      if not found then raise exception 'ITEM_UNAVAILABLE'; end if;
      insert into payment_item_claims (attempt_id, bill_item_id, qty, amount_minor)
      values (a.id, bi.id, (it->>'qty')::numeric, (it->>'amount_minor')::bigint);
    end loop;
  end if;

  update bills set reserved_minor = reserved_minor + p_share where id = b.id;   -- no_overpay check guards
  return a;
end $$;

-- Release a reservation (cancel / expire / fail / supersede). Idempotent.
create or replace function release_reservation(p_attempt uuid, p_to attempt_status, p_code text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a payment_attempts;
begin
  select * into a from payment_attempts where id = p_attempt for update;
  if a.status not in ('reserved','pending','unknown') then return; end if;
  if p_to not in ('cancelled','expired','failed') then raise exception 'BAD_TARGET'; end if;
  perform 1 from bills where id = a.bill_id for update;
  update payment_attempts set status = p_to, failure_code = p_code where id = a.id;
  if a.bill_id is not null then
    update bills set reserved_minor = reserved_minor - a.share_minor where id = a.bill_id;
    update bill_items bi set claimed_qty = bi.claimed_qty - c.qty
      from payment_item_claims c where c.attempt_id = a.id and c.bill_item_id = bi.id;
  end if;
end $$;

-- Mark captured (called only by the webhook processor, service role). Idempotent.
create or replace function capture_attempt(p_attempt uuid, p_psp_ref text, p_method text,
  p_brand text, p_last4 text) returns void
language plpgsql security definer set search_path = public as $$
declare a payment_attempts; b bills;
begin
  select * into a from payment_attempts where id = p_attempt for update;
  if a.status = 'captured' then return; end if;
  if a.bill_id is not null then
    select * into b from bills where id = a.bill_id for update;
    update bills set
      reserved_minor = case when a.status in ('reserved','pending','authorized','unknown')
                            then reserved_minor - a.share_minor else reserved_minor end,
      paid_minor = paid_minor + a.share_minor,
      -- late capture of a released attempt can overpay: flag instead of failing the webhook
      status = case
        when paid_minor + a.share_minor > total_minor then 'needs_attention'
        when paid_minor + a.share_minor = total_minor then 'paid'
        else 'part_paid' end::bill_status
    where id = b.id;
  end if;
  if a.link_id is not null then
    update payment_links set paid_minor = paid_minor + a.share_minor,
      status = case when amount_minor is not null and paid_minor + a.share_minor >= amount_minor
                    then 'paid'::link_status else status end
    where id = a.link_id;
  end if;
  update payment_attempts set status = 'captured', psp_payment_ref = p_psp_ref, method = p_method,
    card_brand = p_brand, card_last4 = p_last4, captured_at = now() where id = a.id;
  if a.tip_minor > 0 then
    insert into tip_allocations (org_id, venue_id, attempt_id, staff_id, amount_minor)
    values (a.org_id, a.venue_id, a.id, a.tip_staff_id, a.tip_minor);
  end if;
end $$;

-- Apply a POS change to a bill: bump version, recompute, shed reservations if needed.
create or replace function apply_bill_totals(p_bill uuid, p_subtotal bigint, p_charges bigint,
  p_discount bigint, p_vat bigint, p_total bigint) returns bills
language plpgsql security definer set search_path = public as $$
declare b bills; r record;
begin
  select * into b from bills where id = p_bill for update;
  -- newest reservations go first until the invariant holds again
  for r in select id, share_minor from payment_attempts
           where bill_id = p_bill and status in ('reserved','pending')
           order by created_at desc loop
    exit when b.paid_minor + b.reserved_minor <= p_total;
    perform release_reservation(r.id, 'cancelled', 'BILL_CHANGED');
    b.reserved_minor := b.reserved_minor - r.share_minor;
  end loop;
  update bills set version = version + 1, subtotal_minor = p_subtotal, charges_minor = p_charges,
    discount_minor = p_discount, vat_minor = p_vat, total_minor = p_total,
    status = case when paid_minor > p_total then 'needs_attention'
                  when paid_minor = p_total and p_total > 0 then 'paid'
                  when paid_minor > 0 then 'part_paid' else 'open' end::bill_status
  where id = p_bill returning * into b;
  return b;
end $$;

revoke execute on function capture_attempt(uuid,text,text,text,text) from public, anon, authenticated;
revoke execute on function apply_bill_totals(uuid,bigint,bigint,bigint,bigint,bigint) from public, anon, authenticated;
revoke execute on function release_reservation(uuid,attempt_status,text) from public, anon, authenticated;
-- reserve_bill_share stays callable by authenticated (anon-auth guests are 'authenticated'); it checks access itself.

-- =====================================================================
-- Row level security
-- =====================================================================
do $$ declare t text; begin
  foreach t in array array['organizations','venues','areas','staff_members','staff_roles','tables',
    'guest_sessions','bills','bill_items','payment_attempts','payment_item_claims','refunds',
    'provider_events','receipts','tip_pool_rules','tip_allocations','settlements','menus',
    'menu_categories','menu_items','modifier_groups','modifiers','orders','order_items',
    'payment_links','terminal_devices','reviews','notifications','push_tokens','announcements',
    'missions','diners','consents','subscriptions','trial_redemptions','offers','voucher_claims',
    'points_ledger','pos_connections','leads','audit_log']
  loop execute format('alter table %I enable row level security', t); end loop;
end $$;

-- Staff: read within their venues; write by role.
create policy org_read on organizations for select using (
  exists (select 1 from staff_members s where s.org_id = id and s.user_id = auth.uid()));
create policy org_write on organizations for update using (has_org_role(id, '{owner}'));

create policy venue_read on venues for select using (has_venue_role(id, '{owner,manager,cashier,waiter}'));
create policy venue_write on venues for update using (has_venue_role(id, '{owner,manager}'));
create policy venue_insert on venues for insert with check (has_org_role(org_id, '{owner}'));

-- Generic venue-scoped pattern
do $$ declare t text; begin
  foreach t in array array['areas','tables','menus','offers','terminal_devices','missions','tip_pool_rules']
  loop
    execute format('create policy %1$s_read on %1$s for select using (has_venue_role(venue_id, ''{owner,manager,cashier,waiter}''))', t);
    execute format('create policy %1$s_write on %1$s for all using (has_venue_role(venue_id, ''{owner,manager}'')) with check (has_venue_role(venue_id, ''{owner,manager}''))', t);
  end loop;
end $$;

-- Menu children resolve venue through parents
create policy cat_read on menu_categories for select using (
  exists (select 1 from menus m where m.id = menu_id and has_venue_role(m.venue_id, '{owner,manager,cashier,waiter}')));
create policy cat_write on menu_categories for all using (
  exists (select 1 from menus m where m.id = menu_id and has_venue_role(m.venue_id, '{owner,manager}')));
create policy item_read on menu_items for select using (
  exists (select 1 from menu_categories c join menus m on m.id = c.menu_id
          where c.id = category_id and has_venue_role(m.venue_id, '{owner,manager,cashier,waiter}')));
create policy item_write on menu_items for all using (
  exists (select 1 from menu_categories c join menus m on m.id = c.menu_id
          where c.id = category_id and has_venue_role(m.venue_id, '{owner,manager}')));
-- (modifier_groups / modifiers: same pattern one level deeper; written in the migration)

-- Bills: staff of the venue, or a guest bound to the table. Writes only via functions.
create policy bill_staff_read on bills for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy bill_guest_read on bills for select using (guest_can_see_table(table_id));
create policy bill_items_read on bill_items for select using (
  exists (select 1 from bills b where b.id = bill_id
          and (has_venue_role(b.venue_id, '{owner,manager,cashier,waiter}') or guest_can_see_table(b.table_id))));

-- Payments: staff read; guests read only their own attempts.
create policy pa_staff_read on payment_attempts for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy pa_own_read on payment_attempts for select using (payer_user_id = auth.uid());
create policy refunds_read on refunds for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));
create policy tips_read_mgr on tip_allocations for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));
create policy tips_read_own on tip_allocations for select using (staff_id in (select my_staff_ids()));
create policy settle_read on settlements for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));
create policy receipts_read on receipts for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));

create policy orders_staff on orders for select using (has_venue_role(venue_id, '{owner,manager,cashier,waiter}'));
create policy orders_staff_upd on orders for update using (has_venue_role(venue_id, '{owner,manager,waiter}'));
create policy orders_guest on orders for select using (guest_user_id = auth.uid());
create policy order_items_read on order_items for select using (
  exists (select 1 from orders o where o.id = order_id
          and (o.guest_user_id = auth.uid() or has_venue_role(o.venue_id, '{owner,manager,cashier,waiter}'))));

create policy links_read on payment_links for select using (has_venue_role(venue_id, '{owner,manager,cashier}'));
create policy links_write on payment_links for all using (has_venue_role(venue_id, '{owner,manager,cashier}'))
  with check (has_venue_role(venue_id, '{owner,manager,cashier}'));

create policy reviews_read on reviews for select using (has_venue_role(venue_id, '{owner,manager}'));
create policy notif_own on notifications for select using (recipient_staff_id in (select my_staff_ids()));
create policy notif_mark on notifications for update using (recipient_staff_id in (select my_staff_ids()));
create policy push_own on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ann_read on announcements for select using (
  exists (select 1 from staff_members s where s.org_id = announcements.org_id and s.user_id = auth.uid()));

create policy staff_read on staff_members for select using (
  user_id = auth.uid() or has_org_role(org_id, '{owner}') or exists (
    select 1 from staff_roles r where r.staff_id = staff_members.id and has_venue_role(r.venue_id, '{owner,manager}')));
create policy roles_read on staff_roles for select using (
  staff_id in (select my_staff_ids()) or has_org_role(org_id, '{owner}') or has_venue_role(venue_id, '{owner,manager}'));
-- role grants go through the invite Edge Function (owner cannot be granted by a manager)

create policy guest_sess_own on guest_sessions for select using (user_id = auth.uid());

-- Diners own their data
create policy diner_own on diners for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy consent_own_read on consents for select using (diner_id in (select id from diners where user_id = auth.uid()));
create policy consent_own_ins on consents for insert with check (diner_id in (select id from diners where user_id = auth.uid()));
create policy sub_own on subscriptions for select using (diner_id in (select id from diners where user_id = auth.uid()));
create policy voucher_own on voucher_claims for select using (diner_id in (select id from diners where user_id = auth.uid()));
create policy points_own on points_ledger for select using (diner_id in (select id from diners where user_id = auth.uid()));
create policy offers_public on offers for select using (active);   -- discover screen, anon ok

create policy pos_read on pos_connections for select using (has_venue_role(venue_id, '{owner,manager}'));
create policy audit_read on audit_log for select using (has_org_role(org_id, '{owner}') or has_venue_role(venue_id, '{owner,manager}'));
-- provider_events, trial_redemptions, leads: no policies -> service role only.

-- =====================================================================
-- Realtime: broadcast bill changes to a private topic per bill
-- (Realtime Authorization policies on realtime.messages check guest_can_see_table / staff role)
-- =====================================================================
create or replace function broadcast_bill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(
    jsonb_build_object('id', new.id, 'version', new.version, 'status', new.status,
      'total_minor', new.total_minor, 'paid_minor', new.paid_minor, 'reserved_minor', new.reserved_minor),
    'bill_updated', 'bill:' || new.id::text, true);
  perform realtime.send(jsonb_build_object('table_id', new.table_id, 'status', new.status),
    'table_updated', 'venue:' || new.venue_id::text, true);
  return new;
end $$;
create trigger trg_bill_broadcast after insert or update on bills
  for each row execute function broadcast_bill();

-- =====================================================================
-- Audit triggers on sensitive tables
-- =====================================================================
create or replace function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  insert into audit_log (org_id, venue_id, actor_user_id, actor_kind, action, entity, entity_id, before, after)
  values ((r->>'org_id')::uuid, (r->>'venue_id')::uuid, auth.uid(),
          case when auth.uid() is null then 'system' else 'staff' end,
          tg_table_name || '.' || lower(tg_op), tg_table_name, (r->>'id')::uuid,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['refunds','staff_roles','venues','menu_items','payment_links','tip_pool_rules',
                           'pos_connections','offers','terminal_devices']
  loop execute format('create trigger trg_%1$s_audit after insert or update or delete on %1$s
                       for each row execute function audit_row()', t); end loop;
end $$;

-- =====================================================================
-- Jobs (pg_cron). Edge-function jobs are called via pg_net from cron.
-- =====================================================================
-- every minute: expire stale reservations
select cron.schedule('expire-reservations', '* * * * *', $$
  select release_reservation(id, 'expired', 'TTL')
  from payment_attempts where status = 'reserved' and reserved_until < now() $$);
-- 'pending' past TTL is NOT auto-released: the PSP may still capture. The poll job
-- (Edge Function psp-poll, every 2 min) asks the PSP and releases or captures.

-- every minute: expire payment links
select cron.schedule('expire-links', '* * * * *', $$
  update payment_links set status = 'expired' where status = 'active' and expires_at < now() $$);

-- hourly: purge expired guest sessions
select cron.schedule('purge-guest-sessions', '17 * * * *', $$
  delete from guest_sessions where expires_at < now() - interval '1 day' $$);
