-- What a buyer asks about first, on the thing itself: its condition, its marks, its colour and what
-- its owner would ask for it. Claude fills them in from the photos when the owner uses a suggestion,
-- the owner can change them, staff check them, and the shop shows them.

alter table public.items add column color text check (length(color) <= 60);
comment on column public.items.color is 'The main colours, in plain words, such as "Red and grey".';
comment on column public.items.list_price is
  'Cents. The asking price. On a thing that is not for sale it is only what its owner has in mind.';

-- All of it as its owner sees it: an empty one is emptied. The price stays out of it once the thing
-- is for sale, because sell_item is what changes the price of something buyers can see.
create or replace function public.set_my_sale_details(
  p_item_id uuid,
  p_condition public.item_condition,
  p_condition_note text,
  p_color text,
  p_asking_price integer,
  p_lowest_price integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
  v_minimum integer;
  v_lowest integer;
  v_priced boolean := v_item.status <> 'for_sale';
begin
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  if v_item.listed_at is not null then
    raise exception 'We have already checked this one. Send us a message to change it.' using errcode = '22023';
  end if;
  select minimum_price_cents into v_minimum from public.settings;
  -- A price from before the minimum went up may stay as it is.
  if v_priced and p_asking_price < v_minimum and p_asking_price is distinct from v_item.list_price then
    raise exception 'Set a price of at least %', private.money(v_minimum) using errcode = '22023';
  end if;
  -- Null leaves the lowest price alone, but it is never above the asking price.
  v_lowest := coalesce(p_lowest_price, v_item.floor_price);
  if v_lowest > p_asking_price then
    v_lowest := p_asking_price;
  end if;
  update public.items set
    condition = p_condition,
    condition_note = nullif(left(trim(p_condition_note), 500), ''),
    color = nullif(left(trim(p_color), 60), ''),
    list_price = case when v_priced then p_asking_price else list_price end,
    floor_price = case when v_priced then v_lowest else floor_price end
  where id = p_item_id;
end;
$$;
revoke execute on function public.set_my_sale_details(uuid, public.item_condition, text, text, integer, integer)
  from public, anon;
grant execute on function public.set_my_sale_details(uuid, public.item_condition, text, text, integer, integer)
  to authenticated;

-- As before, with a colour. A form that does not send one leaves it alone.
drop function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric, text);
create or replace function public.save_listing_details(
  p_item_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_brand text,
  p_condition public.item_condition,
  p_condition_note text,
  p_width_cm numeric,
  p_depth_cm numeric,
  p_height_cm numeric,
  p_model text default null,
  p_color text default null
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status not in ('stored', 'for_sale') then
    raise exception 'Only things in storage or for sale can be changed here' using errcode = '22023';
  end if;
  if v_item.listed_at is not null
     and (p_category is null or p_condition is null or nullif(trim(p_title), '') is null) then
    raise exception 'It is in the shop, so it needs a name, a category and a condition' using errcode = '22023';
  end if;
  update public.items set
    title = nullif(trim(p_title), ''),
    description = nullif(trim(p_description), ''),
    category = p_category,
    brand = nullif(trim(p_brand), ''),
    model = case when p_model is null then model else nullif(trim(p_model), '') end,
    color = case when p_color is null then color else nullif(left(trim(p_color), 60), '') end,
    condition = p_condition,
    condition_note = nullif(trim(p_condition_note), ''),
    width_cm = p_width_cm,
    depth_cm = p_depth_cm,
    height_cm = p_height_cm
  where id = p_item_id
  returning * into v_item;
  return v_item;
end;
$$;
revoke execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric, text, text)
  from public, anon;
grant execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric, text, text)
  to authenticated;

-- The shop shows it, and finds things by it.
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
  ) as small_photos,
  i.model,
  i.color
from public.items i
join public.categories g on g.slug = i.category
where i.status = 'for_sale' and i.listed_at is not null
  and i.list_price is not null and nullif(trim(i.title), '') is not null;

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
    private.plain_words(concat_ws(' ', p_item.title, p_item.brand, p_item.model, p_item.color, v_category)),
    setweight(to_tsvector('pg_catalog.english', private.plain_words(p_item.title)), 'A')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.brand, p_item.model))), 'B')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(v_category)), 'C')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.color, p_item.description, p_item.condition_note))), 'D')
  )
  on conflict (item_id) do update set words = excluded.words, doc = excluded.doc;
end;
$$;
create or replace trigger items_index_for_shop
  after insert or update of status, listed_at, title, brand, model, color, category, description, condition_note on public.items
  for each row execute function private.items_index_for_shop();
