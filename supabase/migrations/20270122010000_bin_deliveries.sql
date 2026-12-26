-- A customer has whole bins brought to their door, for one price a trip. It goes out on the days
-- the site does pickups. The driver takes the empty bin back, so the bin itself never changes hands.

-- ---------------------------------------------------------------------------
-- Price: one amount for the trip, however many bins. Each site sets its own.
-- ---------------------------------------------------------------------------
alter table public.locations
  add column delivery_price_cents integer check (delivery_price_cents >= 0),
  add constraint locations_delivery_price_site check (kind = 'site' or delivery_price_cents is null);
comment on column public.locations.delivery_price_cents is
  'Sites only. What a customer pays to have bins delivered, once a trip. Null: no deliveries. Only admins change it.';
grant update (delivery_price_cents) on public.locations to authenticated;
-- The same as a pickup, wherever there are pickups.
update public.locations set delivery_price_cents = 2000
where kind = 'site' and owner_id is null and pickup_weekdays <> '{}';

create function private.guard_delivery_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_admin() then
    raise exception 'Only admins change the delivery price' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_delivery_price() from public, anon, authenticated;
create trigger locations_guard_delivery_price before update of delivery_price_cents on public.locations
  for each row when (old.delivery_price_cents is distinct from new.delivery_price_cents)
  execute function private.guard_delivery_price();

-- ---------------------------------------------------------------------------
-- Deliveries
-- ---------------------------------------------------------------------------
create type public.delivery_status as enum ('booked', 'delivered', 'cancelled');

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.locations (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  booked_by uuid default auth.uid() references public.profiles (id) on delete set null,
  delivery_date date not null,
  address text not null check (length(trim(address)) between 5 and 300),
  notes text check (length(notes) <= 1000),
  status public.delivery_status not null default 'booked',
  price_cents integer not null check (price_cents >= 0),
  driver_id uuid references public.profiles (id) on delete set null,
  delivered_at timestamptz,
  delivered_by uuid references public.profiles (id) on delete set null,
  received_by text check (length(received_by) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.deliveries is 'Bins to bring to a customer''s door. One open delivery per customer.';
comment on column public.deliveries.price_cents is 'What it costs, set when it is booked. On the bill once delivered.';
comment on column public.deliveries.received_by is 'The name of whoever took the things in.';
create index deliveries_site_idx on public.deliveries (site_id, delivery_date);
create index deliveries_customer_idx on public.deliveries (customer_id);
create index deliveries_driver_idx on public.deliveries (driver_id);
create unique index deliveries_one_open_per_customer on public.deliveries (customer_id) where status = 'booked';
create trigger deliveries_set_updated_at before update on public.deliveries
  for each row execute function private.set_updated_at();
-- The same as before a pickup: this also puts something on the bill.
create trigger deliveries_require_card before insert on public.deliveries
  for each row execute function private.require_card();
create trigger deliveries_require_agreement before insert on public.deliveries
  for each row execute function private.require_agreement();

create table public.delivery_bins (
  delivery_id uuid not null references public.deliveries (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete restrict,
  -- As it was called then.
  name text not null,
  loaded_at timestamptz,
  primary key (delivery_id, location_id)
);
comment on column public.delivery_bins.loaded_at is 'When the driver scanned it into the van.';
create index delivery_bins_location_idx on public.delivery_bins (location_id);

create table public.delivery_items (
  delivery_id uuid not null references public.deliveries (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  location_id uuid not null,
  primary key (delivery_id, item_id),
  foreign key (delivery_id, location_id) references public.delivery_bins (delivery_id, location_id) on delete cascade
);
create index delivery_items_item_idx on public.delivery_items (item_id);

alter table public.deliveries enable row level security;
alter table public.delivery_bins enable row level security;
alter table public.delivery_items enable row level security;
revoke all on public.deliveries, public.delivery_bins, public.delivery_items from anon, authenticated;
grant select on public.deliveries, public.delivery_bins, public.delivery_items to authenticated;

-- The team and drivers read through delivery_stops. An address is not for someone with only some places.
create policy "Customers and staff read deliveries" on public.deliveries for select to authenticated
  using (customer_id = (select auth.uid()) or customer_id in (select private.team_owners(false))
    or ((select private.is_staff()) and site_id in (select private.my_sites())));
create policy "Bins follow their delivery" on public.delivery_bins for select to authenticated
  using (exists (select 1 from public.deliveries d where d.id = delivery_id));
create policy "Things follow their delivery" on public.delivery_items for select to authenticated
  using (exists (select 1 from public.deliveries d where d.id = delivery_id));

create function private.active_delivery(p_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.id from public.delivery_items di join public.deliveries d on d.id = di.delivery_id
  where di.item_id = p_item_id and d.status = 'booked';
$$;

-- Staff at the site, and the driver it is given to.
create function private.works_delivery(p_delivery_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  return exists (
    select 1 from public.deliveries d
    where d.id = p_delivery_id and d.site_id in (select private.my_sites())
      and (private.is_staff() or (d.driver_id = auth.uid() and private.is_driver()))
  );
end;
$$;
revoke execute on function private.active_delivery(uuid), private.works_delivery(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The customer's side
-- ---------------------------------------------------------------------------
-- The bins with something to bring, at sites that deliver.
create function public.bins_to_deliver(p_owner_id uuid default null)
returns table (id uuid, name text, site_id uuid, price_cents integer, things text[], sold integer)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name, s.id, s.delivery_price_cents,
    array_agg(coalesce(nullif(trim(i.title), ''), 'Unnamed item') order by i.title)
      filter (where i.status <> 'sold'),
    (count(*) filter (where i.status = 'sold'))::integer
  from public.items i
  join public.locations b on b.id = i.location_id and b.kind = 'bin' and b.owner_id is null
  join public.locations s on s.id = private.location_site_id(b.id)
  where i.owner_id = coalesce(p_owner_id, auth.uid()) and i.removed_at is null
    and (i.owner_id = auth.uid() or i.owner_id in (select private.team_owners(false)))
    and i.status in ('stored', 'for_sale', 'return_requested', 'sold')
    and s.delivery_price_cents is not null and s.pickup_weekdays <> '{}' and s.timezone is not null
  group by b.id, b.name, s.id, s.delivery_price_cents
  having count(*) filter (where i.status <> 'sold') > 0
  order by b.name;
$$;
revoke execute on function public.bins_to_deliver(uuid) from public, anon;
grant execute on function public.bins_to_deliver(uuid) to authenticated;

create function public.book_delivery(
  p_delivery_id uuid,
  p_bin_ids uuid[],
  p_date date,
  p_address text,
  p_notes text default null,
  p_owner_id uuid default null
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.deliveries;
  v_site public.locations;
  v_bin public.locations;
  v_item public.items;
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_things integer;
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers book deliveries' using errcode = '42501';
  end if;
  if v_owner <> auth.uid() and v_owner not in (select private.team_owners(true)) then
    raise exception 'You cannot book deliveries for them' using errcode = '42501';
  end if;
  select * into v_delivery from public.deliveries where id = p_delivery_id;
  if found then
    if v_delivery.customer_id <> v_owner then
      raise exception 'That is not your delivery' using errcode = '42501';
    end if;
    return v_delivery;
  end if;
  if coalesce(cardinality(p_bin_ids), 0) = 0 then
    raise exception 'Pick at least one bin' using errcode = '22023';
  end if;

  select * into v_site from public.locations where id = private.location_site_id(p_bin_ids[1]);
  if v_site.id is null or v_site.owner_id is not null or v_site.timezone is null
     or v_site.delivery_price_cents is null or v_site.pickup_weekdays = '{}' then
    raise exception 'We do not deliver from there yet' using errcode = '22023';
  end if;
  if p_date is null or extract(dow from p_date) <> all (v_site.pickup_weekdays)
     or p_date < private.site_today(v_site.id) + v_site.pickup_notice_days then
    raise exception 'Pick one of the offered days' using errcode = '22023';
  end if;
  if exists (select 1 from public.deliveries where customer_id = v_owner and status = 'booked') then
    raise exception 'There is already a delivery booked' using errcode = '23505';
  end if;

  insert into public.deliveries (id, site_id, customer_id, delivery_date, address, notes, price_cents)
  values (p_delivery_id, v_site.id, v_owner, p_date, trim(p_address),
    nullif(trim(coalesce(p_notes, '')), ''), v_site.delivery_price_cents)
  returning * into v_delivery;

  for v_bin in select * from public.locations where id = any (p_bin_ids) order by id for update loop
    if v_bin.kind <> 'bin' or private.location_site_id(v_bin.id) is distinct from v_site.id then
      raise exception 'Pick bins that are at one location' using errcode = '22023';
    end if;
    insert into public.delivery_bins (delivery_id, location_id, name) values (v_delivery.id, v_bin.id, v_bin.name);
    v_things := 0;
    -- A sold thing stays with us, for its buyer.
    for v_item in
      select * from public.items
      where location_id = v_bin.id and owner_id = v_owner and removed_at is null
        and status in ('stored', 'for_sale', 'return_requested')
      order by id for update
    loop
      if (private.active_booking(v_item.id)).id is not null then
        raise exception '% in bin % already has a time to be collected. Keep it stored first, then book again.',
          coalesce(nullif(trim(v_item.title), ''), 'Something'), v_bin.name using errcode = '22023';
      end if;
      perform private.change_status(v_item, 'return_requested', 'Delivery booked');
      insert into public.delivery_items (delivery_id, item_id, location_id) values (v_delivery.id, v_item.id, v_bin.id);
      v_things := v_things + 1;
    end loop;
    if v_things = 0 then
      raise exception 'There is nothing of yours in one of those bins' using errcode = '42501';
    end if;
  end loop;
  if (select count(*) from public.delivery_bins where delivery_id = v_delivery.id)
     <> (select count(distinct b) from unnest(p_bin_ids) b) then
    raise exception 'One of those bins is gone. Open this page again.' using errcode = '22023';
  end if;
  return v_delivery;
end;
$$;
revoke execute on function public.book_delivery(uuid, uuid[], date, text, text, uuid) from public, anon;
grant execute on function public.book_delivery(uuid, uuid[], date, text, text, uuid) to authenticated;

-- What was ready can go back into storage: nobody was home.
insert into private.item_transitions (from_status, to_status) values ('ready', 'stored');

-- By the customer until a bin is in the van. By staff or the driver also after that, when nobody is
-- home. Everything stays stored in its bin, and nothing is charged.
create function public.cancel_delivery(p_delivery_id uuid)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.deliveries;
  v_item public.items;
  v_works boolean := private.works_delivery(p_delivery_id);
begin
  select * into v_delivery from public.deliveries where id = p_delivery_id for update;
  if not found or not (v_works or v_delivery.customer_id = auth.uid()
    or v_delivery.customer_id in (select private.team_owners(true))) then
    raise exception 'That is not your delivery' using errcode = '42501';
  end if;
  if v_delivery.status = 'cancelled' then
    return v_delivery;
  end if;
  if v_delivery.status <> 'booked' then
    raise exception 'This delivery is done' using errcode = '22023';
  end if;
  if not v_works and exists (
    select 1 from public.delivery_bins where delivery_id = v_delivery.id and loaded_at is not null
  ) then
    raise exception 'It is already in the van and cannot be cancelled here. Contact us.' using errcode = '22023';
  end if;
  update public.deliveries set status = 'cancelled' where id = v_delivery.id returning * into v_delivery;
  for v_item in
    select i.* from public.delivery_items di join public.items i on i.id = di.item_id
    where di.delivery_id = v_delivery.id and i.status in ('return_requested', 'ready')
    order by i.id for update of i
  loop
    perform private.change_status(v_item, 'stored', 'Delivery cancelled');
  end loop;
  if v_works then
    insert into public.notifications (user_id, kind, title, body)
    values (v_delivery.customer_id, 'delivery_cancelled', 'Your delivery did not go through',
      'Your things are still stored and there is no charge. Open the app to pick another day.');
  end if;
  return v_delivery;
end;
$$;
revoke execute on function public.cancel_delivery(uuid) from public, anon;
grant execute on function public.cancel_delivery(uuid) to authenticated;

-- A thing in a booked bin goes with the bin: it cannot also be collected, or kept on its own.
create function private.refuse_when_delivered()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.active_delivery(new.item_id) is not null then
    raise exception 'We are bringing that to your door already. Cancel the delivery first.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.refuse_when_delivered() from public, anon, authenticated;
create trigger collection_items_not_delivered before insert on public.collection_booking_items
  for each row execute function private.refuse_when_delivered();

-- As before, and not for one thing in a bin we are bringing.
create or replace function public.keep_stored(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
  v_booking public.collection_bookings;
begin
  if private.active_delivery(v_item.id) is not null then
    raise exception 'It is in a bin we are bringing to your door. Cancel the delivery to keep it stored.' using errcode = '22023';
  end if;
  if v_item.status = 'ready' then
    raise exception 'It is already waiting on the collection shelf. You can still change the time.' using errcode = '22023';
  end if;
  if v_item.status <> 'return_requested' then
    raise exception 'Only things coming home can be kept stored' using errcode = '22023';
  end if;
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is not null then
    if exists (select 1 from public.collection_booking_items bi
               where bi.booking_id = v_booking.id and bi.item_id <> v_item.id) then
      delete from public.collection_booking_items where booking_id = v_booking.id and item_id = v_item.id;
    else
      update public.collection_bookings set status = 'cancelled' where id = v_booking.id;
    end if;
  end if;
  perform private.change_status(v_item, 'stored', 'Kept in storage after all');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- ---------------------------------------------------------------------------
-- The team's side
-- ---------------------------------------------------------------------------
-- Every delivery from one day to another that the caller works on, with where each bin is. Without a
-- last day also the open ones of before, so that one that did not happen is not lost.
create function public.delivery_stops(p_from date, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  if not private.is_staff() and not private.is_driver() then
    raise exception 'Only the team sees deliveries' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'site_id', d.site_id, 'delivery_date', d.delivery_date, 'address', d.address,
      'notes', d.notes, 'status', d.status, 'price_cents', d.price_cents, 'driver_id', d.driver_id,
      'received_by', d.received_by, 'customer_name', p.full_name, 'customer_phone', p.phone,
      'unpaid', private.owner_unpaid(d.customer_id),
      'bins', (
        select jsonb_agg(jsonb_build_object(
          'id', b.location_id, 'name', b.name, 'loaded', b.loaded_at is not null,
          'path', private.location_path((select l.parent_id from public.locations l where l.id = b.location_id)),
          'things', (
            select coalesce(jsonb_agg(coalesce(nullif(trim(i.title), ''), 'Unnamed item') order by i.title), '[]'::jsonb)
            from public.delivery_items di join public.items i on i.id = di.item_id
            where di.delivery_id = d.id and di.location_id = b.location_id)
        ) order by b.name)
        from public.delivery_bins b where b.delivery_id = d.id)
    ) order by d.delivery_date, d.created_at), '[]'::jsonb)
    from public.deliveries d join public.profiles p on p.id = d.customer_id
    where d.status <> 'cancelled'
      and (d.delivery_date >= p_from or (p_to is null and d.status = 'booked'))
      and (p_to is null or d.delivery_date <= p_to)
      and d.site_id in (select private.my_sites())
      and (private.is_staff() or d.driver_id = auth.uid())
  );
end;
$$;
revoke execute on function public.delivery_stops(date, date) from public, anon;
grant execute on function public.delivery_stops(date, date) to authenticated;

create function public.assign_delivery(p_delivery_id uuid, p_driver_id uuid)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.deliveries;
begin
  perform private.require_staff();
  select * into v_delivery from public.deliveries where id = p_delivery_id and status = 'booked' for update;
  if not found then
    raise exception 'No open delivery with that id' using errcode = 'P0002';
  end if;
  perform private.check_site(v_delivery.site_id);
  if p_driver_id is not null and not exists (
    select 1 from public.profiles p where p.id = p_driver_id and (p.role = 'admin'
      or (p.role in ('driver', 'staff') and exists (
        select 1 from public.site_members m where m.profile_id = p.id and m.site_id = v_delivery.site_id)))
  ) then
    raise exception 'That person does not work at the site of this delivery' using errcode = '22023';
  end if;
  update public.deliveries set driver_id = p_driver_id where id = v_delivery.id returning * into v_delivery;
  return v_delivery;
end;
$$;
revoke execute on function public.assign_delivery(uuid, uuid) from public, anon;
grant execute on function public.assign_delivery(uuid, uuid) to authenticated;

-- Someone who stops working at a site no longer drives for it.
create function private.unassign_deliveries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.deliveries d set driver_id = null
  where d.driver_id = old.profile_id and d.site_id = old.site_id and d.status = 'booked'
    and not exists (select 1 from public.profiles p where p.id = old.profile_id and p.role = 'admin');
  return null;
end;
$$;
revoke execute on function private.unassign_deliveries() from public, anon, authenticated;
create trigger site_members_unassign_deliveries after delete on public.site_members
  for each row execute function private.unassign_deliveries();

-- Into the van: scan the bin. What is in it now is what goes, whatever changed since the booking.
create function public.load_delivery_bin(p_delivery_id uuid, p_bin_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.deliveries;
  v_label public.labels;
  v_bin public.delivery_bins;
  v_item public.items;
  v_stays text;
begin
  select * into v_delivery from public.deliveries where id = p_delivery_id for update;
  if not found or not private.works_delivery(p_delivery_id) then
    raise exception 'This delivery is not yours' using errcode = '42501';
  end if;
  if v_delivery.status <> 'booked' then
    raise exception 'This delivery is closed' using errcode = '22023';
  end if;
  v_label := private.label_by_code(p_bin_code);
  select * into v_bin from public.delivery_bins where delivery_id = v_delivery.id and location_id = v_label.target_id;
  if v_label.target_type is distinct from 'bin' or not found then
    raise exception 'That is not a bin on this delivery' using errcode = '22023', hint = 'wrong_bin';
  end if;
  if v_bin.loaded_at is not null then
    return v_bin.name;
  end if;

  select string_agg(coalesce(nullif(trim(title), ''), 'Unnamed item'), ', ' order by title) into v_stays
  from public.items
  where location_id = v_bin.location_id and removed_at is null
    and (owner_id <> v_delivery.customer_id or status not in ('stored', 'for_sale', 'return_requested')
      or (private.active_booking(id)).id is not null);
  if v_stays is not null then
    raise exception 'Take this out of the bin first, and move it to another place: %', v_stays
      using errcode = '22023', hint = 'stays';
  end if;

  -- Taken out of the bin since the booking: it stays stored.
  for v_item in
    select i.* from public.delivery_items di join public.items i on i.id = di.item_id
    where di.delivery_id = v_delivery.id and di.location_id = v_bin.location_id
      and i.location_id is distinct from v_bin.location_id
    order by i.id for update of i
  loop
    delete from public.delivery_items where delivery_id = v_delivery.id and item_id = v_item.id;
    if v_item.status = 'return_requested' then
      perform private.change_status(v_item, 'stored', 'Taken out of a bin before its delivery');
    end if;
  end loop;
  for v_item in
    select * from public.items where location_id = v_bin.location_id and removed_at is null order by id for update
  loop
    insert into public.delivery_items (delivery_id, item_id, location_id)
    values (v_delivery.id, v_item.id, v_bin.location_id)
    on conflict (delivery_id, item_id) do update set location_id = excluded.location_id;
    perform private.change_status(v_item, 'return_requested', 'Goes with its bin');
    select * into v_item from public.items where id = v_item.id;
    perform private.change_status(v_item, 'ready', 'Loaded for delivery');
  end loop;
  if not exists (
    select 1 from public.delivery_items where delivery_id = v_delivery.id and location_id = v_bin.location_id
  ) then
    raise exception 'That bin is empty' using errcode = '22023';
  end if;
  update public.delivery_bins set loaded_at = now()
  where delivery_id = v_delivery.id and location_id = v_bin.location_id;

  if not exists (select 1 from public.delivery_bins where delivery_id = v_delivery.id and loaded_at is null) then
    insert into public.notifications (user_id, kind, title, body)
    select v_delivery.customer_id, 'delivery_loaded', 'Your delivery is in the van',
      'We are bringing ' || case when count(*) = 1 then 'bin ' else 'bins ' end
        || string_agg(name, ', ' order by name) || ' to ' || v_delivery.address || '.'
    from public.delivery_bins where delivery_id = v_delivery.id;
  end if;
  return v_bin.name;
end;
$$;
revoke execute on function public.load_delivery_bin(uuid, text) from public, anon;
grant execute on function public.load_delivery_bin(uuid, text) to authenticated;

-- At the door: the things are the customer's to keep, and the trip goes on the bill, once.
create function public.complete_delivery(p_delivery_id uuid, p_name text)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_delivery public.deliveries;
  v_item public.items;
begin
  select * into v_delivery from public.deliveries where id = p_delivery_id for update;
  if not found or not private.works_delivery(p_delivery_id) then
    raise exception 'This delivery is not yours' using errcode = '42501';
  end if;
  if v_delivery.status = 'delivered' then
    return v_delivery;
  end if;
  if v_delivery.status <> 'booked' then
    raise exception 'This delivery is closed' using errcode = '22023';
  end if;
  if exists (select 1 from public.delivery_bins where delivery_id = v_delivery.id and loaded_at is null) then
    raise exception 'Scan every bin into the van first' using errcode = '22023';
  end if;
  if nullif(trim(coalesce(p_name, '')), '') is null then
    raise exception 'Ask the customer for their name' using errcode = '22023';
  end if;

  for v_item in
    select i.* from public.delivery_items di join public.items i on i.id = di.item_id
    where di.delivery_id = v_delivery.id and i.status = 'ready'
    order by i.id for update of i
  loop
    perform private.transition_item(v_item.id, 'returned');
    -- This also ends the rent of a bin that is empty now.
    perform private.set_item_custody(v_item.id, null, null);
    update public.labels set retired_at = now() where id = v_item.label_id;
    insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
    values (v_item.id, v_item.label_id, auth.uid(), 'handed_over', v_item.status, 'returned', v_item.location_id,
      'Delivered to the door');
  end loop;

  update public.deliveries
  set status = 'delivered', delivered_at = now(), delivered_by = auth.uid(), received_by = left(trim(p_name), 120)
  where id = v_delivery.id
  returning * into v_delivery;
  if v_delivery.price_cents > 0 then
    perform private.post_ledger(v_delivery.customer_id, 'intake', v_delivery.price_cents,
      'Delivery on ' || to_char(v_delivery.delivery_date, 'FMMonth FMDD'), 'deliveries', v_delivery.id,
      'delivery:' || v_delivery.id::text);
  end if;
  return v_delivery;
end;
$$;
revoke execute on function public.complete_delivery(uuid, text) from public, anon;
grant execute on function public.complete_delivery(uuid, text) to authenticated;

-- As before, but a thing in a bin for delivery is not on the collection shelf: that has its own message.
create or replace function private.notify_item_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(nullif(trim(new.title), ''), 'Your item');
  v_location text;
  v_place text;
begin
  if new.in_own_place then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  -- Arrived: first time in storage, not when it comes back off sale.
  if new.status = 'stored' and (tg_op = 'INSERT' or old.status in ('in_transit', 'expected')) then
    select name into v_location from public.locations where id = new.location_id;
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_arrived', new.id, v_name || ' is stored',
      'It is safe in storage' || coalesce(' in ' || v_location, '') || '. Open the app to sell it or add details.');
  elsif new.status = 'sold' and old.status = 'for_sale' then
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_sold', new.id, v_name || ' sold',
      'Your share comes off your bill. Open the app to see it.');
  elsif new.status = 'ready' and private.active_delivery(new.id) is null then
    select coalesce(nullif(trim(s.address), ''), s.name) into v_place
    from public.locations s where s.id = private.location_site_id(new.location_id);
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_ready', new.id, v_name || ' is ready to collect',
      'It is on the collection shelf' || coalesce(' at ' || v_place, '') || '. Come by in your collection window.');
  end if;
  return new;
end;
$$;

-- Someone who deletes their account leaves no address behind.
create function private.forget_delivery_addresses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.deliveries set address = 'Removed', notes = null, received_by = null where customer_id = new.id;
  return null;
end;
$$;
revoke execute on function private.forget_delivery_addresses() from public, anon, authenticated;
create trigger profiles_forget_delivery_addresses after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.forget_delivery_addresses();
