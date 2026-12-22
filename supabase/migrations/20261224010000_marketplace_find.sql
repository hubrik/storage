-- Marketplace step 2, find: search with filters, sorting and pages, run here so that the website and
-- the app give the same results; and small copies of listing photos for lists.
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. What the search looks in
-- ---------------------------------------------------------------------------
create or replace function private.plain_words(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select trim(regexp_replace(
    lower(extensions.unaccent('extensions.unaccent'::regdictionary, regexp_replace(coalesce(p_text, ''), '[''’]', '', 'g'))),
    '[^a-z0-9]+', ' ', 'g'));
$$;
comment on function private.plain_words(text) is 'Lower case words with single spaces: no accents, apostrophes or punctuation.';
revoke execute on function private.plain_words(text) from public, anon, authenticated;

create table private.shop_search (
  item_id uuid primary key references public.items (id) on delete cascade,
  words text not null,
  doc tsvector not null
);
comment on table private.shop_search is
  'One row for each thing in the shop, kept by a trigger on items. words is for misspelled searches, doc for the rest.';
create index shop_search_doc_idx on private.shop_search using gin (doc);
alter table private.shop_search enable row level security;
revoke all on private.shop_search from public, anon, authenticated;

create or replace function private.index_for_shop(p_item public.items)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text;
begin
  if p_item.status <> 'for_sale' or p_item.listed_at is null then
    delete from private.shop_search where item_id = p_item.id;
    return;
  end if;
  select name into v_category from public.categories where slug = p_item.category;
  insert into private.shop_search (item_id, words, doc)
  values (
    p_item.id,
    private.plain_words(concat_ws(' ', p_item.title, p_item.brand, v_category)),
    setweight(to_tsvector('pg_catalog.english', private.plain_words(p_item.title)), 'A')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(p_item.brand)), 'B')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(v_category)), 'C')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.description, p_item.condition_note))), 'D')
  )
  on conflict (item_id) do update set words = excluded.words, doc = excluded.doc;
end;
$$;
revoke execute on function private.index_for_shop(public.items) from public, anon, authenticated;

create or replace function private.items_index_for_shop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.index_for_shop(new);
  return null;
end;
$$;
revoke execute on function private.items_index_for_shop() from public, anon, authenticated;
create trigger items_index_for_shop
  after insert or update of status, listed_at, title, brand, category, description, condition_note on public.items
  for each row execute function private.items_index_for_shop();

create or replace function private.categories_index_for_shop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.index_for_shop(i) from public.items i where i.category = new.slug and i.listed_at is not null;
  return null;
end;
$$;
revoke execute on function private.categories_index_for_shop() from public, anon, authenticated;
create trigger categories_index_for_shop after update of name on public.categories
  for each row execute function private.categories_index_for_shop();

select private.index_for_shop(i) from public.items i where i.listed_at is not null;

-- Words people use for the same thing. A new one is a new row.
create table private.search_synonyms (
  word text primary key check (word ~ '^[a-z0-9]+( [a-z0-9]+)*$'),
  means text not null
);
comment on table private.search_synonyms is 'Words with the same "means" find each other in the shop.';
create index search_synonyms_means_idx on private.search_synonyms (means);
alter table private.search_synonyms enable row level security;
revoke all on private.search_synonyms from public, anon, authenticated;
insert into private.search_synonyms (word, means) values
  ('sofa', 'sofa'), ('couch', 'sofa'), ('chesterfield', 'sofa'), ('loveseat', 'sofa'),
  ('fridge', 'fridge'), ('refrigerator', 'fridge'),
  ('bike', 'bike'), ('bicycle', 'bike'),
  ('tv', 'tv'), ('television', 'tv'),
  ('stroller', 'stroller'), ('pram', 'stroller'), ('buggy', 'stroller'),
  ('dresser', 'dresser'), ('bureau', 'dresser'),
  ('nightstand', 'nightstand'), ('bedside table', 'nightstand'),
  ('rug', 'rug'), ('carpet', 'rug'),
  ('tire', 'tire'), ('tyre', 'tire'),
  ('stove', 'stove'), ('oven', 'stove'), ('cooker', 'stove'),
  ('laptop', 'laptop'), ('notebook computer', 'laptop'),
  ('bbq', 'bbq'), ('barbecue', 'bbq'), ('grill', 'bbq'),
  ('vacuum', 'vacuum'), ('hoover', 'vacuum'),
  ('jacket', 'jacket'), ('coat', 'jacket'),
  ('lamp', 'lamp'), ('light', 'lamp');

-- ---------------------------------------------------------------------------
-- 2. Small photos
-- ---------------------------------------------------------------------------
alter table public.item_photos add column small_path text;
comment on column public.item_photos.small_path is
  'The small copy in the listing-photos bucket, for lists. The full photo''s own path when it could not be made smaller. Empty until the photo job has made it.';

create or replace function public.listing_photo_work(p_limit integer default 100)
returns table (photo_id uuid, storage_path text, action text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job publishes photos' using errcode = '42501';
  end if;
  return query
  select w.id, w.path, w.what
  from (
    select p.id, p.storage_path as path, p.created_at,
      case
        when i.status = 'for_sale' and p.kind in ('intake', 'listing') then
          case when p.published_at is null then 'publish' when p.small_path is null then 'shrink' end
        when p.published_at is not null then 'unpublish'
      end as what
    from public.item_photos p join public.items i on i.id = p.item_id
  ) w
  where w.what is not null
  -- Making photos smaller is slow, and the shop can do without for a minute.
  order by w.what = 'shrink', w.created_at
  limit greatest(p_limit, 0);
end;
$$;

create or replace function public.mark_listing_photo(p_photo_id uuid, p_published boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job publishes photos' using errcode = '42501';
  end if;
  update public.item_photos set published_at = case when p_published then now() end, small_path = null
  where id = p_photo_id;
end;
$$;

create or replace function public.mark_small_photo(p_photo_id uuid, p_small_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job publishes photos' using errcode = '42501';
  end if;
  update public.item_photos set small_path = p_small_path where id = p_photo_id and published_at is not null;
end;
$$;
revoke execute on function public.mark_small_photo(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_small_photo(uuid, text) to service_role;

-- Unchanged except for small_photos: the same photos in the same order, small where we have them.
create or replace view public.storefront_items as
select
  i.id,
  i.title,
  i.description,
  i.list_price as price,
  i.size_category,
  i.updated_at,
  coalesce(
    (select array_agg(p.storage_path order by p.kind desc, p.created_at)
     from public.item_photos p
     where p.item_id = i.id and p.published_at is not null and p.kind in ('intake', 'listing')),
    '{}'
  ) as photos,
  (select nullif(trim(coalesce(a.city, b.city, c.city, d.city)), '')
   from public.locations a
   left join public.locations b on b.id = a.parent_id
   left join public.locations c on c.id = b.parent_id
   left join public.locations d on d.id = c.parent_id
   where a.id = i.location_id) as pickup_city,
  i.category,
  g.name as category_name,
  i.brand,
  i.condition,
  i.condition_note,
  i.width_cm,
  i.depth_cm,
  i.height_cm,
  i.listed_at,
  coalesce(
    (select array_agg(coalesce(p.small_path, p.storage_path) order by p.kind desc, p.created_at)
     from public.item_photos p
     where p.item_id = i.id and p.published_at is not null and p.kind in ('intake', 'listing')),
    '{}'
  ) as small_photos
from public.items i
join public.categories g on g.slug = i.category
where i.status = 'for_sale' and i.listed_at is not null
  and i.list_price is not null and nullif(trim(i.title), '') is not null;

-- ---------------------------------------------------------------------------
-- 3. The search
-- ---------------------------------------------------------------------------
-- Every word has to match. A word is looked up as it is (with its other forms and synonyms); if
-- nothing in the shop has it, as the start of a word; and if still nothing, as a misspelling. When
-- no thing has every word, the ones with the most are shown instead, if that is at least half of them,
-- and "close" says so.
create or replace function public.search_shop(
  p_query text default null,
  p_category text default null,
  p_conditions public.item_condition[] default null,
  p_sizes public.size_category[] default null,
  p_city text default null,
  p_min_price integer default null,
  p_max_price integer default null,
  p_sort text default null,
  p_hide_mine boolean default false,
  p_page integer default 1,
  p_page_size integer default 24
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
-- Postgres remarks on every search for "the".
set client_min_messages = warning
as $$
declare
  v_me uuid := case when p_hide_mine then (select auth.uid()) end;
  v_size integer := least(greatest(coalesce(p_page_size, 24), 1), 100);
  v_page integer := least(greatest(coalesce(p_page, 1), 1), 1000);
  v_word text;
  v_term tsquery;
  v_near real;
  v_terms tsquery[] := '{}';
  -- For each term, the misspelled word and how alike a thing's words must be; null when it was found.
  v_guesses text[] := '{}';
  v_nears real[] := '{}';
  v_count integer;
  v_sort text;
  v_out jsonb;
begin
  for v_word in
    select w from unnest(string_to_array(private.plain_words(left(p_query, 100)), ' ')) with ordinality as t (w, n)
    where w <> '' group by w order by min(n) limit 8
  loop
    v_term := plainto_tsquery('pg_catalog.english', v_word);
    continue when numnode(v_term) = 0; -- "the", "for"
    select coalesce(v_term || tsquery_or, v_term) into v_term
    from (
      select string_agg('(' || plainto_tsquery('pg_catalog.english', o.word)::text || ')', ' | ')::tsquery as tsquery_or
      from private.search_synonyms s join private.search_synonyms o on o.means = s.means and o.word <> s.word
      where plainto_tsquery('pg_catalog.english', s.word) = v_term
    ) x;
    v_near := null;
    if not exists (select 1 from private.shop_search where doc @@ v_term) then
      v_term := to_tsquery('pg_catalog.simple', v_word || ':*');
      if not exists (select 1 from private.shop_search where doc @@ v_term) then
        select max(extensions.word_similarity(v_word, words)) into v_near from private.shop_search;
        v_near := case when length(v_word) >= 4 and v_near >= 0.5 then v_near - 0.1 else 2 end;
      end if;
    end if;
    v_terms := v_terms || v_term;
    v_guesses := v_guesses || case when v_near is not null then v_word end;
    v_nears := v_nears || v_near;
  end loop;
  v_count := cardinality(v_terms);
  v_sort := case
    when p_sort in ('newest', 'price_low', 'price_high') then p_sort
    when v_count > 0 then 'best'
    else 'newest' end;

  with matched as materialized (
    select s.item_id, h.hits, h.score, max(h.hits) over () as most
    from private.shop_search s
    join public.items i on i.id = s.item_id
    cross join lateral (
      select count(*) filter (where t.score > 0) as hits, coalesce(sum(t.score), 0) as score
      from (
        select case
          when u.guess is null then case when s.doc @@ u.term then 0.01 + ts_rank(s.doc, u.term) else 0 end
          else case when extensions.word_similarity(u.guess, s.words) >= u.near
            then extensions.word_similarity(u.guess, s.words) else 0 end
        end as score
        from unnest(v_terms, v_guesses, v_nears) as u (term, guess, near)
      ) t
    ) h
    where v_me is null or i.owner_id is distinct from v_me
  ),
  shop as materialized (
    select v.id, v.price, v.category, v.category_name, v.condition, v.size_category, v.pickup_city, v.listed_at, m.score,
      (p_category is null or v.category = p_category) as in_category,
      (coalesce(cardinality(p_conditions), 0) = 0 or v.condition = any (p_conditions)) as in_condition,
      (coalesce(cardinality(p_sizes), 0) = 0 or coalesce(v.size_category = any (p_sizes), false)) as in_size,
      (p_city is null or coalesce(v.pickup_city = p_city, false)) as in_city,
      (v.price >= coalesce(p_min_price, 0) and v.price <= coalesce(p_max_price, 2147483647)) as in_price
    from matched m join public.storefront_items v on v.id = m.item_id
    where v_count = 0 or (m.hits = m.most and m.hits * 2 >= v_count)
  ),
  found as (
    select * from shop where in_category and in_condition and in_size and in_city and in_price
  ),
  page as (
    select f.id, row_number() over (
      order by
        case when v_sort = 'best' then f.score end desc nulls last,
        case when v_sort = 'price_low' then f.price end,
        case when v_sort = 'price_high' then f.price end desc nulls last,
        f.listed_at desc, f.id
    ) as place
    from found f
    order by place
    limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(to_jsonb(v) order by p.place) from page p join public.storefront_items v on v.id = p.id), '[]'),
    'total', (select count(*) from found),
    'page', v_page,
    'page_size', v_size,
    'sort', v_sort,
    'close', v_count > 0 and exists (select 1 from shop) and (
      (select max(most) from matched) < v_count or exists (select 1 from unnest(v_guesses) g where g is not null)),
    -- Each list of choices counts what would show if it were the only one changed.
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'count', n.count) order by c.position)
      from public.categories c
      cross join lateral (
        select count(*) from shop s where s.category = c.slug and s.in_condition and s.in_size and s.in_city and s.in_price
      ) n
      where n.count > 0 or c.slug = p_category), '[]'),
    'conditions', coalesce((
      select jsonb_agg(jsonb_build_object('key', c.key, 'count', n.count) order by c.key)
      from unnest(enum_range(null::public.item_condition)) as c (key)
      cross join lateral (
        select count(*) from shop s where s.condition = c.key and s.in_category and s.in_size and s.in_city and s.in_price
      ) n
      where n.count > 0 or c.key = any (p_conditions)), '[]'),
    'sizes', coalesce((
      select jsonb_agg(jsonb_build_object('key', c.key, 'count', n.count) order by c.key)
      from unnest(enum_range(null::public.size_category)) as c (key)
      cross join lateral (
        select count(*) from shop s where s.size_category = c.key and s.in_category and s.in_condition and s.in_city and s.in_price
      ) n
      where n.count > 0 or c.key = any (p_sizes)), '[]'),
    -- Every city the shop has things in, so that the choice does not come and go with the search.
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('key', c.city, 'count', (
        select count(*) from shop s where s.pickup_city = c.city and s.in_category and s.in_condition and s.in_size and s.in_price
      )) order by c.city)
      from public.storefront_cities c), '[]')
  ) into v_out;
  return v_out;
end;
$$;
comment on function public.search_shop is 'Public: things in the shop that match, a page at a time, with how many there are for each filter.';
revoke execute on function public.search_shop from public;
grant execute on function public.search_shop to anon, authenticated;
