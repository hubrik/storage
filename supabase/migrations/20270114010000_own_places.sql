-- Own places: a customer's own garage, basement or closet, with their own rooms, shelves and bins.
--
-- They are rows in locations like ours, so labels, moves, maps and teams work the same way. What
-- makes one private is its owner_id, which everything inside it carries too. Nobody at STOR.IST
-- sees or changes what is in one, admins included, and nothing in one costs rent or an intake fee
-- or can be put in the shop.

-- ---------------------------------------------------------------------------
-- Who has them
-- ---------------------------------------------------------------------------
alter table public.profiles add column own_places boolean not null default false;
comment on column public.profiles.own_places is
  'May add and change places of their own. Off: what they have stays readable. Set by an admin until there is a plan to pay for.';

alter table public.settings
  add column own_places_max integer not null default 5 check (own_places_max >= 0),
  add column own_things_max integer not null default 1000 check (own_things_max >= 0);
comment on column public.settings.own_places_max is 'How many places of their own a customer can add.';
comment on column public.settings.own_things_max is 'How many things a customer can keep in places of their own.';
grant update (own_places_max, own_things_max) on public.settings to authenticated;

create function public.set_own_places(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set own_places = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_own_places(uuid, boolean) from public, anon;
grant execute on function public.set_own_places(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- What is private
-- ---------------------------------------------------------------------------
alter table public.locations
  add column owner_id uuid references public.profiles (id) on delete restrict,
  -- History is never changed, so a place that was used is hidden instead of deleted.
  add column removed_at timestamptz,
  drop constraint locations_root_is_region,
  add constraint locations_root_is_region check (
    (parent_id is null) = (kind = 'region' or (kind = 'site' and owner_id is not null))),
  add constraint locations_only_own_are_removed check (removed_at is null or owner_id is not null);
comment on column public.locations.owner_id is
  'Whose own place it is, or is in. Null for the places of STOR.IST.';
create index locations_owner on public.locations (owner_id) where owner_id is not null;
drop index public.locations_unique_name_per_parent;
create unique index locations_unique_name_per_parent on public.locations (parent_id, name)
where removed_at is null;
-- Every customer may call theirs Home.
drop index public.locations_unique_region_name;
create unique index locations_unique_region_name on public.locations (name)
where parent_id is null and owner_id is null;
create unique index locations_unique_own_site_name on public.locations (owner_id, name)
where parent_id is null and owner_id is not null and removed_at is null;

alter table public.items add column in_own_place boolean not null default false;
comment on column public.items.in_own_place is
  'In its owner''s own place, or taken out of one. Kept up to date by a trigger.';
create index items_in_own_place on public.items (id) where in_own_place;

-- What someone on our team may not touch. Our own jobs and customers pass: other checks decide.
create function private.refuse_team()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(private.user_role() <> 'customer', false) then
    raise exception 'That is in a customer''s own place' using errcode = '42501', hint = 'own_place';
  end if;
end;
$$;
revoke execute on function private.refuse_team() from public, anon, authenticated;

-- Everything inside a place has the owner of the place.
create function private.locations_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is not null then
    select owner_id into new.owner_id from public.locations where id = new.parent_id;
  end if;
  if new.owner_id is not null or (tg_op = 'UPDATE' and old.owner_id is not null) then
    perform private.refuse_team();
  end if;
  return new;
end;
$$;
revoke execute on function private.locations_own_place() from public, anon, authenticated;
create trigger a_own_place before insert or update on public.locations
  for each row execute function private.locations_own_place();

create function private.locations_new_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.locations set owner_id = new.owner_id where parent_id = new.id;
  update public.items set in_own_place = new.owner_id is not null where location_id = new.id;
  return null;
end;
$$;
revoke execute on function private.locations_new_owner() from public, anon, authenticated;
create trigger locations_new_owner after update on public.locations
  for each row when (new.owner_id is distinct from old.owner_id)
  execute function private.locations_new_owner();

create function private.items_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.location_id is not null then
    select owner_id into v_owner from public.locations where id = new.location_id;
    new.in_own_place := v_owner is not null;
  elsif tg_op = 'UPDATE' then
    new.in_own_place := old.in_own_place;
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
  return new;
end;
$$;
revoke execute on function private.items_own_place() from public, anon, authenticated;
create trigger a_own_place before insert or update on public.items
  for each row execute function private.items_own_place();

create function private.is_own_place(p_type public.label_target, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_type in ('bin', 'shelf', 'spot')
    then exists (select 1 from public.locations where id = p_target and owner_id is not null)
    else exists (select 1 from public.items where id = p_target and in_own_place)
  end;
$$;
revoke execute on function private.is_own_place(public.label_target, uuid) from public, anon, authenticated;

create function private.labels_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_own_place(old.target_type, old.target_id) or private.is_own_place(new.target_type, new.target_id) then
    perform private.refuse_team();
  end if;
  return new;
end;
$$;
revoke execute on function private.labels_own_place() from public, anon, authenticated;
create trigger a_own_place before update on public.labels
  for each row execute function private.labels_own_place();

-- Nobody pays rent at home, whichever function would ask for it.
create function private.rentals_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.locations where id = new.location_id and owner_id is not null) then
    perform private.refuse_team();
    raise exception 'Nobody rents their own place' using errcode = '22023', hint = 'own_place';
  end if;
  return new;
end;
$$;
revoke execute on function private.rentals_own_place() from public, anon, authenticated;
create trigger a_own_place before insert or update of location_id on public.rentals
  for each row execute function private.rentals_own_place();

create function private.site_members_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.locations where id = new.site_id and owner_id is not null) then
    raise exception 'Nobody on the team works in a customer''s own place' using errcode = '22023', hint = 'own_place';
  end if;
  return new;
end;
$$;
revoke execute on function private.site_members_own_place() from public, anon, authenticated;
create trigger a_own_place before insert or update on public.site_members
  for each row execute function private.site_members_own_place();

create function private.own_locations()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.locations where owner_id is not null;
$$;
create function private.own_items()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.items where in_own_place;
$$;
revoke execute on function private.own_locations(), private.own_items() from public, anon;
grant execute on function private.own_locations(), private.own_items() to authenticated;

-- On top of every other rule, also ones written later: these can only take away.
create policy "Own places are not for the team" on public.locations as restrictive for all to authenticated
  using (owner_id is null or (select private.user_role()) = 'customer')
  with check (owner_id is null or (select private.user_role()) = 'customer');
create policy "Removed places are hidden" on public.locations as restrictive for select to authenticated
  using (removed_at is null);
create policy "Own places are not for the team" on public.items as restrictive for all to authenticated
  using (not in_own_place or (select private.user_role()) = 'customer');
create policy "Own places are not for the team" on public.item_photos as restrictive for all to authenticated
  using ((select private.user_role()) = 'customer' or item_id not in (select private.own_items()));
create policy "Own places are not for the team" on public.scan_events as restrictive for all to authenticated
  using ((select private.user_role()) = 'customer' or (
    (item_id is null or item_id not in (select private.own_items()))
    and (subject_location_id is null or subject_location_id not in (select private.own_locations()))
    and (from_location_id is null or from_location_id not in (select private.own_locations()))
    and (to_location_id is null or to_location_id not in (select private.own_locations()))));
create policy "Own places are not for the team" on public.labels as restrictive for all to authenticated
  using ((select private.user_role()) = 'customer' or target_id is null or (
    target_id not in (select private.own_items()) and target_id not in (select private.own_locations())));
create policy "Own places are not for the team" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'item-photos' or (select private.user_role()) = 'customer'
    or (storage.foldername(name))[1] not in (select t::text from private.own_items() t));

-- ---------------------------------------------------------------------------
-- What the owner and their team see
-- ---------------------------------------------------------------------------
create policy "Customers read their own places" on public.locations for select to authenticated
  using (owner_id = (select auth.uid()) or owner_id in (select private.team_owners(false)));

-- Whether the caller may change this customer's own places: the customer, or someone who manages
-- everything for them.
create function private.changes_own_places(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.user_role() = 'customer'
    and (p_owner_id = auth.uid() or p_owner_id in (select private.team_owners(true)));
$$;
revoke execute on function private.changes_own_places(uuid) from public, anon, authenticated;

create function private.require_own_places_on(p_owner_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce((select own_places from public.profiles where id = p_owner_id), false) then
    raise exception 'Your own places cannot be changed now. You can still see everything in them.'
      using errcode = '42501', hint = 'own_places_off';
  end if;
end;
$$;
revoke execute on function private.require_own_places_on(uuid) from public, anon, authenticated;

-- An own place the caller may change, locked. With p_things, someone who manages only this bin or
-- shelf may put things in it too.
create function private.own_place(p_location_id uuid, p_things boolean default false)
returns public.locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
begin
  select * into v_place from public.locations where id = p_location_id and removed_at is null for update;
  if v_place.owner_id is null or not coalesce(private.changes_own_places(v_place.owner_id) or (p_things and exists (
    select 1 from private.my_teams(true) m join public.team_member_spaces s on s.team_member_id = m.id
    where m.owner_id = v_place.owner_id and s.location_id = v_place.id)), false) then
    raise exception 'That is not one of your places' using errcode = '42501';
  end if;
  perform private.require_own_places_on(v_place.owner_id);
  return v_place;
end;
$$;
revoke execute on function private.own_place(uuid, boolean) from public, anon, authenticated;

create function private.own_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if not v_item.in_own_place then
    raise exception 'We store that one, so we move it' using errcode = '22023';
  end if;
  if v_item.removed_at is not null then
    raise exception 'That thing is no longer on your list' using errcode = 'P0002';
  end if;
  perform private.require_own_places_on(v_item.owner_id);
  return v_item;
end;
$$;
revoke execute on function private.own_item(uuid) from public, anon, authenticated;

-- Every own place of one customer with all that is in it, how many things each holds and its label.
create function public.own_places(p_owner_id uuid default null)
returns table (id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.parent_id, l.kind, l.name,
    (select b.code from public.labels b where b.target_id = l.id and b.retired_at is null),
    (select count(*)::integer from public.items i where i.location_id = l.id)
  from public.locations l
  where l.owner_id = coalesce(p_owner_id, auth.uid()) and l.removed_at is null
    and (l.owner_id = auth.uid() or l.owner_id in (select private.team_owners(false))
      -- Someone with only some bins gets those.
      or l.id in (select s.location_id from private.my_teams(false) m
        join public.team_member_spaces s on s.team_member_id = m.id where m.owner_id = l.owner_id));
$$;
revoke execute on function public.own_places(uuid) from public, anon;
grant execute on function public.own_places(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Changing places
-- ---------------------------------------------------------------------------
create function private.own_place_name(p_name text, p_parent_id uuid, p_owner_id uuid, p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if v_name = '' or length(v_name) > 60 then
    raise exception 'Give it a short name' using errcode = '22023';
  end if;
  if exists (select 1 from public.locations
    where parent_id is not distinct from p_parent_id and lower(name) = lower(v_name) and id <> p_id
      and owner_id = p_owner_id and removed_at is null) then
    raise exception 'There is already a % here', v_name using errcode = '23505';
  end if;
  return v_name;
end;
$$;
revoke execute on function private.own_place_name(text, uuid, uuid, uuid) from public, anon, authenticated;

-- The phone chooses the id, so sending it twice adds one. No parent: a whole new place, a site.
create function public.add_own_place(
  p_id uuid,
  p_kind public.location_kind,
  p_name text,
  p_parent_id uuid default null,
  p_label_code text default null,
  p_owner_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
begin
  if p_kind = 'region' or (p_kind = 'site') <> (p_parent_id is null) then
    raise exception 'Say where it goes' using errcode = '22023';
  end if;
  if p_parent_id is not null then
    v_owner := (private.own_place(p_parent_id)).owner_id;
  elsif not coalesce(private.changes_own_places(v_owner), false) then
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
  if p_kind = 'site' and (select count(*) from public.locations
    where owner_id = v_owner and kind = 'site' and removed_at is null)
    >= (select own_places_max from public.settings) then
    raise exception 'You can have % places. Remove one first.', (select own_places_max from public.settings)
      using errcode = 'P0001';
  end if;
  if (select count(*) from public.locations where owner_id = v_owner and removed_at is null) >= 2000 then
    raise exception 'That is a lot of bins and shelves. Remove some first.' using errcode = 'P0001';
  end if;
  insert into public.locations (id, parent_id, kind, name, owner_id)
  values (p_id, p_parent_id, p_kind, private.own_place_name(p_name, p_parent_id, v_owner, p_id), v_owner);
  if p_label_code is not null then
    perform private.bind_label_internal(p_label_code, p_kind::text::public.label_target, p_id);
  end if;
end;
$$;

create function public.rename_own_place(p_id uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
begin
  update public.locations set name = private.own_place_name(p_name, v_place.parent_id, v_place.owner_id, v_place.id)
  where id = v_place.id;
end;
$$;

-- With everything in it. The history of each thing in a bin shows the move, as when staff move one.
create function public.move_own_place(p_id uuid, p_to_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
  v_to public.locations := private.own_place(p_to_id);
  v_label uuid;
begin
  if v_place.kind = 'site' or v_to.owner_id <> v_place.owner_id then
    raise exception 'It cannot go there' using errcode = '22023';
  end if;
  if v_place.parent_id = v_to.id then
    return;
  end if;
  perform private.own_place_name(v_place.name, v_to.id, v_place.owner_id, v_place.id);
  update public.locations set parent_id = v_to.id where id = v_place.id;
  if v_place.kind <> 'bin' then
    return;
  end if;
  select id into v_label from public.labels where target_id = v_place.id and retired_at is null;
  insert into public.scan_events (label_id, subject_location_id, actor_id, action, from_location_id, to_location_id)
  values (v_label, v_place.id, auth.uid(), 'bin_moved', v_place.parent_id, v_to.id);
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  select i.id, coalesce(i.label_id, v_label), v_place.id, auth.uid(), 'moved_with_bin',
    i.status, i.status, v_place.parent_id, v_to.id
  from public.items i where i.location_id = v_place.id;
end;
$$;

-- With the empty shelves and bins in it.
create function public.remove_own_place(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
  v_ids uuid[];
begin
  with recursive down as (
    select v_place.id as id
    union all
    select l.id from down join public.locations l on l.parent_id = down.id and l.removed_at is null
  )
  select array_agg(id) into v_ids from down;
  -- Locked, so that nothing is put in one of them meanwhile.
  perform 1 from public.locations where id = any (v_ids) for update;
  if exists (select 1 from public.items where location_id = any (v_ids)) then
    raise exception 'There are still things in %. Move or remove them first.', v_place.name using errcode = '22023';
  end if;
  update public.labels set retired_at = now() where target_id = any (v_ids) and retired_at is null;
  delete from public.team_member_spaces where location_id = any (v_ids);
  update public.locations set removed_at = now(), bin_level = null, bin_slot = null where id = any (v_ids);
end;
$$;

-- ---------------------------------------------------------------------------
-- Things and labels
-- ---------------------------------------------------------------------------
-- Where things go: a bin or spot has to have its label, because what is in it shares that label.
create function private.own_place_for_things(p_location_id uuid)
returns public.locations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_location_id, true);
begin
  if v_place.kind in ('bin', 'spot')
     and not exists (select 1 from public.labels where target_id = v_place.id and retired_at is null) then
    raise exception 'Put a label on % first', v_place.name using errcode = 'P0001', hint = 'needs_label';
  end if;
  return v_place;
end;
$$;
revoke execute on function private.own_place_for_things(uuid) from public, anon, authenticated;

-- p_things: [{id, title, size, brand, model, estimate}]. Sending it twice adds each once.
create function public.add_own_things(p_location_id uuid, p_things jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place_for_things(p_location_id);
  v_max integer;
  v_entry record;
begin
  if jsonb_typeof(p_things) is distinct from 'array' or jsonb_array_length(p_things) not between 1 and 100 then
    raise exception 'Add between 1 and 100 things at a time' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = v_place.owner_id for update;
  select own_things_max into v_max from public.settings;
  for v_entry in
    select * from jsonb_to_recordset(p_things)
      as t (id uuid, title text, size public.size_category, brand text, model text, estimate integer)
  loop
    if v_entry.id is null or length(trim(v_entry.title)) > 120 then
      raise exception 'Give each thing a short name' using errcode = '22023';
    end if;
    if exists (select 1 from public.items where id = v_entry.id) then
      if (select owner_id from public.items where id = v_entry.id) <> v_place.owner_id then
        raise exception 'That id is taken' using errcode = '23505';
      end if;
      continue;
    end if;
    if v_max <= (select count(*) from public.items
                 where owner_id = v_place.owner_id and in_own_place and removed_at is null) then
      raise exception 'You can keep % things in your own places', v_max using errcode = 'P0001';
    end if;
    perform private.create_item(v_place.owner_id, 'stored', v_place.id, v_entry.size,
      nullif(trim(v_entry.title), ''), v_entry.id);
    perform private.set_make(v_entry.id, v_entry.brand, v_entry.model);
    perform private.set_estimate(v_entry.id, v_entry.estimate);
  end loop;
end;
$$;

create function public.move_own_thing(p_item_id uuid, p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.own_item(p_item_id);
  v_place public.locations := private.own_place_for_things(p_location_id);
begin
  if v_item.location_id = v_place.id then
    return;
  end if;
  if v_place.kind = 'bin' and v_item.size_category = 'oversized' then
    raise exception 'It is marked as too big for a bin. Change its size first.' using errcode = '22023';
  end if;
  perform private.set_item_custody(v_item.id, v_place.id, v_item.label_id);
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  values (v_item.id, v_item.label_id, v_place.id, auth.uid(), 'item_moved',
    v_item.status, v_item.status, v_item.location_id, v_place.id);
end;
$$;

-- Off the list for good: given away, thrown out, or listed by mistake.
create function public.remove_own_thing(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  if exists (select 1 from public.items where id = p_item_id and in_own_place and removed_at is not null
             and owner_id = auth.uid()) then
    return; -- sent twice
  end if;
  v_item := private.own_item(p_item_id);
  perform private.transition_item(v_item.id, 'returned');
  perform private.set_item_custody(v_item.id, null, null);
  update public.items set removed_at = now() where id = v_item.id;
  update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, note)
  values (v_item.id, v_item.label_id, v_item.location_id, auth.uid(), 'status_changed',
    v_item.status, 'returned', v_item.location_id, 'Taken off the list by its owner');
end;
$$;

-- Put a blank label on a bin, shelf or spot, or on a thing. An old one on it stops working.
create function public.label_own(p_code text, p_target_type public.label_target, p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_target_type = 'item' then
    perform private.own_item(p_target_id);
  else
    perform private.own_place(p_target_id);
  end if;
  perform private.bind_label_internal(p_code, p_target_type, p_target_id);
end;
$$;

-- Blank labels to print at home.
create function public.make_own_labels(p_count integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch uuid;
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers make labels here' using errcode = '42501';
  end if;
  perform private.require_own_places_on(auth.uid());
  if p_count is null or p_count not between 1 and 100 then
    raise exception 'Print between 1 and 100 labels at a time' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  if p_count + (select coalesce(sum(label_count), 0) from public.label_batches
    where created_by = auth.uid() and created_at > now() - interval '30 days') > 500 then
    raise exception 'That is all the labels for this month' using errcode = 'P0001';
  end if;
  v_batch := private.new_labels(p_count);
  return v_batch;
end;
$$;

revoke execute on function
  public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid), public.rename_own_place(uuid, text),
  public.move_own_place(uuid, uuid), public.remove_own_place(uuid), public.add_own_things(uuid, jsonb),
  public.move_own_thing(uuid, uuid), public.remove_own_thing(uuid),
  public.label_own(text, public.label_target, uuid), public.make_own_labels(integer)
  from public, anon;
grant execute on function
  public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid), public.rename_own_place(uuid, text),
  public.move_own_place(uuid, uuid), public.remove_own_place(uuid), public.add_own_things(uuid, jsonb),
  public.move_own_thing(uuid, uuid), public.remove_own_thing(uuid),
  public.label_own(text, public.label_target, uuid), public.make_own_labels(integer)
  to authenticated;

create function private.new_labels(p_count integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch uuid;
  v_made integer := 0;
begin
  insert into public.label_batches (label_count, created_by) values (p_count, auth.uid()) returning id into v_batch;
  while v_made < p_count loop
    insert into public.labels (code, batch_id) values (private.random_label_code(), v_batch)
    on conflict (code) do nothing;
    if found then
      v_made := v_made + 1;
    end if;
  end loop;
  return v_batch;
end;
$$;
revoke execute on function private.new_labels(integer) from public, anon, authenticated;

-- For the server: whether to read photos for them. On for the customer, or for someone they manage for.
create function public.has_own_places(p_person_id uuid)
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
    select 1 from public.profiles p where p.own_places and p.deleted_at is null and (p.id = p_person_id
      or exists (select 1 from public.team_members m
        where m.owner_id = p.id and m.member_id = p_person_id and m.removed_at is null and m.role = 'manage')));
end;
$$;
revoke execute on function public.has_own_places(uuid) from public, anon, authenticated;
grant execute on function public.has_own_places(uuid) to service_role;

create policy "Customers read their own label batches" on public.label_batches for select to authenticated
  using (created_by = (select auth.uid()));
create policy "Customers read labels they made" on public.labels for select to authenticated
  using ((select private.user_role()) = 'customer'
    and batch_id in (select b.id from public.label_batches b where b.created_by = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- What was there already
-- ---------------------------------------------------------------------------
-- An admin works at every site of ours, and nobody can be given someone's own place.
create or replace function private.my_sites()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.locations l where l.kind = 'site' and l.owner_id is null and private.is_admin()
  union
  select m.site_id from public.site_members m join public.locations l on l.id = m.site_id
  where m.profile_id = auth.uid() and l.owner_id is null and (private.is_staff() or private.is_driver());
$$;

-- As before, and for a label in someone's own place: what is there for them and their team, and
-- for anyone else only that it is a label in use.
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

-- Maps and shelf levels: staff draw ours, customers draw their own.
create function private.require_plan_editor(p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.locations where id = p_location_id and owner_id is not null) then
    perform private.own_place(p_location_id);
  else
    perform private.require_staff();
  end if;
end;
$$;
revoke execute on function private.require_plan_editor(uuid) from public, anon, authenticated;

-- Each of these long functions changes in one line and is otherwise as it was.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.save_map(uuid, integer, integer, text, jsonb, jsonb)',
        'perform private.require_staff();', 'perform private.require_plan_editor(p_room_id);'),
      ('public.save_shelf(uuid, integer, integer, jsonb)',
        'perform private.require_staff();', 'perform private.require_plan_editor(p_shelf_id);'),
      -- No fee and no "it is stored" message for a thing at home.
      ('private.post_intake_fee()', 'if new.status <> ''stored'' then', 'if new.status <> ''stored'' or new.in_own_place then'),
      ('private.notify_item_status()', E'begin\n  if tg_op',
        E'begin\n  if new.in_own_place then\n    return new;\n  end if;\n  if tg_op'),
      -- A customer's bin called B-900 does not change how ours are numbered.
      ('public.load_bin(uuid, uuid, text, jsonb)', 'from public.locations where kind = ''bin''',
        'from public.locations where kind = ''bin'' and owner_id is null'),
      ('public.caller_access(uuid, text)', 'where l.kind = ''site'' and (', 'where l.kind = ''site'' and l.owner_id is null and ('),
      -- What is at home does not keep an account open.
      ('private.deletion_blockers(uuid)', 'where owner_id = p_customer_id and status in (''in_transit''',
        'where owner_id = p_customer_id and not in_own_place and status in (''in_transit'''),
      ('public.erase_account(uuid)', 'update public.items set description = null where owner_id = p_customer_id;',
        E'update public.items set description = null where owner_id = p_customer_id;\n'
        || E'  update public.labels set retired_at = now() where retired_at is null and (\n'
        || E'    target_id in (select id from public.items where owner_id = p_customer_id and in_own_place)\n'
        || E'    or target_id in (select id from public.locations where owner_id = p_customer_id));\n'
        || E'  update public.items set title = null, brand = null, model = null, condition_note = null,\n'
        || E'    removed_at = coalesce(removed_at, now())\n'
        || E'  where owner_id = p_customer_id and in_own_place;\n'
        || E'  update public.locations set name = ''Removed'', removed_at = coalesce(removed_at, now())\n'
        || E'  where owner_id = p_customer_id;'),
      ('public.customer_team(uuid)', 'array(select l.name from', 'array(select distinct case when l.owner_id is null then l.name else ''Their own place'' end from'),
      ('public.customer_team(uuid)', 'where s.team_member_id = m.id order by l.name)', 'where s.team_member_id = m.id order by 1)')
    ) as t (fn, was, becomes)
  loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.was in v_def) = 0 then
      raise exception '% is not as expected', v.fn;
    end if;
    execute replace(v_def, v.was, v.becomes);
  end loop;
end;
$do$;

-- ---------------------------------------------------------------------------
-- A locker of ours that becomes a customer's own place
-- ---------------------------------------------------------------------------
-- For whoever kept their things with us while it was really their own basement. Run by hand, with
-- their agreement: afterwards nobody at STOR.IST can see it, and it cannot be undone from the back office.
create function private.give_locker(p_locker_id uuid, p_owner_id uuid, p_place_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_site uuid;
begin
  perform 1 from public.locations where id = p_locker_id and kind = 'locker' and owner_id is null for update;
  if not found then
    raise exception 'No such locker' using errcode = 'P0002';
  end if;
  with recursive down as (
    select p_locker_id as id
    union all
    select l.id from down join public.locations l on l.parent_id = down.id
  )
  select array_agg(id) into v_ids from down;
  if exists (select 1 from public.items where location_id = any (v_ids)
             and (owner_id <> p_owner_id or status <> 'stored')) then
    raise exception 'Something in it is someone else''s, for sale or on its way home' using errcode = '22023';
  end if;
  if exists (select 1 from public.pickup_loads d join public.pickup_items pi on pi.load_id = d.id
             join public.items i on i.id = pi.item_id where d.bin_id = any (v_ids) and i.status = 'in_transit') then
    raise exception 'A bin for it is still on its way' using errcode = '22023';
  end if;
  update public.rentals set ended_at = greatest(now(), started_at)
  where location_id = any (v_ids) and ended_at is null;
  update public.profiles set own_places = true where id = p_owner_id;
  insert into public.locations (kind, name, owner_id) values ('site', p_place_name, p_owner_id) returning id into v_site;
  update public.locations set parent_id = v_site where id = p_locker_id;
  return v_site;
end;
$$;
revoke execute on function private.give_locker(uuid, uuid, text) from public, anon, authenticated;
