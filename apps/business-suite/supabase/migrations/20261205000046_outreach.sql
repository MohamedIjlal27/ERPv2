-- Outreach: follow-up cadences (drip), public forms that make leads, and customer review requests.
-- Permission object "outreach": read, create (enrol people, request reviews, run cadences), edit (cadence, form and review settings). Administrators can do everything.
create table cadence (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), steps jsonb not null default '[]' check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 30), active boolean not null default true, created_at timestamptz not null default now());
create unique index cadence_name on cadence (company_id, lower(btrim(name)));
create table cadence_enrollment (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, cadence_id uuid not null references cadence(id) on delete cascade,
  subject_type text not null check (subject_type in ('lead', 'contact')), subject_id uuid not null, owner_id uuid references user_profile(id) on delete set null, started_on date not null default current_date,
  step_index int not null default 0 check (step_index >= 0), status text not null default 'active' check (status in ('active', 'done', 'stopped')), stopped_reason text not null default '', created_at timestamptz not null default now());
create unique index cadence_enrollment_one on cadence_enrollment (cadence_id, subject_type, subject_id) where status = 'active';
create index on cadence_enrollment (company_id, status);
create table outreach_form (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80), slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'), title text not null default '' check (length(title) <= 120), intro text not null default '' check (length(intro) <= 1000),
  thanks text not null default 'Thank you. We will be in touch.' check (length(thanks) <= 500), consent_text text not null default '' check (length(consent_text) <= 500),
  fields jsonb not null check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) between 1 and 12), cadence_id uuid references cadence(id) on delete set null, owner_id uuid references user_profile(id) on delete set null,
  active boolean not null default true, created_at timestamptz not null default now());
create table form_submission (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, form_id uuid not null references outreach_form(id) on delete cascade,
  lead_id uuid references lead(id) on delete set null, submitted jsonb not null, created_at timestamptz not null default now());
create index on form_submission (form_id, created_at);
create table outreach_setting (company_id uuid primary key references company(id) on delete cascade, review_url text not null default '' check (length(review_url) <= 300 and (review_url = '' or review_url ~ '^https://')),
  review_threshold int not null default 4 check (review_threshold between 2 and 5), review_message text not null default 'Hi {{first_name}}, how did we do? Please rate us: {{link}}' check (length(review_message) between 1 and 500));
create table review_request (id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, contact_id uuid not null references contact(id) on delete cascade,
  token text not null unique, status text not null default 'sent' check (status in ('sent', 'rated')), rating int check (rating between 1 and 5), comment text not null default '' check (length(comment) <= 1000),
  created_by uuid references user_profile(id) on delete set null, created_at timestamptz not null default now(), rated_at timestamptz);
create index on review_request (company_id, created_at);
alter table cadence enable row level security; alter table cadence_enrollment enable row level security; alter table outreach_form enable row level security; alter table form_submission enable row level security; alter table outreach_setting enable row level security; alter table review_request enable row level security;
revoke all on cadence, cadence_enrollment, outreach_form, form_submission, outreach_setting, review_request from anon, authenticated;
create trigger aud_cadence after insert or update or delete on cadence for each row execute function audit_row('cadence');
create trigger aud_outreach_form after insert or update or delete on outreach_form for each row execute function audit_row('outreach_form');
create trigger aud_review_request after insert or update on review_request for each row execute function audit_row('review_request');
create view cadence_v as select c.id, c.name, c.steps, c.active from cadence c where c.company_id = current_company() and has_perm('outreach', 'read');
create view cadence_enrollment_v as select e.id, e.cadence_id, e.subject_type, e.subject_id, e.owner_id, e.started_on, e.step_index, e.status, e.stopped_reason from cadence_enrollment e where e.company_id = current_company() and has_perm('outreach', 'read')
  and ((e.subject_type = 'lead' and can_see('lead', (select owner_id from lead l where l.id = e.subject_id))) or (e.subject_type = 'contact' and can_see('contact', (select owner_id from contact c where c.id = e.subject_id))));
create view outreach_form_v as select f.id, f.name, f.slug, f.title, f.intro, f.thanks, f.consent_text, f.fields, f.cadence_id, f.owner_id, f.active, (select count(*) from form_submission s where s.form_id = f.id)::int as submissions from outreach_form f where f.company_id = current_company() and has_perm('outreach', 'read');
create view form_submission_v as select s.id, s.form_id, s.lead_id, s.submitted as "values", s.created_at from form_submission s where s.company_id = current_company() and has_perm('outreach', 'read') and (s.lead_id is null or can_see('lead', (select owner_id from lead l where l.id = s.lead_id)));
create view outreach_setting_v as select s.review_url, s.review_threshold, s.review_message from outreach_setting s where s.company_id = current_company() and has_perm('outreach', 'read');
create view review_request_v as select r.id, r.contact_id, r.token, r.status, r.rating, r.comment, r.created_at, r.rated_at from review_request r where r.company_id = current_company() and has_perm('outreach', 'read') and can_see('contact', (select owner_id from contact c where c.id = r.contact_id));
grant select on cadence_v, cadence_enrollment_v, outreach_form_v, form_submission_v, outreach_setting_v, review_request_v to authenticated;

create or replace function outreach_need(p_action text) returns uuid language plpgsql stable security definer set search_path = public as $$
begin if current_company() is null or not (has_perm('outreach', p_action) or is_admin()) then raise exception 'FORBIDDEN'; end if; return current_company(); end $$;
-- steps: [{day 0..365 (days after enrolment), kind task|message, title, body}]
create or replace function cadence_steps_ok(p jsonb) returns boolean language plpgsql immutable as $$
declare s jsonb; last_day int := -1;
begin
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 30 then return false; end if;
  for s in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(s -> 'day') <> 'number' or (s ->> 'day')::numeric <> floor((s ->> 'day')::numeric) or (s ->> 'day')::int not between 0 and 365 or (s ->> 'day')::int < last_day then return false; end if;
    if (s ->> 'kind') not in ('task', 'message') or length(btrim(coalesce(s ->> 'title', ''))) not between 1 and 120 or (s ->> 'kind' = 'message' and length(btrim(coalesce(s ->> 'body', ''))) not between 1 and 1000) then return false; end if;
    last_day := (s ->> 'day')::int;
  end loop; return true;
end $$;
create or replace function cadence_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('edit'); r uuid := p_id;
begin
  if not cadence_steps_ok(coalesce(p -> 'steps', '[]')) then perform err('INVALID_INPUT', 'steps'); end if;
  begin
    if p_id is null then insert into cadence (company_id, name, steps, active) values (v, p ->> 'name', coalesce(p -> 'steps', '[]'), coalesce((p ->> 'active')::boolean, true)) returning id into r;
    else update cadence set name = p ->> 'name', steps = coalesce(p -> 'steps', '[]'), active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function cadence_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('edit');
begin delete from cadence where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function cadence_enroll(p_cadence uuid, p_type text, p_subject uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('create'); o uuid; r uuid;
begin
  if not exists (select 1 from cadence where id = p_cadence and company_id = v and active) then perform err('NOT_FOUND'); end if;
  if p_type = 'lead' then select owner_id into o from lead where id = p_subject and company_id = v and status <> 'converted'; elsif p_type = 'contact' then select owner_id into o from contact where id = p_subject and company_id = v and anonymised_at is null; else perform err('INVALID_INPUT', 'values'); end if;
  if not found or not can_see(p_type, o) then perform err('NOT_FOUND'); end if;
  begin insert into cadence_enrollment (company_id, cadence_id, subject_type, subject_id, owner_id) values (v, p_cadence, p_type, p_subject, coalesce(o, current_profile_id())) returning id into r;
  exception when unique_violation then perform err('ALREADY_ENROLLED'); end;
  return r;
end $$;
create or replace function cadence_stop(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('create');
begin update cadence_enrollment set status = 'stopped', stopped_reason = 'stopped by hand' where id = p_id and company_id = v and status = 'active'; if not found then perform err('NOT_FOUND'); end if; end $$;
-- A person who writes back stops their cadences (they are talking to us now).
create or replace function cadence_stop_on_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare t msg_thread;
begin
  if new.direction <> 'in' then return new; end if; select * into t from msg_thread where id = new.thread_id;
  update cadence_enrollment set status = 'stopped', stopped_reason = 'replied' where status = 'active' and company_id = t.company_id and ((subject_type = 'contact' and subject_id = t.contact_id) or (subject_type = 'lead' and subject_id = t.lead_id));
  return new;
end $$;
create trigger trg_cadence_stop_on_reply after insert on msg_message for each row execute function cadence_stop_on_reply();
-- Do every step that is due today; each step runs once. A task becomes an activity for the owner; a message goes into the person's inbox thread (stand-in channel). Returns how many steps ran.
create or replace function cadence_run() returns int language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('create'); e cadence_enrollment; c cadence; st jsonb; n int := 0; fn text; ln text; co text; ph text; em text; ch text; hd text; tid uuid; owner uuid;
begin
  for e in select * from cadence_enrollment where company_id = v and status = 'active' order by created_at for update loop
    select * into c from cadence where id = e.cadence_id;
    loop
      exit when e.status <> 'active'; st := c.steps -> e.step_index;
      if st is null then update cadence_enrollment set status = 'done', step_index = e.step_index where id = e.id; exit; end if;
      exit when e.started_on + (st ->> 'day')::int > current_date;
      if e.subject_type = 'lead' then select first_name, last_name, company_name, coalesce(nullif(mobile, ''), phone), email into fn, ln, co, ph, em from lead where id = e.subject_id;
      else select first_name, last_name, (select name from account a where a.id = contact.account_id), coalesce(nullif(mobile, ''), phone), email into fn, ln, co, ph, em from contact where id = e.subject_id; end if;
      owner := coalesce(e.owner_id, current_profile_id());
      if st ->> 'kind' = 'message' and (coalesce(ph, '') <> '' or coalesce(em, '') <> '') then
        ch := case when coalesce(ph, '') <> '' then 'whatsapp' else 'email' end; hd := case when ch = 'email' then em else ph end;
        select id into tid from msg_thread where company_id = v and channel = ch and lower(btrim(handle)) = lower(btrim(hd)) limit 1;
        if tid is null then insert into msg_thread (company_id, channel, handle, display_name, contact_id, lead_id) values (v, ch, hd, btrim(coalesce(fn, '') || ' ' || coalesce(ln, '')), case when e.subject_type = 'contact' then e.subject_id end, case when e.subject_type = 'lead' then e.subject_id end) returning id into tid; end if;
        insert into msg_message (company_id, thread_id, direction, body, created_by) values (v, tid, 'out', msg_render(st ->> 'body', fn, ln, co), owner);
        update msg_thread set last_at = now(), last_text = left(msg_render(st ->> 'body', fn, ln, co), 200) where id = tid;
      else
        insert into activity (company_id, owner_id, kind, subject, due_date, related_type, related_id, description) values (v, owner, 'task', left(st ->> 'title', 200), current_date, e.subject_type, e.subject_id,
          case when st ->> 'kind' = 'message' then 'No phone or email on file. Send by hand: ' || left(st ->> 'body', 800) else 'Cadence: ' || c.name end);
      end if;
      n := n + 1; e.step_index := e.step_index + 1; update cadence_enrollment set step_index = e.step_index where id = e.id;
    end loop;
  end loop;
  return n;
end $$;

-- forms
create or replace function outreach_form_save(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('edit'); r uuid := p_id; f jsonb; keys text[] := '{}'; k text;
begin
  if jsonb_typeof(p -> 'fields') <> 'array' then perform err('INVALID_INPUT', 'fields'); end if;
  for f in select * from jsonb_array_elements(p -> 'fields') loop
    k := f ->> 'key'; if k not in ('first_name', 'last_name', 'company_name', 'email', 'phone', 'message') or k = any(keys) or length(btrim(coalesce(f ->> 'label', ''))) not between 1 and 80 or coalesce(f ->> 'type', 'text') not in ('text', 'email', 'phone', 'textarea') then perform err('INVALID_INPUT', 'fields'); end if; keys := keys || k;
  end loop;
  if not ('email' = any(keys) or 'phone' = any(keys)) then perform err('INVALID_INPUT', 'fields'); end if;
  if (p ->> 'cadence_id') is not null and not exists (select 1 from cadence where id = (p ->> 'cadence_id')::uuid and company_id = v) then perform err('NOT_FOUND'); end if;
  begin
    if p_id is null then insert into outreach_form (company_id, name, slug, title, intro, thanks, consent_text, fields, cadence_id, owner_id, active) values (v, p ->> 'name', p ->> 'slug', coalesce(p ->> 'title', ''), coalesce(p ->> 'intro', ''), coalesce(nullif(p ->> 'thanks', ''), 'Thank you. We will be in touch.'), coalesce(p ->> 'consent_text', ''), p -> 'fields', (p ->> 'cadence_id')::uuid, (p ->> 'owner_id')::uuid, coalesce((p ->> 'active')::boolean, true)) returning id into r;
    else update outreach_form set name = p ->> 'name', slug = p ->> 'slug', title = coalesce(p ->> 'title', ''), intro = coalesce(p ->> 'intro', ''), thanks = coalesce(nullif(p ->> 'thanks', ''), 'Thank you. We will be in touch.'), consent_text = coalesce(p ->> 'consent_text', ''), fields = p -> 'fields', cadence_id = (p ->> 'cadence_id')::uuid, owner_id = (p ->> 'owner_id')::uuid, active = coalesce((p ->> 'active')::boolean, true) where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end if;
  exception when unique_violation then perform err('DUPLICATE_NAME'); when check_violation or not_null_violation then perform err('INVALID_INPUT', 'values'); end;
  return r;
end $$;
create or replace function outreach_form_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('edit');
begin delete from outreach_form where id = p_id and company_id = v; if not found then perform err('NOT_FOUND'); end if; end $$;
create or replace function form_public_view(p_slug text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f outreach_form;
begin
  select * into f from outreach_form where slug = lower(p_slug) and active; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('name', f.name, 'title', f.title, 'intro', f.intro, 'fields', f.fields, 'consent_text', f.consent_text, 'company', (select name from company where id = f.company_id));
end $$;
-- Anyone can submit; a lead is made (or the existing lead with that email is reused), marketing consent is recorded only if the box was ticked, and the lead joins the form's cadence.
create or replace function form_public_submit(p_slug text, p_values jsonb, p_consent boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare f outreach_form; fl jsonb; k text; val text; vals jsonb := '{}'; em text; ph text; lid uuid; own uuid; sub uuid; fname text; lname text;
begin
  select * into f from outreach_form where slug = lower(p_slug) and active; if not found then perform err('NOT_FOUND'); end if;
  if (select count(*) from form_submission where form_id = f.id and created_at > now() - interval '1 hour') >= 30 then perform err('RATE_LIMITED'); end if;
  for fl in select * from jsonb_array_elements(f.fields) loop
    k := fl ->> 'key'; val := btrim(coalesce(p_values ->> k, ''));
    if length(val) > 1000 or (coalesce((fl ->> 'required')::boolean, false) and val = '') then perform err('INVALID_INPUT', k); end if;
    if k = 'email' and val <> '' and val !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform err('INVALID_INPUT', k); end if;
    if k = 'phone' and val <> '' and length(regexp_replace(val, '\D', '', 'g')) not between 7 and 15 then perform err('INVALID_INPUT', k); end if;
    vals := vals || jsonb_build_object(k, val);
  end loop;
  em := lower(coalesce(vals ->> 'email', '')); ph := coalesce(vals ->> 'phone', ''); if em = '' and ph = '' then perform err('INVALID_INPUT', 'email'); end if;
  fname := coalesce(vals ->> 'first_name', ''); lname := coalesce(vals ->> 'last_name', ''); if fname = '' and lname = '' then lname := coalesce(nullif(split_part(em, '@', 1), ''), ph); end if;
  own := coalesce(f.owner_id, (select id from user_profile where company_id = f.company_id and is_admin and active order by created_at limit 1));
  if em <> '' then select id into lid from lead where company_id = f.company_id and lower(email) = em and status <> 'converted' limit 1; end if;
  if lid is null then
    insert into lead (company_id, owner_id, first_name, last_name, company_name, email, phone, source, description) values (f.company_id, own, left(fname, 120), left(lname, 120), left(coalesce(vals ->> 'company_name', ''), 200), em, ph, 'web form', left(coalesce(vals ->> 'message', ''), 1000)) returning id into lid;
    if p_consent then insert into consent (company_id, subject_type, subject_id, purpose, granted, proof) values (f.company_id, 'lead', lid, 'marketing', true, 'form ' || f.slug); end if;
    if f.cadence_id is not null and exists (select 1 from cadence where id = f.cadence_id and active) then insert into cadence_enrollment (company_id, cadence_id, subject_type, subject_id, owner_id) values (f.company_id, f.cadence_id, 'lead', lid, own) on conflict do nothing; end if;
  end if;
  insert into form_submission (company_id, form_id, lead_id, submitted) values (f.company_id, f.id, lid, vals) returning id into sub;
  return jsonb_build_object('thanks', f.thanks);
end $$;

-- reviews
create or replace function outreach_setting_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('edit');
begin
  begin insert into outreach_setting (company_id, review_url, review_threshold, review_message) values (v, coalesce(p ->> 'review_url', ''), coalesce((p ->> 'review_threshold')::int, 4), coalesce(nullif(p ->> 'review_message', ''), 'Hi {{first_name}}, how did we do? Please rate us: {{link}}'))
    on conflict (company_id) do update set review_url = excluded.review_url, review_threshold = excluded.review_threshold, review_message = excluded.review_message;
  exception when check_violation or invalid_text_representation then perform err('INVALID_INPUT', 'values'); end;
end $$;
create or replace function review_request_send(p_contact uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid := outreach_need('create'); c contact; tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); r uuid; ch text; hd text; tid uuid; msg text; s outreach_setting;
begin
  select * into c from contact where id = p_contact and company_id = v and anonymised_at is null; if not found or not can_see('contact', c.owner_id) then perform err('NOT_FOUND'); end if;
  if exists (select 1 from review_request where contact_id = p_contact and status = 'sent' and created_at > now() - interval '30 days') then perform err('ALREADY_REQUESTED'); end if;
  insert into review_request (company_id, contact_id, token, created_by) values (v, p_contact, tok, current_profile_id()) returning id into r;
  select * into s from outreach_setting where company_id = v; msg := replace(msg_render(coalesce(s.review_message, 'Hi {{first_name}}, how did we do? Please rate us: {{link}}'), c.first_name, c.last_name, ''), '{{link}}', '/r/' || tok);
  if c.mobile <> '' or c.phone <> '' or c.email <> '' then
    ch := case when c.mobile <> '' or c.phone <> '' then 'whatsapp' else 'email' end; hd := case when ch = 'email' then c.email else case when c.mobile <> '' then c.mobile else c.phone end end;
    select id into tid from msg_thread where company_id = v and channel = ch and lower(btrim(handle)) = lower(btrim(hd)) limit 1;
    if tid is null then insert into msg_thread (company_id, channel, handle, display_name, contact_id) values (v, ch, hd, btrim(c.first_name || ' ' || c.last_name), c.id) returning id into tid; end if;
    insert into msg_message (company_id, thread_id, direction, body, created_by) values (v, tid, 'out', msg, current_profile_id()); update msg_thread set last_at = now(), last_text = left(msg, 200) where id = tid;
  end if;
  return jsonb_build_object('id', r, 'token', tok);
end $$;
create or replace function review_public_view(p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r review_request;
begin
  select * into r from review_request where token = p_token; if not found then perform err('NOT_FOUND'); end if;
  return jsonb_build_object('company', (select name from company where id = r.company_id), 'first_name', (select first_name from contact where id = r.contact_id), 'status', r.status);
end $$;
create or replace function review_public_submit(p_token text, p_rating int, p_comment text) returns jsonb language plpgsql security definer set search_path = public as $$
declare r review_request; s outreach_setting; o uuid; nm text;
begin
  select * into r from review_request where token = p_token for update; if not found then perform err('NOT_FOUND'); end if;
  if r.status = 'rated' then perform err('ALREADY_RATED'); end if; if p_rating is null or p_rating not between 1 and 5 or length(coalesce(p_comment, '')) > 1000 then perform err('INVALID_INPUT', 'rating'); end if;
  update review_request set status = 'rated', rating = p_rating, comment = btrim(coalesce(p_comment, '')), rated_at = now() where id = r.id;
  select * into s from outreach_setting where company_id = r.company_id;
  if p_rating < coalesce(s.review_threshold, 4) then
    select owner_id, btrim(first_name || ' ' || last_name) into o, nm from contact where id = r.contact_id;
    insert into activity (company_id, owner_id, kind, subject, due_date, related_type, related_id, description) values (r.company_id, o, 'task', 'Follow up: ' || p_rating || ' star review from ' || nm, current_date, 'contact', r.contact_id, left(coalesce(p_comment, ''), 500));
  end if;
  return jsonb_build_object('share_url', case when p_rating >= coalesce(s.review_threshold, 4) and coalesce(s.review_url, '') <> '' then s.review_url end);
end $$;
create or replace function bootstrap_outreach(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into permission_set (company_id, name, grants) values (p_company, 'Outreach', '{"outreach":{"read":true,"create":true},"lead":{"read":true},"contact":{"read":true}}') on conflict do nothing;
  insert into outreach_setting (company_id) values (p_company) on conflict do nothing;
end $$;
create or replace function company_outreach_bootstrap() returns trigger language plpgsql security definer set search_path = public as $$ begin perform bootstrap_outreach(new.id); return new; end $$;
create trigger trg_company_outreach after insert on company for each row execute function company_outreach_bootstrap();
select bootstrap_outreach(id) from company;
revoke all on function bootstrap_outreach(uuid), company_outreach_bootstrap(), outreach_need(text), cadence_stop_on_reply(), cadence_steps_ok(jsonb) from public, anon, authenticated;
revoke all on function cadence_save(uuid, jsonb), cadence_delete(uuid), cadence_enroll(uuid, text, uuid), cadence_stop(uuid), cadence_run(), outreach_form_save(uuid, jsonb), outreach_form_delete(uuid), outreach_setting_save(jsonb), review_request_send(uuid), form_public_view(text), form_public_submit(text, jsonb, boolean), review_public_view(text), review_public_submit(text, int, text) from public;
grant execute on function cadence_save(uuid, jsonb), cadence_delete(uuid), cadence_enroll(uuid, text, uuid), cadence_stop(uuid), cadence_run(), outreach_form_save(uuid, jsonb), outreach_form_delete(uuid), outreach_setting_save(jsonb), review_request_send(uuid) to authenticated;
grant execute on function form_public_view(text), form_public_submit(text, jsonb, boolean), review_public_view(text), review_public_submit(text, int, text) to anon, authenticated;
