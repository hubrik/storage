-- A pickup has a price: one amount for the trip, however much is sent. Each site sets its own.
alter table public.locations
  add column pickup_price_cents integer check (pickup_price_cents >= 0),
  add constraint locations_pickup_price_site check (kind = 'site' or pickup_price_cents is null);
comment on column public.locations.pickup_price_cents is
  'Sites only. What a customer pays for one pickup, next to the intake fees. Only admins change it.';
grant update (pickup_price_cents) on public.locations to authenticated;
-- Nelson, the only place with pickups so far.
update public.locations set pickup_price_cents = 2000
where kind = 'site' and owner_id is null and pickup_weekdays <> '{}';

create function private.guard_pickup_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_admin() then
    raise exception 'Only admins change the pickup price' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_pickup_price() from public, anon, authenticated;
create trigger locations_guard_pickup_price before update of pickup_price_cents on public.locations
  for each row when (old.pickup_price_cents is distinct from new.pickup_price_cents)
  execute function private.guard_pickup_price();

-- The price on the day of booking is the one they pay. Pickups booked before today stay free.
alter table public.pickups add column price_cents integer not null default 0 check (price_cents >= 0);
comment on column public.pickups.price_cents is 'What this pickup costs, set when it is booked.';

create function private.set_pickup_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.price_cents := coalesce((select pickup_price_cents from public.locations where id = new.site_id), 0);
  return new;
end;
$$;
revoke execute on function private.set_pickup_price() from public, anon, authenticated;
create trigger pickups_set_price before insert on public.pickups
  for each row execute function private.set_pickup_price();

-- Shown before booking.
create function public.pickup_price(p_site_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pickup_price_cents, 0) from public.locations
  where id = p_site_id and kind = 'site' and timezone is not null and owner_id is null;
$$;
revoke execute on function public.pickup_price(uuid) from public, anon;
grant execute on function public.pickup_price(uuid) to authenticated;

-- The home page shows it to people who are not signed in.
create or replace view public.storefront_sites as
select l.id, l.name, nullif(trim(l.city), '') as city, nullif(trim(l.phone), '') as phone,
  nullif(trim(l.email), '') as email, l.pickup_price_cents
from public.locations l
where l.kind = 'site' and l.timezone is not null;
comment on view public.storefront_sites is
  'Public: the city, phone, email and price of a pickup of each open site.';

-- On the bill once, when the first thing of the pickup is in storage, like the intake fees. By then
-- the list can no longer be reopened. A pickup that brings nothing in costs nothing.
create function private.post_pickup_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  if new.in_own_place or (select intake_fee_waived from public.profiles where id = new.owner_id) then
    return new;
  end if;
  select p.* into v_pickup
  from public.pickup_items pi join public.pickups p on p.id = pi.pickup_id
  where pi.item_id = new.id and p.status <> 'cancelled'
  order by p.created_at desc limit 1;
  if found and v_pickup.price_cents > 0 then
    perform private.post_ledger(v_pickup.customer_id, 'intake', v_pickup.price_cents,
      'Pickup on ' || to_char(v_pickup.pickup_date, 'FMMonth FMDD'), 'pickups', v_pickup.id,
      'pickup:' || v_pickup.id::text);
  end if;
  return new;
end;
$$;
revoke execute on function private.post_pickup_price() from public, anon, authenticated;
create trigger items_post_pickup_price after update of status on public.items
  for each row when (old.status = 'in_transit' and new.status = 'stored')
  execute function private.post_pickup_price();
