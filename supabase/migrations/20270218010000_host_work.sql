-- The host's own work: taking in other people's things, in the space they were approved for.
--
-- The space becomes a site of its own under a region that is `hosted`, apart from the host's private
-- home. What a renter keeps there is an ordinary stored thing of the renter's. What is different:
--  - Only the functions below put things in or take them out. Our team, the shop, collections and
--    deliveries cannot (private.items_at_host), and our own rent and fees are not charged.
--  - A host stays a customer. They and their helpers see the things in their own space through
--    functions that leave out prices, values, bills, surnames and addresses.
-- Booking comes in a later step: until then an admin adds who stores there.

alter table public.locations add column hosted boolean not null default false;
comment on column public.locations.hosted is
  'With a host. Taken from what it is in; only the functions for hosts add or move anything here.';

alter table public.host_applications
  add column site_id uuid unique references public.locations (id) on delete restrict,
  add column trained_at timestamptz;

create table public.host_times (
  application_id uuid not null references public.host_applications (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6), -- 0 is Sunday
  opens time not null,
  closes time not null check (closes > opens),
  primary key (application_id, weekday)
);

-- Someone who helps the host with other people's things. We check them before they can.
create table public.host_helpers (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.host_applications (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  email text not null check (email = lower(email) and length(email) between 5 and 200),
  profile_id uuid references public.profiles (id) on delete cascade, -- set when they are cleared
  checked_on date,
  expires_on date check (expires_on > checked_on),
  trained_at timestamptz,
  created_at timestamptz not null default now(),
  constraint host_helpers_cleared check (num_nonnulls(profile_id, checked_on, expires_on) in (0, 3)),
  unique (application_id, email)
);
create index host_helpers_profile on public.host_helpers (profile_id);

-- Someone who keeps things with a host. A practice one is for the supervised first intake.
create table public.host_stays (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.host_applications (id) on delete cascade,
  renter_id uuid not null references public.profiles (id) on delete cascade,
  practice boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index host_stays_one_open on public.host_stays (application_id, renter_id) where ended_at is null;
create index host_stays_renter on public.host_stays (renter_id);

-- A bin at a host is for one renter.
create table public.host_bins (
  location_id uuid primary key references public.locations (id) on delete cascade,
  stay_id uuid not null references public.host_stays (id) on delete cascade
);
create index host_bins_stay on public.host_bins (stay_id);

alter table public.host_times enable row level security;
alter table public.host_helpers enable row level security;
alter table public.host_stays enable row level security;
alter table public.host_bins enable row level security;
revoke all on public.host_times, public.host_helpers, public.host_stays, public.host_bins from anon, authenticated;

alter table public.host_events drop constraint host_events_what_check;
alter table public.host_events add constraint host_events_what_check check (what in (
  'applied', 'changed', 'check_passed', 'check_failed', 'approved', 'refused', 'second_look', 'host_paused',
  'host_resumed', 'team_paused', 'team_resumed', 'withdrawn', 'trained', 'helper_added', 'helper_cleared',
  'helper_removed', 'stay_added', 'stay_ended', 'taken_back'));

-- ---------------------------------------------------------------------------
-- Nothing else touches what is with a host
-- ---------------------------------------------------------------------------
-- On only around the writes in the functions below.
create function private.host_working()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('storage.host_work', true), '') = 'on';
$$;

create function private.locations_hosted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is not null then
    select hosted into new.hosted from public.locations where id = new.parent_id;
  end if;
  if private.host_working() then
    return new;
  end if;
  if tg_op = 'INSERT' and new.hosted or tg_op = 'UPDATE' and (old.hosted <> new.hosted
    or (new.hosted and new.parent_id is distinct from old.parent_id)) then
    raise exception 'Only the host changes the space at a host' using errcode = '22023', hint = 'at_host';
  end if;
  return new;
end;
$$;
create trigger b_hosted before insert or update of parent_id, hosted on public.locations
  for each row execute function private.locations_hosted();

create function private.items_at_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.host_working() then
    return new;
  end if;
  if exists (select 1 from public.locations where hosted
    and id in (new.location_id, case when tg_op = 'UPDATE' then old.location_id end)) then
    raise exception 'It is with a host. That is not possible there yet.' using errcode = '22023', hint = 'at_host';
  end if;
  return new;
end;
$$;
create trigger b_at_host before insert or update of location_id, status, owner_id, removed_at on public.items
  for each row execute function private.items_at_host();

-- As before, and with a host: no fee of ours, other words, and nobody leaves things or a stay behind.

create or replace function private.post_intake_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee integer;
  v_load public.pickup_loads;
begin
  if new.status <> 'stored' or new.in_own_place
     or exists (select 1 from public.locations where id = new.location_id and hosted) then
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
$function$;

create or replace function private.notify_item_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text := coalesce(nullif(trim(new.title), ''), 'Your item');
  v_location text;
  v_place text;
begin
  if new.in_own_place then
    return new;
  end if;
  if exists (select 1 from public.locations where id = new.location_id and hosted) then
    if tg_op = 'INSERT' then
      insert into public.notifications (user_id, kind, item_id, title, body)
      values (new.owner_id, 'item_arrived', new.id, v_name || ' is with your host',
        'Your host has put it away. Open the app to see it.');
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  -- Arrived: first time in storage, not when it comes back off sale.
  if new.status = 'stored' and (tg_op = 'INSERT' or old.status in ('in_transit', 'expected')) then
    select name into v_location from public.locations where id = new.location_id;
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_arrived', new.id, v_name || ' is stored',
      'It is safe in storage' || coalesce(' in ' || v_location, '') || '. Open the app to sell it or add details.');
  elsif new.status = 'sold' and old.status = 'for_sale' then
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_sold', new.id, v_name || ' sold',
      'Your share comes off your bill. Open the app to see it.');
  elsif new.status = 'ready' and private.active_delivery(new.id) is null then
    select coalesce(nullif(trim(s.address), ''), s.name) into v_place
    from public.locations s where s.id = private.location_site_id(new.location_id);
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_ready', new.id, v_name || ' is ready to collect',
      'It is in the collection locker' || coalesce(' at ' || v_place, '') || '. Come by in your collection window.');
  end if;
  return new;
end;
$function$;

create or replace function private.deletion_blockers(p_customer_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out text[] := '{}';
  v_count integer;
  v_until timestamptz;
  v_balance integer;
  v_month date := date_trunc('month', now() at time zone 'America/Vancouver')::date;
begin
  if exists (select 1 from public.pickups where customer_id = p_customer_id and status = 'booked') then
    v_out := v_out || 'You have a pickup booked. Cancel it first.'::text;
  end if;

  select count(*) into v_count from public.items
  where owner_id = p_customer_id and not in_own_place and status in ('in_transit', 'stored', 'for_sale', 'return_requested', 'ready');
  if v_count > 0 then
    v_out := v_out || case when v_count = 1 then '1 thing is still with us. Bring it home first.'
      else format('%s things are still with us. Bring them home first.', v_count) end;
  end if;

  if exists (select 1 from public.host_stays s join public.host_applications a on a.id = s.application_id
    where a.host_id = p_customer_id and s.ended_at is null) then
    v_out := v_out || 'You still keep things for someone as a host. They have to be collected first.'::text;
  end if;
  if exists (select 1 from public.items where owner_id = p_customer_id and status = 'sold') then
    v_out := v_out || 'Something you sold is waiting for its buyer.'::text;
  end if;

  select max(o.return_window_ends_at) into v_until
  from public.orders o join public.items i on i.id = o.item_id
  where i.owner_id = p_customer_id and o.status = 'handed_over' and o.return_window_ends_at > now();
  if v_until is not null then
    v_out := v_out || format('A buyer can still return something you sold, until %s.',
      to_char(v_until at time zone 'America/Vancouver', 'FMMonth FMDD'));
  end if;
  if exists (
    select 1 from public.orders o join public.items i on i.id = o.item_id
    where i.owner_id = p_customer_id and o.dispute_status = 'open'
  ) then
    v_out := v_out || 'A buyer has disputed a payment for something you sold.'::text;
  end if;

  if exists (select 1 from public.payouts where customer_id = p_customer_id and status in ('requested', 'approved')) then
    v_out := v_out || 'A payout to your bank is on its way.'::text;
  end if;

  -- Storage is billed after the month ends.
  if exists (
    select 1 from public.rentals r
    where r.customer_id = p_customer_id
      and (r.ended_at at time zone 'America/Vancouver')::date >= v_month - interval '1 month'
      and not exists (
        select 1 from public.statements s
        where s.customer_id = p_customer_id
          and s.period = date_trunc('month', r.ended_at at time zone 'America/Vancouver')::date
      )
  ) then
    v_out := v_out || 'Your last storage bill comes on the 1st of the month.'::text;
  end if;

  select coalesce(sum(amount), 0) into v_balance from public.ledger_entries where customer_id = p_customer_id;
  if v_balance > 0 then
    v_out := v_out || format('You owe $%s.', to_char(v_balance / 100.0, 'FM999990.00'));
  elsif v_balance < 0 then
    v_out := v_out || format('We owe you $%s. Ask for a payout under Money, or write to us if you cannot.',
      to_char(-v_balance / 100.0, 'FM999990.00'));
  end if;
  return v_out;
end;
$function$;

create or replace function private.forget_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.host_applications where host_id = new.id;
  delete from public.host_helpers where profile_id = new.id;
  return null;
end;
$$;

create or replace function private.withdraw_host(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.host_stays where application_id = p_id and ended_at is null) then
    raise exception 'You still keep things for someone. They have to be collected first'
      using errcode = '55000';
  end if;
  update public.host_applications set status = 'withdrawn', address = null, key_holders = null where id = p_id;
  delete from public.host_helpers where application_id = p_id;
  perform private.add_host_event(p_id, 'withdrawn');
end;
$$;

-- ---------------------------------------------------------------------------
-- Who works where, and what is there
-- ---------------------------------------------------------------------------
-- The host, and helpers we cleared, for as long as that is good.
create function private.my_host_places()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.host_applications
  where host_id = auth.uid() and status <> 'withdrawn' and private.user_role() = 'customer'
  union
  select a.id from public.host_helpers h join public.host_applications a on a.id = h.application_id
  where h.profile_id = auth.uid() and h.expires_on >= private.host_day() and a.status <> 'withdrawn'
    and private.user_role() = 'customer';
$$;

create function private.require_host_place(p_application_id uuid)
returns public.host_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
begin
  perform private.refuse_team();
  select * into a from public.host_applications
  where id = p_application_id and id in (select private.my_host_places()) for update;
  if not found then
    raise exception 'You do not work at that space' using errcode = '42501';
  end if;
  return a;
end;
$$;

-- The things of open stays in the spaces someone works at. Their photos follow this too.
create function private.host_items()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with places as (
    select l.id from public.host_applications a
    join public.locations room on room.parent_id = a.site_id
    join public.locations l on l.parent_id = room.id
    where a.id in (select private.my_host_places())
  )
  select i.id from public.items i where i.location_id in (select id from places) and i.removed_at is null;
$$;
grant execute on function private.host_items() to authenticated;

create policy "Hosts read photos of what they keep" on public.item_photos for select to authenticated
  using (item_id in (select private.host_items()));
create policy "Hosts add photos of what they keep" on public.item_photos for insert to authenticated
  with check (kind = 'intake' and storage_path like item_id::text || '/%' and item_id in (select private.host_items()));
create policy "Hosts read photo files" on storage.objects for select to authenticated
  using (bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select t::text from private.host_items() t));
create policy "Hosts upload photo files" on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos'
    and (storage.foldername(name))[1] in (select t::text from private.host_items() t));

-- How full it is. Anything outside a bin counts as a large thing.
create function private.host_room_used(p_application_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'bins_used', (select count(*) from public.host_bins b join public.host_stays s on s.id = b.stay_id
      where s.application_id = p_application_id and s.ended_at is null),
    'large_used', (select count(*) from public.host_applications a
      join public.locations room on room.parent_id = a.site_id
      join public.locations spot on spot.parent_id = room.id and spot.kind = 'spot'
      join public.items i on i.location_id = spot.id
      where a.id = p_application_id));
$$;

create function private.first_name(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Customer') from public.profiles where id = p_profile_id;
$$;

-- Why the caller cannot take in for this stay now, or null when they can.
create function private.host_cannot_take_in(a public.host_applications, p_practice boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when a.team_paused_at is not null then 'We paused hosting here. Nothing new can come in for now'
    when a.host_id <> auth.uid() and not exists (select 1 from public.host_helpers h
      where h.application_id = a.id and h.profile_id = auth.uid() and h.trained_at is not null)
      then 'Finish the training first'
    when p_practice and a.trained_at is null then 'Finish the training first'
    when p_practice and a.status in ('waiting', 'approved') then null
    when private.host_state(a) <> 'ready' then 'This space cannot take in anything new now'
  end;
$$;

-- The application as the host and admins see it: also times, helpers, training and how full it is.
create or replace function private.host_shown(a public.host_applications)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(a) - '{host_id, decided_by, place_changed_at, keys_changed_at, site_id}'::text[]
    || private.host_room_used(a.id)
    || jsonb_build_object(
    'state', private.host_state(a),
    'missing', private.host_missing(a),
    'opening', coalesce((
      select jsonb_agg(jsonb_build_object('weekday', t.weekday, 'opens', to_char(t.opens, 'HH24:MI'),
        'closes', to_char(t.closes, 'HH24:MI')) order by t.weekday)
      from public.host_times t where t.application_id = a.id), '[]'),
    'helpers', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'email', h.email, 'expires_on', h.expires_on,
        'cleared', coalesce(h.expires_on >= private.host_day(), false), 'trained', h.trained_at is not null)
        order by h.created_at, h.id)
      from public.host_helpers h where h.application_id = a.id), '[]'),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object('kind', c.kind, 'passed', c.passed, 'checked_on', c.checked_on,
        'expires_on', c.expires_on, 'note', c.note) order by c.kind)
      from private.host_last_checks(a) c), '[]'));
$$;

-- ---------------------------------------------------------------------------
-- The host's settings
-- ---------------------------------------------------------------------------
-- All of the week at once: [{"weekday": 6, "opens": "09:00", "closes": "12:00"}].
create function public.save_host_times(p_times jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  if jsonb_typeof(p_times) is distinct from 'array' or jsonb_array_length(p_times) > 7 then
    raise exception 'Give the times for each day' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_times) as t (weekday smallint, opens time, closes time)
    where t.weekday is null or t.opens is null or t.closes is null or t.closes <= t.opens) then
    raise exception 'Each day has to close after it opens' using errcode = '22023';
  end if;
  delete from public.host_times where application_id = a.id;
  insert into public.host_times (application_id, weekday, opens, closes)
  select a.id, t.weekday, t.opens, t.closes
  from jsonb_to_recordset(p_times) as t (weekday smallint, opens time, closes time);
  perform private.add_host_event(a.id, 'changed', 'Opening times');
end;
$$;

create function public.add_host_helper(p_name text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
  v_email text := lower(trim(p_email));
begin
  if coalesce(trim(p_name), '') = '' or coalesce(v_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Give their name and email' using errcode = '22023';
  end if;
  if (select count(*) from public.host_helpers where application_id = a.id) >= 5 then
    raise exception 'A host can have 5 helpers' using errcode = '22023';
  end if;
  insert into public.host_helpers (application_id, name, email) values (a.id, trim(p_name), v_email)
  on conflict (application_id, email) do nothing;
  if found then
    perform private.add_host_event(a.id, 'helper_added', trim(p_name));
  end if;
end;
$$;

-- The host or an admin. It ends at once.
create function public.remove_host_helper(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.host_helpers;
begin
  delete from public.host_helpers x where x.id = p_id and (private.is_admin() or exists (
    select 1 from public.host_applications a where a.id = x.application_id and a.host_id = auth.uid()))
  returning * into h;
  if h.id is null then
    raise exception 'No such helper' using errcode = 'P0002';
  end if;
  perform private.add_host_event(h.application_id, 'helper_removed', h.name);
end;
$$;

-- We checked their ID and criminal record. They need an account with that email by then.
create function public.clear_host_helper(p_id uuid, p_checked_on date, p_expires_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.host_helpers;
  v_profile uuid;
begin
  perform private.require_admin();
  select * into h from public.host_helpers where id = p_id for update;
  if not found then
    raise exception 'No such helper' using errcode = 'P0002';
  end if;
  if p_checked_on is null or p_checked_on > current_date + 1 then
    raise exception 'Give the day it was checked, not one to come' using errcode = '22023';
  end if;
  if p_expires_on is null or p_expires_on <= p_checked_on then
    raise exception 'Give the last day this is good for' using errcode = '22023';
  end if;
  select p.id into v_profile from public.profiles p
  where p.role = 'customer' and p.deleted_at is null and (lower(p.email) = h.email
    or exists (select 1 from public.profile_emails e where e.profile_id = p.id and lower(e.email) = h.email))
    and p.id <> (select host_id from public.host_applications where id = h.application_id);
  if v_profile is null then
    raise exception 'They need their own STOR.IST account with that email first' using errcode = '22023';
  end if;
  update public.host_helpers set profile_id = v_profile, checked_on = p_checked_on, expires_on = p_expires_on
  where id = p_id;
  perform private.add_host_event(h.application_id, 'helper_cleared', h.name);
end;
$$;

-- They went through all of the training in the app. An admin still records the check after the first
-- supervised intake.
create function public.finish_host_training(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.require_host_place(p_application_id);
begin
  if a.host_id = auth.uid() then
    update public.host_applications set trained_at = now() where id = a.id and trained_at is null;
  else
    update public.host_helpers set trained_at = now()
    where application_id = a.id and profile_id = auth.uid() and trained_at is null;
  end if;
  if found then
    perform private.add_host_event(a.id, 'trained');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admins: who stores with a host, until people can book
-- ---------------------------------------------------------------------------
create function public.add_host_stay(p_application_id uuid, p_email text, p_practice boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_application_id);
  v_renter uuid;
  v_region uuid;
  v_site uuid;
  v_id uuid;
  v_name text;
begin
  if not p_practice and private.host_state(a) <> 'ready' then
    raise exception 'Only an approved host can store for people. Before that, add a practice' using errcode = '55000';
  end if;
  if a.status not in ('waiting', 'approved') then
    raise exception 'This application was refused' using errcode = '55000';
  end if;
  select p.id into v_renter from public.profiles p
  where p.role = 'customer' and p.deleted_at is null and lower(p.email) = lower(trim(p_email));
  if v_renter is null then
    raise exception 'No customer has that email' using errcode = 'P0002';
  end if;
  if v_renter = a.host_id or exists (select 1 from public.host_helpers
    where application_id = a.id and profile_id = v_renter) then
    raise exception 'Choose someone who does not work there' using errcode = '22023';
  end if;
  if a.site_id is null then
    perform pg_advisory_xact_lock(hashtext('hosts region'));
    perform set_config('storage.host_work', 'on', true);
    select id into v_region from public.locations where kind = 'region' and hosted;
    if v_region is null then
      insert into public.locations (kind, name, hosted) values ('region', 'Hosts', true) returning id into v_region;
    end if;
    -- Hosts can have the same first name: "Hanna's space", then "Hanna's space 2".
    v_name := private.first_name(a.host_id) || '''s space';
    insert into public.locations (kind, name, parent_id)
    select 'site', t.name, v_region
    from (select n, v_name || case when n > 1 then ' ' || n else '' end as name
      from generate_series(1, (select count(*) + 1 from public.locations where parent_id = v_region)) n) t
    where not exists (select 1 from public.locations l where l.parent_id = v_region and l.name = t.name)
    order by t.n limit 1
    returning id into v_site;
    insert into public.locations (kind, name, parent_id) values ('locker', a.place_name, v_site);
    perform set_config('storage.host_work', '', true);
    update public.host_applications set site_id = v_site where id = a.id;
  end if;
  insert into public.host_stays (application_id, renter_id, practice, created_by)
  values (a.id, v_renter, p_practice, auth.uid())
  on conflict (application_id, renter_id) where ended_at is null do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'They store there already' using errcode = '23505';
  end if;
  perform private.add_host_event(a.id, 'stay_added', case when p_practice then 'Practice' end);
  return v_id;
end;
$$;

-- Takes a thing out of the host's space for good.
create function private.host_thing_gone(p_item_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  perform set_config('storage.host_work', 'on', true);
  perform private.change_status(v_item, 'returned', p_note);
  perform private.set_item_custody(v_item.id, null, null);
  update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
  update public.items set removed_at = now() where id = v_item.id;
  perform set_config('storage.host_work', '', true);
end;
$$;

-- A practice ends with everything in it cleared away. A real stay ends once its things are gone.
create function public.end_host_stay(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
  a public.host_applications;
  v_item uuid;
begin
  perform private.require_admin();
  -- The application first, as the host's own functions do.
  select x.* into a from public.host_applications x join public.host_stays y on y.application_id = x.id
  where y.id = p_id for update of x;
  select * into s from public.host_stays where id = p_id for update;
  if s.id is null or s.ended_at is not null then
    raise exception 'That has ended already' using errcode = 'P0002';
  end if;
  for v_item in
    select i.id from public.items i
    where i.owner_id = s.renter_id and i.removed_at is null and private.location_site_id(i.location_id) = a.site_id
    order by i.id
  loop
    if not s.practice then
      raise exception 'Their things are still there' using errcode = '55000';
    end if;
    perform private.host_thing_gone(v_item, 'Practice ended');
  end loop;
  update public.labels l set retired_at = now()
  where l.target_type = 'bin' and l.retired_at is null
    and l.target_id in (select location_id from public.host_bins where stay_id = s.id);
  update public.host_stays set ended_at = now() where id = s.id;
  perform private.add_host_event(s.application_id, 'stay_ended', case when s.practice then 'Practice' end);
end;
$$;

create or replace function public.get_host(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
begin
  perform private.require_admin();
  select * into a from public.host_applications where id = p_id;
  if not found then
    return null;
  end if;
  perform private.log_access(auth.uid(), a.host_id, 'customer_opened', 'Host application');
  return private.host_shown(a) || (
    select jsonb_build_object('host_id', p.id, 'host_name', p.full_name, 'host_email', p.email, 'host_phone', p.phone)
    from public.profiles p where p.id = a.host_id
  ) || jsonb_build_object(
    'stays', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'renter_id', s.renter_id,
        'renter', coalesce(r.full_name, r.email), 'practice', s.practice, 'created_at', s.created_at,
        'ended_at', s.ended_at,
        'bins', (select count(*) from public.host_bins b where b.stay_id = s.id),
        'things', (select count(*) from public.items i where i.owner_id = s.renter_id and s.ended_at is null
          and private.location_site_id(i.location_id) = a.site_id)) order by s.created_at desc, s.id), '[]')
      from public.host_stays s join public.profiles r on r.id = s.renter_id where s.application_id = a.id),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'what', e.what, 'note', e.note,
        'at', e.created_at, 'by', w.full_name) order by e.id desc), '[]')
      from public.host_events e left join public.profiles w on w.id = e.actor_id where e.application_id = a.id),
    'earlier', (
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'place_name', o.place_name, 'reason', o.reason,
        'created_at', o.created_at) order by o.created_at desc), '[]')
      from public.host_applications o where o.host_id = a.host_id and o.id <> a.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- The work: what a host and their helpers do in the staff app
-- ---------------------------------------------------------------------------
-- Every space they work at, with who stores there and what. First names only, no prices or values.
create function public.host_work()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'place_name', a.place_name, 'mine', a.host_id = auth.uid(), 'state', private.host_state(a),
    'trained', case when a.host_id = auth.uid() then a.trained_at is not null else exists (
      select 1 from public.host_helpers h
      where h.application_id = a.id and h.profile_id = auth.uid() and h.trained_at is not null) end,
    'bins_max', a.bins_max, 'large_max', a.large_max,
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'renter', private.first_name(s.renter_id), 'practice', s.practice,
        'cannot_take_in', private.host_cannot_take_in(a, s.practice),
        'bins', coalesce((
          select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'code', lb.code) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id
          left join public.labels lb on lb.target_type = 'bin' and lb.target_id = l.id and lb.retired_at is null
          where b.stay_id = s.id), '[]'),
        'things', coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'code', il.code,
            'bin_id', case when at.kind = 'bin' then at.id end, 'at', i.created_at,
            'photo', (select ph.storage_path from public.item_photos ph where ph.item_id = i.id
              order by ph.kind = 'intake' desc, ph.created_at desc limit 1)) order by i.created_at desc, i.id)
          from public.items i join public.locations at on at.id = i.location_id
          join public.locations room on room.id = at.parent_id and room.parent_id = a.site_id
          left join public.labels il on il.id = i.label_id
          where i.owner_id = s.renter_id and i.removed_at is null), '[]')
      ) order by s.created_at, s.id)
      from public.host_stays s where s.application_id = a.id and s.ended_at is null), '[]')
  ) || private.host_room_used(a.id) order by a.host_id = auth.uid() desc, a.created_at), '[]')
  from public.host_applications a where a.id in (select private.my_host_places());
$$;

-- The stay with its application, both locked, when the caller works there.
create function private.host_stay(p_stay_id uuid)
returns public.host_stays
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
begin
  perform private.require_host_place((select application_id from public.host_stays where id = p_stay_id));
  select * into s from public.host_stays where id = p_stay_id and ended_at is null for update;
  if not found then
    raise exception 'They no longer store here' using errcode = 'P0002';
  end if;
  return s;
end;
$$;

create function private.host_room(p_application_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.host_applications a
  join public.locations l on l.parent_id = a.site_id and l.kind = 'locker' where a.id = p_application_id;
$$;

create function private.check_host_intake(s public.host_stays)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  v_why text;
begin
  select * into a from public.host_applications where id = s.application_id;
  v_why := private.host_cannot_take_in(a, s.practice);
  if v_why is not null then
    raise exception '%', v_why using errcode = '55000';
  end if;
end;
$$;

-- A new bin for one renter, with the label that was scanned. The app gives the id, so sending it
-- twice makes one bin.
create function public.host_add_bin(p_stay_id uuid, p_bin_id uuid, p_label_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_stay(p_stay_id);
  v_used integer;
  v_max integer;
  v_nr integer;
begin
  if exists (select 1 from public.host_bins where location_id = p_bin_id and stay_id = s.id) then
    return;
  end if;
  perform private.check_host_intake(s);
  v_used := (private.host_room_used(s.application_id) ->> 'bins_used')::integer;
  select bins_max into v_max from public.host_applications where id = s.application_id;
  if v_used >= v_max then
    raise exception 'It is full: you have room for % bins', v_max using errcode = '55000';
  end if;
  -- One more than the highest: a practice that ended leaves gaps.
  select coalesce(max(substring(name from '^Bin (\d{1,6})$')::integer), 0) + 1 into v_nr from public.locations
  where parent_id = private.host_room(s.application_id) and kind = 'bin';
  perform set_config('storage.host_work', 'on', true);
  insert into public.locations (id, kind, name, parent_id)
  values (p_bin_id, 'bin', 'Bin ' || v_nr, private.host_room(s.application_id));
  perform set_config('storage.host_work', '', true);
  insert into public.host_bins (location_id, stay_id) values (p_bin_id, s.id);
  perform private.bind_label_internal(p_label_code, 'bin', p_bin_id);
end;
$$;

-- The bin of this stay, or for a large thing the open floor.
create function private.host_target(s public.host_stays, p_bin_id uuid, p_label_code text, p_labelled boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid := private.host_room(s.application_id);
  v_spot uuid;
  v_max integer;
begin
  if p_bin_id is not null then
    if not exists (select 1 from public.host_bins where location_id = p_bin_id and stay_id = s.id) then
      raise exception 'That bin is not theirs' using errcode = '42501';
    end if;
    return p_bin_id;
  end if;
  if p_label_code is null and not p_labelled then
    raise exception 'Outside a bin it needs its own label. Scan a new label for it' using errcode = '22023';
  end if;
  select large_max into v_max from public.host_applications where id = s.application_id;
  if (private.host_room_used(s.application_id) ->> 'large_used')::integer >= v_max then
    raise exception 'It is full: you have room for % large things', v_max using errcode = '55000';
  end if;
  select id into v_spot from public.locations where parent_id = v_room and kind = 'spot';
  if v_spot is null then
    perform set_config('storage.host_work', 'on', true);
    insert into public.locations (kind, name, parent_id)
    values ('spot', 'Outside the bins', v_room) returning id into v_spot;
    perform set_config('storage.host_work', '', true);
  end if;
  return v_spot;
end;
$$;

-- Takes in one thing: into a bin of this renter, or outside the bins with its own label.
create function public.host_take_in(
  p_stay_id uuid, p_item_id uuid, p_title text, p_bin_id uuid default null, p_label_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_stay(p_stay_id);
  v_to uuid;
begin
  if exists (select 1 from public.items where id = p_item_id) then
    if p_item_id in (select private.host_items())
       and exists (select 1 from public.items where id = p_item_id and owner_id = s.renter_id) then
      return; -- sent twice
    end if;
    raise exception 'That is something else' using errcode = '23505';
  end if;
  perform private.check_host_intake(s);
  if length(trim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Say what it is' using errcode = '22023';
  end if;
  v_to := private.host_target(s, p_bin_id, p_label_code, false);
  perform set_config('storage.host_work', 'on', true);
  perform private.create_item(s.renter_id, 'stored', v_to,
    case when p_bin_id is null then 'oversized' end::public.size_category, trim(p_title), p_item_id);
  if p_label_code is not null then
    perform private.bind_label_internal(p_label_code, 'item', p_item_id);
  end if;
  perform set_config('storage.host_work', '', true);
end;
$$;

-- The thing, locked, with the stay it belongs to.
create function private.host_thing(p_item_id uuid)
returns public.host_stays
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stay uuid;
begin
  select s.id into v_stay from public.items i
  join public.host_applications a on a.site_id = private.location_site_id(i.location_id)
  join public.host_stays s on s.application_id = a.id and s.renter_id = i.owner_id and s.ended_at is null
  where i.id = p_item_id and i.id in (select private.host_items());
  if v_stay is null then
    raise exception 'That is not in your space' using errcode = '42501';
  end if;
  return private.host_stay(v_stay);
end;
$$;

create function public.host_move_thing(p_item_id uuid, p_bin_id uuid default null, p_label_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_thing(p_item_id);
  v_item public.items;
  v_to uuid;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if (p_bin_id is null and v_item.size_category = 'oversized') or v_item.location_id = p_bin_id then
    return; -- it is there
  end if;
  v_to := private.host_target(s, p_bin_id, p_label_code, v_item.label_id is not null);
  perform set_config('storage.host_work', 'on', true);
  update public.items set size_category = null where id = v_item.id;
  perform private.set_item_custody(v_item.id, v_to, v_item.label_id);
  update public.items set size_category = 'oversized' where id = v_item.id and p_bin_id is null;
  if p_label_code is not null then
    perform private.bind_label_internal(p_label_code, 'item', v_item.id);
  end if;
  perform set_config('storage.host_work', '', true);
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action, from_status, to_status,
    from_location_id, to_location_id)
  select i.id, i.label_id, v_to, auth.uid(), 'item_moved', i.status, i.status, v_item.location_id, v_to
  from public.items i where i.id = v_item.id;
end;
$$;

create function public.host_rename_thing(p_item_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.host_thing(p_item_id);
  if length(trim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Say what it is' using errcode = '22023';
  end if;
  update public.items set title = trim(p_title) where id = p_item_id;
end;
$$;

-- Added by mistake. Only within the hour, and it stays in the history.
create function public.host_take_back(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_thing(p_item_id);
  v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if v_item.created_at < now() - interval '1 hour' then
    raise exception 'It was added more than an hour ago. Ask us to take it off' using errcode = '55000';
  end if;
  perform private.host_thing_gone(v_item.id, 'Added by mistake');
  perform private.add_host_event(s.application_id, 'taken_back', v_item.title);
end;
$$;

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.host_working(), private.locations_hosted(), private.items_at_host(), private.require_host_place(uuid),
  private.my_host_places(), private.host_room_used(uuid), private.first_name(uuid),
  private.host_cannot_take_in(public.host_applications, boolean), private.host_thing_gone(uuid, text),
  private.host_stay(uuid), private.host_room(uuid), private.check_host_intake(public.host_stays),
  private.host_target(public.host_stays, uuid, text, boolean), private.host_thing(uuid)
from public, anon, authenticated;
revoke execute on function private.host_items() from public, anon;

revoke execute on function
  public.save_host_times(jsonb), public.add_host_helper(text, text), public.remove_host_helper(uuid),
  public.clear_host_helper(uuid, date, date), public.finish_host_training(uuid),
  public.add_host_stay(uuid, text, boolean), public.end_host_stay(uuid), public.host_work(),
  public.host_add_bin(uuid, uuid, text), public.host_take_in(uuid, uuid, text, uuid, text),
  public.host_move_thing(uuid, uuid, text), public.host_rename_thing(uuid, text), public.host_take_back(uuid)
from public, anon;
grant execute on function
  public.save_host_times(jsonb), public.add_host_helper(text, text), public.remove_host_helper(uuid),
  public.clear_host_helper(uuid, date, date), public.finish_host_training(uuid),
  public.add_host_stay(uuid, text, boolean), public.end_host_stay(uuid), public.host_work(),
  public.host_add_bin(uuid, uuid, text), public.host_take_in(uuid, uuid, text, uuid, text),
  public.host_move_thing(uuid, uuid, text), public.host_rename_thing(uuid, text), public.host_take_back(uuid)
to authenticated;
