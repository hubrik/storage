-- A customer brings their things to us at one of the times they can also collect at. It is a pickup
-- without the drive: the same list, labels, count and signature, but at our counter and for free.
alter table public.pickups
  add column window_id uuid references public.collection_windows (id) on delete restrict;
comment on column public.pickups.window_id is
  'A drop-off: the time the customer comes to us. Null when we come to them. The address is then ours.';
create index pickups_window_idx on public.pickups (window_id) where window_id is not null;

-- Nobody drives, so there is no pickup price.
create or replace function private.set_pickup_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.price_cents := case when new.window_id is null then
    coalesce((select pickup_price_cents from public.locations where id = new.site_id), 0) else 0 end;
  return new;
end;
$$;

-- Nor is anyone paid for a pickup. Someone at the counter is paid by the hour.
create or replace function private.pickup_collected()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.window_id is null then
    new.collected_by := coalesce(auth.uid(), new.driver_id);
  end if;
  return new;
end;
$$;

-- Everyone who comes at a time counts, whether they collect or bring something.
create function private.window_taken(p_window_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select ((select count(*) from public.collection_bookings b where b.window_id = p_window_id and b.status <> 'cancelled')
    + (select count(*) from public.pickups p where p.window_id = p_window_id and p.status <> 'cancelled'))::integer;
$$;
revoke execute on function private.window_taken(uuid) from public, anon, authenticated;

do $do$
declare
  v_fn text;
  v_def text;
  v_new text;
begin
  foreach v_fn in array array[
    'public.collection_slots(uuid)', 'public.buyer_collection_slots(uuid)', 'public.book_collection(uuid, uuid, uuid[])',
    'public.move_collection(uuid, uuid)', 'public.book_buyer_collection(uuid, uuid)'
  ] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    v_new := regexp_replace(v_def,
      '\(select count\(\*\)(?:::integer)? from public\.collection_bookings b where b\.window_id = (w|v_window)\.id and b\.status <> ''cancelled''\)',
      'private.window_taken(\1.id)', 'g');
    if v_new = v_def or v_new like '%count(*)%' then
      raise exception '% is not as expected', v_fn;
    end if;
    execute v_new;
  end loop;
end;
$do$;

-- When people can come to a site, to bring or to collect.
create function public.visit_times(p_site_id uuid)
returns table (id uuid, starts_at timestamptz, ends_at timestamptz, capacity integer, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.starts_at, w.ends_at, w.capacity, w.capacity - private.window_taken(w.id)
  from public.collection_windows w join public.locations l on l.id = w.site_id
  where w.site_id = p_site_id and w.starts_at > now() and l.timezone is not null and l.owner_id is null
  order by w.starts_at;
$$;
revoke execute on function public.visit_times(uuid) from public, anon;
grant execute on function public.visit_times(uuid) to authenticated;

-- What someone can come and collect, and where: with us, not sold, and not going home already.
create function public.things_to_retrieve(p_owner_id uuid default null)
returns table (item_id uuid, site_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, private.item_site_id(i.id)
  from public.items i
  where i.owner_id = coalesce(p_owner_id, auth.uid())
    and (i.owner_id = auth.uid() or i.id in (select private.team_items(true)))
    and i.removed_at is null and not i.in_own_place
    and i.status in ('stored', 'for_sale', 'return_requested', 'ready')
    and (private.active_booking(i.id)).id is null and private.active_delivery(i.id) is null;
$$;
revoke execute on function public.things_to_retrieve(uuid) from public, anon;
grant execute on function public.things_to_retrieve(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Booking. What a pickup and a drop-off have in common comes out of book_pickup.
-- ---------------------------------------------------------------------------
-- Whose it is, after checking that the caller may book for them.
create function private.pickup_owner(p_owner_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers book pickups' using errcode = '42501';
  end if;
  if v_owner <> auth.uid() and v_owner not in (select private.team_owners(true)) then
    raise exception 'You cannot book pickups for them' using errcode = '42501';
  end if;
  return v_owner;
end;
$$;

create function private.check_new_pickup(p_owner_id uuid, p_items jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one thing to pick up' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'That is a lot of things. Call us to book a big pickup.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pickups where customer_id = p_owner_id and status = 'booked') then
    raise exception 'There is already a pickup or drop-off booked' using errcode = '23505';
  end if;
end;
$$;

create function private.fill_pickup(p_pickup public.pickups, p_items jsonb)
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
    end if;
    insert into public.pickup_items (pickup_id, item_id) values (p_pickup.id, v_item_id)
    on conflict do nothing;
  end loop;
end;
$$;
revoke execute on function private.pickup_owner(uuid), private.check_new_pickup(uuid, jsonb),
  private.fill_pickup(public.pickups, jsonb) from public, anon, authenticated;

create or replace function public.book_pickup(
  p_pickup_id uuid,
  p_site_id uuid,
  p_date date,
  p_address text,
  p_items jsonb,
  p_notes text default null,
  p_owner_id uuid default null
)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_site public.locations;
  v_owner uuid := private.pickup_owner(p_owner_id);
begin
  select * into v_pickup from public.pickups where id = p_pickup_id;
  if found then
    if v_pickup.customer_id <> v_owner then
      raise exception 'That is not your pickup' using errcode = '42501';
    end if;
    return v_pickup;
  end if;

  select * into v_site from public.locations where id = p_site_id and kind = 'site';
  if v_site.id is null or v_site.timezone is null or v_site.pickup_weekdays = '{}' then
    raise exception 'We do not pick up there yet. Pick one of the offered locations.' using errcode = '22023';
  end if;
  if p_date is null or extract(dow from p_date) <> all (v_site.pickup_weekdays)
     or p_date < private.site_today(v_site.id) + v_site.pickup_notice_days then
    raise exception 'Pick one of the offered pickup days' using errcode = '22023';
  end if;
  perform private.check_new_pickup(v_owner, p_items);

  insert into public.pickups (id, site_id, customer_id, pickup_date, address, notes)
  values (p_pickup_id, v_site.id, v_owner, p_date, trim(p_address), nullif(trim(coalesce(p_notes, '')), ''))
  returning * into v_pickup;
  perform private.fill_pickup(v_pickup, p_items);
  return v_pickup;
end;
$$;

create function public.book_drop_off(
  p_pickup_id uuid,
  p_window_id uuid,
  p_items jsonb,
  p_notes text default null,
  p_owner_id uuid default null
)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_window public.collection_windows;
  v_site public.locations;
  v_owner uuid := private.pickup_owner(p_owner_id);
begin
  select * into v_pickup from public.pickups where id = p_pickup_id;
  if found then
    if v_pickup.customer_id <> v_owner then
      raise exception 'That is not your drop-off' using errcode = '42501';
    end if;
    return v_pickup;
  end if;

  -- Locked, so that two people cannot take the last spot.
  select * into v_window from public.collection_windows where id = p_window_id for update;
  if not found or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  select * into v_site from public.locations where id = v_window.site_id;
  if v_site.timezone is null or v_site.owner_id is not null then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  perform private.check_new_pickup(v_owner, p_items);
  if private.window_taken(v_window.id) >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;

  insert into public.pickups (id, site_id, customer_id, pickup_date, address, notes, window_id)
  values (p_pickup_id, v_site.id, v_owner, (v_window.starts_at at time zone v_site.timezone)::date,
    left('At ' || coalesce(nullif(trim(v_site.address), ''), v_site.name || ' (our storage)'), 300),
    nullif(trim(coalesce(p_notes, '')), ''), v_window.id)
  returning * into v_pickup;
  perform private.fill_pickup(v_pickup, p_items);
  return v_pickup;
end;
$$;
revoke execute on function public.book_drop_off(uuid, uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.book_drop_off(uuid, uuid, jsonb, text, uuid) to authenticated;

-- There is no one to send for a drop-off.
do $do$
declare
  v_def text := pg_get_functiondef('public.assign_pickup(uuid, uuid)'::regprocedure);
  v_was text := E'where id = p_pickup_id and status = ''booked''\n';
begin
  if position(v_was in v_def) = 0 then
    raise exception 'assign_pickup is not as expected';
  end if;
  execute replace(v_def, v_was, E'where id = p_pickup_id and status = ''booked'' and window_id is null\n');
end;
$do$;
