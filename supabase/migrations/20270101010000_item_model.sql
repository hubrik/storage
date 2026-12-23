-- The model of a thing, next to its brand. Claude reads both from photos: what it can read on the
-- thing is filled in, and what it only recognises is offered as a guess, which is saved only when
-- a person says it is right.

alter table public.items add column model text check (length(model) <= 80);
comment on column public.items.model is 'As read on the thing, or as a person confirmed it. Never an unconfirmed guess.';

-- Null leaves a value as it is; empty empties it.
create or replace function private.set_make(p_item_id uuid, p_brand text, p_model text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.items set
    brand = case when p_brand is null then brand else nullif(left(trim(p_brand), 60), '') end,
    model = case when p_model is null then model else nullif(left(trim(p_model), 80), '') end
  where id = p_item_id and (p_brand is not null or p_model is not null);
$$;
revoke execute on function private.set_make(uuid, text, text) from public, anon, authenticated;

-- At the door: the driver fixes the brand or model, or labels a thing whose brand was read.
create or replace function public.set_pickup_thing_make(
  p_pickup_id uuid, p_item_id uuid, p_brand text, p_model text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.thing_at_the_door(p_pickup_id, p_item_id);
  perform private.set_make(p_item_id, p_brand, p_model);
end;
$$;
revoke execute on function public.set_pickup_thing_make(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_pickup_thing_make(uuid, uuid, text, text) to authenticated;

-- As before, and p_things may give a brand and a model.
create or replace function public.load_bin(
  p_load_id uuid,
  p_pickup_id uuid,
  p_bin_code text,
  p_things jsonb
)
returns public.pickup_loads
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_load public.pickup_loads;
  v_label public.labels;
  v_bin public.locations;
  v_entry jsonb;
  v_id uuid;
  v_title text;
  v_size public.size_category;
  v_item public.items;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  select * into v_load from public.pickup_loads where id = p_load_id;
  if found then
    if v_load.pickup_id <> v_pickup.id then
      raise exception 'That load is on another pickup' using errcode = '23505';
    end if;
    return v_load; -- replayed from the offline queue
  end if;
  if v_pickup.status <> 'booked' then
    raise exception 'This pickup is closed' using errcode = '22023';
  end if;
  if jsonb_typeof(p_things) is distinct from 'array'
     or jsonb_array_length(p_things) not between 1 and 100 then
    raise exception 'List between 1 and 100 things' using errcode = '22023';
  end if;

  v_label := private.label_by_code(p_bin_code);
  if v_label.target_id is null then
    -- One at a time, so two phones never pick the same name.
    perform pg_advisory_xact_lock(hashtext('storage.new_bin'));
    insert into public.locations (parent_id, kind, name)
    select v_pickup.site_id, 'bin',
      'B-' || lpad(n::text, greatest(3, length(n::text)), '0')
    from (
      select coalesce(max(substring(name from '^B-(\d{1,6})$')::integer), 0) + 1 as n
      from public.locations where kind = 'bin'
    ) next
    returning * into v_bin;
    v_label := private.bind_label_internal(v_label.code, 'bin', v_bin.id);
  elsif v_label.target_type = 'bin' then
    select * into v_bin from public.locations where id = v_label.target_id for update;
    if private.location_site_id(v_bin.id) is distinct from v_pickup.site_id then
      raise exception 'Bin % belongs to another site', v_bin.name using errcode = '22023';
    end if;
    if exists (
      select 1 from public.rentals r
      where r.location_id = v_bin.id and r.ended_at is null and r.customer_id <> v_pickup.customer_id
    ) or exists (
      select 1 from public.pickup_loads l
      join public.pickup_items pi on pi.load_id = l.id
      join public.items i on i.id = pi.item_id
      where l.bin_id = v_bin.id and i.status = 'in_transit' and i.owner_id <> v_pickup.customer_id
    ) then
      raise exception 'Bin % has another customer''s things. Use an empty one.', v_bin.name
        using errcode = '23514';
    end if;
  else
    raise exception 'That label is on a %. Scan a bin, or a blank label for a new bin.', v_label.target_type
      using errcode = '22023';
  end if;

  insert into public.pickup_loads (id, pickup_id, bin_id, bin_name, created_by)
  values (p_load_id, v_pickup.id, v_bin.id, v_bin.name, auth.uid())
  returning * into v_load;

  for v_entry in select * from jsonb_array_elements(p_things) loop
    v_id := (v_entry->>'id')::uuid;
    v_title := nullif(trim(coalesce(v_entry->>'title', '')), '');
    v_size := nullif(v_entry->>'size', '')::public.size_category;
    if v_id is null or v_title is null or length(v_title) > 120 then
      raise exception 'Give each thing a short name' using errcode = '22023';
    end if;
    if v_size = 'oversized' then
      raise exception '% is too big for a bin. Give it its own label.', v_title using errcode = '22023';
    end if;

    select * into v_item from public.items where id = v_id for update;
    if not found then
      perform private.create_item(v_pickup.customer_id, 'in_transit', null, v_size, v_title, v_id);
      perform private.set_make(v_id, v_entry->>'brand', v_entry->>'model');
      insert into public.pickup_items (pickup_id, item_id, load_id) values (v_pickup.id, v_id, v_load.id);
    else
      update public.pickup_items set load_id = v_load.id
      where pickup_id = v_pickup.id and item_id = v_id and load_id is null;
      if not found then
        raise exception 'That thing is not on this pickup' using errcode = '22023';
      end if;
      if v_item.status <> 'expected' then
        raise exception '% is already picked up', coalesce(v_item.title, 'That thing') using errcode = '22023';
      end if;
      update public.items set title = v_title, size_category = coalesce(v_size, size_category)
      where id = v_id;
      perform private.set_make(v_id, v_entry->>'brand', v_entry->>'model');
      perform private.transition_item(v_id, 'in_transit');
    end if;
    insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
      from_status, to_status)
    values (v_id, v_label.id, v_bin.id, auth.uid(), 'picked_up', v_item.status, 'in_transit');
  end loop;
  return v_load;
end;
$$;

-- As before, with a model. An app that does not send one leaves it alone.
drop function public.set_my_item_kind(uuid, text, text);
create or replace function public.set_my_item_kind(p_item_id uuid, p_category text, p_brand text, p_model text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  if v_item.listed_at is not null then
    raise exception 'We have already checked this one. Send us a message to change it.' using errcode = '22023';
  end if;
  update public.items
  set category = nullif(p_category, ''), brand = nullif(left(trim(p_brand), 60), ''),
    model = case when p_model is null then model else nullif(left(trim(p_model), 80), '') end
  where id = p_item_id;
end;
$$;
revoke execute on function public.set_my_item_kind(uuid, text, text, text) from public, anon;
grant execute on function public.set_my_item_kind(uuid, text, text, text) to authenticated;

drop function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric);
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
  p_model text default null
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
revoke execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric, text)
  from public, anon;
grant execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric, text)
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
  i.model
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
    private.plain_words(concat_ws(' ', p_item.title, p_item.brand, p_item.model, v_category)),
    setweight(to_tsvector('pg_catalog.english', private.plain_words(p_item.title)), 'A')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.brand, p_item.model))), 'B')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(v_category)), 'C')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.description, p_item.condition_note))), 'D')
  )
  on conflict (item_id) do update set words = excluded.words, doc = excluded.doc;
end;
$$;
create or replace trigger items_index_for_shop
  after insert or update of status, listed_at, title, brand, model, category, description, condition_note on public.items
  for each row execute function private.items_index_for_shop();
