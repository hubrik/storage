-- A floor plan of each site and each locker. Every place can have a size and a position inside the
-- site or locker that holds it, seen from above. Inches, so half a foot is exact. A place without
-- a position is still drawn: the back office picks a free spot for it.

alter table public.locations
  add column map_x integer check (map_x between 0 and 12000),
  add column map_y integer check (map_y between 0 and 12000),
  add column map_width integer check (map_width between 6 and 12000),
  add column map_depth integer check (map_depth between 6 and 12000),
  add column map_door text check (map_door in ('top', 'right', 'bottom', 'left')),
  add constraint locations_map_position_complete check ((map_x is null) = (map_y is null)),
  add constraint locations_map_size_complete check ((map_width is null) = (map_depth is null)),
  -- A region is not a room, and a site is not inside one.
  add constraint locations_map_by_kind check (
    (kind <> 'region' or num_nonnulls(map_width, map_door) = 0)
    and (kind not in ('region', 'site') or map_x is null)
    and (kind in ('site', 'locker') or map_door is null)
  );
comment on column public.locations.map_x is 'Inches from the left wall of the site or locker it is in, seen from above.';
comment on column public.locations.map_y is 'Inches from the top wall of the site or locker it is in, seen from above.';
comment on column public.locations.map_width is 'Inches from left to right on the map. For a site or locker, the size of the room.';
comment on column public.locations.map_depth is 'Inches from top to bottom on the map.';
comment on column public.locations.map_door is 'Sites and lockers: the wall the door is in, on the map.';

-- A place that moves somewhere else has no position there yet.
create or replace function private.clear_map_position()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.map_x := null;
  new.map_y := null;
  return new;
end;
$$;
revoke execute on function private.clear_map_position() from public, anon, authenticated;
create trigger locations_clear_map_position before update of parent_id on public.locations
for each row when (new.parent_id is distinct from old.parent_id)
execute function private.clear_map_position();

-- Everything drawn on a site's map: the site, and every place in it with what it holds.
-- Runs as the caller, so row level security decides what is seen.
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
    'things', (select count(*) from public.items i where i.location_id = p.id),
    'in_use', exists (select 1 from public.items i where i.location_id = p.id)
      or exists (select 1 from public.rentals r where r.location_id = p.id and r.ended_at is null)
  )), '[]'::jsonb)
  from places p;
$$;
revoke execute on function public.site_map(uuid) from public, anon;
grant execute on function public.site_map(uuid) to authenticated;

-- Save one site's or locker's plan: the size of the room, its door, and where each place in it is.
-- Places left out go back to having no position. A locker's own size is set on its own plan.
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
  perform 1 from public.locations where id = p_room_id and kind in ('site', 'locker') for update;
  if not found then
    raise exception 'No such site or locker' using errcode = 'P0002';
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
revoke execute on function public.save_map(uuid, integer, integer, text, jsonb) from public, anon;
grant execute on function public.save_map(uuid, integer, integer, text, jsonb) to authenticated;
