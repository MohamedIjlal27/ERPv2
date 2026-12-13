-- Duplicate review and merge for contacts and accounts. A merge keeps one record (the master), copies chosen values from the other, moves everything that pointed at the other
-- (activities, notes, emails, files, consents, deals, quotes, tags, list memberships, linked customers ...) to the master, then removes the other.
-- The log keeps a snapshot, so a merge can be undone for 7 days; old ids redirect to the master.
create table merge_log (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, object text not null check (object in ('contact', 'account')),
  master_id uuid not null, loser_id uuid not null, master_before jsonb not null, loser_snapshot jsonb not null, taken text[] not null default '{}', relinked jsonb not null default '[]', dropped int not null default 0,
  merged_by uuid references user_profile(id) on delete set null, merged_at timestamptz not null default now(), undone_at timestamptz
);
create index on merge_log (company_id, object, loser_id);
create table duplicate_dismissed (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade, object text not null check (object in ('contact', 'account')),
  a_id uuid not null, b_id uuid not null, check (a_id < b_id), dismissed_by uuid references user_profile(id) on delete set null, dismissed_at timestamptz not null default now(), unique (company_id, object, a_id, b_id)
);
alter table merge_log enable row level security; alter table duplicate_dismissed enable row level security; revoke all on merge_log, duplicate_dismissed from anon, authenticated;
create trigger aud_merge_log after insert or update on merge_log for each row execute function audit_row('merge_log');
create view merge_log_v as select m.id, m.company_id, m.object, m.master_id, m.loser_id, m.taken, m.dropped, m.merged_at, m.undone_at, m.merged_by,
  coalesce(nullif(btrim(concat_ws(' ', m.loser_snapshot ->> 'first_name', m.loser_snapshot ->> 'last_name')), ''), m.loser_snapshot ->> 'name') as loser_title,
  (m.undone_at is null and m.merged_at > now() - interval '7 days') as can_undo from merge_log m where m.company_id = current_company() and has_perm(m.object, 'edit');
create view duplicate_dismissed_v as select d.object, d.a_id, d.b_id from duplicate_dismissed d where d.company_id = current_company() and has_perm(d.object, 'read');
grant select on merge_log_v, duplicate_dismissed_v to authenticated;

create or replace function record_merge(p_object text, p_master uuid, p_loser uuid, p_take text[]) returns uuid language plpgsql security definer set search_path = public as $$
declare v_cid uuid := current_company(); mo uuid; lo uuid; m jsonb; l jsonb; fk record; v_ids uuid[]; v_moved uuid[]; v_rid uuid; v_log jsonb := '[]'; v_dropped int := 0; v_col text; v_id uuid; v_rc int;
  poly text[][] := array[['activity', 'related_type', 'related_id'], ['note', 'related_type', 'related_id'], ['email_log', 'related_type', 'related_id'], ['next_action', 'related_type', 'related_id'], ['attachment', 'parent_type', 'parent_id'], ['consent', 'subject_type', 'subject_id'], ['record_tag', 'object', 'record_id']];
  i int;
begin
  if v_cid is null then raise exception 'FORBIDDEN'; end if;
  if p_object not in ('contact', 'account') then perform err('INVALID_INPUT', 'object'); end if;
  if p_master is null or p_loser is null or p_master = p_loser then perform err('INVALID_INPUT', 'records'); end if;
  if not has_perm(p_object, 'edit') then raise exception 'FORBIDDEN'; end if;
  execute format('select owner_id, to_jsonb(t) from %I t where id = $1 and company_id = $2 for update', p_object) into mo, m using p_master, v_cid; get diagnostics v_rc = row_count; if v_rc = 0 then perform err('NOT_FOUND'); end if;
  execute format('select owner_id, to_jsonb(t) from %I t where id = $1 and company_id = $2 for update', p_object) into lo, l using p_loser, v_cid; get diagnostics v_rc = row_count; if v_rc = 0 then perform err('NOT_FOUND'); end if;
  if not (can_see(p_object, mo) and can_see(p_object, lo)) then raise exception 'FORBIDDEN'; end if;
  foreach v_col in array coalesce(p_take, '{}') loop
    if v_col in ('id', 'company_id', 'created_at', 'updated_at', 'version') or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = p_object and column_name = v_col) then perform err('INVALID_INPUT', 'fields'); end if;
    execute format('update %1$I t set %2$I = (jsonb_populate_record(null::%1$I, $2)).%2$I where id = $1', p_object, v_col) using p_master, l;
  end loop;
  -- real foreign keys that point at the record
  for fk in select cl.relname as tbl, a.attname as col from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_namespace n on n.oid = cl.relnamespace join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and c.confrelid = ('public.' || p_object)::regclass and array_length(c.conkey, 1) = 1 and n.nspname = 'public' and cl.relname <> 'merge_log'
              and exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = cl.relname and k.column_name = 'id') loop
    execute format('select coalesce(array_agg(id), ''{}'') from %I where %I = $1 and id <> $2', fk.tbl, fk.col) into v_ids using p_loser, p_master; v_moved := '{}';
    foreach v_rid in array v_ids loop
      begin execute format('update %I set %I = $1 where id = $2', fk.tbl, fk.col) using p_master, v_rid; v_moved := v_moved || v_rid;
      exception when unique_violation then v_dropped := v_dropped + 1; end;
    end loop;
    if cardinality(v_moved) > 0 then v_log := v_log || jsonb_build_array(jsonb_build_object('t', fk.tbl, 'c', fk.col, 'ids', to_jsonb(v_moved))); end if;
  end loop;
  -- rows that point at a record by type and id
  for i in 1 .. array_length(poly, 1) loop
    execute format('select coalesce(array_agg(id), ''{}'') from %I where %I = $1 and %I = $2', poly[i][1], poly[i][2], poly[i][3]) into v_ids using p_object, p_loser; v_moved := '{}';
    foreach v_rid in array v_ids loop
      begin execute format('update %I set %I = $1 where id = $2', poly[i][1], poly[i][3]) using p_master, v_rid; v_moved := v_moved || v_rid;
      exception when unique_violation then v_dropped := v_dropped + 1; end;
    end loop;
    if cardinality(v_moved) > 0 then v_log := v_log || jsonb_build_array(jsonb_build_object('t', poly[i][1], 'c', poly[i][3], 'ids', to_jsonb(v_moved))); end if;
  end loop;
  select coalesce(array_agg(sm.id), '{}') into v_ids from segment_member sm join segment s on s.id = sm.segment_id where s.object = p_object and sm.record_id = p_loser; v_moved := '{}';
  foreach v_rid in array v_ids loop
    begin update segment_member set record_id = p_master where id = v_rid; v_moved := v_moved || v_rid; exception when unique_violation then v_dropped := v_dropped + 1; end;
  end loop;
  if cardinality(v_moved) > 0 then v_log := v_log || jsonb_build_array(jsonb_build_object('t', 'segment_member', 'c', 'record_id', 'ids', to_jsonb(v_moved))); end if;
  execute format('delete from %I where id = $1', p_object) using p_loser;
  insert into merge_log (company_id, object, master_id, loser_id, master_before, loser_snapshot, taken, relinked, dropped, merged_by)
    values (v_cid, p_object, p_master, p_loser, m, l, coalesce(p_take, '{}'), v_log, v_dropped, current_profile_id()) returning id into v_id;
  return v_id;
end $$;

create or replace function merge_undo(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare g merge_log; e jsonb; v_col text; v_rc int; mo uuid;
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  select * into g from merge_log where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  if not has_perm(g.object, 'edit') then raise exception 'FORBIDDEN'; end if;
  if g.undone_at is not null or g.merged_at <= now() - interval '7 days' then perform err('INVALID_STATE'); end if;
  execute format('select owner_id from %I where id = $1 and company_id = $2 for update', g.object) into mo using g.master_id, g.company_id; get diagnostics v_rc = row_count; if v_rc = 0 then perform err('INVALID_STATE'); end if;
  if not can_see(g.object, mo) then raise exception 'FORBIDDEN'; end if;
  execute format('insert into %1$I select * from jsonb_populate_record(null::%1$I, $1)', g.object) using g.loser_snapshot;
  for e in select * from jsonb_array_elements(g.relinked) loop
    execute format('update %I set %I = $1 where id in (select jsonb_array_elements_text($3)::uuid) and %I = $2', e ->> 't', e ->> 'c', e ->> 'c') using g.loser_id, g.master_id, e -> 'ids';
  end loop;
  foreach v_col in array g.taken loop
    execute format('update %1$I t set %2$I = (jsonb_populate_record(null::%1$I, $2)).%2$I where id = $1', g.object, v_col) using g.master_id, g.master_before;
  end loop;
  update merge_log set undone_at = now() where id = p_id;
end $$;

create or replace function merge_redirect(p_object text, p_id uuid) returns uuid language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := p_id; v_next uuid; n int := 0;
begin
  if current_company() is null then raise exception 'FORBIDDEN'; end if;
  loop
    select master_id into v_next from merge_log where company_id = current_company() and object = p_object and loser_id = v_id and undone_at is null order by merged_at desc limit 1;
    exit when v_next is null or n >= 5; v_id := v_next; n := n + 1;
  end loop;
  return case when v_id = p_id then null else v_id end;
end $$;

create or replace function duplicate_dismiss(p_object text, p_a uuid, p_b uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if current_company() is null or p_object not in ('contact', 'account') or p_a = p_b then perform err('INVALID_INPUT', 'records'); end if;
  if not has_perm(p_object, 'edit') then raise exception 'FORBIDDEN'; end if;
  insert into duplicate_dismissed (company_id, object, a_id, b_id, dismissed_by) values (current_company(), p_object, least(p_a, p_b), greatest(p_a, p_b), current_profile_id()) on conflict do nothing;
end $$;
revoke all on function record_merge(text, uuid, uuid, text[]), merge_undo(uuid), merge_redirect(text, uuid), duplicate_dismiss(text, uuid, uuid) from public, anon;
grant execute on function record_merge(text, uuid, uuid, text[]), merge_undo(uuid), merge_redirect(text, uuid), duplicate_dismiss(text, uuid, uuid) to authenticated;
