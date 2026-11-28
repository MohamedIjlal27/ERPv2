-- Local-only stubs for auth/realtime/cron so schema.sql loads on plain Postgres 16.
-- Not for Supabase. Create roles anon, authenticated, service_role first on a fresh cluster.
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;

create schema realtime; create table realtime.sent(payload jsonb, event text, topic text, private boolean);
create function realtime.send(p jsonb, e text, t text, pr boolean) returns void language sql as $$ insert into realtime.sent values (p,e,t,pr) $$;
create schema cron; create table cron.jobs(name text, sched text, cmd text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values(n,s,c); select 1::bigint $$;
