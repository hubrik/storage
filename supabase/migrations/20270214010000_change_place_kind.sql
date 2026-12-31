-- At home a shelf, a bin and an area can become each other too, for one that was added as the wrong
-- one. As before it is the same place with another kind, so what is in it, its label, its picture
-- and its size stay. An area and a floor still become each other as they did.
create or replace function public.change_own_place_kind(p_id uuid, p_kind public.location_kind)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
  v_parent public.locations;
  v_was_room boolean := v_place.kind in ('floor', 'locker');
  v_is_room boolean := p_kind in ('floor', 'locker');
  v_free integer;
begin
  if p_kind is null or p_kind not in ('floor', 'locker', 'shelf', 'bin')
     or v_place.kind not in ('floor', 'locker', 'shelf', 'bin') then
    raise exception 'It cannot become that' using errcode = '22023';
  end if;
  if v_place.kind = p_kind then
    return; -- sent twice
  end if;
  if 'floor' in (p_kind, v_place.kind) and not (v_is_room and v_was_room) then
    raise exception 'Only an area can become a floor, and a floor an area' using errcode = '22023';
  end if;
  if v_place.belongs_to is not null then
    raise exception '% belongs to one person, and only a bin can. Give it back to the team first.', v_place.name
      using errcode = '22023';
  end if;

  -- Where it is, or the nearest around that which can hold it: an area is not in an area, so a shelf
  -- in one becomes an area beside it.
  select * into v_parent from public.locations where id = v_place.parent_id;
  while v_parent.id is not null and not private.location_parent_allowed(p_kind, v_parent.kind) loop
    select * into v_parent from public.locations where id = v_parent.parent_id;
  end loop;
  if v_parent.id is null then
    raise exception 'A shelf goes in an area or on a floor. Move % there first.', v_place.name using errcode = '22023';
  end if;
  -- One at a time in each place, so that two floors do not end up with the same number.
  perform 1 from public.locations where id = v_parent.id for update;

  if p_kind = 'bin' then
    if exists (select 1 from public.locations where parent_id = v_place.id and removed_at is null) then
      raise exception 'There are other places in %. Move those first.', v_place.name using errcode = '22023';
    end if;
    if exists (select 1 from public.items where location_id = v_place.id and size_category = 'oversized') then
      raise exception 'Something in % is marked as too big for a bin. Move it, or change its size first.', v_place.name
        using errcode = '22023';
    end if;
  elsif p_kind = 'shelf' and exists (select 1 from public.locations
    where parent_id = v_place.id and kind <> 'bin' and removed_at is null) then
    raise exception 'Only bins go on a shelf. Move the other places in % first.', v_place.name using errcode = '22023';
  end if;
  -- An area can be shared, or not, apart from what it is in. A shelf or a bin cannot.
  if not v_is_room and v_place.shared <> v_parent.shared then
    raise exception '% is not shared the same way as what it is in. Change that first.', v_place.name
      using errcode = '22023';
  end if;

  if p_kind = 'locker' then
    if exists (select 1 from public.locations
      where parent_id = v_place.id and kind = 'locker' and removed_at is null) then
      raise exception 'There are areas on %. Move those first.', v_place.name using errcode = '22023';
    end if;
    -- The same limit as for a new area.
    perform 1 from public.profiles where id = v_place.owner_id for update;
    if not private.has_unlimited_home(v_place.owner_id) then
      select free_rooms into v_free from public.settings;
      if private.rooms_of(v_place.owner_id) >= v_free then
        raise exception 'The free plan has %', private.count_of(v_free, 'room')
          using errcode = 'P0001', hint = 'free_limit';
      end if;
    end if;
  end if;

  perform private.own_place_name(v_place.name, v_parent.id, v_place.owner_id, v_place.id);
  update public.locations
  set kind = p_kind,
      parent_id = v_parent.id,
      -- Floors are above each other, so they are not drawn on the plan of the whole place. The rest
      -- stay where they are drawn, unless they are in something else now.
      map_x = case when p_kind <> 'floor' then map_x end,
      map_y = case when p_kind <> 'floor' then map_y end,
      floor_number = case when p_kind = 'floor' then (
        select coalesce(max(f.floor_number), 0) + 1 from public.locations f
        where f.parent_id = v_parent.id and f.kind = 'floor') end,
      -- A room has its size on the map only. A shelf or bin has its own, apart from how it is drawn.
      map_width = case when v_is_room then coalesce(map_width, case when size_width is not null then greatest(6, size_width) end) else map_width end,
      map_depth = case when v_is_room then coalesce(map_depth, case when size_depth is not null then greatest(6, size_depth) end) else map_depth end,
      size_width = case when v_is_room then null when v_was_room then map_width else size_width end,
      size_depth = case when v_is_room then null when v_was_room then map_depth else size_depth end,
      map_door = case when v_is_room then map_door end,
      map_cutouts = case when v_is_room then map_cutouts end,
      shelf_levels = null, shelf_slots = null, bin_level = null, bin_slot = null
  where id = v_place.id;

  -- The bins in it: on a level of a shelf, or somewhere on the floor of a room.
  if p_kind = 'shelf' then
    update public.locations set map_x = null, map_y = null where parent_id = v_place.id and map_x is not null;
  elsif v_place.kind = 'shelf' then
    update public.locations set bin_level = null, bin_slot = null where parent_id = v_place.id and bin_level is not null;
  end if;

  update public.labels
  set target_type = case when v_is_room then 'room' else p_kind::text end::public.label_target
  where target_id = v_place.id and retired_at is null;
end;
$$;
