-- A pickup listed from one photo. The driver photographs everything, checks the list, packs it
-- into one bin and scans the bin: the things share its label, so none needs its own at the door.
-- At the unit, scanning the bin and a shelf stores everything in it.

-- Off until an admin turns it on: it needs an Anthropic API key, and the photo can show the
-- inside of a home. Without it the driver types the list.
alter table public.settings add column pickup_photo_lists boolean not null default false;
grant update (pickup_photo_lists) on public.settings to authenticated;

-- Packing a bin at the door has its own one-time fee, whatever is in it. Rik set $10 (Dec 23 2026).
alter table public.settings
  add column bin_intake_fee_cents integer not null default 1000 check (bin_intake_fee_cents >= 0);
grant update (bin_intake_fee_cents) on public.settings to authenticated;
comment on column public.settings.bin_intake_fee_cents is 'One-time fee for a bin packed at a customer''s door, instead of intake_fee_cents for each thing in it.';

update public.legal_documents
set body = replace(body,
  E'\n\nOur database is in Canada.',
  E'\n- Anthropic (pickups). Our driver may take a photo of the things you hand over and have a list made from it. We then send that photo, and the names of the things on your booking, to Anthropic in the United States. We do not send your name or address. The photo can show the room your things are in. Anthropic may keep it for up to 30 days.\n\nOur database is in Canada.')
where kind = 'privacy' and draft;

-- ---------------------------------------------------------------------------
-- Loads: what went into which bin at the door
-- ---------------------------------------------------------------------------
create table public.pickup_loads (
  id uuid primary key,
  pickup_id uuid not null references public.pickups (id) on delete cascade,
  bin_id uuid not null references public.locations (id) on delete restrict,
  bin_name text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.pickup_loads is 'Things packed into one bin at a customer''s door. The phone chooses the id.';
comment on column public.pickup_loads.bin_name is 'The bin''s name at the time: drivers cannot read locations.';
create index pickup_loads_pickup_idx on public.pickup_loads (pickup_id);
create index pickup_loads_bin_idx on public.pickup_loads (bin_id);
create index pickup_loads_created_by_idx on public.pickup_loads (created_by);

alter table public.pickup_items
  add column load_id uuid references public.pickup_loads (id) on delete set null;
create index pickup_items_load_idx on public.pickup_items (load_id);

alter table public.pickup_loads enable row level security;
revoke all on public.pickup_loads from anon, authenticated;
grant select on public.pickup_loads to authenticated;
create policy "Loads follow their pickup" on public.pickup_loads for select to authenticated
using (exists (select 1 from public.pickups p where p.id = pickup_id));

create or replace function private.arriving_count(p_bin_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.pickup_loads l
  join public.pickup_items pi on pi.load_id = l.id
  join public.items i on i.id = pi.item_id
  where l.bin_id = p_bin_id and i.status = 'in_transit' and i.label_id is null;
$$;
revoke execute on function private.arriving_count(uuid) from public, anon, authenticated;

-- At the door: everything on the list goes into one bin. p_things is a list of {id, title, size}.
-- An id already on the pickup is that thing, with the name the driver checked; a new id adds one.
-- A blank label starts a new bin at the pickup's site.
create or replace function public.load_bin(
  p_load_id uuid,
  p_pickup_id uuid,
  p_bin_code text,
  p_things jsonb
)
returns public.pickup_loads
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_load public.pickup_loads;
  v_label public.labels;
  v_bin public.locations;
  v_entry jsonb;
  v_id uuid;
  v_title text;
  v_size public.size_category;
  v_item public.items;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  select * into v_load from public.pickup_loads where id = p_load_id;
  if found then
    if v_load.pickup_id <> v_pickup.id then
      raise exception 'That load is on another pickup' using errcode = '23505';
    end if;
    return v_load; -- replayed from the offline queue
  end if;
  if v_pickup.status <> 'booked' then
    raise exception 'This pickup is closed' using errcode = '22023';
  end if;
  if jsonb_typeof(p_things) is distinct from 'array'
     or jsonb_array_length(p_things) not between 1 and 100 then
    raise exception 'List between 1 and 100 things' using errcode = '22023';
  end if;

  v_label := private.label_by_code(p_bin_code);
  if v_label.target_id is null then
    -- One at a time, so two phones never pick the same name.
    perform pg_advisory_xact_lock(hashtext('storage.new_bin'));
    insert into public.locations (parent_id, kind, name)
    select v_pickup.site_id, 'bin',
      'B-' || lpad(n::text, greatest(3, length(n::text)), '0')
    from (
      select coalesce(max(substring(name from '^B-(\d{1,6})$')::integer), 0) + 1 as n
      from public.locations where kind = 'bin'
    ) next
    returning * into v_bin;
    v_label := private.bind_label_internal(v_label.code, 'bin', v_bin.id);
  elsif v_label.target_type = 'bin' then
    select * into v_bin from public.locations where id = v_label.target_id for update;
    if private.location_site_id(v_bin.id) is distinct from v_pickup.site_id then
      raise exception 'Bin % belongs to another site', v_bin.name using errcode = '22023';
    end if;
    if exists (
      select 1 from public.rentals r
      where r.location_id = v_bin.id and r.ended_at is null and r.customer_id <> v_pickup.customer_id
    ) or exists (
      select 1 from public.pickup_loads l
      join public.pickup_items pi on pi.load_id = l.id
      join public.items i on i.id = pi.item_id
      where l.bin_id = v_bin.id and i.status = 'in_transit' and i.owner_id <> v_pickup.customer_id
    ) then
      raise exception 'Bin % has another customer''s things. Use an empty one.', v_bin.name
        using errcode = '23514';
    end if;
  else
    raise exception 'That label is on a %. Scan a bin, or a blank label for a new bin.', v_label.target_type
      using errcode = '22023';
  end if;

  insert into public.pickup_loads (id, pickup_id, bin_id, bin_name, created_by)
  values (p_load_id, v_pickup.id, v_bin.id, v_bin.name, auth.uid())
  returning * into v_load;

  for v_entry in select * from jsonb_array_elements(p_things) loop
    v_id := (v_entry->>'id')::uuid;
    v_title := nullif(trim(coalesce(v_entry->>'title', '')), '');
    v_size := nullif(v_entry->>'size', '')::public.size_category;
    if v_id is null or v_title is null or length(v_title) > 120 then
      raise exception 'Give each thing a short name' using errcode = '22023';
    end if;
    if v_size = 'oversized' then
      raise exception '% is too big for a bin. Give it its own label.', v_title using errcode = '22023';
    end if;

    select * into v_item from public.items where id = v_id for update;
    if not found then
      perform private.create_item(v_pickup.customer_id, 'in_transit', null, v_size, v_title, v_id);
      insert into public.pickup_items (pickup_id, item_id, load_id) values (v_pickup.id, v_id, v_load.id);
    else
      update public.pickup_items set load_id = v_load.id
      where pickup_id = v_pickup.id and item_id = v_id and load_id is null;
      if not found then
        raise exception 'That thing is not on this pickup' using errcode = '22023';
      end if;
      if v_item.status <> 'expected' then
        raise exception '% is already picked up', coalesce(v_item.title, 'That thing') using errcode = '22023';
      end if;
      update public.items set title = v_title, size_category = coalesce(v_size, size_category)
      where id = v_id;
      perform private.transition_item(v_id, 'in_transit');
    end if;
    insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
      from_status, to_status)
    values (v_id, v_label.id, v_bin.id, auth.uid(), 'picked_up', v_item.status, 'in_transit');
  end loop;
  return v_load;
end;
$$;
revoke execute on function public.load_bin(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.load_bin(uuid, uuid, text, jsonb) to authenticated;

-- At the unit: scan the bin, then its shelf. Everything packed into it at the door is stored.
create or replace function public.receive_bin(p_bin_code text, p_shelf_code text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin public.labels;
  v_id uuid;
  v_stored integer := 0;
begin
  perform private.require_staff();
  perform public.move_bin_to_shelf(p_bin_code, p_shelf_code);
  v_bin := private.label_by_code(p_bin_code);
  for v_id in
    select i.id
    from public.pickup_loads l
    join public.pickup_items pi on pi.load_id = l.id
    join public.items i on i.id = pi.item_id
    where l.bin_id = v_bin.target_id and i.status = 'in_transit' and i.label_id is null
    order by i.created_at, i.id
  loop
    perform public.move_item(v_id, v_bin.target_id, null);
    v_stored := v_stored + 1;
  end loop;
  return v_stored;
end;
$$;
revoke execute on function public.receive_bin(text, text) from public, anon;
grant execute on function public.receive_bin(text, text) to authenticated;

-- Things packed into one bin at the door are one job, so that bin has one fee, however many things
-- are in it. A thing with its own label pays the fee for a thing, as before.
create or replace function private.post_intake_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee integer;
  v_load public.pickup_loads;
begin
  if new.status <> 'stored' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  if (select intake_fee_waived from public.profiles where id = new.owner_id) then
    return new;
  end if;
  select l.* into v_load
  from public.pickup_items pi join public.pickup_loads l on l.id = pi.load_id
  where pi.item_id = new.id
  order by l.created_at limit 1;
  if found then
    select bin_intake_fee_cents into v_fee from public.settings;
    if v_fee = 0 then
      return new;
    end if;
    perform private.post_ledger(new.owner_id, 'intake', v_fee,
      'Intake: bin ' || v_load.bin_name, 'items', new.id,
      'intake:' || v_load.pickup_id::text || ':' || v_load.bin_id::text);
    return new;
  end if;
  select intake_fee_cents into v_fee from public.settings;
  if coalesce(v_fee, 0) = 0 then
    return new;
  end if;
  perform private.post_ledger(new.owner_id, 'intake', v_fee,
    'Intake: ' || coalesce(new.title, 'item'), 'items', new.id, 'intake:' || new.id::text);
  return new;
end;
$$;

-- As before, plus how many things are arriving in a bin.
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
    -- Owners see their own item; everyone else only learns it is a STOR.iST label.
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
       where r.location_id = v_loc.id and r.ended_at is null limit 1)),
    'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id))
  );
end;
$$;
