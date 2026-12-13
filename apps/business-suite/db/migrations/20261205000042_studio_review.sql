-- Design review: a designer sends a design for approval, an administrator (not the designer) approves it or asks for changes. Changing an approved design puts it back to draft.
alter table design add column status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'changes_requested')), add column review_note text not null default '' check (length(review_note) <= 500), add column reviewed_by uuid references user_profile(id) on delete set null, add column reviewed_at timestamptz;
create or replace view design_v as select d.id, d.name, d.w, d.h, d.pages, d.kit_id, d.template_id, d.is_template, d.owner_id, d.version, d.created_at, d.updated_at, d.status, d.review_note, d.reviewed_at from design d where d.company_id = current_company() and has_perm('studio', 'read');
create or replace function design_review_reset() returns trigger language plpgsql as $$
begin if new.pages is distinct from old.pages and old.status <> 'draft' then new.status := 'draft'; new.review_note := ''; new.reviewed_by := null; new.reviewed_at := null; end if; return new; end $$;
create trigger trg_design_review_reset before update of pages on design for each row execute function design_review_reset();
create or replace function design_submit(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare d design;
begin
  if current_company() is null or not has_perm('studio', 'create') then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  if not (d.owner_id = current_profile_id() or is_admin()) then raise exception 'FORBIDDEN'; end if;
  if d.is_template or d.status not in ('draft', 'changes_requested') then perform err('INVALID_STATE'); end if;
  update design set status = 'in_review', review_note = '', reviewed_by = null, reviewed_at = null where id = p_id;
end $$;
create or replace function design_decide(p_id uuid, p_approve boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare d design;
begin
  if current_company() is null or not is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into d from design where id = p_id and company_id = current_company() for update; if not found then perform err('NOT_FOUND'); end if;
  if d.status <> 'in_review' then perform err('INVALID_STATE'); end if; if d.owner_id = current_profile_id() then perform err('SELF_APPROVAL'); end if;
  if not p_approve and btrim(coalesce(p_note, '')) = '' then perform err('INVALID_INPUT', 'note'); end if;
  update design set status = case when p_approve then 'approved' else 'changes_requested' end, review_note = left(btrim(coalesce(p_note, '')), 500), reviewed_by = current_profile_id(), reviewed_at = now() where id = p_id;
end $$;
revoke all on function design_submit(uuid), design_decide(uuid, boolean, text) from public, anon; grant execute on function design_submit(uuid), design_decide(uuid, boolean, text) to authenticated;
