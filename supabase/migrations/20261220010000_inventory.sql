-- Phase 1: inventory core and labels.
-- settings, labels, rentals, items, item_photos, scan_events; transition_item and the scan RPCs.

-- ---------------------------------------------------------------------------
-- Settings: one row of prices and rules, editable by admins
-- ---------------------------------------------------------------------------
create table public.settings (
  id boolean primary key default true check (id),
  bin_price_cents integer not null default 1500 check (bin_price_cents >= 0),
  oversized_price_cents integer not null default 3000 check (oversized_price_cents >= 0),
  intake_fee_cents integer not null default 300 check (intake_fee_cents >= 0),
  commission_rate_bps integer not null default 3000 check (commission_rate_bps between 0 and 10000),
  payout_minimum_cents integer not null default 2500 check (payout_minimum_cents >= 0),
  return_window_days integer not null default 14 check (return_window_days >= 0),
  prorate_rentals boolean not null default true,
  storage_tax_rate_bps integer not null default 0 check (storage_tax_rate_bps between 0 and 10000),
  sales_tax_rate_bps integer not null default 0 check (sales_tax_rate_bps between 0 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.settings is 'Prices and rules. Exactly one row. Code reads these, never constants.';

insert into public.settings default values;

create trigger settings_set_updated_at
before update on public.settings
for each row execute function private.set_updated_at();

alter table public.settings enable row level security;

create policy "Signed-in people read settings"
on public.settings for select to authenticated using (true);

create policy "Admins change settings"
on public.settings for update to authenticated
using ((select private.is_admin())) with check ((select private.is_admin()));

revoke all on public.settings from anon, authenticated;
grant select on public.settings to authenticated;
grant update (
  bin_price_cents, oversized_price_cents, intake_fee_cents, commission_rate_bps,
  payout_minimum_cents, return_window_days, prorate_rentals, storage_tax_rate_bps, sales_tax_rate_bps
) on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- Labels
-- ---------------------------------------------------------------------------
create type public.label_target as enum ('bin', 'item', 'bag', 'shelf', 'spot');

create table public.label_batches (
  id uuid primary key default gen_random_uuid(),
  label_count integer not null check (label_count between 1 and 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  batch_id uuid references public.label_batches (id) on delete set null,
  target_type public.label_target,
  target_id uuid,
  assigned_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint labels_bound_together check (
    (target_type is null and target_id is null and assigned_at is null)
    or (target_type is not null and target_id is not null and assigned_at is not null)
  )
);
comment on table public.labels is 'Printed QR labels. Unbound until first scanned onto a bin, item, bag, shelf or spot.';
comment on column public.labels.code is 'Short random code; the QR encodes https://<domain>/l/<code>.';

create unique index labels_one_active_per_target on public.labels (target_type, target_id)
  where retired_at is null and target_id is not null;
create index labels_batch_idx on public.labels (batch_id);

create trigger labels_set_updated_at before update on public.labels
for each row execute function private.set_updated_at();
create trigger label_batches_set_updated_at before update on public.label_batches
for each row execute function private.set_updated_at();

-- 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
create or replace function private.random_label_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea := extensions.gen_random_bytes(8);
  result text := '';
begin
  for i in 0..7 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return result;
end;
$$;

-- Accept a bare code or a scanned URL ending in /l/<code>.
create or replace function private.normalize_label_code(p_input text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(trim(coalesce(p_input, '')), '^.*/l/', ''));
$$;

-- ---------------------------------------------------------------------------
-- Items
-- ---------------------------------------------------------------------------
create type public.item_status as enum (
  'expected', 'in_transit', 'stored', 'for_sale', 'sold',
  'handed_over', 'return_requested', 'ready', 'returned'
);
create type public.size_category as enum ('small', 'medium', 'large', 'oversized');

create table public.items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  location_id uuid references public.locations (id) on delete restrict,
  label_id uuid unique references public.labels (id) on delete set null,
  status public.item_status not null,
  size_category public.size_category,
  title text,
  description text,
  floor_price integer check (floor_price is null or floor_price >= 0),
  list_price integer check (list_price is null or list_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint items_list_at_or_above_floor check (
    list_price is null or floor_price is null or list_price >= floor_price
  )
);
comment on column public.items.label_id is 'Null while a small item shares its bin''s label.';
comment on column public.items.floor_price is 'Cents. The lowest price the owner accepts.';
comment on column public.items.list_price is 'Cents. The asking price.';

create index items_owner_idx on public.items (owner_id);
create index items_location_idx on public.items (location_id);
create index items_status_idx on public.items (status);
create index items_search_idx on public.items
  using gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(description, '')));

create trigger items_set_updated_at before update on public.items
for each row execute function private.set_updated_at();

-- Allowed status transitions, exactly as in docs/build-plan.md. A null from_status is a new item.
create table private.item_transitions (
  from_status public.item_status,
  to_status public.item_status not null,
  unique nulls not distinct (from_status, to_status)
);
insert into private.item_transitions (from_status, to_status) values
  (null, 'expected'),
  ('expected', 'in_transit'),
  (null, 'in_transit'),
  ('in_transit', 'stored'),
  (null, 'stored'),
  ('stored', 'for_sale'),
  ('for_sale', 'stored'),
  ('for_sale', 'sold'),
  ('sold', 'handed_over'),
  ('sold', 'for_sale'),
  ('stored', 'return_requested'),
  ('for_sale', 'return_requested'),
  ('return_requested', 'ready'),
  ('ready', 'returned');

create or replace function private.transition_allowed(
  p_from public.item_status,
  p_to public.item_status
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.item_transitions t
    where t.from_status is not distinct from p_from and t.to_status = p_to
  );
$$;

-- Status and location may only change inside transition_item and the scan RPCs,
-- which set these transaction-local flags. Everything else is refused, so no
-- status change or custody change can skip the rules or the scan trail.
create or replace function private.guard_item_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('storage.item_write', true), '') <> 'on' then
      raise exception 'Create items through an RPC' using errcode = '42501';
    end if;
    if not private.transition_allowed(null, new.status) then
      raise exception 'A new item cannot start as %', new.status using errcode = '22023';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status
     and coalesce(current_setting('storage.transition', true), '') <> 'on' then
    raise exception 'Change item status through transition_item' using errcode = '42501';
  end if;
  if (new.location_id is distinct from old.location_id or new.label_id is distinct from old.label_id)
     and coalesce(current_setting('storage.custody', true), '') <> 'on' then
    raise exception 'Move items through a scan RPC' using errcode = '42501';
  end if;
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Item owner cannot change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger items_guard
before insert or update on public.items
for each row execute function private.guard_item_changes();

-- ---------------------------------------------------------------------------
-- Item photos
-- ---------------------------------------------------------------------------
create type public.photo_kind as enum ('customer_pre', 'door_verification', 'intake', 'listing');

create table public.item_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete cascade,
  storage_path text not null unique,
  kind public.photo_kind not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index item_photos_item_idx on public.item_photos (item_id);

create trigger item_photos_set_updated_at before update on public.item_photos
for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Scan events: append-only custody trail
-- ---------------------------------------------------------------------------
create type public.scan_action as enum (
  'label_bound',
  'created',
  'scanned_into_bin',
  'bin_moved',
  'moved_with_bin',
  'item_moved',
  'status_changed'
);

create table public.scan_events (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.items (id) on delete cascade,
  label_id uuid references public.labels (id) on delete set null,
  subject_location_id uuid references public.locations (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  action public.scan_action not null,
  from_status public.item_status,
  to_status public.item_status,
  from_location_id uuid references public.locations (id) on delete set null,
  to_location_id uuid references public.locations (id) on delete set null,
  photo_id uuid references public.item_photos (id) on delete set null,
  note text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.scan_events.subject_location_id is 'The bin or location the action was about, e.g. the bin that moved.';

create index scan_events_item_idx on public.scan_events (item_id, occurred_at desc);
create index scan_events_subject_idx on public.scan_events (subject_location_id, occurred_at desc);

create or replace function private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;

create trigger scan_events_append_only
before update or delete on public.scan_events
for each row execute function private.forbid_change();

-- ---------------------------------------------------------------------------
-- Rentals: what a customer is billed for
-- ---------------------------------------------------------------------------
create type public.rental_kind as enum ('bin', 'oversized');

create table public.rentals (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  location_id uuid not null references public.locations (id) on delete restrict,
  kind public.rental_kind not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rentals_end_after_start check (ended_at is null or ended_at >= started_at)
);
create unique index rentals_one_open_per_location on public.rentals (location_id) where ended_at is null;
create index rentals_customer_idx on public.rentals (customer_id);

create trigger rentals_set_updated_at before update on public.rentals
for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Core functions
-- ---------------------------------------------------------------------------

-- The single place item status changes. Callers check permissions first.
create or replace function private.transition_item(p_item_id uuid, p_to public.item_status)
returns public.item_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from public.item_status;
begin
  select status into v_from from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_from = p_to then
    return v_from;
  end if;
  if not private.transition_allowed(v_from, p_to) then
    raise exception 'An item cannot go from % to %', v_from, p_to using errcode = '22023';
  end if;
  perform set_config('storage.transition', 'on', true);
  update public.items set status = p_to where id = p_item_id;
  perform set_config('storage.transition', '', true);
  return v_from;
end;
$$;
revoke all on function private.transition_item(uuid, public.item_status) from public, anon, authenticated;

-- Create an item. Internal: intake and pickup RPCs call it.
create or replace function private.create_item(
  p_owner_id uuid,
  p_status public.item_status,
  p_location_id uuid default null,
  p_size public.size_category default null,
  p_title text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.profiles where id = p_owner_id and role = 'customer') then
    raise exception 'Items belong to customers' using errcode = '22023';
  end if;
  perform set_config('storage.item_write', 'on', true);
  insert into public.items (owner_id, status, location_id, size_category, title)
  values (p_owner_id, p_status, p_location_id, p_size, p_title)
  returning id into v_id;
  perform set_config('storage.item_write', '', true);
  insert into public.scan_events (item_id, actor_id, action, to_status, to_location_id)
  values (v_id, auth.uid(), 'created', p_status, p_location_id);
  return v_id;
end;
$$;
revoke all on function private.create_item(uuid, public.item_status, uuid, public.size_category, text)
  from public, anon, authenticated;

-- Set an item's location and/or label inside a scan RPC.
create or replace function private.set_item_custody(p_item_id uuid, p_location_id uuid, p_label_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('storage.custody', 'on', true);
  update public.items set location_id = p_location_id, label_id = p_label_id where id = p_item_id;
  perform set_config('storage.custody', '', true);
end;
$$;
revoke all on function private.set_item_custody(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.require_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() then
    raise exception 'Only staff can do this' using errcode = '42501';
  end if;
end;
$$;

-- Find a label by code, locked for update.
create or replace function private.label_by_code(p_code text)
returns public.labels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
begin
  select * into v_label from public.labels
  where code = private.normalize_label_code(p_code) and retired_at is null
  for update;
  if not found then
    raise exception 'Unknown label %', private.normalize_label_code(p_code) using errcode = 'P0002';
  end if;
  return v_label;
end;
$$;

-- The location kind a label target must have.
create or replace function private.label_target_kind(p_target public.label_target)
returns public.location_kind
language sql
immutable
set search_path = ''
as $$
  select case p_target
    when 'bin' then 'bin'::public.location_kind
    when 'shelf' then 'shelf'::public.location_kind
    when 'spot' then 'spot'::public.location_kind
  end;
$$;

-- ---------------------------------------------------------------------------
-- RPCs (staff)
-- ---------------------------------------------------------------------------

-- Generate a batch of unbound labels for printing.
create or replace function public.create_label_batch(p_count integer)
returns public.label_batches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.label_batches;
  v_made integer := 0;
begin
  perform private.require_staff();
  if p_count is null or p_count < 1 or p_count > 500 then
    raise exception 'Print between 1 and 500 labels at a time' using errcode = '22023';
  end if;
  insert into public.label_batches (label_count, created_by) values (p_count, auth.uid()) returning * into v_batch;
  while v_made < p_count loop
    insert into public.labels (code, batch_id) values (private.random_label_code(), v_batch.id)
    on conflict (code) do nothing;
    if found then
      v_made := v_made + 1;
    end if;
  end loop;
  return v_batch;
end;
$$;

-- Bind a fresh label to a bin, shelf, spot, item or bag the first time it is scanned.
create or replace function public.bind_label(p_code text, p_target_type public.label_target, p_target_id uuid)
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
  perform private.require_staff();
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

  -- A replacement label retires the old one.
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

-- Open a rental for a bin or spot the first time it holds a customer's things,
-- and refuse to mix customers in one bin.
create or replace function private.ensure_rental(p_location_id uuid, p_customer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental public.rentals;
  v_kind public.location_kind;
begin
  select kind into v_kind from public.locations where id = p_location_id;
  if v_kind not in ('bin', 'spot') then
    return null;
  end if;
  select * into v_rental from public.rentals
  where location_id = p_location_id and ended_at is null
  for update;
  if found then
    if v_rental.customer_id <> p_customer_id then
      raise exception 'This % belongs to another customer', v_kind using errcode = '23514';
    end if;
    return v_rental.id;
  end if;
  insert into public.rentals (customer_id, location_id, kind)
  values (p_customer_id, p_location_id, case v_kind when 'bin' then 'bin' else 'oversized' end::public.rental_kind)
  returning id into v_rental.id;
  return v_rental.id;
end;
$$;

-- Scan a bin label, then an item: the item goes into that bin.
-- p_item_id identifies the item (from its own label or from the intake screen).
create or replace function public.scan_item_into_bin(p_bin_code text, p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin_label public.labels;
  v_item public.items;
  v_from_status public.item_status;
begin
  perform private.require_staff();
  v_bin_label := private.label_by_code(p_bin_code);
  if v_bin_label.target_type is distinct from 'bin' then
    raise exception 'Scan a bin label first' using errcode = '22023';
  end if;

  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.size_category = 'oversized' then
    raise exception 'Oversized items go in a spot, not a bin' using errcode = '22023';
  end if;
  if v_item.status not in ('in_transit', 'stored', 'for_sale', 'return_requested') then
    raise exception 'An item that is % cannot go into a bin', v_item.status using errcode = '22023';
  end if;

  perform private.ensure_rental(v_bin_label.target_id, v_item.owner_id);

  v_from_status := v_item.status;
  if v_item.status = 'in_transit' then
    perform private.transition_item(v_item.id, 'stored');
  end if;
  perform private.set_item_custody(v_item.id, v_bin_label.target_id, v_item.label_id);

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  select v_item.id, coalesce(v_item.label_id, v_bin_label.id), v_bin_label.target_id, auth.uid(),
    'scanned_into_bin', v_from_status, i.status, v_item.location_id, i.location_id
  from public.items i where i.id = v_item.id;

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- Scan a bin, then a shelf: the bin and everything in it moves to the shelf.
create or replace function public.move_bin_to_shelf(p_bin_code text, p_shelf_code text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin_label public.labels;
  v_shelf_label public.labels;
  v_from uuid;
  v_moved integer;
begin
  perform private.require_staff();
  v_bin_label := private.label_by_code(p_bin_code);
  v_shelf_label := private.label_by_code(p_shelf_code);
  if v_bin_label.target_type is distinct from 'bin' then
    raise exception 'Scan a bin label first' using errcode = '22023';
  end if;
  if v_shelf_label.target_type is distinct from 'shelf' then
    raise exception 'Then scan a shelf label' using errcode = '22023';
  end if;

  select parent_id into v_from from public.locations where id = v_bin_label.target_id for update;
  if v_from = v_shelf_label.target_id then
    return 0;
  end if;
  update public.locations set parent_id = v_shelf_label.target_id where id = v_bin_label.target_id;

  insert into public.scan_events (label_id, subject_location_id, actor_id, action, from_location_id, to_location_id)
  values (v_bin_label.id, v_bin_label.target_id, auth.uid(), 'bin_moved', v_from, v_shelf_label.target_id);

  -- One event per item, so each item's history shows the move.
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, to_location_id)
  select i.id, coalesce(i.label_id, v_bin_label.id), v_bin_label.target_id, auth.uid(), 'moved_with_bin',
    i.status, i.status, v_from, v_shelf_label.target_id
  from public.items i where i.location_id = v_bin_label.target_id;
  get diagnostics v_moved = row_count;
  return v_moved;
end;
$$;

-- Move one item to any location: another bin, a spot, a shelf (such as the front pick shelf).
-- A small item that leaves its bin for somewhere that is not a bin needs its own label.
create or replace function public.move_item(p_item_id uuid, p_to_location_id uuid, p_new_label_code text default null)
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
  if v_to_kind in ('region', 'site') then
    raise exception 'Put the item in a bin, on a shelf or in a spot' using errcode = '22023';
  end if;
  if v_to_kind = 'bin' and v_item.size_category = 'oversized' then
    raise exception 'Oversized items go in a spot, not a bin' using errcode = '22023';
  end if;
  if v_item.status = 'in_transit' and v_to_kind not in ('bin', 'spot') then
    raise exception 'Store an arriving item in a bin or spot first' using errcode = '22023';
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

  perform private.ensure_rental(p_to_location_id, v_item.owner_id);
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

-- What is this label? Staff see the target; anyone else gets only whether it is in use.
create or replace function public.lookup_label(p_code text)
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
    -- Owners see their own item; everyone else only learns it is a Storage.ai label.
    if v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code, 'bound', v_label.target_id is not null);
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
    'status', v_item.status
  );
end;
$$;

grant execute on function
  public.create_label_batch(integer),
  public.bind_label(text, public.label_target, uuid),
  public.scan_item_into_bin(text, uuid),
  public.move_bin_to_shelf(text, text),
  public.move_item(uuid, uuid, text),
  public.lookup_label(text)
to authenticated;
revoke execute on function
  public.create_label_batch(integer),
  public.bind_label(text, public.label_target, uuid),
  public.scan_item_into_bin(text, uuid),
  public.move_bin_to_shelf(text, text),
  public.move_item(uuid, uuid, text),
  public.lookup_label(text)
from anon, public;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.label_batches enable row level security;
alter table public.labels enable row level security;
alter table public.items enable row level security;
alter table public.item_photos enable row level security;
alter table public.scan_events enable row level security;
alter table public.rentals enable row level security;

-- Labels and batches: staff only. Writes go through RPCs.
create policy "Staff read label batches" on public.label_batches for select to authenticated
using ((select private.is_staff()));
create policy "Staff read labels" on public.labels for select to authenticated
using ((select private.is_staff()));

-- Items: owners see their own; staff see all. Writes go through RPCs; staff may edit
-- the descriptive columns directly in the back office.
create policy "Owners and staff read items" on public.items for select to authenticated
using (owner_id = (select auth.uid()) or (select private.is_staff()));
create policy "Staff edit item details" on public.items for update to authenticated
using ((select private.is_staff())) with check ((select private.is_staff()));

create policy "Owners and staff read item photos" on public.item_photos for select to authenticated
using (
  (select private.is_staff())
  or exists (select 1 from public.items i where i.id = item_id and i.owner_id = (select auth.uid()))
);
create policy "Staff add item photos" on public.item_photos for insert to authenticated
with check ((select private.is_staff()));

create policy "Owners and staff read scan history" on public.scan_events for select to authenticated
using (
  (select private.is_staff())
  or exists (select 1 from public.items i where i.id = item_id and i.owner_id = (select auth.uid()))
);

create policy "Customers and staff read rentals" on public.rentals for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_staff()));

-- Customers may read the locations that hold their own items (to show "Bin B-14").
create policy "Customers read locations of their items" on public.locations for select to authenticated
using (exists (
  select 1 from public.items i where i.location_id = locations.id and i.owner_id = (select auth.uid())
));

revoke all on public.label_batches, public.labels, public.items, public.item_photos,
  public.scan_events, public.rentals from anon, authenticated;
grant select on public.label_batches, public.labels, public.items, public.item_photos,
  public.scan_events, public.rentals to authenticated;
grant update (title, description, size_category) on public.items to authenticated;
grant insert (item_id, storage_path, kind, created_by) on public.item_photos to authenticated;

-- ---------------------------------------------------------------------------
-- Storage buckets
-- ---------------------------------------------------------------------------
-- item-photos: private; paths are <item_id>/<file>. listing-photos: public, for-sale images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('item-photos', 'item-photos', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
  ('listing-photos', 'listing-photos', true, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Staff upload item photos" on storage.objects for insert to authenticated
with check (bucket_id = 'item-photos' and (select private.is_staff()));

create policy "Owners and staff read item photos" on storage.objects for select to authenticated
using (
  bucket_id = 'item-photos'
  and (
    (select private.is_staff())
    or exists (
      select 1 from public.items i
      where i.id::text = (storage.foldername(name))[1] and i.owner_id = (select auth.uid())
    )
  )
);

create policy "Staff manage listing photos" on storage.objects for all to authenticated
using (bucket_id = 'listing-photos' and (select private.is_staff()))
with check (bucket_id = 'listing-photos' and (select private.is_staff()));

-- ---------------------------------------------------------------------------
-- Inventory view for search: runs with the caller's rights, so RLS still applies.
-- ---------------------------------------------------------------------------
create view public.inventory
with (security_invoker = true)
as
select
  i.id,
  i.owner_id,
  o.full_name as owner_name,
  o.email as owner_email,
  i.status,
  i.size_category,
  i.title,
  i.description,
  i.floor_price,
  i.list_price,
  i.location_id,
  loc.name as location_name,
  loc.kind as location_kind,
  parent.name as parent_location_name,
  lab.code as label_code,
  bin_label.code as bin_label_code,
  i.created_at,
  i.updated_at,
  lower(concat_ws(' ', i.title, i.description, o.full_name, o.email, loc.name, parent.name,
    lab.code, bin_label.code)) as search_text
from public.items i
join public.profiles o on o.id = i.owner_id
left join public.locations loc on loc.id = i.location_id
left join public.locations parent on parent.id = loc.parent_id
left join public.labels lab on lab.id = i.label_id
left join public.labels bin_label
  on bin_label.target_id = i.location_id and bin_label.target_type in ('bin', 'spot', 'shelf')
  and bin_label.retired_at is null;

revoke all on public.inventory from anon;
grant select on public.inventory to authenticated;
