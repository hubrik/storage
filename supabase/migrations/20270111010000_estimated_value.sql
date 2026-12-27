-- What each thing is worth second-hand, as Claude estimates it. The apps that read a photo send one
-- along with the name. Everything else (typed by hand, booked by its owner, renamed, or stored before
-- this) waits in a queue, and estimate-values prices it from its name a few minutes later.
-- It is never an asking price: that one is the owner's own, and counts instead of the estimate.

alter table public.items add column estimated_value integer
  check (estimated_value between 0 and 10000000);
comment on column public.items.estimated_value is
  'Cents. What Claude thinks it would sell for second-hand. Only a guess, and never what a buyer pays.';

create table private.estimate_queue (
  item_id uuid primary key references public.items (id) on delete cascade,
  -- Changes when the thing does, so an answer about its old name does not end the wait.
  asked uuid not null default gen_random_uuid(),
  not_before timestamptz not null default now(),
  tries integer not null default 0
);
create index on private.estimate_queue (not_before);
alter table private.estimate_queue enable row level security;
revoke all on private.estimate_queue from public, anon, authenticated;

-- Two minutes, because the photo's own estimate usually follows at once, and names are saved while
-- they are being typed.
create or replace function private.items_ask_estimate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.estimate_queue (item_id, not_before)
  values (new.id, now() + interval '2 minutes')
  on conflict (item_id) do update
    set asked = gen_random_uuid(), not_before = excluded.not_before, tries = 0;
  return null;
end;
$$;
revoke execute on function private.items_ask_estimate() from public, anon, authenticated;
create trigger items_ask_estimate_new after insert on public.items
  for each row execute function private.items_ask_estimate();
create trigger items_ask_estimate_changed after update on public.items
  for each row when (
    (old.title, old.brand, old.model, old.condition, old.condition_note, old.size_category)
      is distinct from (new.title, new.brand, new.model, new.condition, new.condition_note, new.size_category)
  ) execute function private.items_ask_estimate();

insert into private.estimate_queue (item_id)
select id from public.items
where status not in ('sold', 'handed_over', 'returned') and removed_at is null;

-- Null leaves it as it is, and so does a number that cannot be right.
create or replace function private.set_estimate(p_item_id uuid, p_cents integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_cents is null or p_cents not between 0 and 10000000 then
    return;
  end if;
  update public.items set estimated_value = p_cents where id = p_item_id;
  delete from private.estimate_queue where item_id = p_item_id;
end;
$$;
revoke execute on function private.set_estimate(uuid, integer) from public, anon, authenticated;

-- Sent by the staff app right after the scan that adds the thing.
create or replace function public.set_thing_estimate(p_item_id uuid, p_cents integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() and not exists (
    select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
    where pi.item_id = p_item_id and i.status = 'in_transit' and private.works_pickup(pi.pickup_id)
  ) then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  perform private.set_estimate(p_item_id, p_cents);
end;
$$;
revoke execute on function public.set_thing_estimate(uuid, integer) from public, anon;
grant execute on function public.set_thing_estimate(uuid, integer) to authenticated;

-- The next things to price. Taking them puts them off, longer each time, so a failure is tried again
-- and one that always fails is given up on.
create or replace function public.take_estimates(p_max integer)
returns table (
  item_id uuid, asked uuid, title text, brand text, model text,
  size public.size_category, condition public.item_condition, condition_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Nothing to go on, or no longer the owner's: not waited for.
  delete from private.estimate_queue q using public.items i
  where i.id = q.item_id and q.not_before <= now()
    and (nullif(trim(i.title), '') is null or i.removed_at is not null
      or i.status in ('sold', 'handed_over', 'returned'));
  return query
  with due as (
    select q.item_id from private.estimate_queue q
    where q.not_before <= now() and q.tries < 6
    order by q.not_before limit least(p_max, 100)
    for update skip locked
  ), taken as (
    update private.estimate_queue q
    set tries = q.tries + 1, not_before = now() + interval '5 minutes' * power(3, q.tries)
    from due where q.item_id = due.item_id
    returning q.item_id, q.asked
  )
  select t.item_id, t.asked, i.title, i.brand, i.model, i.size_category, i.condition, i.condition_note
  from taken t join public.items i on i.id = t.item_id;
end;
$$;
revoke execute on function public.take_estimates(integer) from public, anon, authenticated;
grant execute on function public.take_estimates(integer) to service_role;

-- p_values: [{"item_id", "asked", "cents"}]. A null leaves the thing without an estimate.
create or replace function public.save_estimates(p_values jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_saved integer := 0;
begin
  if not private.is_service() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for v in select * from jsonb_to_recordset(p_values) as x (item_id uuid, asked uuid, cents integer) loop
    -- Gone or renamed while Claude was thinking: this answer is for something else.
    delete from private.estimate_queue q where q.item_id = v.item_id and q.asked = v.asked;
    if found then
      perform private.set_estimate(v.item_id, v.cents);
      v_saved := v_saved + 1;
    end if;
  end loop;
  return v_saved;
end;
$$;
revoke execute on function public.save_estimates(jsonb) from public, anon, authenticated;
grant execute on function public.save_estimates(jsonb) to service_role;

-- The same switch as lists from photos: both are us asking Claude about a customer's things.
select cron.schedule('estimate-values', '* * * * *', $$
  select private.call_function('estimate-values')
  where (select pickup_photo_lists from public.settings)
    and exists (select 1 from private.estimate_queue where not_before <= now() and tries < 6)
$$);

update public.legal_documents
set body = replace(body, 'Anthropic may keep it for up to 30 days.',
  'We also send the names of your things, without your name, to estimate what they are worth. Anthropic may keep what we send for up to 30 days.')
where kind = 'privacy' and draft and body like '%Anthropic (pickups)%';

-- As before, and p_things may give an estimate.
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
      perform private.set_make(v_id, v_entry->>'brand', v_entry->>'model');
      perform private.set_estimate(v_id, (v_entry->>'estimate')::integer);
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
      perform private.set_make(v_id, v_entry->>'brand', v_entry->>'model');
      perform private.set_estimate(v_id, (v_entry->>'estimate')::integer);
      perform private.transition_item(v_id, 'in_transit');
    end if;
    insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
      from_status, to_status)
    values (v_id, v_label.id, v_bin.id, auth.uid(), 'picked_up', v_item.status, 'in_transit');
  end loop;
  return v_load;
end;
$$;
