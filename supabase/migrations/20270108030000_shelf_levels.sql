-- Shelves with several levels. A shelf has a number of levels and of places along it, and each bin
-- on it can have one of those places, so the map can show which bin is above which.

alter table public.locations
  add column shelf_levels smallint check (shelf_levels between 1 and 12),
  add column shelf_slots smallint check (shelf_slots between 1 and 60),
  add column bin_level smallint check (bin_level between 1 and 12),
  add column bin_slot smallint check (bin_slot between 1 and 60),
  add constraint locations_levels_on_shelves check (
    kind = 'shelf' or num_nonnulls(shelf_levels, shelf_slots) = 0
  ),
  add constraint locations_shelf_grid_complete check ((shelf_levels is null) = (shelf_slots is null)),
  add constraint locations_bin_place_on_bins check (
    kind = 'bin' or num_nonnulls(bin_level, bin_slot) = 0
  ),
  add constraint locations_bin_place_complete check ((bin_level is null) = (bin_slot is null));
comment on column public.locations.shelf_levels is 'Shelves only. How many levels it has. Null: nobody has said.';
comment on column public.locations.shelf_slots is 'Shelves only. How many bins fit side by side on one level.';
comment on column public.locations.bin_level is 'The level of its shelf a bin is on. 1 is the lowest.';
comment on column public.locations.bin_slot is 'Where a bin is along its level. 1 is the left end, seen from the front.';

create unique index locations_one_bin_per_shelf_place
on public.locations (parent_id, bin_level, bin_slot) where bin_level is not null;

-- As before, and a bin also leaves its place on the shelf.
create or replace function private.clear_map_position()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.map_x := null;
  new.map_y := null;
  new.bin_level := null;
  new.bin_slot := null;
  return new;
end;
$$;
revoke execute on function private.clear_map_position() from public, anon, authenticated;

-- As before, with the levels and the floors.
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

-- Save a shelf's levels and where each bin on it is. Bins left out have no place on it.
create or replace function public.save_shelf(
  p_shelf_id uuid,
  p_levels integer,
  p_slots integer,
  p_bins jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin record;
  v_name text;
begin
  perform private.require_staff();
  perform 1 from public.locations where id = p_shelf_id and kind = 'shelf' for update;
  if not found then
    raise exception 'No such shelf' using errcode = 'P0002';
  end if;
  if p_levels is null or p_slots is null then
    raise exception 'Say how many levels it has, and how many bins fit on one' using errcode = '22023';
  end if;
  update public.locations set shelf_levels = p_levels, shelf_slots = p_slots where id = p_shelf_id;
  update public.locations set bin_level = null, bin_slot = null
  where parent_id = p_shelf_id and bin_level is not null;

  for v_bin in
    select * from jsonb_to_recordset(p_bins) as t (id uuid, level integer, slot integer)
  loop
    select name into v_name from public.locations
    where id = v_bin.id and parent_id = p_shelf_id and kind = 'bin' for update;
    if not found then
      raise exception 'A bin on this shelf was moved or removed. Reload the page and try again.'
        using errcode = 'P0002';
    end if;
    if v_bin.level is null or v_bin.slot is null
       or v_bin.level not between 1 and p_levels or v_bin.slot not between 1 and p_slots then
      raise exception '% is not on a level of this shelf', v_name using errcode = '22023';
    end if;
    if exists (select 1 from public.locations where parent_id = p_shelf_id
               and bin_level = v_bin.level and bin_slot = v_bin.slot) then
      raise exception '% is in the same place as another bin', v_name using errcode = '22023';
    end if;
    update public.locations set bin_level = v_bin.level, bin_slot = v_bin.slot where id = v_bin.id;
  end loop;
end;
$$;
revoke execute on function public.save_shelf(uuid, integer, integer, jsonb) from public, anon;
grant execute on function public.save_shelf(uuid, integer, integer, jsonb) to authenticated;
