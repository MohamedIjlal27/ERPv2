-- Full-text search in the database: one function over everything the caller may see. It reads the same views as the lists, so row rules, field masks and rights apply unchanged
-- (a masked field is null in the view and so is never matched). Words match by prefix; English and Arabic both tokenise with the 'simple' configuration (no stemming).
-- shortcut: no stemming or synonyms, and where a view masks a column the planner scans instead of using the index; revisit past ~100k rows per table.
-- Tokens are split on spaces and punctuation by our own rule, not by the database locale's word parser, so Arabic and English behave the same on any server setup.
create or replace function search_tokens(p text) returns text[] language sql immutable as $$
  select coalesce(array_agg(distinct x), '{}') from unnest(regexp_split_to_array(lower(coalesce(p, '')), '[\s,.;:!?()"''/\\|&<>*]+')) x where x <> '' and length(x) <= 60 $$;
create or replace function sdoc(a text, b text default '', c text default '', d text default '', e text default '') returns tsvector language sql immutable as $$
  select array_to_tsvector(search_tokens(coalesce(a, '') || ' ' || coalesce(b, '') || ' ' || coalesce(c, '') || ' ' || coalesce(d, '') || ' ' || coalesce(e, ''))) $$;
create or replace function search_query(p text) returns tsquery language plpgsql immutable as $$
declare v text;
begin
  select string_agg(chr(39) || replace(replace(w, chr(39), ''), chr(92), '') || chr(39) || ':*', ' & ') into v from (select w from unnest(search_tokens(p)) w limit 6) t;
  if v is null then return null; end if;
  begin return v::tsquery; exception when others then return null; end;
end $$;

create index lead_fts on lead using gin (sdoc(first_name || ' ' || last_name, company_name, email, phone || ' ' || mobile, description));
create index account_fts on account using gin (sdoc(name, website, phone, trn, industry));
create index contact_fts on contact using gin (sdoc(first_name || ' ' || last_name, email, phone || ' ' || mobile, title));
create index opportunity_fts on opportunity using gin (sdoc(name));
create index ticket_fts on ticket using gin (sdoc(subject, description, category));
create index kb_article_fts on kb_article using gin (sdoc(title_en, title_ar, body_en, body_ar, category));
create index invoice_fts on invoice using gin (sdoc(number, customer_name, customer_trn, notes, customer_email));
create index shop_order_fts on shop_order using gin (sdoc(number));
create index shop_customer_fts on shop_customer using gin (sdoc(name, email, phone));
create index supplier_fts on supplier using gin (sdoc(name, trn, email, phone));

-- security invoker (the default): the caller's own rights apply through the views. Best matches first, at most p_limit per kind.
create or replace function search_all(p_q text, p_limit int default 8) returns jsonb language plpgsql stable set search_path = public as $$
declare v tsquery := search_query(p_q); n int := least(greatest(coalesce(p_limit, 8), 1), 25);
begin
  if v is null or current_company() is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'title', title, 'detail', detail) order by ord, rank desc, title) from (
    select * from (select 'lead' kind, id, btrim(first_name || ' ' || last_name) title, company_name detail, 1 ord, ts_rank(sdoc(first_name || ' ' || last_name, company_name, email, phone || ' ' || mobile, description), v) rank from lead_v where sdoc(first_name || ' ' || last_name, company_name, email, phone || ' ' || mobile, description) @@ v order by rank desc limit n) a
    union all select * from (select 'account', id, name, industry, 2, ts_rank(sdoc(name, website, phone, trn, industry), v) from account_v where sdoc(name, website, phone, trn, industry) @@ v order by 6 desc limit n) a
    union all select * from (select 'contact', id, btrim(first_name || ' ' || last_name), email, 3, ts_rank(sdoc(first_name || ' ' || last_name, email, phone || ' ' || mobile, title), v) from contact_v where sdoc(first_name || ' ' || last_name, email, phone || ' ' || mobile, title) @@ v order by 6 desc limit n) a
    union all select * from (select 'opportunity', id, name, '', 4, ts_rank(sdoc(name), v) from opportunity_v where sdoc(name) @@ v order by 6 desc limit n) a
    union all select * from (select 'ticket', id, '#' || number || ' ' || subject, status, 5, ts_rank(sdoc(subject, description, category), v) from ticket_v where sdoc(subject, description, category) @@ v order by 6 desc limit n) a
    union all select * from (select 'article', id, title_en, category, 6, ts_rank(sdoc(title_en, title_ar, body_en, body_ar, category), v) from kb_article_v where sdoc(title_en, title_ar, body_en, body_ar, category) @@ v order by 6 desc limit n) a
    union all select * from (select 'invoice', id, coalesce(number, 'Draft') || ' ' || customer_name, status, 7, ts_rank(sdoc(number, customer_name, customer_trn, notes, customer_email), v) from invoice_v where sdoc(number, customer_name, customer_trn, notes, customer_email) @@ v order by 6 desc limit n) a
    union all select * from (select 'order', id, number, status, 8, ts_rank(sdoc(number), v) from shop_order_v where sdoc(number) @@ v order by 6 desc limit n) a
    union all select * from (select 'customer', id, name, email, 9, ts_rank(sdoc(name, email, phone), v) from shop_customer_v where sdoc(name, email, phone) @@ v order by 6 desc limit n) a
    union all select * from (select 'supplier', id, name, email, 10, ts_rank(sdoc(name, trn, email, phone), v) from supplier_v where sdoc(name, trn, email, phone) @@ v order by 6 desc limit n) a
  ) h(kind, id, title, detail, ord, rank)), '[]'::jsonb);
end $$;
revoke all on function search_all(text, int) from public, anon; grant execute on function search_all(text, int) to authenticated;
