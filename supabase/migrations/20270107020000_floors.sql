-- Floors. A site can have floors, and a floor holds what a site does: lockers, floor spots and bins.
-- A site with one floor needs none: its lockers can still sit straight in the site.

comment on table public.locations is
  'One tree: region > site > floor (if it has any) > locker > shelf > bin. Spots hold oversized items.';

create or replace function private.location_parent_allowed(
  p_child public.location_kind,
  p_parent public.location_kind
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_child
    when 'region' then false
    when 'site' then p_parent = 'region'
    when 'floor' then p_parent = 'site'
    when 'locker' then p_parent in ('site', 'floor')
    when 'shelf' then p_parent = 'locker'
    when 'bin' then p_parent in ('shelf', 'locker', 'floor', 'site')
    when 'spot' then p_parent in ('site', 'floor', 'locker')
  end;
$$;

alter table public.locations
  add column floor_number smallint check (floor_number between -20 and 200),
  add constraint locations_floor_number_on_floors check ((kind = 'floor') = (floor_number is not null)),
  drop constraint locations_map_by_kind,
  -- A region is not a room. A site is not inside one, and floors are above each other, not side by side.
  add constraint locations_map_by_kind check (
    (kind <> 'region' or num_nonnulls(map_width, map_door) = 0)
    and (kind not in ('region', 'site', 'floor') or map_x is null)
    and (kind in ('site', 'floor', 'locker') or map_door is null)
  );
comment on column public.locations.floor_number is
  'Floors only: their order in the building. 1 is the main floor, and 0 or less is below it.';
grant update (floor_number) on public.locations to authenticated;

-- A new floor goes on top until someone says otherwise.
create or replace function private.number_floor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.floor_number := (
    select coalesce(max(floor_number), 0) + 1 from public.locations
    where parent_id = new.parent_id and kind = 'floor'
  );
  return new;
end;
$$;
revoke execute on function private.number_floor() from public, anon, authenticated;
create trigger locations_number_floor before insert on public.locations
for each row when (new.kind = 'floor' and new.floor_number is null)
execute function private.number_floor();

-- Say which floor a locker or floor spot is on. The site itself means on none of them. Everything in
-- it goes along and nothing changes hands, so there is no scan.
create or replace function public.set_floor(p_location_id uuid, p_floor_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
  v_from public.locations;
  v_to public.locations;
begin
  perform private.require_staff();
  select * into v_place from public.locations where id = p_location_id for update;
  select * into v_from from public.locations where id = v_place.parent_id;
  if v_place.kind is null or v_place.kind not in ('locker', 'spot') or v_from.kind not in ('site', 'floor') then
    raise exception 'Only a locker or a floor spot can move to another floor' using errcode = '22023';
  end if;
  select * into v_to from public.locations where id = p_floor_id;
  if v_to.kind is null or v_to.kind not in ('site', 'floor')
     or (case v_to.kind when 'site' then v_to.id else v_to.parent_id end)
        <> (case v_from.kind when 'site' then v_from.id else v_from.parent_id end) then
    raise exception 'Pick a floor of the same site' using errcode = '22023';
  end if;
  update public.locations set parent_id = v_to.id where id = v_place.id;
end;
$$;
revoke execute on function public.set_floor(uuid, uuid) from public, anon;
grant execute on function public.set_floor(uuid, uuid) to authenticated;

-- Unchanged except that a floor is not a place to put a thing.
create or replace function public.move_item(p_item_id uuid, p_to_location_id uuid, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_to_kind public.location_kind;
  v_label public.labels;
  v_label_id uuid;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  select kind into v_to_kind from public.locations where id = p_to_location_id;
  if v_to_kind is null then
    raise exception 'No such location' using errcode = 'P0002';
  end if;
  if v_to_kind in ('region', 'site', 'floor') then
    raise exception 'Put the item in a bin, on a shelf or in a spot' using errcode = '22023';
  end if;
  if v_to_kind = 'bin' and v_item.size_category = 'oversized' then
    raise exception 'Oversized items go in a spot, not a bin' using errcode = '22023';
  end if;
  if v_item.status = 'in_transit' and v_to_kind not in ('bin', 'spot') then
    raise exception 'Store an arriving item in a bin or spot first' using errcode = '22023';
  end if;
  if v_item.status not in ('in_transit', 'stored', 'for_sale', 'sold', 'return_requested', 'ready') then
    raise exception 'An item that is % cannot be moved here', v_item.status using errcode = '22023';
  end if;

  v_label_id := v_item.label_id;
  if v_label_id is null and v_to_kind <> 'bin' then
    if p_new_label_code is null then
      raise exception 'This item shares its bin label. Scan a new label for it.' using errcode = 'P0001',
        hint = 'needs_label';
    end if;
    v_label := public.bind_label(p_new_label_code, 'item', v_item.id);
    v_label_id := v_label.id;
  end if;

  perform private.ensure_rental(p_to_location_id, v_item.owner_id);
  if v_item.status = 'in_transit' then
    perform private.transition_item(v_item.id, 'stored');
  end if;
  perform private.set_item_custody(v_item.id, p_to_location_id, v_label_id);

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  select v_item.id, v_label_id, p_to_location_id, auth.uid(), 'item_moved',
    v_item.status, i.status, v_item.location_id, p_to_location_id
  from public.items i where i.id = v_item.id;

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- Unchanged except that a floor has a plan too.
create or replace function public.save_map(
  p_room_id uuid,
  p_width integer,
  p_depth integer,
  p_door text,
  p_places jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place record;
  v_child public.locations;
begin
  perform private.require_staff();
  perform 1 from public.locations where id = p_room_id and kind in ('site', 'floor', 'locker') for update;
  if not found then
    raise exception 'No such site, floor or locker' using errcode = 'P0002';
  end if;
  if p_width is null or p_depth is null then
    raise exception 'Give the width and the depth' using errcode = '22023';
  end if;
  update public.locations
  set map_width = p_width, map_depth = p_depth, map_door = p_door
  where id = p_room_id;

  update public.locations set map_x = null, map_y = null
  where parent_id = p_room_id and map_x is not null;

  for v_place in
    select * from jsonb_to_recordset(p_places) as t (id uuid, x integer, y integer, width integer, depth integer)
  loop
    select * into v_child from public.locations where id = v_place.id and parent_id = p_room_id for update;
    if not found then
      raise exception 'Something on this map was moved or removed. Reload the page and try again.'
        using errcode = 'P0002';
    end if;
    if v_place.x is null or v_place.y is null or v_place.width is null or v_place.depth is null then
      raise exception '% needs a position and a size', v_child.name using errcode = '22023';
    end if;
    if v_place.x < 0 or v_place.y < 0
       or v_place.x + v_place.width > p_width or v_place.y + v_place.depth > p_depth then
      raise exception '% does not fit in the room', v_child.name using errcode = '22023';
    end if;
    update public.locations
    set map_x = v_place.x, map_y = v_place.y,
        map_width = case when kind = 'locker' then map_width else v_place.width end,
        map_depth = case when kind = 'locker' then map_depth else v_place.depth end
    where id = v_place.id;
  end loop;
end;
$$;

-- Unchanged except that a locker's name starts with its floor.
create or replace function public.pick_list(p_site_id uuid, p_date date)
returns table (
  item_id uuid,
  title text,
  size_category public.size_category,
  status public.item_status,
  owner_name text,
  booking_id uuid,
  window_starts_at timestamptz,
  locker text,
  shelf text,
  place text,
  place_kind public.location_kind,
  label_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_staff();
  return query
  with recursive booked as (
    select i.*, b.id as b_id, w.starts_at as w_starts
    from public.collection_bookings b
    join public.collection_windows w on w.id = b.window_id
    join public.collection_booking_items bi on bi.booking_id = b.id
    join public.items i on i.id = bi.item_id
    where b.status = 'booked'
      and w.site_id = p_site_id
      and (w.starts_at at time zone (select s.timezone from public.locations s where s.id = w.site_id))::date = p_date
  ),
  up as (
    select bk.id as item, l.id, l.parent_id, l.kind, l.name, 0 as depth
    from booked bk join public.locations l on l.id = bk.location_id
    union all
    select up.item, l.id, l.parent_id, l.kind, l.name, up.depth + 1
    from up join public.locations l on l.id = up.parent_id
    where up.depth < 6
  )
  select bk.id, bk.title, bk.size_category, bk.status, p.full_name, bk.b_id, bk.w_starts,
    nullif(concat_ws(', ',
      (select u.name from up u where u.item = bk.id and u.kind = 'floor' limit 1),
      (select u.name from up u where u.item = bk.id and u.kind = 'locker' limit 1)), ''),
    (select u.name from up u where u.item = bk.id and u.kind = 'shelf' limit 1),
    (select u.name from up u where u.item = bk.id and u.depth = 0),
    (select u.kind from up u where u.item = bk.id and u.depth = 0),
    (select lb.code from public.labels lb where lb.id = bk.label_id)
  from booked bk
  join public.profiles p on p.id = bk.owner_id
  order by 8 nulls last, 9 nulls last, 10 nulls last, bk.title;
end;
$$;
