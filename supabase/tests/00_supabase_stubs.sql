-- Local-only stand-ins for Supabase's auth / realtime / cron so migrations load on plain Postgres 16.
-- Not deployed. Roles mirror Supabase's: anon, authenticated, service_role (bypasses RLS).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
create schema realtime;
create table realtime.sent (payload jsonb, event text, topic text, private boolean);
create function realtime.send(p jsonb, e text, t text, pr boolean) returns void language sql as $$ insert into realtime.sent values (p, e, t, pr) $$;
create table realtime.messages (id bigint generated always as identity primary key, topic text not null, payload jsonb);
create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
create schema cron;
create table cron.jobs (name text, sched text, cmd text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c); select 1::bigint $$;
grant usage on schema auth, realtime to anon, authenticated, service_role;
