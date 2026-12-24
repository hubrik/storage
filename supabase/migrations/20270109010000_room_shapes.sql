-- Rooms that are not rectangles. The width and depth are those of the smallest rectangle around the
-- room, and map_cutouts lists the parts of it that are not in the room, such as a missing corner.

alter table public.locations
  add column map_cutouts jsonb,
  add constraint locations_map_cutouts_in_rooms check (
    map_cutouts is null
    or (jsonb_typeof(map_cutouts) = 'array' and kind in ('site', 'floor', 'locker') and map_width is not null)
  );
comment on column public.locations.map_cutouts is
  'Sites, floors and lockers: rectangles that are not part of the room, [{x, y, width, depth}] in inches.';

-- As before, with the parts that are cut out.
create or replace function public.site_map(p_site_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive places as (
    select l.* from public.locations l where l.id = p_site_id and l.kind = 'site'
    union all
    select l.* from places p join public.locations l on l.parent_id = p.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'parent_id', p.parent_id, 'kind', p.kind, 'name', p.name, 'zone', p.zone,
    'x', p.map_x, 'y', p.map_y, 'width', p.map_width, 'depth', p.map_depth, 'door', p.map_door,
    'cutouts', coalesce(p.map_cutouts, '[]'),
    'floor', p.floor_number,
    'levels', p.shelf_levels, 'slots', p.shelf_slots, 'level', p.bin_level, 'slot', p.bin_slot,
    'things', (select count(*) from public.items i where i.location_id = p.id),
    'in_use', exists (select 1 from public.items i where i.location_id = p.id)
      or exists (select 1 from public.rentals r where r.location_id = p.id and r.ended_at is null)
  )), '[]'::jsonb)
  from places p;
$$;
revoke execute on function public.site_map(uuid) from public, anon;
grant execute on function public.site_map(uuid) to authenticated;

-- As before, with the parts that are cut out. Nothing can stand where there is no room.
drop function public.save_map(uuid, integer, integer, text, jsonb);
create or replace function public.save_map(
  p_room_id uuid,
  p_width integer,
  p_depth integer,
  p_door text,
  p_places jsonb,
  p_cutouts jsonb default '[]'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place record;
  v_child public.locations;
  v_cutouts jsonb;
begin
  perform private.require_staff();
  perform 1 from public.locations where id = p_room_id and kind in ('site', 'floor', 'locker') for update;
  if not found then
    raise exception 'No such site, floor or locker' using errcode = 'P0002';
  end if;
  if p_width is null or p_depth is null then
    raise exception 'Give the width and the depth' using errcode = '22023';
  end if;
  if jsonb_array_length(p_cutouts) > 20 then
    raise exception 'Cut out at most 20 parts' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_cutouts) as c (x integer, y integer, width integer, depth integer)
    where not coalesce(c.x >= 0 and c.y >= 0 and c.width >= 1 and c.depth >= 1
      and c.x + c.width <= p_width and c.y + c.depth <= p_depth, false)
  ) then
    raise exception 'A part that is cut out does not fit in the room' using errcode = '22023';
  end if;
  -- Only the numbers that belong there.
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_cutouts
  from jsonb_to_recordset(p_cutouts) as c (x integer, y integer, width integer, depth integer);
  update public.locations
  set map_width = p_width, map_depth = p_depth, map_door = p_door, map_cutouts = v_cutouts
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
    if exists (
      select 1 from jsonb_to_recordset(v_cutouts) as c (x integer, y integer, width integer, depth integer)
      where v_place.x < c.x + c.width and c.x < v_place.x + v_place.width
        and v_place.y < c.y + c.depth and c.y < v_place.y + v_place.depth
    ) then
      raise exception '% goes through a wall', v_child.name using errcode = '22023';
    end if;
    update public.locations
    set map_x = v_place.x, map_y = v_place.y,
        map_width = case when kind = 'locker' then map_width else v_place.width end,
        map_depth = case when kind = 'locker' then map_depth else v_place.depth end
    where id = v_place.id;
  end loop;
end;
$$;
revoke execute on function public.save_map(uuid, integer, integer, text, jsonb, jsonb) from public, anon;
grant execute on function public.save_map(uuid, integer, integer, text, jsonb, jsonb) to authenticated;
