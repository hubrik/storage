-- Changing what is on a pickup at the door: rename a thing, take it back out of its bin or off its
-- label, or take it off the list. After the customer signed, the pickup is opened again first, and
-- they sign for the new list.

-- Taken back out at the door, so it is not on its way any more.
insert into private.item_transitions (from_status, to_status) values ('in_transit', 'expected');

-- Things are never deleted, because their history is kept. One taken off a pickup is hidden from
-- everyone instead.
alter table public.items add column removed_at timestamptz;
comment on column public.items.removed_at is 'Taken off a pickup before it was ever stored. Hidden from everyone; its scans are kept.';
create policy "Removed things are hidden" on public.items as restrictive for select to authenticated
using (removed_at is null);

-- Booking it again brings it back.
create or replace function private.unremove_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.items set removed_at = null where id = new.item_id and removed_at is not null;
  return null;
end;
$$;
revoke execute on function private.unremove_item() from public, anon, authenticated;
create trigger pickup_items_unremove after insert on public.pickup_items
for each row execute function private.unremove_item();

-- What a customer signed before the list was changed.
create table public.pickup_past_sign_offs (
  id uuid primary key default gen_random_uuid(),
  pickup_id uuid not null references public.pickups (id) on delete cascade,
  signed_off_name text not null,
  signed_off_at timestamptz not null,
  collected_count integer not null,
  things text[] not null,
  reopened_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.pickup_past_sign_offs is 'Sign-offs that no longer count, because the list was changed and the customer was asked to sign again.';
create index pickup_past_sign_offs_pickup_idx on public.pickup_past_sign_offs (pickup_id);
create index pickup_past_sign_offs_reopened_by_idx on public.pickup_past_sign_offs (reopened_by);
alter table public.pickup_past_sign_offs enable row level security;
revoke all on public.pickup_past_sign_offs from anon, authenticated;
grant select on public.pickup_past_sign_offs to authenticated;
create policy "Past sign-offs follow their pickup" on public.pickup_past_sign_offs for select to authenticated
using (exists (select 1 from public.pickups p where p.id = pickup_id));

-- The thing, if this person may change it on this pickup now. Locks both.
create or replace function private.thing_at_the_door(p_pickup_id uuid, p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
  v_item public.items;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  if v_pickup.status <> 'booked' then
    raise exception 'The customer signed for this list. Tap Change the list first.' using errcode = '22023';
  end if;
  select i.* into v_item from public.items i
  join public.pickup_items pi on pi.item_id = i.id
  where pi.pickup_id = v_pickup.id and i.id = p_item_id
  for update of i;
  if not found then
    raise exception 'That thing is not on this pickup' using errcode = '22023';
  end if;
  if v_item.status not in ('expected', 'in_transit') then
    raise exception 'That thing is already in storage' using errcode = '22023';
  end if;
  return v_item;
end;
$$;
revoke execute on function private.thing_at_the_door(uuid, uuid) from public, anon, authenticated;

create or replace function public.rename_pickup_thing(p_pickup_id uuid, p_item_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(trim(coalesce(p_title, '')), '');
begin
  perform private.thing_at_the_door(p_pickup_id, p_item_id);
  if v_title is null or length(v_title) > 120 then
    raise exception 'Give it a short name' using errcode = '22023';
  end if;
  update public.items set title = v_title where id = p_item_id;
end;
$$;
revoke execute on function public.rename_pickup_thing(uuid, uuid, text) from public, anon;
grant execute on function public.rename_pickup_thing(uuid, uuid, text) to authenticated;

-- Back to "not picked up yet": out of its bin, or off its label. Its label is not used again.
create or replace function public.take_out_thing(p_pickup_id uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_bin uuid;
begin
  v_item := private.thing_at_the_door(p_pickup_id, p_item_id);
  if v_item.status = 'expected' then
    return; -- sent twice
  end if;
  select l.bin_id into v_bin
  from public.pickup_items pi join public.pickup_loads l on l.id = pi.load_id
  where pi.pickup_id = p_pickup_id and pi.item_id = p_item_id;
  update public.pickup_items set load_id = null where pickup_id = p_pickup_id and item_id = p_item_id;
  if v_item.label_id is not null then
    update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
    perform private.set_item_custody(v_item.id, null, null);
  end if;
  perform private.transition_item(v_item.id, 'expected');
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, note)
  values (v_item.id, v_item.label_id, v_bin, auth.uid(), 'status_changed', 'in_transit', 'expected',
    'Taken back out at the pickup');
end;
$$;
revoke execute on function public.take_out_thing(uuid, uuid) from public, anon;
grant execute on function public.take_out_thing(uuid, uuid) to authenticated;

-- Off the list, and out of the customer's things: it is not coming.
create or replace function public.remove_pickup_thing(p_pickup_id uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.take_out_thing(p_pickup_id, p_item_id);
  delete from public.pickup_items where pickup_id = p_pickup_id and item_id = p_item_id;
  update public.items set removed_at = now() where id = p_item_id;
  insert into public.scan_events (item_id, actor_id, action, from_status, to_status, note)
  values (p_item_id, auth.uid(), 'status_changed', 'expected', 'expected', 'Taken off the pickup list');
end;
$$;
revoke execute on function public.remove_pickup_thing(uuid, uuid) from public, anon;
grant execute on function public.remove_pickup_thing(uuid, uuid) to authenticated;

-- The customer signed, but the list has to change. Their signature is kept as it was, and no longer
-- counts: they sign again for the new list.
create or replace function public.reopen_pickup(p_pickup_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or not private.works_pickup(p_pickup_id) then
    raise exception 'This pickup is not yours' using errcode = '42501';
  end if;
  if v_pickup.status = 'booked' then
    return; -- sent twice
  end if;
  if v_pickup.status <> 'collected' then
    raise exception 'This pickup is closed' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
    where pi.pickup_id = v_pickup.id and i.status not in ('expected', 'in_transit')
  ) then
    raise exception 'Some of it is already in storage, so this list can no longer change' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.pickups p where p.customer_id = v_pickup.customer_id and p.status = 'booked'
  ) then
    raise exception 'The customer has booked another pickup, so this list can no longer change' using errcode = '22023';
  end if;
  insert into public.pickup_past_sign_offs
    (pickup_id, signed_off_name, signed_off_at, collected_count, things, reopened_by)
  select v_pickup.id, v_pickup.signed_off_name, v_pickup.signed_off_at, v_pickup.collected_count,
    coalesce(array_agg(coalesce(i.title, 'Unnamed thing') order by i.created_at, i.id), '{}'), auth.uid()
  from public.pickup_items pi join public.items i on i.id = pi.item_id
  where pi.pickup_id = v_pickup.id and i.status = 'in_transit';
  update public.pickups
  set status = 'booked', signed_off_at = null, signed_off_name = null, collected_count = null,
    collected_by = null
  where id = v_pickup.id;
end;
$$;
revoke execute on function public.reopen_pickup(uuid) from public, anon;
grant execute on function public.reopen_pickup(uuid) to authenticated;
