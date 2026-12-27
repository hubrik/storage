-- From a customer's own place to our storage. They put things on a list, and book a pickup for what
-- is on it. The things stay private until then: only a booked pickup shows them to the team.
-- No foreign key for home_location_id: a second one to locations would make every
-- "location:locations(...)" the phones in use ask for ambiguous. Own places are never deleted, only
-- hidden, and remove_own_place refuses while something still has to go back.
alter table public.items
  add column to_storage_at timestamptz,
  add column home_location_id uuid;
comment on column public.items.to_storage_at is
  'In its owner''s own place, and on their list for the next pickup since then.';
comment on column public.items.home_location_id is
  'On its way from its owner''s own place to us: where it goes back to if we do not take it.';
create index items_home_location_idx on public.items (home_location_id) where home_location_id is not null;

-- ---------------------------------------------------------------------------
-- The list
-- ---------------------------------------------------------------------------
-- Everything in a place, at any depth, on the list or off it. The place itself stays. Returns how
-- many things that are.
create function public.pickup_own_place(p_id uuid, p_on boolean)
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
  select array_agg(i.id) into v_ids from public.items i join down on down.id = i.location_id;
  if v_ids is null then
    raise exception 'There is nothing in %', v_place.name using errcode = '22023';
  end if;
  update public.items set to_storage_at = case when p_on then now() end
  where id = any (v_ids) and (to_storage_at is null) = p_on;
  return cardinality(v_ids);
end;
$$;

create function public.pickup_own_thing(p_item_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.own_item(p_item_id);
begin
  update public.items set to_storage_at = case when p_on then now() end
  where id = v_item.id and (to_storage_at is null) = p_on;
end;
$$;
revoke execute on function public.pickup_own_place(uuid, boolean), public.pickup_own_thing(uuid, boolean)
  from public, anon;
grant execute on function public.pickup_own_place(uuid, boolean), public.pickup_own_thing(uuid, boolean)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Out of their place when the pickup is booked, and back if we do not take it
-- ---------------------------------------------------------------------------
create or replace function private.items_own_place()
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

-- These two are the only ways between "stored" at home and "expected". They are not in
-- private.item_transitions, because for what we store ourselves they are never allowed.
create function private.leave_home(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was public.items;
  v_item public.items;
begin
  select * into v_was from public.items where id = p_item_id for update;
  perform set_config('storage.transition', 'on', true);
  perform set_config('storage.custody', 'on', true);
  update public.items set status = 'expected', location_id = null, home_location_id = v_was.location_id
  where id = v_was.id returning * into v_item;
  perform set_config('storage.transition', '', true);
  perform set_config('storage.custody', '', true);
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
  values (v_item.id, v_item.label_id, auth.uid(), 'status_changed', 'stored', 'expected', v_was.location_id,
    'Booked for a pickup');
  return v_item;
end;
$$;

-- Off the pickup and back where it was. Staff and drivers can cause this, by cancelling a pickup or
-- leaving a thing behind, so for this one change they pass the checks that keep them out.
create function private.back_home(p_pickup_id uuid, p_item_id uuid, p_listed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_home public.locations;
begin
  select * into v_item from public.items where id = p_item_id for update;
  select * into v_home from public.locations where id = v_item.home_location_id;
  if v_item.size_category = 'oversized' and v_home.kind = 'bin' then
    -- Found too big for a bin at the door.
    select * into v_home from public.locations where id = v_home.parent_id;
  end if;
  delete from public.pickup_items where pickup_id = p_pickup_id and item_id = v_item.id;
  perform set_config('storage.going_home', 'on', true);
  perform set_config('storage.transition', 'on', true);
  perform set_config('storage.custody', 'on', true);
  update public.items set status = 'stored', location_id = v_home.id,
    to_storage_at = case when p_listed then now() end
  where id = v_item.id;
  perform set_config('storage.transition', '', true);
  perform set_config('storage.custody', '', true);
  perform set_config('storage.going_home', '', true);
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, to_location_id, note)
  values (v_item.id, v_item.label_id, auth.uid(), 'status_changed', 'expected', 'stored', v_home.id,
    'Not picked up');
end;
$$;

create function private.rest_back_home(p_pickup_id uuid, p_listed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    select i.id from public.pickup_items pi join public.items i on i.id = pi.item_id
    where pi.pickup_id = p_pickup_id and i.status = 'expected' and i.home_location_id is not null
      -- They may have booked it again already.
      and not exists (select 1 from public.pickup_items o join public.pickups p on p.id = o.pickup_id
        where o.item_id = i.id and o.pickup_id <> p_pickup_id and p.status = 'booked')
    order by i.id
  loop
    perform private.back_home(p_pickup_id, v_id, p_listed);
  end loop;
end;
$$;
revoke execute on function private.leave_home(uuid), private.back_home(uuid, uuid, boolean),
  private.rest_back_home(uuid, boolean) from public, anon, authenticated;

-- Cancelled: home, and still on the list for the next one.
create function private.pickup_cancelled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.rest_back_home(new.id, true);
  return null;
end;
$$;
revoke execute on function private.pickup_cancelled() from public, anon, authenticated;
create trigger pickups_cancelled after update of status on public.pickups
  for each row when (new.status = 'cancelled' and old.status <> 'cancelled')
  execute function private.pickup_cancelled();

-- What was left behind goes home when the first thing of the pickup is in storage, because until
-- then the driver can open the list again.
create function private.pickup_arrived()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup uuid;
begin
  select p.id into v_pickup
  from public.pickup_items pi join public.pickups p on p.id = pi.pickup_id
  where pi.item_id = new.id and p.status = 'collected'
  order by p.created_at desc limit 1;
  if found then
    perform private.rest_back_home(v_pickup, false);
  end if;
  return null;
end;
$$;
revoke execute on function private.pickup_arrived() from public, anon, authenticated;
create trigger items_pickup_arrived after update of status on public.items
  for each row when (old.status = 'in_transit' and new.status = 'stored')
  execute function private.pickup_arrived();

-- A thing with a label from home that is packed in one of our bins shares the bin's label, like all
-- else in it. Its own stops working.
create function private.packed_with_label()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label uuid;
begin
  select label_id into v_label from public.items where id = new.item_id and status = 'expected' for update;
  if v_label is not null then
    perform private.set_item_custody(new.item_id, null, null);
    update public.labels set retired_at = now() where id = v_label and retired_at is null;
  end if;
  return null;
end;
$$;
revoke execute on function private.packed_with_label() from public, anon, authenticated;
create trigger pickup_items_packed after update of load_id on public.pickup_items
  for each row when (new.load_id is not null and old.load_id is null)
  execute function private.packed_with_label();

-- Off the list at the door. Something from home is still theirs, so it goes back instead of being hidden.
create or replace function public.remove_pickup_thing(p_pickup_id uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.take_out_thing(p_pickup_id, p_item_id);
  if exists (select 1 from public.items where id = p_item_id and home_location_id is not null) then
    perform private.back_home(p_pickup_id, p_item_id, false);
    return;
  end if;
  delete from public.pickup_items where pickup_id = p_pickup_id and item_id = p_item_id;
  update public.items set removed_at = now() where id = p_item_id;
  insert into public.scan_events (item_id, actor_id, action, from_status, to_status, note)
  values (p_item_id, auth.uid(), 'status_changed', 'expected', 'expected', 'Taken off the pickup list');
end;
$$;

-- Where a thing was last with us. Its own place before that is not a site anyone works at.
create or replace function private.item_site_id(p_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.location_site_id(coalesce(
    (select i.location_id from public.items i where i.id = p_item_id),
    (select e.from_location_id from public.scan_events e
     join public.locations l on l.id = e.from_location_id and l.owner_id is null
     where e.item_id = p_item_id
     order by e.occurred_at desc limit 1)));
$$;

-- Each of these changes in one place and is otherwise as it was.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.book_pickup(uuid, uuid, date, text, jsonb, text, uuid)',
        E'    if found then\n      if v_item.owner_id <> v_owner or v_item.status <> ''expected'' then',
        E'    if found then\n'
        || E'      if v_item.owner_id = v_owner and v_item.in_own_place and v_item.status = ''stored'' then\n'
        || E'        v_item := private.leave_home(v_item.id);\n'
        || E'      end if;\n'
        || E'      if v_item.owner_id <> v_owner or v_item.status <> ''expected'' then'),
      ('private.refuse_team()', 'if coalesce(private.user_role() <> ''customer'', false) then',
        E'if coalesce(private.user_role() <> ''customer'', false)\n'
        || E'     and coalesce(current_setting(''storage.going_home'', true), '''') <> ''on'' then'),
      ('private.guard_site()', 'if not coalesce(private.user_role() in (''staff'', ''driver''), false) then',
        E'if not coalesce(private.user_role() in (''staff'', ''driver''), false)\n'
        || E'     or coalesce(current_setting(''storage.going_home'', true), '''') = ''on'' then'),
      ('public.remove_own_place(uuid)', E'  update public.labels set retired_at = now() where target_id = any (v_ids)',
        E'  if exists (select 1 from public.items where home_location_id = any (v_ids)) then\n'
        || E'    raise exception ''Things from % are booked for a pickup. Remove it after we have been.'', v_place.name\n'
        || E'      using errcode = ''22023'';\n'
        || E'  end if;\n'
        || E'  update public.labels set retired_at = now() where target_id = any (v_ids)')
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
