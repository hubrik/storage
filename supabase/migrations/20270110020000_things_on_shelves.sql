-- Things on shelves. A thing about as big as a bin that does not fit in one can stand straight on a
-- shelf. It has its own label, and its owner pays for it by the month, at its own price. A shelf can
-- hold several customers' things, so the rental is for the thing and not for the shelf.

-- ---------------------------------------------------------------------------
-- Price
-- ---------------------------------------------------------------------------
alter table public.settings
  add column shelf_price_cents integer not null default 1500 check (shelf_price_cents >= 0);
comment on column public.settings.shelf_price_cents is 'A month for one thing that stands straight on a shelf.';
grant update (shelf_price_cents) on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- Rentals of one thing
-- ---------------------------------------------------------------------------
alter table public.rentals
  add column item_id uuid references public.items (id) on delete restrict,
  add constraint rentals_item_on_shelf check ((kind = 'shelf') = (item_id is not null));
comment on column public.rentals.item_id is
  'The thing on a shelf that is paid for. Null for a bin or spot, which is paid for as a whole.';

drop index public.rentals_one_open_per_location;
create unique index rentals_one_open_per_location on public.rentals (location_id)
where ended_at is null and item_id is null;
create unique index rentals_one_open_per_item on public.rentals (item_id) where ended_at is null;
create index rentals_item_idx on public.rentals (item_id) where item_id is not null;

create or replace function private.end_item_rental(p_item_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.rentals set ended_at = greatest(now(), started_at)
  where item_id = p_item_id and ended_at is null;
$$;
revoke execute on function private.end_item_rental(uuid) from public, anon, authenticated;

-- Start paying for a thing on a shelf, or carry on when it only changes shelves. As with bins, one
-- that comes back the same day (or month, when part months are not prorated) is not charged twice.
create or replace function private.ensure_item_rental(p_item_id uuid, p_shelf_id uuid, p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit text;
begin
  -- Things go on the front pick shelf because that suits us, so nobody pays for it.
  if exists (select 1 from public.locations where id = p_shelf_id and zone = 'front') then
    perform private.end_item_rental(p_item_id);
    return;
  end if;
  update public.rentals set location_id = p_shelf_id where item_id = p_item_id and ended_at is null;
  if found then
    return;
  end if;
  select case when prorate_rentals then 'day' else 'month' end into v_unit from public.settings;
  update public.rentals set ended_at = null, location_id = p_shelf_id
  where id = (
    select id from public.rentals
    where item_id = p_item_id and customer_id = p_customer_id
      and date_trunc(v_unit, ended_at at time zone 'America/Vancouver')
        = date_trunc(v_unit, now() at time zone 'America/Vancouver')
    order by ended_at desc
    limit 1
  );
  if found then
    return;
  end if;
  insert into public.rentals (customer_id, location_id, item_id, kind)
  values (p_customer_id, p_shelf_id, p_item_id, 'shelf');
end;
$$;
revoke execute on function private.ensure_item_rental(uuid, uuid, uuid) from public, anon, authenticated;

-- As before, and also for the rental of a thing on a shelf.
create or replace function private.end_empty_rental()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental uuid;
begin
  -- A thing on a shelf has its own rental. It ends when the thing goes anywhere the rental did not.
  if exists (
    select 1 from public.rentals
    where item_id = new.id and ended_at is null and location_id is distinct from new.location_id
  ) then
    perform private.end_item_rental(new.id);
  end if;

  -- Lock the rental first: when the last two things leave at the same moment, the second waits
  -- here and then sees the bin is empty.
  select id into v_rental from public.rentals
  where location_id = old.location_id and item_id is null and ended_at is null
  for update;
  if v_rental is null then
    return null;
  end if;
  if exists (select 1 from public.items where location_id = old.location_id) then
    return null;
  end if;
  update public.rentals set ended_at = greatest(now(), started_at) where id = v_rental;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Putting things on shelves
-- ---------------------------------------------------------------------------

-- What move_item did, and what a shelf costs. `p_rent` is false for the collection shelf: a thing
-- waiting there to be collected is not in storage any more.
create or replace function private.put_item(
  p_item_id uuid,
  p_to_location_id uuid,
  p_new_label_code text,
  p_rent boolean
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_to_kind public.location_kind;
  v_label public.labels;
  v_label_id uuid;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  select kind into v_to_kind from public.locations where id = p_to_location_id;
  if v_to_kind is null then
    raise exception 'No such location' using errcode = 'P0002';
  end if;
  if v_to_kind in ('region', 'site', 'floor') then
    raise exception 'Put the item in a bin, on a shelf or in a spot' using errcode = '22023';
  end if;
  if v_to_kind = 'bin' and v_item.size_category = 'oversized' then
    raise exception 'Oversized items go on a shelf or in a spot, not in a bin' using errcode = '22023';
  end if;
  if v_item.status = 'in_transit' and v_to_kind not in ('bin', 'shelf', 'spot') then
    raise exception 'Store an arriving item in a bin, on a shelf or in a spot first' using errcode = '22023';
  end if;
  if v_item.status not in ('in_transit', 'stored', 'for_sale', 'sold', 'return_requested', 'ready') then
    raise exception 'An item that is % cannot be moved here', v_item.status using errcode = '22023';
  end if;

  v_label_id := v_item.label_id;
  if v_label_id is null and v_to_kind <> 'bin' then
    if p_new_label_code is null then
      raise exception 'This item shares its bin label. Scan a new label for it.' using errcode = 'P0001',
        hint = 'needs_label';
    end if;
    v_label := public.bind_label(p_new_label_code, 'item', v_item.id);
    v_label_id := v_label.id;
  end if;

  if v_to_kind <> 'shelf' then
    perform private.ensure_rental(p_to_location_id, v_item.owner_id);
  elsif p_rent and v_item.status not in ('sold', 'ready') then
    perform private.ensure_item_rental(v_item.id, p_to_location_id, v_item.owner_id);
  else
    perform private.end_item_rental(v_item.id);
  end if;
  if v_item.status = 'in_transit' then
    perform private.transition_item(v_item.id, 'stored');
  end if;
  perform private.set_item_custody(v_item.id, p_to_location_id, v_label_id);

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  select v_item.id, v_label_id, p_to_location_id, auth.uid(), 'item_moved',
    v_item.status, i.status, v_item.location_id, p_to_location_id
  from public.items i where i.id = v_item.id;

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;
revoke execute on function private.put_item(uuid, uuid, text, boolean) from public, anon, authenticated;

create or replace function public.move_item(p_item_id uuid, p_to_location_id uuid, p_new_label_code text default null)
returns public.items
language sql
security definer
set search_path = ''
as $$
  select private.put_item(p_item_id, p_to_location_id, p_new_label_code, true);
$$;

-- As before. A sold thing that was stored on this same shelf is pulled when its rental ends.
create or replace function public.pull_item(p_item_id uuid, p_shelf_code text, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_shelf public.labels;
  v_booking public.collection_bookings;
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
  if v_item.status in ('ready', 'sold') and v_item.location_id = v_shelf.target_id
     and not exists (select 1 from public.rentals where item_id = v_item.id and ended_at is null) then
    return v_item;
  end if;
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is null
     or not ((v_item.status = 'return_requested' and v_booking.customer_id = v_item.owner_id)
             or (v_item.status = 'sold' and v_booking.order_id is not null)) then
    raise exception 'That thing is not booked for collection' using errcode = '22023';
  end if;
  perform private.put_item(v_item.id, v_shelf.target_id, p_new_label_code, false);
  if v_item.status = 'return_requested' then
    select * into v_item from public.items where id = p_item_id for update;
    perform private.change_status(v_item, 'ready', 'Pulled for collection');
  end if;
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- As before, and straight onto a shelf, with a label of its own.
create or replace function public.intake_item(
  p_item_id uuid,
  p_container_code text,
  p_owner_id uuid,
  p_size public.size_category,
  p_title text default null,
  p_item_label_code text default null
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_container public.labels;
  v_item public.items;
  v_label public.labels;
begin
  perform private.require_staff();
  if p_item_id is null then
    raise exception 'The app must give the item an id' using errcode = '22023';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if found then
    if v_item.owner_id <> p_owner_id then
      raise exception 'That item id belongs to another customer' using errcode = '23505';
    end if;
    return v_item; -- replayed from the offline queue
  end if;

  v_container := private.label_by_code(p_container_code);
  if v_container.target_type is null or v_container.target_type not in ('bin', 'shelf', 'spot') then
    raise exception 'Scan a bin, shelf or spot label first' using errcode = '22023';
  end if;
  if v_container.target_type = 'shelf' and p_item_label_code is null then
    raise exception 'On a shelf it needs its own label. Scan a new label for it.' using errcode = 'P0001',
      hint = 'needs_label';
  end if;
  if p_size = 'oversized' and v_container.target_type = 'bin' then
    raise exception 'Oversized items go on a shelf or in a spot, not in a bin' using errcode = '22023';
  end if;

  perform private.ensure_rental(v_container.target_id, p_owner_id);
  perform private.create_item(p_owner_id, 'stored', v_container.target_id, p_size,
    nullif(trim(p_title), ''), p_item_id);
  if v_container.target_type = 'shelf' then
    perform private.ensure_item_rental(p_item_id, v_container.target_id, p_owner_id);
  end if;

  if p_item_label_code is not null then
    v_label := public.bind_label(p_item_label_code, 'item', p_item_id);
  end if;

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    to_status, to_location_id)
  values (p_item_id, coalesce(v_label.id, v_container.id), v_container.target_id, auth.uid(),
    'scanned_into_bin', 'stored', v_container.target_id);

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- As before, and straight onto a shelf.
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
  if v_container.target_type is null or v_container.target_type not in ('bin', 'shelf', 'spot') then
    raise exception 'Scan a bin, shelf or floor spot first' using errcode = '22023';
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

create or replace function public.put_back_item(p_item_id uuid, p_container_code text, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_container public.labels;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status <> 'stored' or v_item.location_id is not null then
    raise exception 'Only a returned thing waiting to be put away can be put back here' using errcode = '22023';
  end if;
  select * into v_container from public.labels
  where code = upper(trim(p_container_code)) and retired_at is null and target_type in ('bin', 'shelf', 'spot');
  if not found then
    raise exception 'Scan a bin, shelf or spot label' using errcode = '22023';
  end if;
  return public.move_item(p_item_id, v_container.target_id, nullif(upper(trim(coalesce(p_new_label_code, ''))), ''));
end;
$$;

create or replace function private.check_item_size()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.size_category = 'oversized' and exists (
    select 1 from public.locations l where l.id = new.location_id and l.kind = 'bin'
  ) then
    raise exception 'An oversized item cannot sit in a bin; move it to a shelf or spot first'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

-- As before. Nobody rents a whole shelf, so it names no owner.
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
begin
  select * into v_label from public.labels where code = private.normalize_label_code(p_code);
  if not found then
    return jsonb_build_object('found', false);
  end if;

  if v_label.target_type = 'item' then
    select * into v_item from public.items where id = v_label.target_id;
  end if;

  if not private.is_staff() then
    -- Owners see their own item; everyone else only learns it is a STOR.IST label.
    if v_label.retired_at is null and v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code,
      'bound', v_label.target_id is not null and v_label.retired_at is null);
  end if;

  if v_label.target_type in ('bin', 'shelf', 'spot') then
    select * into v_loc from public.locations where id = v_label.target_id;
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

-- As before, and says what is on the collection shelf already. A sold thing on a shelf may still be
-- stored there: then its rental is open.
drop function public.pick_list(uuid, date);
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
  label_code text,
  pulled boolean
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
    nullif(concat_ws(', ',
      (select u.name from up u where u.item = bk.id and u.kind = 'floor' limit 1),
      (select u.name from up u where u.item = bk.id and u.kind = 'locker' limit 1)), ''),
    (select u.name from up u where u.item = bk.id and u.kind = 'shelf' limit 1),
    (select u.name from up u where u.item = bk.id and u.depth = 0),
    (select u.kind from up u where u.item = bk.id and u.depth = 0),
    (select lb.code from public.labels lb where lb.id = bk.label_id),
    bk.status not in ('return_requested', 'sold') or (
      bk.status = 'sold'
      and exists (select 1 from up u where u.item = bk.id and u.depth = 0 and u.kind = 'shelf')
      and not exists (select 1 from public.rentals r where r.item_id = bk.id and r.ended_at is null)
    )
  from booked bk
  join public.profiles p on p.id = bk.owner_id
  order by 8 nulls last, 9 nulls last, 10 nulls last, bk.title;
end;
$$;
revoke execute on function public.pick_list(uuid, date) from public, anon;
grant execute on function public.pick_list(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------

create or replace function private.rental_charge(
  p_kind public.rental_kind,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_period date
)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_settings public.settings;
  v_price integer;
  v_period_end date := (p_period + interval '1 month')::date;
  v_from date := greatest((p_started_at at time zone 'America/Vancouver')::date, p_period);
  v_to date := least(coalesce((p_ended_at at time zone 'America/Vancouver')::date + 1, v_period_end), v_period_end);
  v_days integer := greatest(v_to - v_from, 0);
begin
  select * into v_settings from public.settings;
  v_price := case p_kind
    when 'bin' then v_settings.bin_price_cents
    when 'shelf' then v_settings.shelf_price_cents
    else v_settings.oversized_price_cents
  end;
  if v_days = 0 then
    return 0;
  end if;
  if not v_settings.prorate_rentals then
    return v_price;
  end if;
  return round(v_price::numeric * v_days / (v_period_end - p_period))::integer;
end;
$$;

create or replace function public.bill_preview(p_customer_id uuid default null, p_at timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer uuid := coalesce(p_customer_id, auth.uid());
  v_settings public.settings;
  v_period date := date_trunc('month', p_at at time zone 'America/Vancouver')::date;
  v_start timestamptz := v_period::timestamp at time zone 'America/Vancouver';
  v_end timestamptz := (v_period + interval '1 month')::timestamp at time zone 'America/Vancouver';
  v_bins integer;
  v_spots integer;
  v_shelf_things integer;
  v_storage integer;
  v_intake integer;
  v_credit integer;
  v_commission integer;
  v_tax integer;
  v_charges integer;
  v_net_credit integer;
begin
  if v_customer is distinct from auth.uid() and not private.is_staff() then
    raise exception 'Only staff can see another customer''s bill' using errcode = '42501';
  end if;
  select * into v_settings from public.settings;

  select
    count(*) filter (where kind = 'bin' and ended_at is null),
    count(*) filter (where kind = 'oversized' and ended_at is null),
    count(*) filter (where kind = 'shelf' and ended_at is null),
    coalesce(sum(private.rental_charge(kind, started_at, ended_at, v_period)), 0)
  into v_bins, v_spots, v_shelf_things, v_storage
  from public.rentals
  where customer_id = v_customer and started_at < v_end
    and (ended_at is null or (ended_at at time zone 'America/Vancouver')::date >= v_period);

  select
    coalesce(sum(amount) filter (where type = 'intake'), 0),
    coalesce(-sum(amount) filter (where type = 'sale_credit'), 0),
    coalesce(sum(amount) filter (where type = 'commission'), 0)
  into v_intake, v_credit, v_commission
  from public.ledger_entries
  where customer_id = v_customer and created_at >= v_start and created_at < v_end;

  v_tax := round((v_storage + v_intake)::numeric * v_settings.storage_tax_rate_bps / 10000)::integer;
  v_charges := v_storage + v_intake + v_tax;
  v_net_credit := v_credit - v_commission;
  return jsonb_build_object(
    'month_start', v_start,
    'month_end', v_end,
    'bins', v_bins,
    'oversized_spots', v_spots,
    'shelf_things', v_shelf_things,
    'bin_price', v_settings.bin_price_cents,
    'oversized_price', v_settings.oversized_price_cents,
    'shelf_price', v_settings.shelf_price_cents,
    'intake_fee', v_settings.intake_fee_cents,
    'commission_rate_bps', v_settings.commission_rate_bps,
    'storage', v_storage,
    'intake', v_intake,
    'tax', v_tax,
    'charges', v_charges,
    'sales', v_credit,
    'commission', v_commission,
    'credit', v_net_credit,
    'due', greatest(v_charges - v_net_credit, 0),
    'left_over', greatest(v_net_credit - v_charges, 0)
  );
end;
$$;

create or replace function private.build_statement(p_customer_id uuid, p_period date)
returns public.statements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statement public.statements;
  v_settings public.settings;
  v_period_end_at timestamptz := ((p_period + interval '1 month')::timestamp) at time zone 'America/Vancouver';
  v_month text := to_char(p_period, 'YYYY-MM');
  v_month_name text := trim(to_char(p_period, 'FMMonth YYYY'));
  v_rental record;
  v_charge integer;
  v_taxable integer;
  v_carried integer;
  v_balance integer;
begin
  select * into v_statement from public.statements where customer_id = p_customer_id and period = p_period;
  if found then
    return v_statement;
  end if;
  -- One statement build per customer at a time.
  perform 1 from public.profiles where id = p_customer_id for update;
  select * into v_statement from public.statements where customer_id = p_customer_id and period = p_period;
  if found then
    return v_statement;
  end if;
  select * into v_settings from public.settings;

  -- Storage for the month, one entry per bin, spot or thing on a shelf.
  for v_rental in
    select r.id, r.kind, r.started_at, r.ended_at, l.name, i.title
    from public.rentals r
    join public.locations l on l.id = r.location_id
    left join public.items i on i.id = r.item_id
    where r.customer_id = p_customer_id
      and r.started_at < v_period_end_at
      and (r.ended_at is null or (r.ended_at at time zone 'America/Vancouver')::date >= p_period)
  loop
    v_charge := private.rental_charge(v_rental.kind, v_rental.started_at, v_rental.ended_at, p_period);
    if v_charge > 0 then
      perform private.post_ledger(p_customer_id, 'storage', v_charge,
        'Storage: ' || case v_rental.kind
          when 'bin' then 'bin ' || v_rental.name
          when 'shelf' then coalesce(v_rental.title, 'thing') || ' on shelf ' || v_rental.name
          else 'spot ' || v_rental.name
        end || ', ' || v_month_name,
        'rentals', v_rental.id, 'storage:' || v_rental.id::text || ':' || v_month);
    end if;
  end loop;

  -- Tax on storage and intake not yet on a statement (rate is 0 until an accountant confirms).
  if v_settings.storage_tax_rate_bps > 0 then
    select coalesce(sum(e.amount), 0) into v_taxable
    from public.ledger_entries e
    where e.customer_id = p_customer_id and e.type in ('storage', 'intake')
      and not exists (select 1 from public.statement_entries se where se.entry_id = e.id)
      and (e.created_at < v_period_end_at or e.idempotency_key like 'storage:%:' || v_month);
    if v_taxable > 0 then
      perform private.post_ledger(p_customer_id, 'tax',
        round(v_taxable::numeric * v_settings.storage_tax_rate_bps / 10000)::integer,
        'Tax, ' || v_month_name, null, null, 'tax:' || p_customer_id::text || ':' || v_month);
    end if;
  end if;

  -- Unpaid earlier statements are included in this one instead of being charged again.
  select coalesce(sum(amount_due), 0) into v_carried
  from public.statements
  where customer_id = p_customer_id and period < p_period and status in ('due', 'failed');
  update public.statements set status = 'carried_over', next_attempt_at = null
  where customer_id = p_customer_id and period < p_period and status in ('due', 'failed');

  insert into public.statements (customer_id, period, total_charges, credit_applied, amount_due, status)
  values (p_customer_id, p_period, 0, 0, 0, 'settled')
  returning * into v_statement;

  insert into public.statement_entries (statement_id, entry_id)
  select v_statement.id, e.id
  from public.ledger_entries e
  where e.customer_id = p_customer_id
    and not exists (select 1 from public.statement_entries se where se.entry_id = e.id)
    and (e.created_at < v_period_end_at
         or e.idempotency_key like 'storage:%:' || v_month
         or e.idempotency_key = 'tax:' || p_customer_id::text || ':' || v_month);

  -- The balance counts every entry up to the end of the month, plus this month's storage.
  select coalesce(sum(e.amount), 0) into v_balance
  from public.ledger_entries e
  where e.customer_id = p_customer_id
    and (e.created_at < v_period_end_at
         or exists (select 1 from public.statement_entries se where se.entry_id = e.id and se.statement_id = v_statement.id));
  -- A charge still in flight for an earlier statement is not charged again here.
  v_balance := v_balance - (select coalesce(sum(amount_due), 0) from public.statements
    where customer_id = p_customer_id and period < p_period and status = 'processing');

  update public.statements s set
    storage = t.storage,
    intake = t.intake,
    tax = t.tax,
    adjustments = t.adjustments,
    sales = t.sales,
    commission = t.commission,
    total_charges = t.storage + t.intake + t.tax + t.adjustments,
    carried_in = v_carried,
    amount_due = greatest(v_balance, 0),
    credit_applied = greatest(least(t.storage + t.intake + t.tax + t.adjustments + v_carried - greatest(v_balance, 0),
                                    t.storage + t.intake + t.tax + t.adjustments + v_carried), 0),
    status = case when v_balance > 0 then 'due'::public.statement_status else 'settled' end,
    next_attempt_at = case when v_balance > 0 then now() end
  from (
    select
      coalesce(sum(e.amount) filter (where e.type = 'storage'), 0)::integer as storage,
      coalesce(sum(e.amount) filter (where e.type = 'intake'), 0)::integer as intake,
      coalesce(sum(e.amount) filter (where e.type = 'tax'), 0)::integer as tax,
      coalesce(sum(e.amount) filter (where e.type = 'adjustment'), 0)::integer as adjustments,
      coalesce(-sum(e.amount) filter (where e.type = 'sale_credit'), 0)::integer as sales,
      coalesce(sum(e.amount) filter (where e.type = 'commission'), 0)::integer as commission
    from public.statement_entries se join public.ledger_entries e on e.id = se.entry_id
    where se.statement_id = v_statement.id
  ) t
  where s.id = v_statement.id
  returning s.* into v_statement;

  perform private.tell_statement(v_statement);

  return v_statement;
end;
$$;

-- The agreement says what is paid for, so it gets a new version: a published one never changes.
insert into public.legal_documents (kind, version, title, body, draft)
select d.kind, d.version + 1, d.title, n.body, d.draft
from public.legal_documents d
cross join lateral (
  select replace(replace(d.body,
    'for each bin and each large spot you use,',
    'for each bin and each large spot you use, and for each thing that stands on a shelf by itself,'),
    'Storage charges stop when your bin or spot is empty.',
    'Storage charges stop when your bin or spot is empty, or your thing leaves its shelf.') as body
) n
where d.kind = 'agreement'
  and d.version = (select max(l.version) from public.legal_documents l where l.kind = 'agreement')
  and n.body <> d.body;
