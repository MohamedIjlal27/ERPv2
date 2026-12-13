-- File attachments: the database keeps who attached what to which record and the rules for who may see, add or remove it.
-- The bytes live in file storage (the Node server's folder, or object storage); the database holds only a storage key.
-- Nobody reads or writes the table directly: every access goes through the functions below, which check the parent record's own visibility.
create table attachment (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references company(id) on delete cascade,
  parent_type text not null check (parent_type in ('lead', 'account', 'contact', 'opportunity', 'quote', 'hr_document', 'shop_product')), parent_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200), mime text not null check (mime in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
  size_bytes int not null check (size_bytes between 1 and 10485760), sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), storage_key text not null unique,
  uploaded_by uuid, created_at timestamptz not null default now()
);
create index on attachment (company_id, parent_type, parent_id);
alter table attachment enable row level security;
revoke all on attachment from anon, authenticated;
create trigger aud_attachment after insert or update or delete on attachment for each row execute function audit_row('attachment');

create or replace function attachment_visible(p_type text, p_id uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null then return false; end if;
  return case p_type
    when 'lead' then exists (select 1 from lead_v where id = p_id) when 'account' then exists (select 1 from account_v where id = p_id)
    when 'contact' then exists (select 1 from contact_v where id = p_id) when 'opportunity' then exists (select 1 from opportunity_v where id = p_id)
    when 'quote' then exists (select 1 from quote_v where id = p_id) when 'hr_document' then exists (select 1 from hr_document_v where id = p_id)
    when 'shop_product' then (is_admin() or has_perm('shop_catalog', 'read')) and exists (select 1 from shop_product where id = p_id and company_id = current_company())
    else false end;
end $$;
create or replace function attachment_can_write(p_type text) returns boolean language sql stable security definer set search_path = public as $$
  select current_company() is not null and (is_admin() or case p_type
    when 'hr_document' then hr_is('employee') when 'shop_product' then has_perm('shop_catalog', 'edit') else has_perm(p_type, 'edit') end)
$$;

create or replace function attachment_add(p_type text, p_id uuid, p_name text, p_mime text, p_size int, p_sha text, p_key text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if current_company() is null or not attachment_can_write(p_type) then raise exception 'FORBIDDEN'; end if;
  if not attachment_visible(p_type, p_id) then perform err('NOT_FOUND'); end if;
  if (select count(*) from attachment where parent_type = p_type and parent_id = p_id) >= 50 then perform err('TOO_MANY_FILES'); end if;
  begin
    insert into attachment (company_id, parent_type, parent_id, name, mime, size_bytes, sha256, storage_key, uploaded_by)
      values (current_company(), p_type, p_id, btrim(p_name), p_mime, p_size, p_sha, p_key, current_profile_id()) returning id into v_id;
  exception when check_violation or unique_violation then perform err('INVALID_INPUT', 'file'); end;
  return v_id;
end $$;
create or replace function attachment_list(p_type text, p_id uuid) returns table (id uuid, name text, mime text, size_bytes int, uploaded_by uuid, created_at timestamptz) language plpgsql stable security definer set search_path = public as $$
begin
  if not attachment_visible(p_type, p_id) then return; end if;
  return query select a.id, a.name, a.mime, a.size_bytes, a.uploaded_by, a.created_at from attachment a where a.company_id = current_company() and a.parent_type = p_type and a.parent_id = p_id order by a.created_at desc;
end $$;
-- for a download: only if the parent record is visible to the caller
create or replace function attachment_get(p_id uuid) returns table (id uuid, name text, mime text, size_bytes int, storage_key text) language plpgsql stable security definer set search_path = public as $$
begin
  return query select a.id, a.name, a.mime, a.size_bytes, a.storage_key from attachment a where a.id = p_id and a.company_id = current_company() and attachment_visible(a.parent_type, a.parent_id);
end $$;
-- returns the storage key so the caller can remove the bytes; the uploader or an admin may remove, and only while they can still see the record
create or replace function attachment_remove(p_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare v attachment;
begin
  select * into v from attachment where id = p_id and company_id = current_company();
  if not found or not attachment_visible(v.parent_type, v.parent_id) then perform err('NOT_FOUND'); end if;
  if not (is_admin() or (v.uploaded_by = current_profile_id() and attachment_can_write(v.parent_type))) then raise exception 'FORBIDDEN'; end if;
  delete from attachment where id = p_id; return v.storage_key;
end $$;
revoke all on function attachment_visible(text, uuid), attachment_can_write(text), attachment_add(text, uuid, text, text, int, text, text), attachment_list(text, uuid), attachment_get(uuid), attachment_remove(uuid) from public, anon, authenticated;
grant execute on function attachment_add(text, uuid, text, text, int, text, text), attachment_list(text, uuid), attachment_get(uuid), attachment_remove(uuid) to authenticated;
