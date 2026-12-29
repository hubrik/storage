-- What it would cost to buy a thing again, new, next to what it would sell for. Claude fills it in
-- from the photo that names the thing, and its owner can change it. Buyers never see it.
-- The asking price and the lowest price can now be noted for things at home too.

alter table public.items add column replacement_cost integer
  check (replacement_cost between 0 and 10000000);
comment on column public.items.replacement_cost is
  'Cents. What it would cost to buy the same thing new. A guess from a photo, or what its owner typed. Never shown to buyers.';

-- From a photo: never over what is there already, and a number that cannot be right is let go.
create or replace function private.set_replacement(p_item_id uuid, p_cents integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.items set replacement_cost = p_cents
  where id = p_item_id and replacement_cost is null and p_cents between 1 and 10000000;
$$;
revoke execute on function private.set_replacement(uuid, integer) from public, anon, authenticated;

-- Sent by the staff app right after the scan that adds the thing, as set_thing_estimate is.
create or replace function public.set_thing_replacement(p_item_id uuid, p_cents integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() and not exists (
    select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
    where pi.item_id = p_item_id and i.status = 'in_transit' and private.works_pickup(pi.pickup_id)
  ) then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  perform private.set_replacement(p_item_id, p_cents);
end;
$$;
revoke execute on function public.set_thing_replacement(uuid, integer) from public, anon;
grant execute on function public.set_thing_replacement(uuid, integer) to authenticated;

-- Its owner's own number. Null empties it. It is not about the sale, so it stays theirs to change
-- after we have checked the thing for the shop.
create or replace function public.set_my_replacement_cost(p_item_id uuid, p_cents integer)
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
  if p_cents not between 0 and 10000000 then
    raise exception 'Type a replacement cost of up to $100,000' using errcode = '22023';
  end if;
  update public.items set replacement_cost = nullif(p_cents, 0) where id = p_item_id;
end;
$$;
revoke execute on function public.set_my_replacement_cost(uuid, integer) from public, anon;
grant execute on function public.set_my_replacement_cost(uuid, integer) to authenticated;

-- As before, but the least we sell for says nothing about a thing at home, and a lowest price of 0
-- empties it.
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
  -- A price from before the minimum went up, or from when it was at home, may stay as it is.
  if v_priced and not v_item.in_own_place
     and p_asking_price < v_minimum and p_asking_price is distinct from v_item.list_price then
    raise exception 'Set a price of at least %', private.money(v_minimum) using errcode = '22023';
  end if;
  -- Null leaves the lowest price alone, but it is never above the asking price.
  v_lowest := nullif(coalesce(p_lowest_price, v_item.floor_price), 0);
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

-- With the estimate, where a list from a photo is saved.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.load_bin(uuid, uuid, text, jsonb)',
        'perform private.set_estimate(v_id, (v_entry->>''estimate'')::integer);',
        E'perform private.set_estimate(v_id, (v_entry->>''estimate'')::integer);\n'
        || '      perform private.set_replacement(v_id, (v_entry->>''replacement'')::integer);'),
      ('public.add_own_things(uuid, jsonb)', 'estimate integer,', 'estimate integer, replacement integer,'),
      ('public.add_own_things(uuid, jsonb)', 'perform private.set_estimate(v_entry.id, v_entry.estimate);',
        E'perform private.set_estimate(v_entry.id, v_entry.estimate);\n'
        || '    perform private.set_replacement(v_entry.id, v_entry.replacement);')
    ) as x (fn, was, now)
  loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.was in v_def) = 0 then
      raise exception 'Could not change %', v.fn;
    end if;
    execute replace(v_def, v.was, v.now);
  end loop;
end;
$do$;
