-- Phase 4: pickups at the door, collection windows at the unit, picking and handover.

alter type public.scan_action add value if not exists 'picked_up';
alter type public.scan_action add value if not exists 'handed_over';

-- Pickups run on one set day of the week (0 = Sunday … 6 = Saturday), booked at least
-- pickup_notice_days ahead.
alter table public.settings
  add column pickup_weekday smallint not null default 6 check (pickup_weekday between 0 and 6),
  add column pickup_notice_days smallint not null default 1 check (pickup_notice_days between 0 and 30);

-- Today's date at the unit.
create or replace function private.local_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Vancouver')::date;
$$;
revoke execute on function private.local_today() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Labels: the binding logic without the staff check, so a driver's door scan can bind.
-- public.bind_label keeps its staff check and calls this.
-- ---------------------------------------------------------------------------
create or replace function private.bind_label_internal(p_code text, p_target_type public.label_target, p_target_id uuid)
returns public.labels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_kind public.location_kind;
  v_item public.items;
begin
  v_label := private.label_by_code(p_code);
  if v_label.target_id is not null then
    if v_label.target_type = p_target_type and v_label.target_id = p_target_id then
      return v_label;
    end if;
    raise exception 'Label % is already in use', v_label.code using errcode = '23505';
  end if;

  if p_target_type in ('bin', 'shelf', 'spot') then
    select kind into v_kind from public.locations where id = p_target_id;
    if v_kind is distinct from private.label_target_kind(p_target_type) then
      raise exception 'That is not a %', p_target_type using errcode = '22023';
    end if;
  elsif p_target_type = 'item' then
    select * into v_item from public.items where id = p_target_id for update;
    if not found then
      raise exception 'No such item' using errcode = 'P0002';
    end if;
  end if;

  update public.labels set retired_at = now()
  where target_type = p_target_type and target_id = p_target_id and retired_at is null;

  update public.labels
  set target_type = p_target_type, target_id = p_target_id, assigned_at = now()
  where id = v_label.id
  returning * into v_label;

  if p_target_type = 'item' then
    perform private.set_item_custody(v_item.id, v_item.location_id, v_label.id);
  end if;

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_location_id, to_location_id)
  values (
    case when p_target_type = 'item' then p_target_id end,
    v_label.id,
    case when p_target_type in ('bin', 'shelf', 'spot') then p_target_id end,
    auth.uid(), 'label_bound',
    v_item.location_id, v_item.location_id
  );
  return v_label;
end;
$$;
revoke execute on function private.bind_label_internal(text, public.label_target, uuid) from public, anon, authenticated;

create or replace function public.bind_label(p_code text, p_target_type public.label_target, p_target_id uuid)
returns public.labels
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return private.bind_label_internal(p_code, p_target_type, p_target_id);
end;
$$;

-- The item a label points at, or an error.
create or replace function private.item_by_label(p_code text)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_item public.items;
begin
  v_label := private.label_by_code(p_code);
  if v_label.target_type is distinct from 'item' and v_label.target_type is distinct from 'bag' then
    raise exception 'That is not an item label' using errcode = '22023';
  end if;
  select * into v_item from public.items where id = v_label.target_id for update;
  if not found then
    raise exception 'That label is not on an item' using errcode = 'P0002';
  end if;
  return v_item;
end;
$$;
revoke execute on function private.item_by_label(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Pickups
-- ---------------------------------------------------------------------------
create type public.pickup_status as enum ('booked', 'collected', 'cancelled');

create table public.pickups (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  pickup_date date not null,
  address text not null check (length(trim(address)) between 5 and 300),
  notes text check (notes is null or length(notes) <= 1000),
  status public.pickup_status not null default 'booked',
  driver_id uuid references public.profiles (id) on delete set null,
  signed_off_at timestamptz,
  signed_off_name text check (signed_off_name is null or length(signed_off_name) <= 120),
  collected_count integer check (collected_count is null or collected_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.pickups is 'A booked pickup at a customer''s door. One open pickup per customer.';

create index pickups_date_idx on public.pickups (pickup_date, status);
create index pickups_customer_idx on public.pickups (customer_id);
create index pickups_driver_idx on public.pickups (driver_id);
create unique index pickups_one_open_per_customer on public.pickups (customer_id) where status = 'booked';

create trigger pickups_set_updated_at before update on public.pickups
for each row execute function private.set_updated_at();

create table public.pickup_items (
  pickup_id uuid not null references public.pickups (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  primary key (pickup_id, item_id)
);
create index pickup_items_item_idx on public.pickup_items (item_id);

-- Can the signed-in person work this pickup? Staff always; a driver when assigned.
create or replace function private.works_pickup(p_pickup_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or exists (
    select 1 from public.pickups p
    where p.id = p_pickup_id and p.driver_id = auth.uid() and private.is_driver()
  );
$$;
revoke execute on function private.works_pickup(uuid) from public, anon, authenticated;

-- Items on pickups assigned to the signed-in driver.
create or replace function private.driver_sees_item(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_driver() and exists (
    select 1 from public.pickup_items pi
    join public.pickups p on p.id = pi.pickup_id
    where pi.item_id = p_item_id and p.driver_id = auth.uid() and p.status <> 'cancelled'
  );
$$;
grant execute on function private.driver_sees_item(uuid) to authenticated, service_role;

-- The same for a storage path ("<item id>/<photo id>.jpg"), without casting the folder.
create or replace function private.driver_sees_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_driver() and exists (
    select 1 from public.pickup_items pi
    join public.pickups p on p.id = pi.pickup_id
    where pi.item_id::text = (storage.foldername(p_name))[1]
      and p.driver_id = auth.uid() and p.status <> 'cancelled'
  );
$$;
grant execute on function private.driver_sees_path(text) to authenticated, service_role;

alter table public.pickups enable row level security;
alter table public.pickup_items enable row level security;
revoke insert, update, delete on public.pickups, public.pickup_items from anon, authenticated;

create policy "Customers, their driver and staff read pickups" on public.pickups for select to authenticated
using (
  customer_id = (select auth.uid())
  or (select private.is_staff())
  or (driver_id = (select auth.uid()) and (select private.is_driver()))
);
create policy "Pickup items follow their pickup" on public.pickup_items for select to authenticated
using (exists (select 1 from public.pickups p where p.id = pickup_id));

-- Drivers see the things, photos and customers on their own pickups.
create policy "Drivers read items on their pickups" on public.items for select to authenticated
using ((select private.is_driver()) and private.driver_sees_item(id));
create policy "Drivers read photos on their pickups" on public.item_photos for select to authenticated
using ((select private.is_driver()) and private.driver_sees_item(item_id));
create policy "Drivers read customers on their pickups" on public.profiles for select to authenticated
using (
  (select private.is_driver())
  and exists (
    select 1 from public.pickups p
    where p.customer_id = profiles.id and p.driver_id = (select auth.uid()) and p.status <> 'cancelled'
  )
);
create policy "Drivers add door photos" on public.item_photos for insert to authenticated
with check (
  kind = 'door_verification'
  and storage_path like item_id::text || '/%'
  and (select private.is_driver())
  and private.driver_sees_item(item_id)
);
create policy "Drivers upload door photos" on storage.objects for insert to authenticated
with check (
  bucket_id = 'item-photos'
  and private.driver_sees_path(name)
);
create policy "Drivers read photos on their pickups" on storage.objects for select to authenticated
using (
  bucket_id = 'item-photos'
  and private.driver_sees_path(name)
);

-- The next pickup days a customer can book.
create or replace function public.pickup_dates(p_count integer default 4)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select d::date
  from public.settings s,
    generate_series(
      private.local_today() + s.pickup_notice_days,
      private.local_today() + s.pickup_notice_days + 7 * greatest(least(p_count, 12), 1),
      interval '1 day'
    ) d
  where extract(dow from d) = s.pickup_weekday
  order by d
  limit greatest(least(p_count, 12), 1);
$$;

-- Book a pickup. p_items is a list of {id, title, size}: an id the customer already has
-- that is waiting for pickup is added as it is; a new id creates an item that is expected.
-- The phone chooses the ids, so sending the same booking twice changes nothing.
create or replace function public.book_pickup(
  p_pickup_id uuid,
  p_date date,
  p_address text,
  p_items jsonb,
  p_notes text default null
)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_settings public.settings;
  v_entry jsonb;
  v_item public.items;
  v_item_id uuid;
  v_title text;
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers book pickups' using errcode = '42501';
  end if;

  select * into v_pickup from public.pickups where id = p_pickup_id;
  if found then
    if v_pickup.customer_id <> auth.uid() then
      raise exception 'That is not your pickup' using errcode = '42501';
    end if;
    return v_pickup;
  end if;

  select * into v_settings from public.settings;
  if extract(dow from p_date) <> v_settings.pickup_weekday
     or p_date < private.local_today() + v_settings.pickup_notice_days then
    raise exception 'Pick one of the offered pickup days' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one thing to pick up' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 100 then
    raise exception 'That is a lot of things. Call us to book a big pickup.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pickups where customer_id = auth.uid() and status = 'booked') then
    raise exception 'You already have a pickup booked' using errcode = '23505';
  end if;

  insert into public.pickups (id, customer_id, pickup_date, address, notes)
  values (p_pickup_id, auth.uid(), p_date, trim(p_address), nullif(trim(coalesce(p_notes, '')), ''))
  returning * into v_pickup;

  for v_entry in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_entry->>'id')::uuid;
    v_title := nullif(trim(coalesce(v_entry->>'title', '')), '');
    select * into v_item from public.items where id = v_item_id for update;
    if found then
      if v_item.owner_id <> auth.uid() or v_item.status <> 'expected' then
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
        auth.uid(), 'expected', null,
        nullif(v_entry->>'size', '')::public.size_category, v_title, v_item_id
      );
    end if;
    insert into public.pickup_items (pickup_id, item_id) values (v_pickup.id, v_item_id)
    on conflict do nothing;
  end loop;
  return v_pickup;
end;
$$;

-- Cancel a booked pickup before its day. Its things stay "awaiting pickup" for next time.
create or replace function public.cancel_pickup(p_pickup_id uuid)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or (v_pickup.customer_id <> auth.uid() and not private.is_staff()) then
    raise exception 'That is not your pickup' using errcode = '42501';
  end if;
  if v_pickup.status = 'cancelled' then
    return v_pickup;
  end if;
  if v_pickup.status <> 'booked'
     or exists (
       select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
       where pi.pickup_id = v_pickup.id and i.status <> 'expected'
     ) then
    raise exception 'This pickup has started and cannot be cancelled' using errcode = '22023';
  end if;
  update public.pickups set status = 'cancelled' where id = v_pickup.id returning * into v_pickup;
  return v_pickup;
end;
$$;

-- Admin or staff: give a pickup to a driver (or take it back with null).
create or replace function public.assign_pickup(p_pickup_id uuid, p_driver_id uuid)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  perform private.require_staff();
  if p_driver_id is not null
     and not exists (select 1 from public.profiles where id = p_driver_id and role in ('driver', 'staff', 'admin')) then
    raise exception 'Pick a driver' using errcode = '22023';
  end if;
  update public.pickups set driver_id = p_driver_id
  where id = p_pickup_id and status = 'booked'
  returning * into v_pickup;
  if not found then
    raise exception 'No open pickup with that id' using errcode = 'P0002';
  end if;
  return v_pickup;
end;
$$;

-- At the door: put a label on a thing and scan it. Expected becomes in transit.
-- A thing the customer did not list can be added here with a new id and a name.
create or replace function public.door_scan(
  p_pickup_id uuid,
  p_item_id uuid,
  p_label_code text,
  p_title text default null,
  p_size public.size_category default null
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_item public.items;
  v_label public.labels;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  if v_pickup.status <> 'booked' then
    raise exception 'This pickup is closed' using errcode = '22023';
  end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    -- Not listed by the customer: add it at the door.
    if nullif(trim(coalesce(p_title, '')), '') is null then
      raise exception 'Name the thing you are adding' using errcode = '22023';
    end if;
    perform private.create_item(v_pickup.customer_id, 'in_transit', null, p_size, trim(p_title), p_item_id);
    insert into public.pickup_items (pickup_id, item_id) values (v_pickup.id, p_item_id);
    select * into v_item from public.items where id = p_item_id for update;
  elsif not exists (select 1 from public.pickup_items where pickup_id = v_pickup.id and item_id = v_item.id) then
    raise exception 'That thing is not on this pickup' using errcode = '22023';
  end if;

  if v_item.status = 'in_transit' and v_item.label_id is not null then
    -- Sent twice: the label must match what was bound the first time.
    select * into v_label from public.labels where id = v_item.label_id;
    if v_label.code <> private.normalize_label_code(p_label_code) then
      raise exception 'This thing already has label %', v_label.code using errcode = '23505';
    end if;
    return v_item;
  end if;
  if v_item.status not in ('expected', 'in_transit') then
    raise exception 'That thing is already %', v_item.status using errcode = '22023';
  end if;

  if p_size is not null and v_item.size_category is distinct from p_size then
    update public.items set size_category = p_size where id = v_item.id;
  end if;
  v_label := private.bind_label_internal(p_label_code, 'item', v_item.id);
  if v_item.status = 'expected' then
    perform private.transition_item(v_item.id, 'in_transit');
  end if;
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status)
  values (v_item.id, v_label.id, auth.uid(), 'picked_up', v_item.status, 'in_transit');

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- The customer signs off on the count. The count must match the things scanned.
-- Anything listed but not scanned stays "awaiting pickup" for next time.
create or replace function public.sign_off_pickup(p_pickup_id uuid, p_name text, p_count integer)
returns public.pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_scanned integer;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  select count(*) into v_scanned
  from public.pickup_items pi join public.items i on i.id = pi.item_id
  where pi.pickup_id = v_pickup.id and i.status <> 'expected';
  if v_pickup.status = 'collected' and v_pickup.collected_count = p_count then
    return v_pickup;
  end if;
  if v_pickup.status <> 'booked' then
    raise exception 'This pickup is closed' using errcode = '22023';
  end if;
  if v_scanned = 0 then
    raise exception 'Scan at least one thing first' using errcode = '22023';
  end if;
  if p_count is distinct from v_scanned then
    raise exception 'The count does not match: % scanned', v_scanned using errcode = '22023';
  end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then
    raise exception 'Ask the customer for their name' using errcode = '22023';
  end if;
  update public.pickups
  set status = 'collected', signed_off_at = now(), signed_off_name = trim(p_name), collected_count = p_count
  where id = v_pickup.id
  returning * into v_pickup;
  return v_pickup;
end;
$$;

-- At the unit: scan a bin or spot, then the thing's label. It is stored only now.
create or replace function public.receive_item(p_container_code text, p_item_code text)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_container public.labels;
  v_item public.items;
begin
  perform private.require_staff();
  v_container := private.label_by_code(p_container_code);
  if v_container.target_type not in ('bin', 'spot') then
    raise exception 'Scan a bin or a floor spot first' using errcode = '22023';
  end if;
  v_item := private.item_by_label(p_item_code);
  if v_item.status = 'stored' and v_item.location_id = v_container.target_id then
    return v_item;
  end if;
  if v_item.status <> 'in_transit' then
    raise exception 'That thing is % and is not arriving', v_item.status using errcode = '22023';
  end if;
  return public.move_item(v_item.id, v_container.target_id, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Collection windows and bookings
-- ---------------------------------------------------------------------------
create table public.collection_windows (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  capacity integer not null default 6 check (capacity between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index collection_windows_starts_idx on public.collection_windows (starts_at);
create trigger collection_windows_set_updated_at before update on public.collection_windows
for each row execute function private.set_updated_at();

create type public.booking_status as enum ('booked', 'completed', 'cancelled');

create table public.collection_bookings (
  id uuid primary key default gen_random_uuid(),
  window_id uuid not null references public.collection_windows (id) on delete restrict,
  customer_id uuid references public.profiles (id) on delete restrict,
  order_id uuid,
  status public.booking_status not null default 'booked',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (customer_id is not null or order_id is not null)
);
comment on column public.collection_bookings.order_id is 'A buyer''s booking, from Phase 6. The foreign key arrives with the orders table.';
create index collection_bookings_window_idx on public.collection_bookings (window_id, status);
create index collection_bookings_customer_idx on public.collection_bookings (customer_id);
create trigger collection_bookings_set_updated_at before update on public.collection_bookings
for each row execute function private.set_updated_at();

create table public.collection_booking_items (
  booking_id uuid not null references public.collection_bookings (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  primary key (booking_id, item_id)
);
create index collection_booking_items_item_idx on public.collection_booking_items (item_id);

alter table public.collection_windows enable row level security;
alter table public.collection_bookings enable row level security;
alter table public.collection_booking_items enable row level security;
revoke insert, update, delete on public.collection_bookings, public.collection_booking_items from anon, authenticated;
revoke insert, update, delete on public.collection_windows from anon;

create policy "Signed-in people read collection windows" on public.collection_windows for select to authenticated
using (true);
create policy "Admins add collection windows" on public.collection_windows for insert to authenticated
with check ((select private.is_admin()));
create policy "Admins change collection windows" on public.collection_windows for update to authenticated
using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Admins remove collection windows" on public.collection_windows for delete to authenticated
using ((select private.is_admin()));

create policy "Customers and staff read bookings" on public.collection_bookings for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_staff()));
create policy "Booking items follow their booking" on public.collection_booking_items for select to authenticated
using (exists (select 1 from public.collection_bookings b where b.id = booking_id));

-- Upcoming windows with the spots left in each.
create or replace function public.collection_slots()
returns table (id uuid, starts_at timestamptz, ends_at timestamptz, capacity integer, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.starts_at, w.ends_at, w.capacity,
    w.capacity - (select count(*)::integer from public.collection_bookings b where b.window_id = w.id and b.status <> 'cancelled')
  from public.collection_windows w
  where w.starts_at > now()
  order by w.starts_at;
$$;

-- The active booking an item is on, if any.
create or replace function private.active_booking(p_item_id uuid)
returns public.collection_bookings
language sql
stable
security definer
set search_path = ''
as $$
  select b.* from public.collection_bookings b
  join public.collection_booking_items bi on bi.booking_id = b.id
  where bi.item_id = p_item_id and b.status = 'booked'
  limit 1;
$$;
revoke execute on function private.active_booking(uuid) from public, anon, authenticated;

-- Bring things home: book a window. Stored or for-sale things become "coming home".
create or replace function public.book_collection(p_booking_id uuid, p_window_id uuid, p_item_ids uuid[])
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.collection_bookings;
  v_window public.collection_windows;
  v_item public.items;
  v_item_id uuid;
begin
  select * into v_booking from public.collection_bookings where id = p_booking_id;
  if found then
    if v_booking.customer_id is distinct from auth.uid() then
      raise exception 'That is not your booking' using errcode = '42501';
    end if;
    return v_booking;
  end if;
  if coalesce(cardinality(p_item_ids), 0) = 0 then
    raise exception 'Pick at least one thing to collect' using errcode = '22023';
  end if;

  select * into v_window from public.collection_windows where id = p_window_id for update;
  if not found or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  if (select count(*) from public.collection_bookings b where b.window_id = v_window.id and b.status <> 'cancelled')
     >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;

  insert into public.collection_bookings (id, window_id, customer_id)
  values (p_booking_id, v_window.id, auth.uid())
  returning * into v_booking;

  foreach v_item_id in array p_item_ids loop
    v_item := private.my_item(v_item_id);
    if v_item.status not in ('stored', 'for_sale', 'return_requested', 'ready') then
      raise exception 'That thing cannot come home now' using errcode = '22023';
    end if;
    if (private.active_booking(v_item.id)).id is not null then
      raise exception 'That thing already has a collection time' using errcode = '23505';
    end if;
    if v_item.status in ('stored', 'for_sale') then
      perform private.change_status(v_item, 'return_requested', 'Collection booked');
    end if;
    insert into public.collection_booking_items (booking_id, item_id) values (v_booking.id, v_item.id);
  end loop;
  return v_booking;
end;
$$;

-- Cancel a booking. Things stay "coming home" so another time can be booked.
create or replace function public.cancel_collection(p_booking_id uuid)
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.collection_bookings;
begin
  select * into v_booking from public.collection_bookings where id = p_booking_id for update;
  if not found or (v_booking.customer_id is distinct from auth.uid() and not private.is_staff()) then
    raise exception 'That is not your booking' using errcode = '42501';
  end if;
  if v_booking.status = 'booked' then
    update public.collection_bookings set status = 'cancelled' where id = v_booking.id returning * into v_booking;
  end if;
  return v_booking;
end;
$$;

-- What to pull on a retrieval day, in walking order: locker, shelf, bin or spot.
create or replace function public.pick_list(p_date date)
returns table (
  item_id uuid,
  title text,
  size_category public.size_category,
  status public.item_status,
  owner_name text,
  booking_id uuid,
  window_starts_at timestamptz,
  locker text,
  shelf text,
  place text,
  place_kind public.location_kind,
  label_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_staff();
  return query
  with recursive booked as (
    select i.*, b.id as b_id, w.starts_at as w_starts
    from public.collection_bookings b
    join public.collection_windows w on w.id = b.window_id
    join public.collection_booking_items bi on bi.booking_id = b.id
    join public.items i on i.id = bi.item_id
    where b.status = 'booked'
      and (w.starts_at at time zone 'America/Vancouver')::date = p_date
  ),
  up as (
    select bk.id as item, l.id, l.parent_id, l.kind, l.name, 0 as depth
    from booked bk join public.locations l on l.id = bk.location_id
    union all
    select up.item, l.id, l.parent_id, l.kind, l.name, up.depth + 1
    from up join public.locations l on l.id = up.parent_id
    where up.depth < 6
  )
  select bk.id, bk.title, bk.size_category, bk.status, p.full_name, bk.b_id, bk.w_starts,
    (select u.name from up u where u.item = bk.id and u.kind = 'locker' limit 1),
    (select u.name from up u where u.item = bk.id and u.kind = 'shelf' limit 1),
    (select u.name from up u where u.item = bk.id and u.depth = 0),
    (select u.kind from up u where u.item = bk.id and u.depth = 0),
    (select lb.code from public.labels lb where lb.id = bk.label_id)
  from booked bk
  join public.profiles p on p.id = bk.owner_id
  order by 8 nulls last, 9 nulls last, 10 nulls last, bk.title;
end;
$$;

-- Pull a booked thing and put it on the collection shelf. A thing leaving its bin
-- without its own label gets one here.
create or replace function public.pull_item(p_item_id uuid, p_shelf_code text, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_shelf public.labels;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  v_shelf := private.label_by_code(p_shelf_code);
  if v_shelf.target_type <> 'shelf' then
    raise exception 'Scan the collection shelf' using errcode = '22023';
  end if;
  if v_item.status = 'ready' and v_item.location_id = v_shelf.target_id then
    return v_item;
  end if;
  if v_item.status <> 'return_requested' or (private.active_booking(v_item.id)).id is null then
    raise exception 'That thing is not booked for collection' using errcode = '22023';
  end if;
  perform public.move_item(v_item.id, v_shelf.target_id, p_new_label_code);
  select * into v_item from public.items where id = p_item_id for update;
  perform private.change_status(v_item, 'ready', 'Pulled for collection');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- Hand a thing over at the unit. Only booked things go out: the owner's ready things,
-- or a buyer's sold thing once orders exist (Phase 6). The label is retired.
create or replace function public.hand_over(p_item_code text)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_booking public.collection_bookings;
  v_to public.item_status;
begin
  perform private.require_staff();
  v_item := private.item_by_label(p_item_code);
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is null then
    raise exception 'This thing has no collection booked' using errcode = '42501', hint = 'not_booked';
  end if;
  if v_item.status = 'ready' and v_booking.customer_id = v_item.owner_id then
    v_to := 'returned';
  elsif v_item.status = 'sold' and v_booking.order_id is not null then
    v_to := 'handed_over';
  else
    raise exception 'That thing is % and cannot be handed over', v_item.status using errcode = '22023';
  end if;

  perform private.transition_item(v_item.id, v_to);
  perform private.set_item_custody(v_item.id, null, null);
  update public.labels set retired_at = now() where id = v_item.label_id;
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id)
  values (v_item.id, v_item.label_id, auth.uid(), 'handed_over', v_item.status, v_to, v_item.location_id);

  -- The booking is done once nothing on it is left to hand over.
  if not exists (
    select 1 from public.collection_booking_items bi join public.items i on i.id = bi.item_id
    where bi.booking_id = v_booking.id and i.status not in ('returned', 'handed_over')
  ) then
    update public.collection_bookings set status = 'completed' where id = v_booking.id;
  end if;

  select * into v_item from public.items where id = v_item.id;
  return v_item;
end;
$$;

grant execute on function
  public.pickup_dates(integer),
  public.book_pickup(uuid, date, text, jsonb, text),
  public.cancel_pickup(uuid),
  public.assign_pickup(uuid, uuid),
  public.door_scan(uuid, uuid, text, text, public.size_category),
  public.sign_off_pickup(uuid, text, integer),
  public.receive_item(text, text),
  public.collection_slots(),
  public.book_collection(uuid, uuid, uuid[]),
  public.cancel_collection(uuid),
  public.pick_list(date),
  public.pull_item(uuid, text, text),
  public.hand_over(text)
to authenticated;
