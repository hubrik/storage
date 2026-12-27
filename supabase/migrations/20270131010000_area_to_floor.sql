-- A customer can change an area into a floor, and back. What is in it stays in it, so a floor holds
-- shelves too: a crawlspace or a basement is often one open room.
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
    when 'shelf' then p_parent in ('locker', 'floor')
    when 'bin' then p_parent in ('shelf', 'locker', 'floor', 'site')
    when 'spot' then p_parent in ('site', 'floor', 'locker')
  end;
$$;

-- Ours still go in a locker: only at home does a shelf stand straight on a floor.
create function private.check_shelf_on_floor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_id is null and exists (
    select 1 from public.locations where id = new.parent_id and kind = 'floor') then
    raise exception 'A shelf cannot sit inside a floor' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_shelf_on_floor() from public, anon, authenticated;
-- After a_own_place, which fills in the owner.
create trigger locations_check_shelf_on_floor before insert or update of parent_id, kind on public.locations
for each row when (new.kind = 'shelf') execute function private.check_shelf_on_floor();

-- The same place with another kind, so its things, labels, picture, size and map stay as they are.
-- An area that was on a floor becomes a floor of the whole place. A new floor goes on top, as always.
create function public.change_own_place_kind(p_id uuid, p_kind public.location_kind)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
  v_parent public.locations;
  v_free integer;
begin
  if p_kind is null or p_kind not in ('floor', 'locker') or v_place.kind not in ('floor', 'locker') then
    raise exception 'Only an area can become a floor, and a floor an area' using errcode = '22023';
  end if;
  if v_place.kind = p_kind then
    return; -- sent twice
  end if;
  select * into v_parent from public.locations where id = v_place.parent_id;
  if v_parent.kind = 'floor' then
    select * into v_parent from public.locations where id = v_parent.parent_id;
  end if;
  -- One at a time in each place, so that two floors do not end up with the same number.
  perform 1 from public.locations where id = v_parent.id for update;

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
      -- Floors are above each other, so they are not drawn on the plan of the whole place.
      map_x = null, map_y = null,
      floor_number = case when p_kind = 'floor' then (
        select coalesce(max(f.floor_number), 0) + 1 from public.locations f
        where f.parent_id = v_parent.id and f.kind = 'floor') end
  where id = v_place.id;
end;
$$;
revoke execute on function public.change_own_place_kind(uuid, public.location_kind) from public, anon;
grant execute on function public.change_own_place_kind(uuid, public.location_kind) to authenticated;
