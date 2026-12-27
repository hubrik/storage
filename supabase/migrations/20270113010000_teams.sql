-- Teams: a customer lets other people see or manage their things, all of them or only what is in
-- some of their bins and spots.
--
-- The things stay the owner's: so do the bills, the money from sales and the agreement. Someone on
-- the team signs in with an account of their own, and joins only after saying yes in the app.

create type public.team_role as enum ('view', 'manage');

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  email text not null check (email = lower(email)),
  -- Null until they say yes.
  member_id uuid references public.profiles (id) on delete cascade,
  role public.team_role not null,
  -- False: only the places in team_member_spaces.
  everything boolean not null default true,
  invited_at timestamptz not null default now(),
  joined_at timestamptz,
  -- Kept, so that the owner still sees who did what.
  removed_at timestamptz,
  check (member_id is distinct from owner_id),
  check ((member_id is null) = (joined_at is null))
);
comment on table public.team_members is
  'People a customer lets see or manage their things. Read and changed only through functions.';
create unique index team_members_invited_once on public.team_members (owner_id, email) where removed_at is null;
create unique index team_members_joined_once on public.team_members (owner_id, member_id) where removed_at is null;
create index team_members_member on public.team_members (member_id) where removed_at is null;
create index team_members_email on public.team_members (email) where member_id is null and removed_at is null;

create table public.team_member_spaces (
  team_member_id uuid not null references public.team_members (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete cascade,
  primary key (team_member_id, location_id)
);
comment on table public.team_member_spaces is
  'The bins, spots and shelves someone on a team may see. Only the owner''s own things there.';

alter table public.team_members enable row level security;
alter table public.team_member_spaces enable row level security;
revoke all on public.team_members, public.team_member_spaces from anon, authenticated;

alter table public.pickups add column booked_by uuid default auth.uid() references public.profiles (id) on delete set null;
comment on column public.pickups.booked_by is 'Who booked it: the customer, or someone on their team.';

-- ---------------------------------------------------------------------------
-- What the caller may see and manage of other people's
-- ---------------------------------------------------------------------------
create function private.my_teams(p_manage boolean)
returns setof public.team_members
language sql
stable
security definer
set search_path = ''
as $$
  select m.* from public.team_members m
  where m.member_id = auth.uid() and m.removed_at is null and (m.role = 'manage' or not p_manage)
    and private.user_role() = 'customer';
$$;

create function private.team_items(p_manage boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from private.my_teams(p_manage) m
  join public.items i on i.owner_id = m.owner_id and i.removed_at is null
  where m.everything or exists (
    select 1 from public.team_member_spaces s where s.team_member_id = m.id and s.location_id = i.location_id);
$$;

-- Whose whole inventory it is about, for what is not about one thing: pickups.
create function private.team_owners(p_manage boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.owner_id from private.my_teams(p_manage) m where m.everything;
$$;

create function private.team_locations()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.location_id from public.items i
  where i.id in (select private.team_items(false)) and i.location_id is not null;
$$;

create function private.team_bookings()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select bi.booking_id from public.collection_booking_items bi where bi.item_id in (select private.team_items(false));
$$;

revoke execute on function private.my_teams(boolean) from public, anon, authenticated;
revoke execute on function private.team_items(boolean), private.team_owners(boolean), private.team_locations(),
  private.team_bookings() from public, anon;
grant execute on function private.team_items(boolean), private.team_owners(boolean), private.team_locations(),
  private.team_bookings() to authenticated;

-- Someone who manages only some places may change a booking when all of it is theirs to manage.
create function private.manages_booking(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.collection_bookings b where b.id = p_booking_id and b.customer_id = auth.uid())
    or (exists (select 1 from public.collection_booking_items bi where bi.booking_id = p_booking_id)
      and not exists (select 1 from public.collection_booking_items bi
        where bi.booking_id = p_booking_id and bi.item_id not in (select private.team_items(true))));
$$;
revoke execute on function private.manages_booking(uuid) from public, anon, authenticated;

create policy "The team reads items" on public.items for select to authenticated
  using (id in (select private.team_items(false)));
create policy "The team reads item photos" on public.item_photos for select to authenticated
  using (item_id in (select private.team_items(false)));
create policy "The team adds photos" on public.item_photos for insert to authenticated
  with check (kind = 'customer_pre' and storage_path like item_id::text || '/%'
    and item_id in (select private.team_items(true))
    and exists (select 1 from public.items i
      where i.id = item_id and i.status not in ('sold', 'handed_over', 'returned')));
create policy "The team reads photo files" on storage.objects for select to authenticated
  using (bucket_id = 'item-photos'
    and (storage.foldername(name))[1] in (select t::text from private.team_items(false) t));
create policy "The team uploads photo files" on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos'
    and (storage.foldername(name))[1] in (select t::text from private.team_items(true) t));
create policy "The team reads where things are" on public.locations for select to authenticated
  using (id in (select private.team_locations()));
create policy "The team reads bookings" on public.collection_bookings for select to authenticated
  using (id in (select private.team_bookings()));
create policy "The team reads pickups" on public.pickups for select to authenticated
  using (customer_id in (select private.team_owners(false)));

-- ---------------------------------------------------------------------------
-- What owners do, done by someone on their team. Each is the function as it was, with the check on
-- who is asking widened.
-- ---------------------------------------------------------------------------
create or replace function private.my_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if not found or (v_item.owner_id is distinct from auth.uid()
    and p_item_id not in (select private.team_items(true))) then
    raise exception 'That is not one of your things' using errcode = '42501';
  end if;
  return v_item;
end;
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
                     where i.id = p_item_id and (i.owner_id = auth.uid() or i.id in (select private.team_items(false)) or (private.is_staff()
                       and (private.is_admin() or private.item_work_site(i.id) in (select private.my_sites())))))
  order by w.starts_at;
$$;

create or replace function public.item_site(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.item_site(i.id) from public.items i
  where i.id = p_item_id and (i.owner_id = auth.uid() or i.id in (select private.team_items(false)) or (private.is_staff()
    and (private.is_admin() or private.item_work_site(i.id) in (select private.my_sites()))));
$$;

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
  v_owner uuid;
begin
  select * into v_booking from public.collection_bookings where id = p_booking_id;
  if found then
    if not private.manages_booking(v_booking.id) then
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

  -- In the name of whoever owns the things, also when someone on their team books it.
  v_owner := (private.my_item(p_item_ids[1])).owner_id;
  insert into public.collection_bookings (id, window_id, customer_id)
  values (p_booking_id, v_window.id, v_owner)
  returning * into v_booking;

  foreach v_item_id in array p_item_ids loop
    v_item := private.my_item(v_item_id);
    if v_item.owner_id <> v_owner then
      raise exception 'Book the things of one person at a time' using errcode = '22023';
    end if;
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
  if v_booking.id is null or not private.manages_booking(v_booking.id) then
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
  if not found or (not private.manages_booking(v_booking.id) and not private.is_staff()) then
    raise exception 'That is not your booking' using errcode = '42501';
  end if;
  perform private.check_site(w.site_id) from public.collection_windows w where w.id = v_booking.window_id;
  if v_booking.status = 'booked' then
    update public.collection_bookings set status = 'cancelled' where id = v_booking.id returning * into v_booking;
  end if;
  return v_booking;
end;
$$;

-- One more argument, so the old one has to go: two of them could not be told apart.
drop function public.book_pickup(uuid, uuid, date, text, jsonb, text);
create function public.book_pickup(
  p_pickup_id uuid,
  p_site_id uuid,
  p_date date,
  p_address text,
  p_items jsonb,
  p_notes text default null,
  p_owner_id uuid default null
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
  v_owner uuid := coalesce(p_owner_id, auth.uid());
begin
  if private.user_role() is distinct from 'customer' then
    raise exception 'Only customers book pickups' using errcode = '42501';
  end if;

  if v_owner <> auth.uid() and v_owner not in (select private.team_owners(true)) then
    raise exception 'You cannot book pickups for them' using errcode = '42501';
  end if;

  select * into v_pickup from public.pickups where id = p_pickup_id;
  if found then
    if v_pickup.customer_id <> v_owner then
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
  if exists (select 1 from public.pickups where customer_id = v_owner and status = 'booked') then
    raise exception 'There is already a pickup booked' using errcode = '23505';
  end if;

  insert into public.pickups (id, site_id, customer_id, pickup_date, address, notes)
  values (p_pickup_id, v_site.id, v_owner, p_date, trim(p_address), nullif(trim(coalesce(p_notes, '')), ''))
  returning * into v_pickup;

  for v_entry in select * from jsonb_array_elements(p_items) loop
    v_item_id := (v_entry->>'id')::uuid;
    v_title := nullif(trim(coalesce(v_entry->>'title', '')), '');
    select * into v_item from public.items where id = v_item_id for update;
    if found then
      if v_item.owner_id <> v_owner or v_item.status <> 'expected' then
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
        v_owner, 'expected', null,
        nullif(v_entry->>'size', '')::public.size_category, v_title, v_item_id
      );
    end if;
    insert into public.pickup_items (pickup_id, item_id) values (v_pickup.id, v_item_id)
    on conflict do nothing;
  end loop;
  return v_pickup;
end;
$$;
revoke execute on function public.book_pickup(uuid, uuid, date, text, jsonb, text, uuid) from public, anon;
grant execute on function public.book_pickup(uuid, uuid, date, text, jsonb, text, uuid) to authenticated;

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
  if not found or (v_pickup.customer_id <> auth.uid()
    and v_pickup.customer_id not in (select private.team_owners(true)) and not private.is_staff()) then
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

-- For the server functions, which work with more rights than the person asking.
create function public.can_manage_item(p_person_id uuid, p_item_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the server asks this' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.items i where i.id = p_item_id and i.removed_at is null and (
      i.owner_id = p_person_id
      or exists (
        select 1 from public.team_members m join public.profiles p on p.id = m.member_id and p.role = 'customer'
        where m.owner_id = i.owner_id and m.member_id = p_person_id and m.removed_at is null and m.role = 'manage'
          and (m.everything or exists (select 1 from public.team_member_spaces s
            where s.team_member_id = m.id and s.location_id = i.location_id)))));
end;
$$;
revoke execute on function public.can_manage_item(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_manage_item(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The owner's side
-- ---------------------------------------------------------------------------
-- The places that hold the caller's things now, to choose from.
create function public.my_spaces()
returns table (id uuid, kind text, name text, things integer)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.kind::text, l.name, count(*)::integer
  from public.items i join public.locations l on l.id = i.location_id
  where i.owner_id = auth.uid() and i.removed_at is null and i.status in ('stored', 'for_sale', 'return_requested')
  group by l.id, l.kind, l.name
  order by l.kind, l.name;
$$;

create function private.set_team_spaces(p_team_member_id uuid, p_owner_id uuid, p_space_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(p_space_ids) = 0 then
    raise exception 'Pick at least one place, or share everything' using errcode = '22023';
  end if;
  -- A place already shared may be empty by now. Any other has to hold something of theirs.
  if exists (
    select 1 from unnest(p_space_ids) s
    where not exists (select 1 from public.items i where i.owner_id = p_owner_id and i.location_id = s)
      and not exists (select 1 from public.team_member_spaces t
        where t.team_member_id = p_team_member_id and t.location_id = s)
  ) then
    raise exception 'Nothing of yours is there' using errcode = '22023';
  end if;
  delete from public.team_member_spaces
  where team_member_id = p_team_member_id and (p_space_ids is null or location_id <> all (p_space_ids));
  insert into public.team_member_spaces (team_member_id, location_id)
  select p_team_member_id, s from unnest(p_space_ids) s
  on conflict do nothing;
end;
$$;
revoke execute on function private.set_team_spaces(uuid, uuid, uuid[]) from public, anon, authenticated;

-- p_space_ids null: everything, also what they store later.
create function public.invite_to_team(p_email text, p_role public.team_role, p_space_ids uuid[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.profiles;
  v_email text := lower(trim(p_email));
  v_name text;
  v_id uuid;
begin
  -- Locked, so two requests at once cannot both pass the limits.
  select * into v_me from public.profiles where id = auth.uid() for update;
  if not found or v_me.deleted_at is not null or v_me.role <> 'customer' then
    raise exception 'Only customers have a team' using errcode = '42501';
  end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;
  if p_role is null then
    raise exception 'Choose what they can do' using errcode = 'P0001';
  end if;
  if v_email = lower(v_me.email)
     or exists (select 1 from public.profile_emails where profile_id = v_me.id and email = v_email) then
    raise exception 'That is your own email' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.team_members where owner_id = v_me.id and email = v_email and removed_at is null) then
    raise exception 'That person is already on your team' using errcode = 'P0001';
  end if;
  if (select count(*) from public.team_members where owner_id = v_me.id and removed_at is null) >= 10 then
    raise exception 'A team can have 10 people. Remove one first.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.team_members
      where owner_id = v_me.id and invited_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many invitations for now. Try again in an hour.' using errcode = 'P0001';
  end if;

  insert into public.team_members (owner_id, email, role, everything)
  values (v_me.id, v_email, p_role, p_space_ids is null)
  returning id into v_id;
  perform private.set_team_spaces(v_id, v_me.id, p_space_ids);

  -- The name is their own words, and goes to anyone they like: letters only, so it cannot be a link.
  v_name := left(coalesce(nullif(trim(regexp_replace(coalesce(v_me.full_name, ''), '[^[:alpha:] ''’-]+', ' ', 'g')), ''),
    'Someone'), 60);
  insert into public.emails (to_email, subject, body)
  values (v_email, v_name || ' invited you to their STOR.IST team',
    v_name || case p_role when 'manage' then ' wants you to help manage' else ' wants to show you' end
    || ' the things they keep at STOR.IST.' || E'\n\n'
    || 'Open the STOR.IST app and sign in with this email address. The invitation is at the top of the Stuff tab, where you can say yes or no.'
    || E'\n\n' || 'You pay nothing for their things. If you do not know them, you can ignore this email.');
  perform private.call_function('send-emails');
  return v_id;
end;
$$;

create function public.change_team_member(p_id uuid, p_role public.team_role, p_space_ids uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_role is null then
    raise exception 'Choose what they can do' using errcode = 'P0001';
  end if;
  update public.team_members set role = p_role, everything = p_space_ids is null
  where id = p_id and owner_id = auth.uid() and removed_at is null;
  if not found then
    raise exception 'That person is not on your team' using errcode = 'P0002';
  end if;
  perform private.set_team_spaces(p_id, auth.uid(), p_space_ids);
end;
$$;

-- The owner takes someone off, or someone leaves.
create function public.remove_team_member(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.team_members set removed_at = now()
  where id = p_id and auth.uid() in (owner_id, member_id) and removed_at is null;
$$;

create function public.my_team()
returns table (id uuid, email text, name text, role public.team_role, everything boolean, space_ids uuid[], joined boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.email, p.full_name, m.role, m.everything,
    array(select s.location_id from public.team_member_spaces s where s.team_member_id = m.id),
    m.joined_at is not null
  from public.team_members m left join public.profiles p on p.id = m.member_id
  where m.owner_id = auth.uid() and m.removed_at is null
  order by m.invited_at;
$$;

-- What others did with the caller's things, newest first.
create function public.team_changes()
returns table (id uuid, at timestamptz, who text, what text, thing text)
language sql
stable
security definer
set search_path = ''
as $$
  with people as (
    select distinct m.member_id as id, coalesce(nullif(trim(p.full_name), ''), m.email) as name
    from public.team_members m join public.profiles p on p.id = m.member_id
    where m.owner_id = auth.uid()
  )
  select * from (
    select e.id, e.occurred_at as at, w.name, e.to_status::text, coalesce(nullif(trim(i.title), ''), 'Unnamed item')
    from public.items i
    join public.scan_events e on e.item_id = i.id and e.action = 'status_changed'
    join people w on w.id = e.actor_id
    where i.owner_id = auth.uid()
    union all
    select p.id, p.created_at, w.name, 'pickup', to_char(p.pickup_date, 'YYYY-MM-DD')
    from public.pickups p join people w on w.id = p.booked_by
    where p.customer_id = auth.uid()
  ) c
  order by at desc
  limit 20;
$$;

-- ---------------------------------------------------------------------------
-- The other side
-- ---------------------------------------------------------------------------
-- Teams the caller is on, and invitations to an email that is theirs.
create function public.teams_i_am_on()
returns table (id uuid, owner_id uuid, owner_name text, role public.team_role, everything boolean, joined boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.owner_id, coalesce(nullif(trim(o.full_name), ''), 'Someone'), m.role, m.everything,
    m.joined_at is not null
  from public.team_members m join public.profiles o on o.id = m.owner_id
  where m.removed_at is null and private.user_role() = 'customer' and m.owner_id <> auth.uid()
    and (m.member_id = auth.uid() or (m.member_id is null and m.email in (
      select lower(p.email) from public.profiles p where p.id = auth.uid()
      union select e.email from public.profile_emails e where e.profile_id = auth.uid())))
  order by m.invited_at;
$$;

create function public.answer_team_invitation(p_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select t.owner_id into v_owner from public.teams_i_am_on() t where t.id = p_id;
  if not found then
    raise exception 'That invitation is no longer there' using errcode = 'P0002';
  end if;
  if not p_accept then
    update public.team_members set removed_at = now() where id = p_id and member_id is null and removed_at is null;
    return;
  end if;
  -- Invited twice, at two of their emails: one is enough.
  if exists (select 1 from public.team_members
             where owner_id = v_owner and member_id = auth.uid() and removed_at is null and id <> p_id) then
    raise exception 'You are already on this team' using errcode = 'P0001';
  end if;
  update public.team_members set member_id = auth.uid(), joined_at = now()
  where id = p_id and member_id is null and removed_at is null;
end;
$$;

-- Staff see who else may speak for a customer.
create function public.customer_team(p_customer_id uuid)
returns table (id uuid, email text, name text, role public.team_role, spaces text[], joined boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  if not private.is_admin() and p_customer_id not in (select private.my_people()) then
    raise exception 'That belongs to a site you do not work at' using errcode = '42501', hint = 'other_site';
  end if;
  return query
  select m.id, m.email, p.full_name, m.role,
    case when not m.everything then array(select l.name from public.team_member_spaces s
      join public.locations l on l.id = s.location_id where s.team_member_id = m.id order by l.name) end,
    m.joined_at is not null
  from public.team_members m left join public.profiles p on p.id = m.member_id
  where m.owner_id = p_customer_id and m.removed_at is null
  order by m.invited_at;
end;
$$;

revoke execute on function public.my_spaces(), public.invite_to_team(text, public.team_role, uuid[]),
  public.change_team_member(uuid, public.team_role, uuid[]), public.remove_team_member(uuid), public.my_team(),
  public.team_changes(), public.teams_i_am_on(), public.answer_team_invitation(uuid, boolean),
  public.customer_team(uuid) from public, anon;
grant execute on function public.my_spaces(), public.invite_to_team(text, public.team_role, uuid[]),
  public.change_team_member(uuid, public.team_role, uuid[]), public.remove_team_member(uuid), public.my_team(),
  public.team_changes(), public.teams_i_am_on(), public.answer_team_invitation(uuid, boolean),
  public.customer_team(uuid) to authenticated;

-- Someone who deletes their account, or starts working for us, is on no team and has none.
create function private.leave_teams()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.team_members
  where owner_id = new.id or member_id = new.id or (new.deleted_at is not null and email = lower(old.email));
  return null;
end;
$$;
revoke execute on function private.leave_teams() from public, anon, authenticated;
create trigger leave_teams after update of deleted_at, role on public.profiles
  for each row when ((new.deleted_at is not null and old.deleted_at is null)
    or (new.role <> 'customer' and old.role = 'customer'))
  execute function private.leave_teams();
