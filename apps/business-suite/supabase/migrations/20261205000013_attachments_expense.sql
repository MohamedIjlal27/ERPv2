-- Receipts on expense claims. A claim's files are visible to whoever can see the claim; only the claimant, HR or an administrator may add one.
alter table attachment drop constraint attachment_parent_type_check;
alter table attachment add constraint attachment_parent_type_check check (parent_type in ('lead', 'account', 'contact', 'opportunity', 'quote', 'hr_document', 'shop_product', 'hr_expense'));

create or replace function attachment_visible(p_type text, p_id uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if current_company() is null then return false; end if;
  return case p_type
    when 'lead' then exists (select 1 from lead_v where id = p_id) when 'account' then exists (select 1 from account_v where id = p_id)
    when 'contact' then exists (select 1 from contact_v where id = p_id) when 'opportunity' then exists (select 1 from opportunity_v where id = p_id)
    when 'quote' then exists (select 1 from quote_v where id = p_id) when 'hr_document' then exists (select 1 from hr_document_v where id = p_id)
    when 'hr_expense' then exists (select 1 from expense_claim_v where id = p_id)
    when 'shop_product' then (is_admin() or has_perm('shop_catalog', 'read')) and exists (select 1 from shop_product where id = p_id and company_id = current_company())
    else false end;
end $$;
create or replace function attachment_can_write(p_type text) returns boolean language sql stable security definer set search_path = public as $$
  select current_company() is not null and (is_admin() or case p_type
    when 'hr_document' then hr_is('employee') when 'shop_product' then has_perm('shop_catalog', 'edit') when 'hr_expense' then true else has_perm(p_type, 'edit') end)
$$;
-- the claimant, HR or an administrator (a manager who can see the claim may read its receipts, not add to them)
create or replace function attachment_expense_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.parent_type = 'hr_expense' and not (is_admin() or hr_is('employee') or exists (select 1 from expense_claim c where c.id = new.parent_id and c.employee_id = hr_me())) then raise exception 'FORBIDDEN'; end if;
  return new;
end $$;
create trigger attachment_expense_guard before insert on attachment for each row execute function attachment_expense_guard();
revoke all on function attachment_expense_guard() from public, anon, authenticated;
