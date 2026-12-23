-- A site can pick up on several days of the week, such as Tuesday and Saturday.

alter table public.locations add column pickup_weekdays smallint[] not null default '{}';
comment on column public.locations.pickup_weekdays is 'Sites only. 0 = Sunday … 6 = Saturday. Empty: no pickups from this site.';
update public.locations set pickup_weekdays = array[pickup_weekday] where pickup_weekday is not null;

alter table public.locations
  drop constraint locations_schedule_on_sites,
  drop constraint locations_pickups_complete;
alter table public.locations drop column pickup_weekday;
alter table public.locations
  add constraint locations_pickup_weekdays_valid
    check (pickup_weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  add constraint locations_schedule_on_sites
    check (kind = 'site'
      or (num_nonnulls(timezone, pickup_notice_days, ebay_location_key) = 0 and pickup_weekdays = '{}')),
  add constraint locations_pickups_complete
    check (pickup_weekdays = '{}' or (timezone is not null and pickup_notice_days is not null));
grant update (pickup_weekdays) on public.locations to authenticated;

-- Unchanged except for the days.
drop function public.service_sites();
create or replace function public.service_sites()
returns table (
  id uuid,
  name text,
  address text,
  city text,
  timezone text,
  pickup_weekdays smallint[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.name, nullif(trim(l.address), ''), nullif(trim(l.city), ''), l.timezone, l.pickup_weekdays
  from public.locations l
  where l.kind = 'site' and l.timezone is not null
  order by l.city nulls last, l.name;
$$;
revoke execute on function public.service_sites() from public, anon;
grant execute on function public.service_sites() to authenticated;

-- The next days a site picks up on, soonest first.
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
  where s.id = p_site_id and s.kind = 'site' and extract(dow from d) = any (s.pickup_weekdays)
  order by d
  limit greatest(least(p_count, 12), 1);
$$;

-- Unchanged except for the days.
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
  if v_site.id is null or v_site.timezone is null or v_site.pickup_weekdays = '{}' then
    raise exception 'We do not pick up there yet. Pick one of the offered locations.' using errcode = '22023';
  end if;
  if p_date is null or extract(dow from p_date) <> all (v_site.pickup_weekdays)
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
