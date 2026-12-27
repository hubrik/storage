-- Each thing has its own owner, apart from the place it is in.
--
-- owner_id with `shared` off: that person's own. With `shared` on: the team's, held by owner_id's
-- account. A person's own thing can be in a shared space, and a team's thing in the place of someone
-- on the team. A move never changes whose a thing is. What is new belongs to whoever the place does.
--
-- Everyone who sees a place sees what is in it. Only a thing's owner, or those who manage it for the
-- team, can change, sell or remove it. Those who manage the place can move it around in there.

comment on column public.items.shared is
  'Belongs to the team of its owner. What is new in a place at home takes after the place. After that only its owner changes it.';

create function private.on_team(p_person_id uuid, p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.team_members
    where owner_id = p_owner_id and member_id = p_person_id and removed_at is null);
$$;

-- Whether a thing of this owner may be in a place of this holder: both have to be able to get to it.
create function private.fits_place(p_owner_id uuid, p_shared boolean, p_holder_id uuid, p_place_shared boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner_id = p_holder_id
    or (p_place_shared and private.on_team(p_owner_id, p_holder_id))
    or (p_shared and private.on_team(p_holder_id, p_owner_id));
$$;
revoke execute on function private.on_team(uuid, uuid), private.fits_place(uuid, boolean, uuid, boolean)
  from public, anon, authenticated;

create or replace function private.items_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder uuid;
  v_shared boolean;
begin
  if new.location_id is not null then
    select owner_id, shared into v_holder, v_shared from public.locations where id = new.location_id;
    new.in_own_place := v_holder is not null;
    if tg_op = 'INSERT' and new.in_own_place then
      new.shared := v_shared and v_holder = new.owner_id;
    end if;
  elsif tg_op = 'UPDATE' then
    -- Booked for a pickup: it is ours to collect now. Not picked up, and its place is gone: at home still.
    new.in_own_place := (old.in_own_place and new.status <> 'expected')
      or (old.status = 'expected' and new.status = 'stored'
        and coalesce(current_setting('storage.going_home', true), '') = 'on');
  end if;
  if new.in_own_place or (tg_op = 'UPDATE' and old.in_own_place) then
    perform private.refuse_team();
  end if;
  if new.in_own_place then
    if v_holder is not null
       and (tg_op = 'INSERT' or (new.location_id, new.owner_id, new.shared)
         is distinct from (old.location_id, old.owner_id, old.shared))
       and not private.fits_place(new.owner_id, new.shared, v_holder, v_shared) then
      raise exception 'It cannot go there, because its owner could not get to it' using errcode = '42501';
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

-- What is in a place keeps its owner when the place changes hands by moving.
create or replace function private.locations_new_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.locations set shared = new.shared where parent_id = new.id and shared <> new.shared;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who sees and changes what
-- ---------------------------------------------------------------------------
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
    select 1 from public.team_member_spaces s where s.team_member_id = m.id and s.location_id = i.location_id)
  union
  -- To look at: what is in a place they see, whoever it belongs to.
  select i.id from public.locations l
  join public.items i on i.location_id = l.id and i.removed_at is null
  where not p_manage and private.user_role() = 'customer' and (
    l.owner_id = auth.uid()
    or exists (select 1 from private.my_teams(false) m where m.owner_id = l.owner_id and (m.everything or l.shared
      or exists (select 1 from public.team_member_spaces s where s.team_member_id = m.id and s.location_id = l.id))));
$$;

-- The caller may put things in this place, and move around what is in it.
create function private.manages_place(p_place public.locations)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.changes_own_places(p_place.owner_id)
    or (p_place.shared and private.on_team_of(p_place.owner_id, true))
    or exists (select 1 from private.my_teams(true) m join public.team_member_spaces s on s.team_member_id = m.id
      where m.owner_id = p_place.owner_id and s.location_id = p_place.id), false);
$$;

create function private.manages_thing(p_item public.items)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_item.owner_id = auth.uid() or p_item.id in (select private.team_items(true)), false);
$$;
revoke execute on function private.manages_place(public.locations), private.manages_thing(public.items)
  from public, anon, authenticated;

-- Whose the plan is that pays for listing it: of the one who has the place.
create or replace function private.things_at_home_of(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select ((select count(*) from public.locations l join public.items i on i.location_id = l.id
      where l.owner_id = p_owner_id and i.in_own_place and i.removed_at is null)
    + (select count(*) from public.items
      where owner_id = p_owner_id and location_id is null and in_own_place and removed_at is null))::integer;
$$;

-- ---------------------------------------------------------------------------
-- Adding and moving
-- ---------------------------------------------------------------------------
-- As it was, and an entry with "own" belongs to the one who adds it.
create or replace function public.add_own_things(p_location_id uuid, p_things jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place_for_things(p_location_id);
  v_entry record;
  v_owner uuid;
  v_free integer;
  v_had integer;
  v_added integer := 0;
begin
  if jsonb_typeof(p_things) is distinct from 'array' or jsonb_array_length(p_things) not between 1 and 100 then
    raise exception 'Add between 1 and 100 things at a time' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = v_place.owner_id for update;
  v_had := private.things_at_home_of(v_place.owner_id);
  for v_entry in
    select * from jsonb_to_recordset(p_things)
      as t (id uuid, title text, size public.size_category, brand text, model text, estimate integer,
        category text, kind text, own boolean)
  loop
    if v_entry.id is null or length(trim(v_entry.title)) > 120 then
      raise exception 'Give each thing a short name' using errcode = '22023';
    end if;
    v_owner := case when v_entry.own then auth.uid() else v_place.owner_id end;
    if exists (select 1 from public.items where id = v_entry.id) then
      if (select owner_id from public.items where id = v_entry.id) <> v_owner then
        raise exception 'That id is taken' using errcode = '23505';
      end if;
      continue;
    end if;
    perform private.create_item(v_owner, 'stored', v_place.id, v_entry.size,
      nullif(trim(v_entry.title), ''), v_entry.id);
    if v_entry.own then
      update public.items set shared = false where id = v_entry.id and shared;
    end if;
    perform private.set_make(v_entry.id, v_entry.brand, v_entry.model);
    perform private.set_estimate(v_entry.id, v_entry.estimate);
    perform private.set_sorted(v_entry.id, v_entry.category, v_entry.kind);
    v_added := v_added + 1;
  end loop;
  select free_things into v_free from public.settings;
  if v_added > 0 and v_had + v_added > v_free and not private.has_unlimited_home(v_place.owner_id) then
    raise exception 'The free plan has %. The list has % already.', private.count_of(v_free, 'thing'), v_had
      using errcode = 'P0001', hint = 'free_limit';
  end if;
end;
$$;

create or replace function public.move_own_thing(p_item_id uuid, p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_from public.locations;
  v_place public.locations;
  v_free integer;
begin
  select * into v_item from public.items where id = p_item_id for update;
  select * into v_from from public.locations where id = v_item.location_id;
  if not private.manages_thing(v_item) and v_item.in_own_place and private.manages_place(v_from) then
    -- Someone else's, in a place they manage: within that home.
    v_place := private.own_place_for_things(p_location_id);
    if v_place.owner_id <> v_from.owner_id then
      raise exception 'That is not one of your things' using errcode = '42501';
    end if;
  else
    v_item := private.own_item(p_item_id);
    v_place := private.own_place_for_things(p_location_id);
  end if;
  if v_item.location_id = v_place.id then
    return;
  end if;
  if v_place.kind = 'bin' and v_item.size_category = 'oversized' then
    raise exception 'It is marked as too big for a bin. Change its size first.' using errcode = '22023';
  end if;
  if v_place.owner_id is distinct from v_from.owner_id then
    perform 1 from public.profiles where id = v_place.owner_id for update;
    select free_things into v_free from public.settings;
    if private.things_at_home_of(v_place.owner_id) >= v_free
       and not (v_from.id is null and v_item.owner_id = v_place.owner_id)
       and not private.has_unlimited_home(v_place.owner_id) then
      raise exception 'The free plan has %, and they are all used.', private.count_of(v_free, 'thing')
        using errcode = 'P0001', hint = 'free_limit';
    end if;
  end if;
  perform private.set_item_custody(v_item.id, v_place.id, v_item.label_id);
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  values (v_item.id, v_item.label_id, v_place.id, auth.uid(), 'item_moved',
    v_item.status, v_item.status, v_item.location_id, v_place.id);
end;
$$;

-- Only what goes to our storage on the account that has the place, and that the caller may change.
create or replace function public.pickup_own_place(p_id uuid, p_on boolean)
returns integer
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
  select array_agg(i.id) into v_ids from public.items i join down on down.id = i.location_id
  where i.owner_id = v_place.owner_id
    and (i.owner_id = auth.uid() or i.id in (select private.team_items(true)));
  if v_ids is null then
    raise exception 'There is nothing in %', v_place.name using errcode = '22023';
  end if;
  update public.items set to_storage_at = case when p_on then now() end
  where id = any (v_ids) and (to_storage_at is null) = p_on;
  return cardinality(v_ids);
end;
$$;

-- ---------------------------------------------------------------------------
-- When someone can no longer get to where their thing is, it stays on their list, without a place
-- ---------------------------------------------------------------------------
create function private.take_out_of_place(p_item_ids uuid[], p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  for v_item in
    select i.* from public.items i join public.locations l on l.id = i.location_id
    where i.id = any (p_item_ids) and i.in_own_place
      and not private.fits_place(i.owner_id, i.shared, l.owner_id, l.shared)
    order by i.id for update of i
  loop
    perform private.set_item_custody(v_item.id, null, v_item.label_id);
    insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
    values (v_item.id, v_item.label_id, auth.uid(), 'item_moved', v_item.status, v_item.status, v_item.location_id, p_note);
  end loop;
end;
$$;
revoke execute on function private.take_out_of_place(uuid[], text) from public, anon, authenticated;

create function private.left_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.take_out_of_place(array(
    select i.id from public.items i join public.locations l on l.id = i.location_id
    where (i.owner_id = old.member_id and l.owner_id = old.owner_id)
       or (i.owner_id = old.owner_id and l.owner_id = old.member_id)), 'No longer on the same team');
  return null;
end;
$$;
revoke execute on function private.left_team() from public, anon, authenticated;
create trigger team_members_left after update of removed_at on public.team_members
  for each row when (old.removed_at is null and new.removed_at is not null and old.member_id is not null)
  execute function private.left_team();
create trigger team_members_deleted after delete on public.team_members
  for each row when (old.removed_at is null and old.member_id is not null)
  execute function private.left_team();

-- Giving a place to the team gives the holder's things in it too, and taking it back takes them back.
-- What belongs to someone else stays theirs.
create or replace function public.share_own_place(p_id uuid, p_shared boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place(p_id);
  v_shared boolean := coalesce(p_shared, false);
  v_ids uuid[];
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
  select array_agg(l.id) into v_ids
  from down join public.locations l on l.id = down.id where l.shared <> v_shared;
  update public.locations set shared = v_shared where id = any (v_ids) and shared <> v_shared;
  update public.items set shared = v_shared
  where location_id = any (v_ids) and owner_id = v_place.owner_id and shared <> v_shared;
  perform private.take_out_of_place(array(select id from public.items where location_id = any (v_ids)),
    'The place is no longer shared');
end;
$$;

-- Each of these changes in one place and is otherwise as it was.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      -- One line in the way: only a deliberate handing over changes the owner.
      ('private.guard_item_changes()', 'if new.owner_id is distinct from old.owner_id then',
        E'if new.owner_id is distinct from old.owner_id\n'
        || E'     and coalesce(current_setting(''storage.new_owner'', true), '''') <> ''on'' then'),
      ('public.move_own_place(uuid, uuid)', E'  update public.locations set parent_id = v_to.id where id = v_place.id;',
        E'  if v_place.shared and not v_to.shared and exists (\n'
        || E'    with recursive down as (\n'
        || E'      select v_place.id as id\n'
        || E'      union all\n'
        || E'      select l.id from down join public.locations l on l.parent_id = down.id and l.removed_at is null\n'
        || E'    )\n'
        || E'    select 1 from public.items i join down on down.id = i.location_id\n'
        || E'    where not private.fits_place(i.owner_id, i.shared, v_place.owner_id, false)\n'
        || E'  ) and v_place.kind in (''shelf'', ''bin'', ''spot'') then\n'
        || E'    raise exception ''Something in % belongs to someone else, who could not get to it there. Move that first.'', v_place.name\n'
        || E'      using errcode = ''22023'';\n'
        || E'  end if;\n'
        || E'  update public.locations set parent_id = v_to.id where id = v_place.id;'),
      ('private.back_home(uuid, uuid, boolean)', E'  delete from public.pickup_items',
        E'  -- They left the team, or it is not shared any more: on the list, without a place.\n'
        || E'  if v_home.removed_at is not null\n'
        || E'     or not private.fits_place(v_item.owner_id, v_item.shared, v_home.owner_id, v_home.shared) then\n'
        || E'    v_home := null;\n'
        || E'  end if;\n'
        || E'  delete from public.pickup_items')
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

-- Only places that are the owner's own: what is shared the team sees already.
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
    and (l.owner_id is null or (l.owner_id = auth.uid() and not l.shared))
  group by l.id, l.kind, l.name
  order by l.kind, l.name;
$$;

-- ---------------------------------------------------------------------------
-- Whose a thing is, and giving it to someone else
-- ---------------------------------------------------------------------------
-- "The Millers", "Rik's team", "Rik Miller". Null: the caller's own.
create function private.whose(p_owner_id uuid, p_shared boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_shared then coalesce(p.team_name, case when p.id = auth.uid() then 'My team'
      else coalesce(split_part(nullif(trim(p.full_name), ''), ' ', 1), 'Someone') || '’s team' end)
    when p.id = auth.uid() then null
    else coalesce(nullif(trim(p.full_name), ''), 'Someone') end
  from public.profiles p where p.id = p_owner_id;
$$;

-- Who the caller could give it to. `blocked` says what is in the way: 'stored', another account would
-- pay for it with us; 'place', the new owner could not get to where it is.
create function private.thing_goes_to(p_item public.items)
returns table (owner_id uuid, shared boolean, whose text, blocked text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.owner_id, t.shared, private.whose(t.owner_id, t.shared), case
    when t.owner_id = p_item.owner_id and not p_item.in_own_place then null
    when not p_item.in_own_place then 'stored'
    when l.id is not null and not private.fits_place(t.owner_id, t.shared, l.owner_id, l.shared) then 'place' end
  from (
    -- Their own thing, to a team: their own team if there is one, or one they are on.
    select auth.uid() as owner_id, true as shared
    where not p_item.shared and (exists (select 1 from public.profiles p where p.id = auth.uid() and p.team_name is not null)
      or exists (select 1 from public.team_members m where m.owner_id = auth.uid() and m.removed_at is null)
      or exists (select 1 from public.locations s where s.owner_id = auth.uid() and s.shared and s.removed_at is null))
    union
    select m.owner_id, true from private.my_teams(false) m where not p_item.shared
    union
    -- A thing of the team they hold, to themselves or to someone on it.
    select auth.uid(), false where p_item.shared
    union
    select m.member_id, false from public.team_members m
    where p_item.shared and m.owner_id = auth.uid() and m.member_id is not null and m.removed_at is null
  ) t
  left join public.locations l on l.id = p_item.location_id
  where p_item.owner_id = auth.uid() and private.user_role() = 'customer' and p_item.removed_at is null
    and p_item.status not in ('sold', 'handed_over', 'returned');
$$;
revoke execute on function private.whose(uuid, boolean), private.thing_goes_to(public.items) from public, anon, authenticated;

-- For someone who sees the thing. The caller's own comes first in goes_to.
create function public.whose_thing(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'whose', private.whose(i.owner_id, i.shared),
    'can_change', private.manages_thing(i),
    'can_move', i.in_own_place and (private.manages_thing(i) or coalesce((
      select private.manages_place(l) from public.locations l where l.id = i.location_id), false)),
    'goes_to', (select coalesce(jsonb_agg(jsonb_build_object('owner_id', g.owner_id, 'shared', g.shared,
      'whose', g.whose, 'blocked', g.blocked) order by g.whose nulls first), '[]') from private.thing_goes_to(i) g))
  from public.items i
  where i.id = p_item_id and i.removed_at is null
    and (i.owner_id = auth.uid() or i.id in (select private.team_items(false)));
$$;

-- For a list: whose each thing is, and what the caller can do with it. `as_place`: it takes after the
-- place it is in, so there is nothing to say about it.
create function public.whose_things(p_item_ids uuid[])
returns table (item_id uuid, whose text, as_place boolean, can_change boolean, can_move boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with changes as materialized (select private.team_items(true) as id),
  sees as materialized (select private.team_items(false) as id),
  things as (
    select i as item, i.owner_id = auth.uid() or i.id in (select id from changes) as can_change
    from public.items i
    where i.id = any (p_item_ids) and i.removed_at is null
      and (i.owner_id = auth.uid() or i.id in (select id from sees))
  )
  select (t.item).id, private.whose((t.item).owner_id, (t.item).shared),
    coalesce(((t.item).owner_id, (t.item).shared) = (l.owner_id, l.shared), false), t.can_change,
    (t.item).in_own_place and (t.can_change or (l.id is not null and private.manages_place(l)))
  from things t left join public.locations l on l.id = (t.item).location_id;
$$;

create function public.give_thing(p_item_id uuid, p_owner_id uuid, p_shared boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_to record;
begin
  select * into v_item from public.items where id = p_item_id and removed_at is null for update;
  if not found or not (v_item.owner_id = auth.uid() or v_item.id in (select private.team_items(false))) then
    raise exception 'That is not one of your things' using errcode = '42501';
  end if;
  if v_item.owner_id = p_owner_id and v_item.shared = p_shared then
    return; -- sent twice
  end if;
  if v_item.owner_id is distinct from auth.uid() then
    raise exception '%', case when v_item.shared
      then 'Only the person whose account holds the team can give this to someone'
      else 'Only its owner can give it to someone' end using errcode = '42501';
  end if;
  select * into v_to from private.thing_goes_to(v_item) g where g.owner_id = p_owner_id and g.shared = p_shared;
  if not found then
    raise exception 'It cannot go to them' using errcode = '42501';
  end if;
  if v_to.blocked = 'stored' then
    raise exception 'We store it on your account. Bring it home first.' using errcode = '22023';
  elsif v_to.blocked = 'place' then
    raise exception 'It is in a private place. Move it to a shared space first.' using errcode = '22023';
  end if;
  perform set_config('storage.new_owner', 'on', true);
  update public.items set owner_id = p_owner_id, shared = p_shared,
    -- That list is for a pickup on the account it was in.
    to_storage_at = case when owner_id = p_owner_id then to_storage_at end
  where id = v_item.id;
  perform set_config('storage.new_owner', '', true);
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status,
    from_location_id, to_location_id, note)
  values (v_item.id, v_item.label_id, auth.uid(), 'item_moved', v_item.status, v_item.status,
    v_item.location_id, v_item.location_id, case when p_shared then 'Given to the team' else 'Given to one person' end);
end;
$$;

-- Where a thing at home can go: every place the caller may put things in, that its owner can get to.
create function public.places_for_thing(p_item_id uuid)
returns table (
  id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer,
  width integer, depth integer, height integer, photo_path text,
  floor smallint, levels smallint, slots smallint, level smallint, slot smallint, shared boolean,
  owner_id uuid, whose text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.*, h.id, private.whose(h.id, o.shared)
  from public.items i
  left join public.locations at on at.id = i.location_id
  cross join lateral (
    select auth.uid() as id union select i.owner_id union select at.owner_id where at.owner_id is not null
    union select m.owner_id from private.my_teams(true) m
  ) h
  cross join lateral public.own_places(h.id) o
  join public.locations l on l.id = o.id
  where i.id = p_item_id and i.in_own_place and i.removed_at is null
    and (private.manages_thing(i) or (private.manages_place(at) and h.id = at.owner_id))
    and private.manages_place(l) and private.fits_place(i.owner_id, i.shared, l.owner_id, l.shared);
$$;
revoke execute on function public.whose_thing(uuid), public.whose_things(uuid[]), public.give_thing(uuid, uuid, boolean),
  public.places_for_thing(uuid) from public, anon;
grant execute on function public.whose_thing(uuid), public.whose_things(uuid[]), public.give_thing(uuid, uuid, boolean),
  public.places_for_thing(uuid) to authenticated;
