-- What is above what in a customer's own places: the order of the floors, and the levels of a shelf.

-- As before, with the floor of a floor, the levels of a shelf and where a bin on it is.
drop function public.own_places(uuid);
create function public.own_places(p_owner_id uuid default null)
returns table (
  id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer,
  width integer, depth integer, height integer, photo_path text,
  floor smallint, levels smallint, slots smallint, level smallint, slot smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.parent_id, l.kind, l.name,
    (select b.code from public.labels b where b.target_id = l.id and b.retired_at is null),
    (select count(*)::integer from public.items i where i.location_id = l.id),
    case when l.kind in ('site', 'floor', 'locker') then l.map_width else l.size_width end,
    case when l.kind in ('site', 'floor', 'locker') then l.map_depth else l.size_depth end,
    l.size_height, l.photo_path,
    l.floor_number, l.shelf_levels, l.shelf_slots, l.bin_level, l.bin_slot
  from public.locations l
  where l.owner_id = coalesce(p_owner_id, auth.uid()) and l.removed_at is null
    and (l.owner_id = auth.uid() or l.owner_id in (select private.team_owners(false))
      -- Someone with only some bins gets those.
      or l.id in (select s.location_id from private.my_teams(false) m
        join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id));
$$;
revoke execute on function public.own_places(uuid) from public, anon;
grant execute on function public.own_places(uuid) to authenticated;

-- A new floor goes on top, so a basement that is added last has to come down. It trades places with
-- the floor above or below it. At the top or bottom nothing happens.
create function public.move_own_floor(p_id uuid, p_up boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_floor public.locations := private.own_place(p_id);
  v_other public.locations;
begin
  if v_floor.kind <> 'floor' or p_up is null then
    raise exception 'Only a floor goes up or down' using errcode = '22023';
  end if;
  -- One at a time in each place, so that two at once do not end up with the same number.
  perform 1 from public.locations where id = v_floor.parent_id for update;
  select * into v_floor from public.locations where id = p_id;
  select * into v_other from public.locations
  where parent_id = v_floor.parent_id and kind = 'floor' and removed_at is null
    and case when p_up then floor_number > v_floor.floor_number else floor_number < v_floor.floor_number end
  order by case when p_up then floor_number else -floor_number end
  limit 1;
  if v_other.id is null then
    return;
  end if;
  update public.locations
  set floor_number = case id when v_floor.id then v_other.floor_number else v_floor.floor_number end
  where id in (v_floor.id, v_other.id);
end;
$$;
revoke execute on function public.move_own_floor(uuid, boolean) from public, anon;
grant execute on function public.move_own_floor(uuid, boolean) to authenticated;
