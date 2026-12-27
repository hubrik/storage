-- Staff and drivers work at the sites they are given, and see and change nothing at any other.
-- Admins work everywhere.
--
-- Three layers:
--  1. Row security: what a person can read is worked out from their sites (private.my_*).
--  2. Triggers: a change to a thing, place, label, pickup, booking, listing, question or order at
--     another site is refused, whichever function makes it, also ones written later.
--  3. Functions that answer with rows of their own check the site themselves.

create table public.site_members (
  site_id uuid not null references public.locations (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (site_id, profile_id)
);
comment on table public.site_members is
  'The sites a staff member or driver works at. Admins need no row: they work at every site.';
create index site_members_profile on public.site_members (profile_id);
alter table public.site_members enable row level security;
revoke all on public.site_members from anon, authenticated;
grant select on public.site_members to authenticated;
create policy "Read own sites; admins read all" on public.site_members for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.is_admin()));

-- The team as it is now: their usual site, or every site when they have none.
insert into public.site_members (site_id, profile_id)
select l.id, p.id
from public.profiles p
join public.staff_members s on s.profile_id = p.id
join public.locations l on l.kind = 'site' and (s.site_id is null or l.id = s.site_id)
where p.role in ('staff', 'driver')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Whose site is it
-- ---------------------------------------------------------------------------
create function private.my_sites()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.locations l where l.kind = 'site' and private.is_admin()
  union
  select m.site_id from public.site_members m
  where m.profile_id = auth.uid() and (private.is_staff() or private.is_driver());
$$;

create function private.my_locations()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive down as (
    select s as id from private.my_sites() s
    union
    select l.id from down join public.locations l on l.parent_id = down.id
  )
  select id from down;
$$;

-- The site a thing belongs to: where it is, else the pickup that brings it, else where it was last.
-- Null when it has not been near any site.
create function private.item_work_site(p_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when i.location_id is not null then private.location_site_id(i.location_id)
    when i.status in ('expected', 'in_transit') then coalesce(b.site_id, private.item_site_id(i.id))
    else coalesce(private.item_site_id(i.id), b.site_id)
  end
  from public.items i
  left join lateral (
    select p.site_id from public.pickup_items pi join public.pickups p on p.id = pi.pickup_id
    where pi.item_id = i.id
    order by p.status <> 'cancelled' desc, p.created_at desc
    limit 1
  ) b on true
  where i.id = p_item_id;
$$;

create function private.my_items()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from public.items i where i.location_id in (select private.my_locations())
  union all
  -- The same rule as private.item_work_site, for all of them at once: asking it of each is slow.
  select i.id
  from public.items i
  left join lateral (
    select p.site_id from public.pickup_items pi join public.pickups p on p.id = pi.pickup_id
    where pi.item_id = i.id
    order by p.status <> 'cancelled' desc, p.created_at desc
    limit 1
  ) booked on true
  left join lateral (
    select e.from_location_id as id from public.scan_events e
    where e.item_id = i.id and e.from_location_id is not null
    order by e.occurred_at desc
    limit 1
  ) was on true
  where i.location_id is null
    and case
      when booked.site_id is null
        or (was.id is not null and i.status not in ('expected', 'in_transit'))
      then was.id in (select private.my_locations())
      else booked.site_id in (select private.my_sites())
    end;
$$;

-- What a driver sees: the things on their own pickups.
create function private.driver_items()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select pi.item_id from public.pickup_items pi
  join public.pickups p on p.id = pi.pickup_id
  where private.is_driver() and p.driver_id = auth.uid() and p.status <> 'cancelled'
    and p.site_id in (select private.my_sites());
$$;

-- Customers with things, a pickup or a collection at one of the caller's sites, the people who work
-- at those sites, and the admins.
create function private.my_people()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.owner_id from public.items i where i.id in (select private.my_items())
  union
  select p.customer_id from public.pickups p where p.site_id in (select private.my_sites())
  union
  select b.customer_id from public.collection_bookings b
  join public.collection_windows w on w.id = b.window_id
  where w.site_id in (select private.my_sites()) and b.customer_id is not null
  union
  select m.profile_id from public.site_members m where m.site_id in (select private.my_sites())
  union
  select p.id from public.profiles p where p.role = 'admin';
$$;

revoke execute on function private.my_sites(), private.my_locations(), private.my_items(), private.my_people(),
  private.driver_items()
  from public, anon;
grant execute on function private.my_sites(), private.my_locations(), private.my_items(), private.my_people(),
  private.driver_items()
  to authenticated;
revoke execute on function private.item_work_site(uuid) from public, anon, authenticated;

-- Refuses a staff member or driver who does not work at a site. Customers, admins and our own jobs
-- pass: other checks decide about them.
create function private.check_site(p_site_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_site_id is not null and coalesce(private.user_role() in ('staff', 'driver'), false)
     and p_site_id not in (select private.my_sites()) then
    raise exception 'That belongs to a site you do not work at' using errcode = '42501', hint = 'other_site';
  end if;
end;
$$;
revoke execute on function private.check_site(uuid) from public, anon, authenticated;

create function private.check_item_site(p_item_id uuid)
returns void
language sql
stable
security definer
set search_path = ''
as $$
  select private.check_site(private.item_work_site(p_item_id));
$$;
revoke execute on function private.check_item_site(uuid) from public, anon, authenticated;

create function private.check_label_site(p_type public.label_target, p_target uuid)
returns void
language sql
stable
security definer
set search_path = ''
as $$
  select private.check_site(case
    when p_type in ('bin', 'shelf', 'spot') then private.location_site_id(p_target)
    else private.item_work_site(p_target)
  end);
$$;
revoke execute on function private.check_label_site(public.label_target, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Changes
-- ---------------------------------------------------------------------------
create function private.guard_site()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.user_role() in ('staff', 'driver'), false) then
    return new;
  end if;
  case tg_table_name
    when 'items' then
      if tg_op = 'UPDATE' then
        perform private.check_item_site(old.id);
      end if;
      perform private.check_site(private.location_site_id(new.location_id));
    when 'locations' then
      if tg_op = 'UPDATE' then
        perform private.check_site(private.location_site_id(old.id));
      end if;
      perform private.check_site(private.location_site_id(new.parent_id));
    when 'labels' then
      perform private.check_label_site(old.target_type, old.target_id);
      perform private.check_label_site(new.target_type, new.target_id);
    when 'pickups' then
      perform private.check_site(old.site_id);
      perform private.check_site(new.site_id);
    when 'collection_bookings' then
      perform private.check_site(w.site_id) from public.collection_windows w
      where w.id in (old.window_id, new.window_id);
    else -- listings, item_questions, orders
      perform private.check_item_site(new.item_id);
  end case;
  return new;
end;
$$;
revoke execute on function private.guard_site() from public, anon, authenticated;

-- Named to run before the other triggers, which run in order of name.
create trigger a_guard_site before insert or update on public.items
  for each row execute function private.guard_site();
create trigger a_guard_site before insert or update on public.locations
  for each row execute function private.guard_site();
create trigger a_guard_site before update on public.labels
  for each row execute function private.guard_site();
create trigger a_guard_site before update on public.pickups
  for each row execute function private.guard_site();
create trigger a_guard_site before update on public.collection_bookings
  for each row execute function private.guard_site();
create trigger a_guard_site before insert or update on public.listings
  for each row execute function private.guard_site();
create trigger a_guard_site before update on public.item_questions
  for each row execute function private.guard_site();
create trigger a_guard_site before insert or update on public.orders
  for each row execute function private.guard_site();

-- ---------------------------------------------------------------------------
-- Reading
-- ---------------------------------------------------------------------------
-- (select private.my_…()) runs once for a query, not once for each row.
alter policy "Owners and staff read items" on public.items
  using (owner_id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or id in (select private.my_items()))));
alter policy "Staff edit item details" on public.items
  using ((select private.is_staff()) and ((select private.is_admin()) or id in (select private.my_items())))
  with check ((select private.is_staff()) and ((select private.is_admin()) or id in (select private.my_items())));

alter policy "Owners and staff read item photos" on public.item_photos
  using (((select private.is_staff()) and ((select private.is_admin()) or item_id in (select private.my_items())))
    or exists (select 1 from public.items i where i.id = item_photos.item_id and i.owner_id = (select auth.uid())));
alter policy "Staff add item photos" on public.item_photos
  with check ((select private.is_staff())
    and ((select private.is_admin()) or item_id in (select private.my_items()))
    and kind in ('intake', 'listing', 'door_verification') and storage_path like item_id::text || '/%');

-- A label on nothing yet is anyone's to use.
alter policy "Staff read labels" on public.labels
  using ((select private.is_staff()) and ((select private.is_admin()) or target_id is null
    or target_id in (select private.my_items()) or target_id in (select private.my_locations())));

alter policy "Staff read listings" on public.listings
  using ((select private.is_staff()) and ((select private.is_admin()) or item_id in (select private.my_items())));
alter policy "Staff read channel orders" on public.channel_orders
  using ((select private.is_staff()) and ((select private.is_admin()) or item_id in (select private.my_items())));
alter policy "Staff read orders" on public.orders
  using ((select private.is_staff()) and ((select private.is_admin()) or item_id in (select private.my_items())));
alter policy "Staff read questions" on public.item_questions
  using ((select private.is_staff()) and ((select private.is_admin()) or item_id in (select private.my_items())));

alter policy "Owners and staff read scan history" on public.scan_events
  using (((select private.is_staff()) and ((select private.is_admin())
      or item_id in (select private.my_items())
      or (item_id is null and subject_location_id in (select private.my_locations()))))
    or exists (select 1 from public.items i where i.id = scan_events.item_id and i.owner_id = (select auth.uid())));

alter policy "Customers and staff read rentals" on public.rentals
  using (customer_id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or location_id in (select private.my_locations()))));

alter policy "Customers and staff read bookings" on public.collection_bookings
  using (customer_id = (select auth.uid()) or ((select private.is_staff()) and ((select private.is_admin())
    or window_id in (select w.id from public.collection_windows w where w.site_id in (select private.my_sites())))));

alter policy "Customers, their driver and staff read pickups" on public.pickups
  using (customer_id = (select auth.uid())
    or ((select private.is_staff()) and site_id in (select private.my_sites()))
    or (driver_id = (select auth.uid()) and (select private.is_driver()) and site_id in (select private.my_sites())));

alter policy "Read own profile; staff and admins read all" on public.profiles
  using (id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or id in (select private.my_people()))));
alter policy "Drivers read customers on their pickups" on public.profiles
  using ((select private.is_driver()) and exists (
    select 1 from public.pickups p
    where p.customer_id = profiles.id and p.driver_id = (select auth.uid()) and p.status <> 'cancelled'));
alter policy "Read own extra emails; staff and admins read all" on public.profile_emails
  using (profile_id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or profile_id in (select private.my_people()))));
alter policy "Customers read their own acceptances; staff read all" on public.agreement_acceptances
  using (customer_id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or customer_id in (select private.my_people()))));
alter policy "Customers read their own feedback; staff read all" on public.feedback
  using (customer_id = (select auth.uid()) or ((select private.is_staff())
    and ((select private.is_admin()) or customer_id in (select private.my_people()))));

-- Regions are only names, and staff need the one that their site is in.
alter policy "Staff read locations" on public.locations
  using ((select private.is_staff()) and ((select private.is_admin()) or kind = 'region'
    or id in (select private.my_locations())));
-- Opening a site or region is for admins: staff would not work at it.
alter policy "Staff add locations" on public.locations
  with check ((select private.is_staff()) and ((select private.is_admin())
    or (kind not in ('region', 'site') and parent_id in (select private.my_locations()))));
alter policy "Staff change locations" on public.locations
  using ((select private.is_staff()) and ((select private.is_admin()) or id in (select private.my_locations())))
  with check ((select private.is_staff()) and ((select private.is_admin()) or kind = 'site'
    or parent_id in (select private.my_locations())));

alter policy "Owners and staff read item photos" on storage.objects
  using (bucket_id = 'item-photos' and (
    ((select private.is_staff()) and ((select private.is_admin())
      or (storage.foldername(name))[1] in (select t::text from private.my_items() t)))
    or exists (select 1 from public.items i
      where i.id::text = (storage.foldername(objects.name))[1] and i.owner_id = (select auth.uid()))));
alter policy "Staff upload item photos" on storage.objects
  with check (bucket_id = 'item-photos' and (select private.is_staff()) and ((select private.is_admin())
    or (storage.foldername(name))[1] in (select t::text from private.my_items() t)));
alter policy "Staff manage listing photos" on storage.objects
  using (bucket_id = 'listing-photos' and (select private.is_staff()) and ((select private.is_admin())
    or (storage.foldername(name))[1] in (select t::text from private.my_items() t)))
  with check (bucket_id = 'listing-photos' and (select private.is_staff()) and ((select private.is_admin())
    or (storage.foldername(name))[1] in (select t::text from private.my_items() t)));

-- ---------------------------------------------------------------------------
-- Giving someone their sites
-- ---------------------------------------------------------------------------
-- Someone's usual site is always one of their sites.
create function private.usual_site_is_theirs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.site_members (site_id, profile_id) values (new.site_id, new.profile_id)
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function private.usual_site_is_theirs() from public, anon, authenticated;
create trigger usual_site_is_theirs after insert or update of site_id on public.staff_members
  for each row when (new.site_id is not null) execute function private.usual_site_is_theirs();

create function private.leave_sites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.site_members where profile_id = new.id;
  return new;
end;
$$;
revoke execute on function private.leave_sites() from public, anon, authenticated;
create trigger leave_sites after update of role on public.profiles
  for each row when (new.role = 'customer' and old.role <> 'customer') execute function private.leave_sites();

-- Exactly these sites from now on. Booked pickups at a site they leave go back to having no driver.
create function public.set_staff_sites(p_profile_id uuid, p_site_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before uuid[];
  v_after uuid[];
begin
  perform private.require_admin();
  if not exists (select 1 from public.staff_members where profile_id = p_profile_id and ended_on is null) then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(distinct s order by s), '{}') into v_after from unnest(p_site_ids) s;
  if (select count(*) from public.locations where id = any (v_after) and kind = 'site') <> cardinality(v_after) then
    raise exception 'Pick a site' using errcode = '22023';
  end if;
  select coalesce(array_agg(site_id order by site_id), '{}') into v_before
  from public.site_members where profile_id = p_profile_id;
  if v_before = v_after then
    return;
  end if;
  delete from public.site_members where profile_id = p_profile_id and site_id <> all (v_after);
  insert into public.site_members (site_id, profile_id) select s, p_profile_id from unnest(v_after) s
  on conflict do nothing;
  update public.staff_members set site_id = null where profile_id = p_profile_id and site_id <> all (v_after);
  update public.pickups p set driver_id = null
  where p.driver_id = p_profile_id and p.status = 'booked' and p.site_id <> all (v_after)
    and exists (select 1 from public.profiles d where d.id = p_profile_id and d.role <> 'admin');
  perform private.log_access(auth.uid(), p_profile_id, 'sites_changed', coalesce(
    (select 'Now works at ' || string_agg(name, ', ' order by name) from public.locations where id = any (v_after)),
    'No sites'));
end;
$$;
revoke execute on function public.set_staff_sites(uuid, uuid[]) from public, anon;
grant execute on function public.set_staff_sites(uuid, uuid[]) to authenticated;

-- For edge functions, which act with the service key: what the person who asked may do.
create function public.caller_access(p_user uuid, p_aal text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'role', p.role,
    'second_step', private.second_step(p.id, p_aal),
    'site_ids', coalesce((
      select jsonb_agg(l.id) from public.locations l
      where l.kind = 'site' and (p.role = 'admin' or exists (
        select 1 from public.site_members m where m.site_id = l.id and m.profile_id = p.id))
    ), '[]'::jsonb))
  from public.profiles p where p.id = p_user;
$$;
revoke execute on function public.caller_access(uuid, text) from public, anon, authenticated;
grant execute on function public.caller_access(uuid, text) to service_role;

-- The back office calls this when a customer's page is opened.
create function public.log_customer_opened(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  if not private.is_admin() and p_customer_id not in (select private.my_people()) then
    raise exception 'That belongs to a site you do not work at' using errcode = '42501', hint = 'other_site';
  end if;
  perform private.log_access(auth.uid(), p_customer_id, 'customer_opened');
end;
$$;
revoke execute on function public.log_customer_opened(uuid) from public, anon;
grant execute on function public.log_customer_opened(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Functions that answer with rows of their own. Only the lines about sites are new.
-- ---------------------------------------------------------------------------
create or replace function private.label_by_code(p_code text)
returns labels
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
  perform private.check_label_site(v_label.target_type, v_label.target_id);
  return v_label;
end;
$$;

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

  if not private.is_staff() or (not private.is_admin() and coalesce(
    case when v_label.target_type in ('bin', 'shelf', 'spot') then private.location_site_id(v_label.target_id)
      else private.item_work_site(v_label.target_id) end not in (select private.my_sites()), false)) then
    -- Owners see their own item; everyone else, and staff of other sites, only learn it is a STOR.IST label.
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

create or replace function public.intake_item(p_item_id uuid, p_container_code text, p_owner_id uuid, p_size size_category, p_title text default NULL::text, p_item_label_code text default NULL::text)
returns items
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
    perform private.check_item_site(v_item.id);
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

create or replace function public.list_item(p_item_id uuid)
returns items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  perform private.check_item_site(v_item.id);
  if v_item.status <> 'for_sale' then
    raise exception 'Its owner is not selling it' using errcode = '22023';
  end if;
  if v_item.listed_at is not null then
    return v_item;
  end if;
  if nullif(trim(v_item.title), '') is null then
    raise exception 'Give it a name first' using errcode = '22023';
  end if;
  if v_item.list_price is null then
    raise exception 'It has no price yet. Ask its owner.' using errcode = '22023';
  end if;
  if v_item.category is null then
    raise exception 'Pick a category first' using errcode = '22023';
  end if;
  if v_item.condition is null then
    raise exception 'Pick its condition first' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.item_photos where item_id = p_item_id and kind in ('intake', 'listing')
  ) then
    raise exception 'Add a shop photo first' using errcode = '22023';
  end if;
  update public.items set listed_at = now() where id = p_item_id returning * into v_item;
  insert into public.notifications (user_id, kind, item_id, title, body)
  values (v_item.owner_id, 'item_listed', v_item.id, trim(v_item.title) || ' is in the shop',
    'We checked it and put it up for ' || private.money(v_item.list_price) || '.');
  return v_item;
end;
$$;

create or replace function public.item_owner_unpaid(p_item_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  perform private.check_item_site(p_item_id);
  return coalesce(private.owner_unpaid((select owner_id from public.items where id = p_item_id)), 0);
end;
$$;

create or replace function public.item_site(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.item_site(i.id) from public.items i
  where i.id = p_item_id and (i.owner_id = auth.uid() or (private.is_staff()
    and (private.is_admin() or private.item_work_site(i.id) in (select private.my_sites()))));
$$;

create or replace function public.collection_slots(p_item_id uuid)
returns TABLE(id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone, capacity integer, spots_left integer)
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
                     where i.id = p_item_id and (i.owner_id = auth.uid() or (private.is_staff()
                       and (private.is_admin() or private.item_work_site(i.id) in (select private.my_sites())))))
  order by w.starts_at;
$$;

create or replace function public.bill_preview(p_customer_id uuid default NULL::uuid, p_at timestamp with time zone default now())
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
  if v_customer is distinct from auth.uid() and not (private.is_staff()
     and (private.is_admin() or v_customer in (select private.my_people()))) then
    raise exception 'Only staff at their site can see another customer''s bill' using errcode = '42501';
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

create or replace function public.pick_list(p_site_id uuid, p_date date)
returns TABLE(item_id uuid, title text, size_category size_category, status item_status, owner_name text, booking_id uuid, window_starts_at timestamp with time zone, locker text, shelf text, place text, place_kind location_kind, label_code text, pulled boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_staff();
  perform private.check_site(p_site_id);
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

create or replace function public.cancel_pickup(p_pickup_id uuid)
returns pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  select * into v_pickup from public.pickups where id = p_pickup_id for update;
  if not found or (v_pickup.customer_id <> auth.uid() and not private.is_staff()) then
    raise exception 'That is not your pickup' using errcode = '42501';
  end if;
  perform private.check_site(v_pickup.site_id);
  if v_pickup.status = 'cancelled' then
    return v_pickup;
  end if;
  if v_pickup.status <> 'booked'
     or exists (
       select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
       where pi.pickup_id = v_pickup.id and i.status <> 'expected'
     ) then
    raise exception 'This pickup has started and cannot be cancelled' using errcode = '22023';
  end if;
  update public.pickups set status = 'cancelled' where id = v_pickup.id returning * into v_pickup;
  return v_pickup;
end;
$$;

create or replace function public.cancel_collection(p_booking_id uuid)
returns collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.collection_bookings;
begin
  select * into v_booking from public.collection_bookings where id = p_booking_id for update;
  if not found or (v_booking.customer_id is distinct from auth.uid() and not private.is_staff()) then
    raise exception 'That is not your booking' using errcode = '42501';
  end if;
  perform private.check_site(w.site_id) from public.collection_windows w where w.id = v_booking.window_id;
  if v_booking.status = 'booked' then
    update public.collection_bookings set status = 'cancelled' where id = v_booking.id returning * into v_booking;
  end if;
  return v_booking;
end;
$$;

create or replace function public.handle_feedback(p_id uuid)
returns feedback
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.feedback;
begin
  perform private.require_staff();
  if not private.is_admin() and not exists (
    select 1 from public.feedback where id = p_id and customer_id in (select private.my_people())
  ) then
    raise exception 'No such feedback' using errcode = 'P0002';
  end if;
  update public.feedback set handled_at = coalesce(handled_at, now()), handled_by = coalesce(handled_by, auth.uid())
  where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'No such feedback' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

create or replace function public.assign_pickup(p_pickup_id uuid, p_driver_id uuid)
returns pickups
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pickup public.pickups;
begin
  perform private.require_staff();
  if p_driver_id is not null
     and not exists (select 1 from public.profiles where id = p_driver_id and role in ('driver', 'staff', 'admin')) then
    raise exception 'Pick a driver' using errcode = '22023';
  end if;
  if p_driver_id is not null and not exists (
    select 1 from public.profiles d where d.id = p_driver_id and (d.role = 'admin' or exists (
      select 1 from public.site_members m join public.pickups p on p.site_id = m.site_id
      where p.id = p_pickup_id and m.profile_id = d.id))
  ) then
    raise exception 'That person does not work at the site of this pickup' using errcode = '22023';
  end if;
  update public.pickups set driver_id = p_driver_id
  where id = p_pickup_id and status = 'booked'
  returning * into v_pickup;
  if not found then
    raise exception 'No open pickup with that id' using errcode = 'P0002';
  end if;
  return v_pickup;
end;
$$;

create or replace function private.driver_sees_item(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_driver() and exists (
    select 1 from public.pickup_items pi
    join public.pickups p on p.id = pi.pickup_id
    where pi.item_id = p_item_id and p.driver_id = auth.uid() and p.status <> 'cancelled'
      and p.site_id in (select private.my_sites())
  );
$$;

alter policy "Drivers read items on their pickups" on public.items
using ((select private.is_driver()) and id in (select private.driver_items()));
alter policy "Drivers read photos on their pickups" on public.item_photos
using ((select private.is_driver()) and item_id in (select private.driver_items()));

create or replace function private.driver_sees_path(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_driver() and exists (
    select 1 from public.pickup_items pi
    join public.pickups p on p.id = pi.pickup_id
    where pi.item_id::text = (storage.foldername(p_name))[1]
      and p.driver_id = auth.uid() and p.status <> 'cancelled'
      and p.site_id in (select private.my_sites())
  );
$$;

create or replace function private.works_pickup(p_pickup_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  return exists (
    select 1 from public.pickups p
    where p.id = p_pickup_id and p.site_id in (select private.my_sites())
      and (private.is_staff() or (p.driver_id = auth.uid() and private.is_driver()))
  );
end;
$$;
