-- A size and a picture for every place: sites, floors, lockers, shelves, bins and floor spots, ours
-- and those at a customer's home.
--
-- Inches, like the map. A site, floor or locker has its width and depth on the map already
-- (map_width, map_depth), so only its height is new. A shelf, bin or spot can be turned on the map,
-- so its own width and depth are kept apart from how it is drawn.

alter table public.locations
  add column size_width integer check (size_width between 1 and 12000),
  add column size_depth integer check (size_depth between 1 and 12000),
  add column size_height integer check (size_height between 1 and 12000),
  add column photo_path text,
  add constraint locations_size_complete check ((size_width is null) = (size_depth is null)),
  add constraint locations_size_by_kind check (
    (kind in ('shelf', 'bin', 'spot') or size_width is null)
    and (kind <> 'region' or (size_height is null and photo_path is null))),
  add constraint locations_photo_in_own_folder check (photo_path like id::text || '/%');
comment on column public.locations.size_width is
  'Shelves, bins and spots: inches from side to side, seen from the front. Rooms: see map_width.';
comment on column public.locations.size_depth is 'Shelves, bins and spots: inches from front to back. Rooms: see map_depth.';
comment on column public.locations.size_height is 'Inches from the bottom to the top.';
comment on column public.locations.photo_path is 'Its picture in the place-photos bucket.';

-- ---------------------------------------------------------------------------
-- The pictures. Never public: they show the inside of someone's home, or of our unit.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-photos', 'place-photos', false, 15728640, array['image/jpeg'])
on conflict (id) do nothing;

-- Whether the caller may see, or with p_change add and remove, the picture of a place. Of ours only
-- the staff of its site: a customer's things on a shelf do not make its picture theirs to see.
create function private.place_photo_access(p_folder text, p_change boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.locations l
    where l.id::text = p_folder and case
      when l.owner_id is null then
        private.is_staff() and (private.is_admin() or l.id in (select private.my_locations()))
      when p_change then private.changes_own_places(l.owner_id)
      else private.user_role() = 'customer' and (
        l.owner_id = auth.uid()
        or l.owner_id in (select private.team_owners(false))
        or l.id in (select s.location_id from private.my_teams(false) m
          join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id))
    end);
$$;
revoke execute on function private.place_photo_access(text, boolean) from public, anon;
grant execute on function private.place_photo_access(text, boolean) to authenticated;

create policy "Read pictures of places" on storage.objects for select to authenticated
  using (bucket_id = 'place-photos' and private.place_photo_access((storage.foldername(name))[1], false));
create policy "Add pictures of places" on storage.objects for insert to authenticated
  with check (bucket_id = 'place-photos' and private.place_photo_access((storage.foldername(name))[1], true));
create policy "Remove pictures of places" on storage.objects for delete to authenticated
  using (bucket_id = 'place-photos' and private.place_photo_access((storage.foldername(name))[1], true));

-- ---------------------------------------------------------------------------
-- Changing them
-- ---------------------------------------------------------------------------
-- A place the caller may change, locked: their own, or one of ours. The triggers on locations
-- check the site of someone on staff.
create function private.place_to_change(p_id uuid)
returns public.locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
begin
  if exists (select 1 from public.locations where id = p_id and owner_id is not null) then
    return private.own_place(p_id);
  end if;
  perform private.require_staff();
  select * into v_place from public.locations where id = p_id and kind <> 'region' for update;
  if not found then
    raise exception 'No such place' using errcode = 'P0002';
  end if;
  return v_place;
end;
$$;
revoke execute on function private.place_to_change(uuid) from public, anon, authenticated;

-- Inches. Leaving out the width and depth, or the height, clears them.
create function public.set_place_size(
  p_id uuid,
  p_width integer default null,
  p_depth integer default null,
  p_height integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.place_to_change(p_id);
  v_room public.locations;
  v_outside text;
  v_turned boolean;
  v_width integer;
  v_depth integer;
begin
  if (p_width is null) <> (p_depth is null) then
    raise exception 'Give both the width and the depth' using errcode = '22023';
  end if;
  if least(p_width, p_depth, p_height) < 1 or greatest(p_width, p_depth, p_height) > 12000 then
    raise exception 'Check the size' using errcode = '22023';
  end if;

  if v_place.kind in ('site', 'floor', 'locker') then
    if least(p_width, p_depth) < 12 then
      raise exception 'A room is at least a foot wide and deep' using errcode = '22023';
    end if;
    if (p_width, p_depth) is distinct from (v_place.map_width, v_place.map_depth) then
      if jsonb_array_length(coalesce(v_place.map_cutouts, '[]')) > 0 then
        raise exception 'This room has corners cut out. Change its width and depth on the map.'
          using errcode = '22023', hint = 'on_map';
      end if;
      select l.name into v_outside from public.locations l
      where l.parent_id = v_place.id and l.removed_at is null and l.map_x is not null
        and (l.map_x + coalesce(l.map_width, 0) > p_width or l.map_y + coalesce(l.map_depth, 0) > p_depth)
      order by l.name limit 1;
      if found then
        raise exception '% would be outside the room. Move it on the map first.', v_outside
          using errcode = '22023', hint = 'on_map';
      end if;
    end if;
    update public.locations
    set map_width = p_width, map_depth = p_depth, size_height = p_height,
        map_cutouts = case when p_width is null then null else map_cutouts end
    where id = v_place.id;
    return;
  end if;

  update public.locations
  set size_width = p_width, size_depth = p_depth, size_height = p_height
  where id = v_place.id;

  -- The map is to scale, so it is drawn as big as it is, turned the way it was, and still inside
  -- the room. One that is bigger than the room keeps what was drawn.
  if p_width is not null and (p_width, p_depth) is distinct from (v_place.size_width, v_place.size_depth) then
    v_turned := coalesce(v_place.map_width <> v_place.map_depth
      and (v_place.map_width > v_place.map_depth) <> (p_width >= p_depth), false);
    v_width := greatest(6, case when v_turned then p_depth else p_width end);
    v_depth := greatest(6, case when v_turned then p_width else p_depth end);
    select * into v_room from public.locations where id = v_place.parent_id;
    if v_place.map_x is null or v_room.map_width is null
       or (v_width <= v_room.map_width and v_depth <= v_room.map_depth) then
      update public.locations
      set map_width = v_width, map_depth = v_depth,
          map_x = least(map_x, coalesce(v_room.map_width, 12000) - v_width),
          map_y = least(map_y, coalesce(v_room.map_depth, 12000) - v_depth)
      where id = v_place.id;
    end if;
  end if;
end;
$$;
revoke execute on function public.set_place_size(uuid, integer, integer, integer) from public, anon;
grant execute on function public.set_place_size(uuid, integer, integer, integer) to authenticated;

-- Use an uploaded picture, or none. Answers with the one it had, for the caller to remove.
create function public.set_place_photo(p_id uuid, p_path text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.place_to_change(p_id);
begin
  if p_path is not null and not (p_path like v_place.id::text || '/%' and exists (
    select 1 from storage.objects where bucket_id = 'place-photos' and name = p_path)) then
    raise exception 'That picture is not there' using errcode = '22023';
  end if;
  update public.locations set photo_path = p_path where id = v_place.id;
  return nullif(v_place.photo_path, p_path);
end;
$$;
revoke execute on function public.set_place_photo(uuid, text) from public, anon;
grant execute on function public.set_place_photo(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- As before, with the size and the picture
-- ---------------------------------------------------------------------------
drop function public.own_places(uuid);
create function public.own_places(p_owner_id uuid default null)
returns table (
  id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer,
  width integer, depth integer, height integer, photo_path text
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
    l.size_height, l.photo_path
  from public.locations l
  where l.owner_id = coalesce(p_owner_id, auth.uid()) and l.removed_at is null
    and (l.owner_id = auth.uid() or l.owner_id in (select private.team_owners(false))
      -- Someone with only some bins gets those.
      or l.id in (select s.location_id from private.my_teams(false) m
        join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id));
$$;
revoke execute on function public.own_places(uuid) from public, anon;
grant execute on function public.own_places(uuid) to authenticated;
