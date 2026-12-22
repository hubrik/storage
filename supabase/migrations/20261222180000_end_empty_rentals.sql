-- A rental ends when the last thing leaves its bin or spot, so an empty bin stops being charged
-- and is free for the next customer. Until now nothing ever ended a rental.

-- After a thing leaves a place (collected, moved, or taken to the pick shelf), end that place's
-- rental if nothing is left there. A trigger, so every way of moving a thing is covered.
create or replace function private.end_empty_rental()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental uuid;
begin
  -- Lock the rental first: when the last two things leave at the same moment, the second waits
  -- here and then sees the bin is empty.
  select id into v_rental from public.rentals
  where location_id = old.location_id and ended_at is null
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
revoke execute on function private.end_empty_rental() from public, anon, authenticated;

create trigger items_end_empty_rental
after update of location_id on public.items
for each row
when (old.location_id is not null and new.location_id is distinct from old.location_id)
execute function private.end_empty_rental();

-- As before, plus: a bin the same customer emptied and refills carries on with the same rental
-- when a new one would charge the same time twice. The day a rental ends is charged, so that is
-- the same day; when part months are not prorated, it is the same month.
create or replace function private.ensure_rental(p_location_id uuid, p_customer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rental public.rentals;
  v_kind public.location_kind;
  v_unit text;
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

  select case when prorate_rentals then 'day' else 'month' end into v_unit from public.settings;
  update public.rentals set ended_at = null
  where id = (
    select id from public.rentals
    where location_id = p_location_id and customer_id = p_customer_id
      and date_trunc(v_unit, ended_at at time zone 'America/Vancouver')
        = date_trunc(v_unit, now() at time zone 'America/Vancouver')
    order by ended_at desc
    limit 1
  )
  returning * into v_rental;
  if found then
    return v_rental.id;
  end if;

  insert into public.rentals (customer_id, location_id, kind)
  values (p_customer_id, p_location_id, case v_kind when 'bin' then 'bin' else 'oversized' end::public.rental_kind)
  returning id into v_rental.id;
  return v_rental.id;
end;
$$;

-- Bins and spots that are already empty: end each rental when its last thing left.
update public.rentals r
set ended_at = greatest(r.started_at, coalesce(
  (select max(e.created_at) from public.scan_events e
   where e.from_location_id = r.location_id and e.item_id is not null
     and e.to_location_id is distinct from e.from_location_id),
  now()))
where r.ended_at is null
  and not exists (select 1 from public.items i where i.location_id = r.location_id);
