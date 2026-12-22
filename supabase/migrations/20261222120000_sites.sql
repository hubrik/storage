-- Several sites, in several cities. Each site has its own time zone, pickup day and collection
-- times, and its own eBay location. Things are collected at the site they are kept at.
--
-- Bills stay on one clock (America/Vancouver): one bill covers a customer's things at every site.

-- ---------------------------------------------------------------------------
-- 1. What a site needs before customers can use it
-- ---------------------------------------------------------------------------
alter table public.locations
  add column timezone text,
  add column pickup_weekday smallint check (pickup_weekday between 0 and 6),
  add column pickup_notice_days smallint check (pickup_notice_days between 0 and 30),
  add column ebay_location_key text check (ebay_location_key ~ '^[A-Za-z0-9_-]{1,36}$'),
  add constraint locations_schedule_on_sites
    check (kind = 'site' or num_nonnulls(timezone, pickup_weekday, pickup_notice_days, ebay_location_key) = 0),
  add constraint locations_pickups_complete
    check (pickup_weekday is null or (timezone is not null and pickup_notice_days is not null));
comment on column public.locations.timezone is 'Sites only, such as America/Vancouver. A site opens to customers once this is set.';
comment on column public.locations.pickup_weekday is 'Sites only. 0 = Sunday … 6 = Saturday. Null: no pickups from this site.';
comment on column public.locations.pickup_notice_days is 'Sites only. How many days ahead a pickup must be booked.';
comment on column public.locations.ebay_location_key is 'Sites only. The key of this site''s inventory location on eBay.';
grant update (timezone, pickup_weekday, pickup_notice_days, ebay_location_key) on public.locations to authenticated;

create or replace function private.check_site_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.timezone is not null
     and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'Unknown time zone %', new.timezone using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.timezone is not null and new.timezone is null then
    raise exception 'A site keeps a time zone once it has one' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_site_timezone() from public, anon, authenticated;
create trigger locations_check_timezone before insert or update of timezone on public.locations
for each row execute function private.check_site_timezone();

-- Sites that exist today keep working as they did. New ones are set up in the back office.
update public.locations l
set timezone = 'America/Vancouver', pickup_weekday = s.pickup_weekday, pickup_notice_days = s.pickup_notice_days
from public.settings s where l.kind = 'site';
-- The first site is the one eBay's `nelson-unit` location was made for.
update public.locations set ebay_location_key = 'nelson-unit'
where id = (select id from public.locations where kind = 'site' order by created_at, id limit 1);

alter table public.settings drop column pickup_weekday, drop column pickup_notice_days;

-- ---------------------------------------------------------------------------
-- 2. Which site a place or a thing is at
-- ---------------------------------------------------------------------------
create or replace function private.location_site_id(p_location_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select l.id, l.parent_id, l.kind from public.locations l where l.id = p_location_id
    union all
    select l.id, l.parent_id, l.kind from up join public.locations l on l.id = up.parent_id
  )
  select id from up where kind = 'site';
$$;
revoke execute on function private.location_site_id(uuid) from public, anon, authenticated;

-- The site a thing is at, or was last at while it has no place. Null when it never had one.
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
     where e.item_id = p_item_id and e.from_location_id is not null
     order by e.occurred_at desc limit 1)));
$$;
revoke execute on function private.item_site_id(uuid) from public, anon, authenticated;

create or replace function private.item_site(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', l.name, 'timezone', l.timezone,
    'address', nullif(trim(l.address), ''), 'city', nullif(trim(l.city), ''),
    'phone', nullif(trim(l.phone), ''), 'email', nullif(trim(l.email), ''))
  from public.locations l where l.id = private.item_site_id(p_item_id);
$$;

-- For its owner: where a thing is kept, so where to collect it.
create or replace function public.item_site(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.item_site(i.id) from public.items i
  where i.id = p_item_id and (i.owner_id = auth.uid() or private.is_staff());
$$;
revoke execute on function public.item_site(uuid) from public, anon;
grant execute on function public.item_site(uuid) to authenticated;

-- The sites open to customers. Everyone signed in may see where they are.
create or replace function public.service_sites()
returns table (
  id uuid,
  name text,
  address text,
  city text,
  timezone text,
  pickup_weekday smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, nullif(trim(l.address), ''), nullif(trim(l.city), ''), l.timezone, l.pickup_weekday
  from public.locations l
  where l.kind = 'site' and l.timezone is not null
  order by l.city nulls last, l.name;
$$;
revoke execute on function public.service_sites() from public, anon;
grant execute on function public.service_sites() to authenticated;

-- Today's date at a site.
create or replace function private.site_today(p_site_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone l.timezone)::date from public.locations l where l.id = p_site_id;
$$;
revoke execute on function private.site_today(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Pickups go to a site, on that site's day
-- ---------------------------------------------------------------------------
alter table public.pickups add column site_id uuid references public.locations (id) on delete restrict;
update public.pickups
set site_id = (select id from public.locations where kind = 'site' order by created_at, id limit 1);
alter table public.pickups alter column site_id set not null;
create index pickups_site_idx on public.pickups (site_id, pickup_date);

drop function public.pickup_dates(integer);
create or replace function public.pickup_dates(p_site_id uuid, p_count integer default 4)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select d::date
  from public.locations s,
    generate_series(
      private.site_today(s.id) + s.pickup_notice_days,
      private.site_today(s.id) + s.pickup_notice_days + 7 * greatest(least(p_count, 12), 1),
      interval '1 day'
    ) d
  where s.id = p_site_id and s.kind = 'site' and extract(dow from d) = s.pickup_weekday
  order by d
  limit greatest(least(p_count, 12), 1);
$$;
revoke execute on function public.pickup_dates(uuid, integer) from public, anon;
grant execute on function public.pickup_dates(uuid, integer) to authenticated;

-- Unchanged except for the site and its pickup day.
drop function public.book_pickup(uuid, date, text, jsonb, text);
create or replace function public.book_pickup(
  p_pickup_id uuid,
  p_site_id uuid,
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
  v_site public.locations;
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

  select * into v_site from public.locations where id = p_site_id and kind = 'site';
  if v_site.id is null or v_site.timezone is null or v_site.pickup_weekday is null then
    raise exception 'We do not pick up there yet. Pick one of the offered locations.' using errcode = '22023';
  end if;
  if p_date is null or extract(dow from p_date) <> v_site.pickup_weekday
     or p_date < private.site_today(v_site.id) + v_site.pickup_notice_days then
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

  insert into public.pickups (id, site_id, customer_id, pickup_date, address, notes)
  values (p_pickup_id, v_site.id, auth.uid(), p_date, trim(p_address), nullif(trim(coalesce(p_notes, '')), ''))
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
revoke execute on function public.book_pickup(uuid, uuid, date, text, jsonb, text) from public, anon;
grant execute on function public.book_pickup(uuid, uuid, date, text, jsonb, text) to authenticated;

drop function private.local_today();

-- ---------------------------------------------------------------------------
-- 4. Collection times belong to a site, and only its things are collected then
-- ---------------------------------------------------------------------------
alter table public.collection_windows add column site_id uuid references public.locations (id) on delete restrict;
update public.collection_windows
set site_id = (select id from public.locations where kind = 'site' order by created_at, id limit 1);
alter table public.collection_windows alter column site_id set not null;
create index collection_windows_site_idx on public.collection_windows (site_id, starts_at);

create or replace function private.check_window_site()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.site_id is distinct from old.site_id then
    raise exception 'A collection time stays at its site' using errcode = '22023';
  end if;
  if not exists (select 1 from public.locations l
                 where l.id = new.site_id and l.kind = 'site' and l.timezone is not null) then
    raise exception 'Set the site''s time zone in Locations first' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_window_site() from public, anon, authenticated;
create trigger collection_windows_check_site before insert or update of site_id on public.collection_windows
for each row execute function private.check_window_site();

-- Upcoming times at the site a thing is kept at, with the spots left in each.
drop function public.collection_slots();
create or replace function public.collection_slots(p_item_id uuid)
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
    and w.site_id = (select private.item_site_id(i.id) from public.items i
                     where i.id = p_item_id and (i.owner_id = auth.uid() or private.is_staff()))
  order by w.starts_at;
$$;
revoke execute on function public.collection_slots(uuid) from public, anon;
grant execute on function public.collection_slots(uuid) to authenticated;

-- Unchanged except that every thing must be at the site of the chosen time.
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
    if private.item_site_id(v_item.id) is distinct from v_window.site_id then
      raise exception 'That thing is at another location. Pick one of the offered times.' using errcode = '22023';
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

-- Unchanged except that the new time must be at the same site.
create or replace function public.move_collection(p_booking_id uuid, p_window_id uuid)
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.collection_bookings;
  v_window public.collection_windows;
begin
  -- Window first, then booking: the same order as book_collection.
  select * into v_window from public.collection_windows where id = p_window_id for update;
  select * into v_booking from public.collection_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.customer_id is distinct from auth.uid() then
    raise exception 'That is not your booking' using errcode = '42501';
  end if;
  if v_booking.status <> 'booked' then
    raise exception 'That booking is no longer open' using errcode = '22023';
  end if;
  if v_booking.window_id = p_window_id then
    return v_booking;
  end if;
  if v_window.id is null or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  if v_window.site_id is distinct from
     (select w.site_id from public.collection_windows w where w.id = v_booking.window_id) then
    raise exception 'That time is at another location. Pick one of the offered times.' using errcode = '22023';
  end if;
  if (select count(*) from public.collection_bookings b where b.window_id = v_window.id and b.status <> 'cancelled')
     >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;
  update public.collection_bookings set window_id = v_window.id where id = v_booking.id returning * into v_booking;
  return v_booking;
end;
$$;

-- The same for buyers.
drop function public.buyer_collection_slots();
create or replace function public.buyer_collection_slots(p_token uuid)
returns table (window_id uuid, starts_at timestamptz, ends_at timestamptz, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.starts_at, w.ends_at,
    (w.capacity - (select count(*) from public.collection_bookings b where b.window_id = w.id and b.status <> 'cancelled'))::integer
  from public.collection_windows w
  where w.starts_at > now() and private.is_service()
    and w.site_id = (select private.item_site_id(o.item_id) from public.orders o where o.buyer_token = p_token)
    and w.capacity > (select count(*) from public.collection_bookings b where b.window_id = w.id and b.status <> 'cancelled')
  order by w.starts_at
$$;
revoke execute on function public.buyer_collection_slots(uuid) from public, anon, authenticated;
grant execute on function public.buyer_collection_slots(uuid) to service_role;

create or replace function public.book_buyer_collection(p_token uuid, p_window_id uuid)
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_window public.collection_windows;
  v_booking public.collection_bookings;
begin
  if not private.is_service() then
    raise exception 'Only the shop books collection times' using errcode = '42501';
  end if;
  select * into v_order from public.orders where buyer_token = p_token for update;
  if not found or v_order.status <> 'paid' then
    raise exception 'No order to collect' using errcode = '22023';
  end if;
  select * into v_window from public.collection_windows where id = p_window_id for update;
  if not found or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  if private.item_site_id(v_order.item_id) is distinct from v_window.site_id then
    raise exception 'That time is at another location. Pick one of the offered times.' using errcode = '22023';
  end if;
  select * into v_booking from public.collection_bookings where order_id = v_order.id and status = 'booked';
  if found then
    if v_booking.window_id = p_window_id then
      return v_booking;
    end if;
    -- Moving to another time.
    update public.collection_bookings set status = 'cancelled' where id = v_booking.id;
  end if;
  if (select count(*) from public.collection_bookings b where b.window_id = v_window.id and b.status <> 'cancelled')
     >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;
  insert into public.collection_bookings (window_id, order_id) values (v_window.id, v_order.id)
  returning * into v_booking;
  insert into public.collection_booking_items (booking_id, item_id) values (v_booking.id, v_order.item_id);
  return v_booking;
end;
$$;

-- What to pull at one site on one of its days.
drop function public.pick_list(date);
create or replace function public.pick_list(p_site_id uuid, p_date date)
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
      and w.site_id = p_site_id
      and (w.starts_at at time zone (select s.timezone from public.locations s where s.id = w.site_id))::date = p_date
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
revoke execute on function public.pick_list(uuid, date) from public, anon;
grant execute on function public.pick_list(uuid, date) to authenticated;

-- Unchanged except for the time zone the times are in.
create or replace function public.handover_check(p_item_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_booking public.collection_bookings;
  v_order public.orders;
  v_window public.collection_windows;
begin
  perform private.require_staff();
  v_item := private.item_by_label(p_item_code);
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is null then
    raise exception 'This thing has no collection booked' using errcode = '42501', hint = 'not_booked';
  end if;
  if not ((v_item.status = 'ready' and v_booking.customer_id = v_item.owner_id)
          or (v_item.status = 'sold' and v_booking.order_id is not null)) then
    raise exception 'That thing is % and cannot be handed over', v_item.status using errcode = '22023';
  end if;
  select * into v_window from public.collection_windows where id = v_booking.window_id;
  select * into v_order from public.orders where id = v_booking.order_id;
  return jsonb_build_object(
    'item_id', v_item.id,
    'title', v_item.title,
    'for_name', case when v_order.id is not null then v_order.buyer_name
      else (select p.full_name from public.profiles p where p.id = v_item.owner_id) end,
    'buyer', v_order.id is not null,
    -- Shop and eBay buyers paid online; Facebook buyers pay here.
    'amount_due', case when v_order.channel = 'facebook' then v_order.sale_price else 0 end,
    'starts_at', v_window.starts_at,
    'ends_at', v_window.ends_at,
    'timezone', (select l.timezone from public.locations l where l.id = v_window.site_id),
    'photo_path', (select ph.storage_path from public.item_photos ph where ph.item_id = v_item.id
      order by ph.kind = 'customer_pre', ph.created_at desc limit 1)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Moving things between sites
-- ---------------------------------------------------------------------------
-- A thing booked for collection stays at that site, or its owner or buyer would come to the
-- wrong place. A thing for sale that moves is listed again, as its listings name the city.
create or replace function private.item_changed_site(p_item_id uuid, p_site_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booked_at uuid;
begin
  select w.site_id into v_booked_at from public.collection_windows w
  where w.id = (private.active_booking(p_item_id)).window_id;
  if v_booked_at is not null and v_booked_at is distinct from p_site_id then
    raise exception '% is booked for collection at %. It has to stay there.',
      coalesce((select nullif(trim(i.title), '') from public.items i where i.id = p_item_id), 'That thing'),
      (select l.name from public.locations l where l.id = v_booked_at)
      using errcode = '22023', hint = 'booked_elsewhere';
  end if;
  update public.listings
  set version = version + 1, status = 'pending', attempts = 0, next_attempt_at = null
  where item_id = p_item_id and goal = 'listed';
end;
$$;
revoke execute on function private.item_changed_site(uuid, uuid) from public, anon, authenticated;

create or replace function private.item_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_to uuid := private.location_site_id(new.location_id);
begin
  if v_to is not null and v_to is distinct from private.location_site_id(old.location_id) then
    perform private.item_changed_site(new.id, v_to);
  end if;
  return new;
end;
$$;
revoke execute on function private.item_moved() from public, anon, authenticated;
create trigger items_moved after update of location_id on public.items
for each row when (new.location_id is not null and new.location_id is distinct from old.location_id)
execute function private.item_moved();

-- The same for everything in a bin (or on a shelf) that moves.
create or replace function private.location_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_to uuid := private.location_site_id(new.parent_id);
begin
  if v_to is not distinct from private.location_site_id(old.parent_id) then
    return new;
  end if;
  perform private.item_changed_site(i.id, v_to)
  from public.items i
  where i.location_id in (
    with recursive down as (
      select new.id as id
      union all
      select l.id from public.locations l join down on l.parent_id = down.id
    )
    select id from down);
  return new;
end;
$$;
revoke execute on function private.location_moved() from public, anon, authenticated;
create trigger locations_moved after update of parent_id on public.locations
for each row when (new.parent_id is distinct from old.parent_id)
execute function private.location_moved();

-- ---------------------------------------------------------------------------
-- 6. Selling: the cities with things for sale, and each listing's city and eBay location
-- ---------------------------------------------------------------------------
create view public.storefront_cities as
select distinct pickup_city as city from public.storefront_items where pickup_city is not null;
comment on view public.storefront_cities is 'Public: the cities the shop has things in.';
revoke all on public.storefront_cities from anon, authenticated;
grant select on public.storefront_cities to anon, authenticated;

-- Unchanged except for the city and eBay location of the site each thing is at.
drop function public.claim_listing_work(public.sales_channel, integer);
create or replace function public.claim_listing_work(p_channel public.sales_channel, p_limit integer default 25)
returns table (
  listing_id uuid,
  item_id uuid,
  goal public.listing_goal,
  version integer,
  external_id text,
  offer_id text,
  title text,
  description text,
  price integer,
  size_category public.size_category,
  photos text[],
  city text,
  ebay_location_key text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  if not private.is_service() then
    raise exception 'Only the sync job claims listing work' using errcode = '42501';
  end if;
  for v_listing in
    select l.* from public.listings l
    where l.channel = p_channel and l.status = 'pending'
      and (l.next_attempt_at is null or l.next_attempt_at <= now())
    order by l.updated_at
    limit greatest(p_limit, 0)
    for update skip locked
  loop
    update public.listings set next_attempt_at = now() + interval '5 minutes' where id = v_listing.id;
    return query
    select v_listing.id, i.id, v_listing.goal, v_listing.version, v_listing.external_id, v_listing.offer_id,
      i.title, i.description, i.list_price, i.size_category,
      coalesce((select array_agg(p.storage_path order by p.kind desc, p.created_at) from public.item_photos p
        where p.item_id = i.id and p.published_at is not null), '{}'),
      nullif(trim(s.city), ''), s.ebay_location_key
    from public.items i
    left join public.locations s on s.id = private.item_site_id(i.id)
    where i.id = v_listing.item_id;
  end loop;
end;
$$;
revoke execute on function public.claim_listing_work(public.sales_channel, integer) from public, anon, authenticated;
grant execute on function public.claim_listing_work(public.sales_channel, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Messages that named one unit or Nelson. Otherwise unchanged.
-- ---------------------------------------------------------------------------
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
  elsif new.status = 'ready' then
    select coalesce(nullif(trim(s.address), ''), s.name) into v_place
    from public.locations s where s.id = private.location_site_id(new.location_id);
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_ready', new.id, v_name || ' is ready to collect',
      'It is on the collection shelf' || coalesce(' at ' || v_place, '') || '. Come by in your collection window.');
  end if;
  return new;
end;
$$;

create or replace function public.cancel_order(p_order_id uuid, p_refund_id text, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item public.items;
  v_owner public.profiles;
  v_booking uuid;
  v_returning boolean;
  v_title text;
  v_available timestamptz;
begin
  if not private.is_service() then
    raise exception 'Only the order service cancels orders' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'No such order' using errcode = '22023';
  end if;
  if v_order.status = 'refunded' then
    return v_order;
  end if;
  v_returning := v_order.status = 'handed_over';
  if v_returning and now() > v_order.return_window_ends_at then
    raise exception 'The return window for this order has ended' using errcode = '22023', hint = 'window_ended';
  end if;
  select * into v_item from public.items where id = v_order.item_id for update;
  v_title := coalesce(nullif(trim(v_item.title), ''), 'item');

  -- Reverse the owner's credit and the commission (same keys as a cancel: one reversal per order).
  -- Each reversal counts from the same day as the credit it cancels, so the two always net to zero.
  select available_at into v_available from public.ledger_entries
  where idempotency_key = 'sale:' || v_order.id::text;
  perform private.post_ledger(v_item.owner_id, 'sale_credit', v_order.sale_price,
    case when v_returning then 'Returned by the buyer: ' else 'Sale cancelled: ' end || v_title,
    'orders', v_order.id, 'sale-cancel:' || v_order.id::text, v_available);
  perform private.post_ledger(v_item.owner_id, 'commission',
    -(select amount from public.ledger_entries where idempotency_key = 'commission:' || v_order.id::text),
    'Commission returned: ' || v_title, 'orders', v_order.id, 'commission-cancel:' || v_order.id::text, v_available);

  if v_returning then
    -- Back in storage for its owner; staff relabel it and scan it into a bin.
    perform private.change_status(v_item, 'stored', 'Returned by the buyer: ' || left(p_reason, 200));
    select * into v_owner from public.profiles where id = v_item.owner_id;
    if v_owner.email is not null then
      insert into public.emails (to_email, to_name, subject, body, order_id)
      values (v_owner.email, v_owner.full_name, v_title || ' was returned',
        'The buyer returned ' || v_title || ' within the return window and has been refunded, so the '
        || private.money(v_order.sale_price) || ' sale no longer counts towards your bill. '
        || 'It is back in storage, and you can put it up for sale again in the app.'
        || E'\n\n' || 'Storage.ai',
        v_order.id);
    end if;
  else
    select b.id into v_booking from public.collection_bookings b where b.order_id = v_order.id and b.status = 'booked';
    if v_booking is not null then
      update public.collection_bookings set status = 'cancelled' where id = v_booking;
    end if;
    if v_item.status = 'sold' then
      perform private.change_status(v_item, 'for_sale', 'Order cancelled and refunded');
    end if;
  end if;

  update public.orders set status = 'refunded', refunded_at = now(), refund_reason = left(p_reason, 300),
    stripe_refund_id = p_refund_id, returned_at = case when v_returning then now() end
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;
