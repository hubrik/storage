-- Shared spaces: a place at home can belong to the team instead of to one person.
--
-- Everyone on the team sees a shared place and what is in it, and those who manage can change it,
-- whatever else the owner lets them see. The account that made it still holds it: that one pays for
-- the plan and storage, and gets the money from sales. So owner_id stays, and `shared` says that the
-- place, or the thing, is the team's.

alter table public.profiles add column team_name text
  check (team_name = trim(team_name) and length(team_name) between 1 and 40);
comment on column public.profiles.team_name is 'What their team is called, such as a family name. Null: they gave it none.';

alter table public.locations
  add column shared boolean not null default false,
  add constraint locations_only_own_are_shared check (not shared or owner_id is not null);
comment on column public.locations.shared is 'Belongs to the team of its owner. What is new in it does too.';
alter table public.items add column shared boolean not null default false;
comment on column public.items.shared is
  'Belongs to the team of its owner. At home it follows its place, kept up to date by a trigger. In our storage it stays as it was.';
create index locations_shared on public.locations (owner_id) where shared;
create index items_shared on public.items (owner_id) where shared;

create or replace function private.locations_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shared boolean;
begin
  if new.parent_id is not null then
    select owner_id, shared into new.owner_id, v_shared from public.locations where id = new.parent_id;
    -- What is new takes after what it is in, and so does a shelf or bin that moves. An area that its
    -- owner kept to themselves stays theirs when it moves.
    if tg_op = 'INSERT' or (new.parent_id is distinct from old.parent_id and new.kind in ('shelf', 'bin', 'spot')) then
      new.shared := v_shared;
    end if;
  end if;
  if new.owner_id is not null or (tg_op = 'UPDATE' and old.owner_id is not null) then
    perform private.refuse_team();
  end if;
  return new;
end;
$$;

create or replace function private.items_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_shared boolean;
begin
  if new.location_id is not null then
    select owner_id, shared into v_owner, v_shared from public.locations where id = new.location_id;
    new.in_own_place := v_owner is not null;
    -- In our storage it stays whose it was.
    if new.in_own_place then
      new.shared := v_shared;
    end if;
  elsif tg_op = 'UPDATE' then
    -- Booked for a pickup: it is ours to collect now.
    new.in_own_place := old.in_own_place and new.status <> 'expected';
  end if;
  if new.in_own_place or (tg_op = 'UPDATE' and old.in_own_place) then
    perform private.refuse_team();
  end if;
  if new.in_own_place then
    if v_owner is distinct from new.owner_id and new.location_id is not null then
      raise exception 'Only its owner''s things go in someone''s own place' using errcode = '42501';
    end if;
    if new.status not in ('stored', 'returned') then
      raise exception 'It is in your own place. We can only sell or hand over what we store.'
        using errcode = '22023', hint = 'own_place';
    end if;
  end if;
  if not new.in_own_place or new.status <> 'stored' then
    new.to_storage_at := null;
  end if;
  if new.status not in ('expected', 'in_transit') then
    new.home_location_id := null;
  end if;
  return new;
end;
$$;

create function private.locations_new_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.locations set shared = new.shared where parent_id = new.id and shared <> new.shared;
  update public.items set shared = new.shared where location_id = new.id and shared <> new.shared;
  return null;
end;
$$;
revoke execute on function private.locations_new_shared() from public, anon, authenticated;
create trigger locations_new_shared after update on public.locations
  for each row when (new.shared is distinct from old.shared)
  execute function private.locations_new_shared();

-- ---------------------------------------------------------------------------
-- What the team sees and changes
-- ---------------------------------------------------------------------------
create function private.on_team_of(p_owner_id uuid, p_manage boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.my_teams(p_manage) m where m.owner_id = p_owner_id);
$$;
revoke execute on function private.on_team_of(uuid, boolean) from public, anon, authenticated;

create or replace function private.team_items(p_manage boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from private.my_teams(p_manage) m
  join public.items i on i.owner_id = m.owner_id and i.removed_at is null
  where m.everything or i.shared or exists (
    select 1 from public.team_member_spaces s where s.team_member_id = m.id and s.location_id = i.location_id);
$$;

create function private.shared_places()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from private.my_teams(false) m join public.locations l on l.owner_id = m.owner_id and l.shared;
$$;
revoke execute on function private.shared_places() from public, anon;
grant execute on function private.shared_places() to authenticated;
create policy "The team reads shared places" on public.locations for select to authenticated
  using (id in (select private.shared_places()));

create or replace function private.own_place(p_location_id uuid, p_things boolean default false)
returns public.locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
begin
  select * into v_place from public.locations where id = p_location_id and removed_at is null for update;
  if v_place.owner_id is null or not coalesce(private.changes_own_places(v_place.owner_id)
    or (v_place.shared and private.on_team_of(v_place.owner_id, true)) or (p_things and exists (
    select 1 from private.my_teams(true) m join public.team_member_spaces s on s.team_member_id = m.id
    where m.owner_id = v_place.owner_id and s.location_id = v_place.id)), false) then
    raise exception 'That is not one of your places' using errcode = '42501';
  end if;
  perform private.require_own_places_on(v_place.owner_id);
  return v_place;
end;
$$;

create or replace function private.place_photo_access(p_folder text, p_change boolean)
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
        or (l.shared and private.on_team_of(l.owner_id, true))
      else private.user_role() = 'customer' and (
        l.owner_id = auth.uid()
        or l.owner_id in (select private.team_owners(false))
        or (l.shared and private.on_team_of(l.owner_id, false))
        or l.id in (select s.location_id from private.my_teams(false) m
          join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id))
    end);
$$;

create or replace function private.lookup_label(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_item public.items;
  v_loc public.locations;
  v_own boolean;
begin
  select * into v_label from public.labels where code = private.normalize_label_code(p_code);
  if not found then
    return jsonb_build_object('found', false);
  end if;

  if v_label.target_type = 'item' then
    select * into v_item from public.items where id = v_label.target_id;
  elsif v_label.target_type in ('bin', 'shelf', 'spot') then
    select * into v_loc from public.locations where id = v_label.target_id;
  end if;
  v_own := coalesce(v_item.in_own_place, false) or v_loc.owner_id is not null;

  if v_own and v_label.retired_at is null and private.user_role() = 'customer' and (
    auth.uid() in (v_item.owner_id, v_loc.owner_id)
    or v_item.id in (select private.team_items(false))
    or v_loc.owner_id in (select private.team_owners(false))
    or (v_loc.shared and private.on_team_of(v_loc.owner_id, false))
    or v_loc.id in (select private.team_locations())
  ) then
    return jsonb_build_object('found', true, 'code', v_label.code, 'bound', true,
      'target_type', v_label.target_type, 'target_id', v_label.target_id, 'own_place', true,
      'location_name', v_loc.name,
      'item_count', case when v_loc.id is not null then
        (select count(*) from public.items i where i.location_id = v_loc.id) end,
      'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status,
      'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id)));
  end if;

  if v_own or not private.is_staff() or (not private.is_admin() and coalesce(
    case when v_label.target_type in ('bin', 'shelf', 'spot') then private.location_site_id(v_label.target_id)
      else private.item_work_site(v_label.target_id) end not in (select private.my_sites()), false)) then
    -- Owners see their own item; everyone else, and staff of other sites, only learn it is a STOR.IST label.
    if v_label.retired_at is null and v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code,
      'bound', v_label.target_id is not null and v_label.retired_at is null);
  end if;

  return jsonb_build_object(
    'found', true,
    'code', v_label.code,
    'bound', v_label.target_id is not null,
    'retired', v_label.retired_at is not null,
    'target_type', v_label.target_type,
    'target_id', v_label.target_id,
    'location_name', v_loc.name,
    'item_count', case when v_loc.id is not null then
      (select count(*) from public.items i where i.location_id = v_loc.id) end,
    'item_id', v_item.id,
    'title', v_item.title,
    'status', v_item.status,
    -- Things packed into this bin at a customer's door and not stored yet.
    'arriving', case when v_loc.kind = 'bin' then private.arriving_count(v_loc.id) end,
    -- For a thing, its owner and where it is. For a bin or spot, who rents it and what holds it.
    'owner_name', coalesce(
      (select p.full_name from public.profiles p where p.id = v_item.owner_id),
      (select p.full_name from public.rentals r join public.profiles p on p.id = r.customer_id
       where r.location_id = v_loc.id and r.item_id is null and r.ended_at is null limit 1)),
    'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id))
  );
end;
$$;

create or replace function public.can_manage_item(p_person_id uuid, p_item_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the server asks this' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.items i where i.id = p_item_id and i.removed_at is null and (
      i.owner_id = p_person_id
      or exists (
        select 1 from public.team_members m join public.profiles p on p.id = m.member_id and p.role = 'customer'
        where m.owner_id = i.owner_id and m.member_id = p_person_id and m.removed_at is null and m.role = 'manage'
          and (m.everything or i.shared or exists (select 1 from public.team_member_spaces s
            where s.team_member_id = m.id and s.location_id = i.location_id)))));
end;
$$;

drop function public.own_places(uuid);
create function public.own_places(p_owner_id uuid default null)
returns table (
  id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer,
  width integer, depth integer, height integer, photo_path text,
  floor smallint, levels smallint, slots smallint, level smallint, slot smallint, shared boolean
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
    l.floor_number, l.shelf_levels, l.shelf_slots, l.bin_level, l.bin_slot, l.shared
  from public.locations l
  where l.owner_id = coalesce(p_owner_id, auth.uid()) and l.removed_at is null
    and (l.owner_id = auth.uid() or l.owner_id in (select private.team_owners(false))
      or (l.shared and l.owner_id in (select t.owner_id from private.my_teams(false) t))
      -- Someone with only some bins gets those.
      or l.id in (select s.location_id from private.my_teams(false) m
        join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id));
$$;
revoke execute on function public.own_places(uuid) from public, anon;
grant execute on function public.own_places(uuid) to authenticated;

-- Someone who sees one shared area, and not the home it is in, gets the map from there down.
create or replace function public.site_map(p_site_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with recursive places as (
    select l.* from public.locations l where l.id = p_site_id and l.kind in ('site', 'floor', 'locker')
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

-- One more argument, so the old one has to go: two of them could not be told apart.
drop function public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid);
create function public.add_own_place(
  p_id uuid, p_kind public.location_kind, p_name text, p_parent_id uuid default null, p_label_code text default null,
  p_owner_id uuid default null, p_shared boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_free integer;
begin
  if p_kind = 'region' or (p_kind = 'site') <> (p_parent_id is null) then
    raise exception 'Say where it goes' using errcode = '22023';
  end if;
  if p_parent_id is not null then
    v_owner := (private.own_place(p_parent_id)).owner_id;
  elsif not coalesce(private.changes_own_places(v_owner) or (p_shared and private.on_team_of(v_owner, true)), false) then
    raise exception 'Only customers have places of their own' using errcode = '42501';
  end if;
  perform private.require_own_places_on(v_owner);
  -- One at a time, so that two at once cannot both pass the limits.
  perform 1 from public.profiles where id = v_owner for update;
  if exists (select 1 from public.locations where id = p_id) then
    if (select owner_id from public.locations where id = p_id) is distinct from v_owner then
      raise exception 'That id is taken' using errcode = '23505';
    end if;
    return;
  end if;
  if p_kind in ('site', 'locker') and not private.has_unlimited_home(v_owner) then
    select free_rooms into v_free from public.settings;
    if (select count(*) from public.locations where owner_id = v_owner and kind = p_kind and removed_at is null) >= v_free then
      raise exception 'The free plan has %', private.count_of(v_free, case p_kind when 'site' then 'place' else 'room' end)
        using errcode = 'P0001', hint = 'free_limit';
    end if;
  end if;
  -- Far more than anyone has. It keeps a mistake or a script from filling the database.
  if (select count(*) from public.locations where owner_id = v_owner and removed_at is null) >= 2000 then
    raise exception 'That is a lot of bins and shelves. Remove some first.' using errcode = 'P0001';
  end if;
  insert into public.locations (id, parent_id, kind, name, owner_id, shared)
  values (p_id, p_parent_id, p_kind, private.own_place_name(p_name, p_parent_id, v_owner, p_id), v_owner, coalesce(p_shared, false));
  if p_label_code is not null then
    perform private.bind_label_internal(p_label_code, p_kind::text::public.label_target, p_id);
  end if;
end;
$$;
revoke execute on function public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid, boolean) from public, anon;
grant execute on function public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid, boolean) to authenticated;

-- A whole place, a floor or an area, with everything in it, given to the team or taken back. Only
-- the one whose account holds it can.
create function public.share_own_place(p_id uuid, p_shared boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
begin
  if v_place.owner_id <> auth.uid() then
    raise exception 'Only the person whose account holds it can change that' using errcode = '42501';
  end if;
  if v_place.kind not in ('site', 'floor', 'locker') then
    raise exception 'Share the area it is in' using errcode = '22023';
  end if;
  -- Also what is in it and was not the same, such as an area kept private in a shared home.
  with recursive down as (
    select v_place.id as id
    union all
    select l.id from down join public.locations l on l.parent_id = down.id and l.removed_at is null
  )
  update public.locations l set shared = coalesce(p_shared, false)
  from down where l.id = down.id and l.shared <> coalesce(p_shared, false);
end;
$$;
revoke execute on function public.share_own_place(uuid, boolean) from public, anon;
grant execute on function public.share_own_place(uuid, boolean) to authenticated;

-- A new thing on a pickup is the team's when it is sent with "shared".
create or replace function private.fill_pickup(p_pickup public.pickups, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := p_pickup.customer_id;
  v_entry jsonb;
  v_item public.items;
  v_item_id uuid;
  v_title text;
begin
  for v_entry in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_entry->>'id')::uuid;
    v_title := nullif(trim(coalesce(v_entry->>'title', '')), '');
    select * into v_item from public.items where id = v_item_id for update;
    if found then
      if v_item.owner_id = v_owner and v_item.in_own_place and v_item.status = 'stored' then
        v_item := private.leave_home(v_item.id);
      end if;
      if v_item.owner_id <> v_owner or v_item.status <> 'expected' then
        raise exception 'That thing cannot be picked up' using errcode = '22023';
      end if;
      if exists (
        select 1 from public.pickup_items pi join public.pickups p on p.id = pi.pickup_id
        where pi.item_id = v_item.id and p.status = 'booked'
      ) then
        raise exception 'That thing is already on a pickup' using errcode = '23505';
      end if;
    else
      if v_title is null or length(v_title) > 120 then
        raise exception 'Give each thing a short name' using errcode = '22023';
      end if;
      perform private.create_item(
        v_owner, 'expected', null,
        nullif(v_entry->>'size', '')::public.size_category, v_title, v_item_id
      );
      if (v_entry->>'shared')::boolean then
        update public.items set shared = true where id = v_item_id;
      end if;
    end if;
    insert into public.pickup_items (pickup_id, item_id) values (p_pickup.id, v_item_id)
    on conflict do nothing;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- The team
-- ---------------------------------------------------------------------------
create function public.name_team(p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers have a team' using errcode = '42501';
  end if;
  if length(v_name) > 40 then
    raise exception 'Use a shorter name' using errcode = '22023';
  end if;
  update public.profiles set team_name = v_name where id = auth.uid();
end;
$$;

-- What the caller's own team is called, whether anything is shared with it, and whether anything is
-- not. What is on its way out or gone counts as nothing.
create function public.my_team_space()
returns table (name text, shared boolean, own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.team_name,
    exists (select 1 from public.locations l where l.owner_id = p.id and l.shared and l.removed_at is null)
      or exists (select 1 from public.items i where i.owner_id = p.id and i.shared and i.removed_at is null
        and i.status not in ('handed_over', 'returned')),
    exists (select 1 from public.locations l where l.owner_id = p.id and l.kind = 'site' and not l.shared and l.removed_at is null)
      or exists (select 1 from public.items i where i.owner_id = p.id and not i.shared and i.removed_at is null
        and i.status not in ('handed_over', 'returned'))
  from public.profiles p where p.id = auth.uid();
$$;
revoke execute on function public.name_team(text), public.my_team_space() from public, anon;
grant execute on function public.name_team(text), public.my_team_space() to authenticated;

-- Also what the team is called, whether it shares anything, and whether the owner lets the caller
-- see things of their own next to that.
drop function public.teams_i_am_on();
create function public.teams_i_am_on()
returns table (id uuid, owner_id uuid, owner_name text, role public.team_role, everything boolean, joined boolean,
  team_name text, shared boolean, own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.owner_id, coalesce(nullif(trim(o.full_name), ''), 'Someone'), m.role, m.everything,
    m.joined_at is not null, o.team_name,
    exists (select 1 from public.locations l where l.owner_id = o.id and l.shared and l.removed_at is null)
      or exists (select 1 from public.items i where i.owner_id = o.id and i.shared and i.removed_at is null
        and i.status not in ('handed_over', 'returned')),
    m.everything or exists (select 1 from public.team_member_spaces s join public.locations l on l.id = s.location_id
      where s.team_member_id = m.id and not l.shared)
  from public.team_members m join public.profiles o on o.id = m.owner_id
  where m.removed_at is null and private.user_role() = 'customer' and m.owner_id <> auth.uid()
    and (m.member_id = auth.uid() or (m.member_id is null and m.email in (
      select lower(p.email) from public.profiles p where p.id = auth.uid()
      union select e.email from public.profile_emails e where e.profile_id = auth.uid())))
  order by m.invited_at;
$$;
revoke execute on function public.teams_i_am_on() from public, anon;
grant execute on function public.teams_i_am_on() to authenticated;

-- The places to pick from for someone's access: what is shared they see already.
create or replace function public.my_spaces()
returns table (id uuid, kind text, name text, things integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.kind::text, l.name, count(*)::integer
  from public.items i join public.locations l on l.id = i.location_id
  where i.owner_id = auth.uid() and i.removed_at is null and not i.shared and i.status in ('stored', 'for_sale', 'return_requested')
  group by l.id, l.kind, l.name
  order by l.kind, l.name;
$$;

-- No places at all is fine now: then it is what the team shares.
create or replace function private.set_team_spaces(p_team_member_id uuid, p_owner_id uuid, p_space_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A place already shared may be empty by now. Any other has to hold something of theirs.
  if exists (
    select 1 from unnest(p_space_ids) s
    where not exists (select 1 from public.items i where i.owner_id = p_owner_id and i.location_id = s)
      and not exists (select 1 from public.team_member_spaces t
        where t.team_member_id = p_team_member_id and t.location_id = s)
  ) then
    raise exception 'Nothing of yours is there' using errcode = '22023';
  end if;
  delete from public.team_member_spaces
  where team_member_id = p_team_member_id and (p_space_ids is null or location_id <> all (p_space_ids));
  insert into public.team_member_spaces (team_member_id, location_id)
  select p_team_member_id, s from unnest(p_space_ids) s
  on conflict do nothing;
end;
$$;

create function private.only_letters(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(trim(regexp_replace(coalesce(p_text, ''), '[^[:alpha:] ''’-]+', ' ', 'g')), '');
$$;
revoke execute on function private.only_letters(text) from public, anon, authenticated;

create or replace function public.invite_to_team(p_email text, p_role public.team_role, p_space_ids uuid[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.profiles;
  v_email text := lower(trim(p_email));
  v_name text;
  v_team text;
  v_id uuid;
begin
  -- Locked, so two requests at once cannot both pass the limits.
  select * into v_me from public.profiles where id = auth.uid() for update;
  if not found or v_me.deleted_at is not null or v_me.role <> 'customer' then
    raise exception 'Only customers have a team' using errcode = '42501';
  end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;
  if p_role is null then
    raise exception 'Choose what they can do' using errcode = 'P0001';
  end if;
  if v_email = lower(v_me.email)
     or exists (select 1 from public.profile_emails where profile_id = v_me.id and email = v_email) then
    raise exception 'That is your own email' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.team_members where owner_id = v_me.id and email = v_email and removed_at is null) then
    raise exception 'That person is already on your team' using errcode = 'P0001';
  end if;
  if (select count(*) from public.team_members where owner_id = v_me.id and removed_at is null) >= 10 then
    raise exception 'A team can have 10 people. Remove one first.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.team_members
      where owner_id = v_me.id and invited_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many invitations for now. Try again in an hour.' using errcode = 'P0001';
  end if;

  insert into public.team_members (owner_id, email, role, everything)
  values (v_me.id, v_email, p_role, p_space_ids is null)
  returning id into v_id;
  perform private.set_team_spaces(v_id, v_me.id, p_space_ids);

  -- The name is their own words, and goes to anyone they like: letters only, so it cannot be a link.
  v_name := left(coalesce(private.only_letters(v_me.full_name), 'Someone'), 60);
  v_team := private.only_letters(v_me.team_name);
  insert into public.emails (to_email, subject, body)
  values (v_email, v_name || ' invited you to ' || coalesce(v_team || ' on STOR.IST', 'their STOR.IST team'),
    v_name || case p_role when 'manage' then ' wants you to help manage' else ' wants to show you' end
    || case when p_space_ids is null then ' the things they keep at STOR.IST.' else ' what the team keeps at STOR.IST.' end || E'\n\n'
    || 'Open the STOR.IST app and sign in with this email address. The invitation is at the top of the Stuff tab, where you can say yes or no.'
    || E'\n\n' || 'You pay nothing for it. If you do not know them, you can ignore this email.');
  perform private.call_function('send-emails');
  return v_id;
end;
$$;
