-- Platform layer for plain PostgreSQL 16+ (plain PostgreSQL): the three database roles the app's row-level security is written for,
-- the auth schema the migrations refer to, and the server's own tables (sign-in codes, outbox, job runs).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
-- the role the server connects as must be able to act as the three API roles
grant anon, authenticated, service_role to current_user;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, created_at timestamptz not null default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
-- the migrations decide what each role may use: they revoke what they do not want exposed
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists server;
revoke all on schema server from public;
create table if not exists server.migration (name text primary key, applied_at timestamptz not null default now());
-- one row per person who asked for a code; only a hash of the code is kept
create table if not exists server.login_code (
  email text primary key, code_hash text not null, expires_at timestamptz not null, attempts int not null default 0, sent_at timestamptz not null default now()
);
create table if not exists server.session (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz not null default now(), last_seen timestamptz not null default now(),
  expires_at timestamptz not null, revoked_at timestamptz, user_agent text
);
create index if not exists server_session_by_user on server.session (user_id) where revoked_at is null;
-- messages the server has sent or tried to send (a local outbox for development, an audit trail otherwise)
create table if not exists server.outbox (
  id bigserial primary key, created_at timestamptz not null default now(), kind text not null, to_email text not null, subject text not null, body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')), attempts int not null default 0, last_error text, sent_at timestamptz
);
create table if not exists server.job_run (
  id bigserial primary key, job text not null, started_at timestamptz not null default now(), finished_at timestamptz, ok boolean, detail text
);
create index if not exists job_run_job on server.job_run (job, started_at desc);
