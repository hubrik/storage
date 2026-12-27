-- An area's size can be changed on the map of the floor or site that it is on. A plan says so with
-- "resize": without it an area is only moved, as before.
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
  perform private.require_plan_editor(p_room_id);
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
    select * from jsonb_to_recordset(p_places) as t (id uuid, x integer, y integer, width integer, depth integer, resize boolean)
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
    -- Checks that what is in the area still fits.
    if v_child.kind = 'locker' and v_place.resize
       and (v_place.width, v_place.depth) is distinct from (v_child.map_width, v_child.map_depth) then
      perform public.set_place_size(v_child.id, v_place.width, v_place.depth, v_child.size_height);
    end if;
    update public.locations
    set map_x = v_place.x, map_y = v_place.y,
        map_width = case when kind = 'locker' then map_width else v_place.width end,
        map_depth = case when kind = 'locker' then map_depth else v_place.depth end
    where id = v_place.id;
  end loop;
end;
$$;
