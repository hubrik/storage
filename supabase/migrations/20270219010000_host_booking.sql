-- Booking a host's space, and handing things over there.
--
-- A renter finds a host by area, says what they bring and when. The host answers; only after a yes
-- does the renter get the address and a one-time code. At the visit the host types the code, takes the
-- things in and seals the bins, and the renter confirms it on their own phone. Collecting goes the same
-- way. A visit is only done when both sides did their part. No money moves yet: the prices of that day
-- are kept with the visit for the next step.
--
-- Nobody reads or writes the tables directly.

alter table public.settings
  add column host_booking_open boolean not null default false,
  add column host_notice_renter_days integer not null default 30 check (host_notice_renter_days between 0 and 365),
  add column host_notice_host_days integer not null default 60 check (host_notice_host_days between 0 and 365);
comment on column public.settings.host_booking_open is
  'Everyone can book a host''s space. While it is off, only the customers an admin invited can.';
grant update (host_booking_open, host_notice_renter_days, host_notice_host_days) on public.settings to authenticated;

alter table public.profiles add column host_renter_invited boolean not null default false;
comment on column public.profiles.host_renter_invited is 'Can book a host''s space while settings.host_booking_open is off.';

alter table public.host_applications
  add column area text check (length(area) between 3 and 80),
  add column intro text check (length(intro) between 10 and 500),
  add column timezone text not null default 'America/Vancouver';
comment on column public.host_applications.area is 'What people read before the host says yes, such as "Uphill, Nelson". Never the address.';
comment on column public.host_applications.intro is 'What people read about the space. What they applied with (about) is only for us.';

alter table public.host_stays
  add column accepted_at timestamptz,
  add column notice_by text check (notice_by in ('renter', 'host')),
  add column ends_on date,
  add constraint host_stays_notice check ((notice_by is null) = (ends_on is null));
update public.host_stays set accepted_at = created_at;

alter table public.host_bins add column seal text check (seal ~ '^[A-Z0-9-]{3,20}$');
comment on column public.host_bins.seal is 'The number on the seal that is on it now. Empty: it is open.';

create table public.host_visits (
  id uuid primary key,
  stay_id uuid not null references public.host_stays (id) on delete cascade,
  application_id uuid not null references public.host_applications (id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  -- asked: the host still has to answer. booked: yes. open: the code was right. checking: the host is
  -- done, and the renter looks at it.
  status text not null check (status in ('asked', 'booked', 'open', 'checking', 'done', 'declined', 'cancelled', 'expired')),
  starts_at timestamptz not null,
  what text check (length(what) between 3 and 1000),
  bins integer not null default 0 check (bins between 0 and 1000),
  large integer not null default 0 check (large between 0 and 100),
  photos text[] not null default '{}' check (cardinality(photos) <= 6),
  bin_price_cents integer,
  large_price_cents integer,
  bin_intake_cents integer,
  thing_intake_cents integer,
  rules_version integer,
  code text not null,
  wrong_codes integer not null default 0,
  words text check (length(words) <= 1000), -- with a no, or when it is called off
  ended_by text check (ended_by in ('renter', 'host')),
  problem text check (length(problem) <= 1000), -- what the renter says is not right
  asked_at timestamptz not null default clock_timestamp(),
  answered_at timestamptz,
  opened_at timestamptz,
  opened_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  ended_at timestamptz,
  constraint host_visits_in_is_complete check (kind = 'out' or (what is not null and bins + large > 0
    and rules_version is not null and num_nulls(bin_price_cents, large_price_cents, bin_intake_cents, thing_intake_cents) = 0)),
  constraint host_visits_ended check ((ended_at is not null) = (status in ('done', 'declined', 'cancelled', 'expired')))
);
create unique index host_visits_one_live on public.host_visits (stay_id)
  where status in ('asked', 'booked', 'open', 'checking');
create unique index host_visits_one_at_a_time on public.host_visits (application_id, starts_at)
  where status in ('asked', 'booked', 'open', 'checking');
create index host_visits_stay on public.host_visits (stay_id, asked_at desc);

-- What came in, or what goes out.
create table public.host_visit_items (
  visit_id uuid not null references public.host_visits (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  primary key (visit_id, item_id)
);
create index host_visit_items_item on public.host_visit_items (item_id);

-- The seal a bin had when it was opened, and the one it got.
create table public.host_visit_bins (
  visit_id uuid not null references public.host_visits (id) on delete cascade,
  bin_id uuid not null references public.locations (id) on delete cascade,
  seal_was text,
  seal_whole boolean,
  seal_new text,
  primary key (visit_id, bin_id)
);
create index host_visit_bins_bin on public.host_visit_bins (bin_id);

alter table public.host_visits enable row level security;
alter table public.host_visit_items enable row level security;
alter table public.host_visit_bins enable row level security;
revoke all on public.host_visits, public.host_visit_items, public.host_visit_bins from anon, authenticated;

-- Photos of what someone wants to bring: in a folder of their own.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('host-photos', 'host-photos', false, 15728640, '{image/jpeg}') on conflict (id) do nothing;

create function private.host_request_photos()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select unnest(v.photos) from public.host_visits v
  where v.application_id in (select private.my_host_places()) and v.status in ('asked', 'booked', 'open', 'checking');
$$;
revoke execute on function private.host_request_photos() from public, anon;
grant execute on function private.host_request_photos() to authenticated;
create policy "Renters add photos of what they bring" on storage.objects for insert to authenticated
  with check (bucket_id = 'host-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Renters read their photos" on storage.objects for select to authenticated
  using (bucket_id = 'host-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Hosts read photos of what is coming" on storage.objects for select to authenticated
  using (bucket_id = 'host-photos' and name in (select private.host_request_photos()));

-- ---------------------------------------------------------------------------
-- Small parts
-- ---------------------------------------------------------------------------
create function private.can_rent(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p, public.settings s
    where p.id = p_user and p.role = 'customer' and p.deleted_at is null
      and (s.host_booking_open or p.host_renter_invited));
$$;

create function private.new_host_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad((('x' || substr(md5(gen_random_uuid()::text), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
$$;

-- Found by people who look for a space.
create function private.host_listed(a public.host_applications)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.host_state(a) = 'ready' and a.trained_at is not null and a.area is not null and a.intro is not null
    and exists (select 1 from public.host_times t where t.application_id = a.id);
$$;

-- What is still free, less what a yes was given for.
create function private.host_room_left(p_application_id uuid)
returns table (bins integer, large integer)
language sql
stable
security definer
set search_path = ''
as $$
  select a.bins_max - (u.used ->> 'bins_used')::integer - h.bins,
    a.large_max - (u.used ->> 'large_used')::integer - h.large
  from public.host_applications a
  cross join lateral (select private.host_room_used(a.id) as used) u
  cross join lateral (select coalesce(sum(v.bins), 0)::integer as bins, coalesce(sum(v.large), 0)::integer as large
    from public.host_visits v where v.application_id = a.id and v.kind = 'in' and v.status = 'booked') h
  where a.id = p_application_id;
$$;

-- Half hours in the opening times of the next three weeks, from a day ahead.
create function private.host_free_times(p_application_id uuid)
returns setof timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select s.at
  from public.host_applications a
  join public.host_times t on t.application_id = a.id
  cross join lateral generate_series(0, 21) d
  cross join lateral (select (now() at time zone a.timezone)::date + d as day) y
  cross join lateral generate_series(y.day + t.opens, y.day + t.closes - interval '30 minutes', interval '30 minutes') g
  cross join lateral (select g at time zone a.timezone as at) s
  where a.id = p_application_id and extract(dow from y.day) = t.weekday and s.at > now() + interval '1 day'
    and not exists (select 1 from public.host_visits v where v.application_id = a.id and v.starts_at = s.at
      and v.status in ('asked', 'booked', 'open', 'checking'))
  order by s.at;
$$;

create function private.host_when(v public.host_visits)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select to_char(v.starts_at at time zone timezone, 'FMDay, FMMonth FMDD "at" FMHH12:MI am')
  from public.host_applications where id = v.application_id;
$$;

-- An email, and a message on their phone.
create function private.tell_person(p_user uuid, p_title text, p_body text, p_where text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body) values (p_user, 'host_visit', p_title, left(p_body, 300));
  insert into public.emails (to_email, to_name, subject, body)
  select email, full_name, p_title,
    'Hello' || coalesce(' ' || nullif(trim(full_name), ''), '') || ',' || E'\n\n' || p_body || E'\n\n' || p_where
  from public.profiles where id = p_user and email is not null and deleted_at is null;
$$;
create function private.tell_renter(v public.host_visits, p_title text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.tell_person((select renter_id from public.host_stays where id = v.stay_id), p_title, p_body,
    'See it under Transfer, Store with a host.');
$$;
create function private.tell_host(v public.host_visits, p_title text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.tell_person((select host_id from public.host_applications where id = v.application_id), p_title, p_body,
    'See it in the STOR.IST Staff app, or under My places, Hosting.');
$$;

-- The things of a stay, where they are.
create function private.host_stay_items(p_stay_id uuid)
returns table (item_id uuid, bin_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, case when at.kind = 'bin' then at.id end
  from public.host_stays s join public.host_applications a on a.id = s.application_id
  join public.locations room on room.parent_id = a.site_id
  join public.locations at on at.parent_id = room.id
  join public.items i on i.location_id = at.id and i.owner_id = s.renter_id and i.removed_at is null
  where s.id = p_stay_id;
$$;

-- The space becomes a site of its own with the first person who stores there.
create function private.make_host_site(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  v_region uuid;
  v_site uuid;
  v_name text;
begin
  select * into a from public.host_applications where id = p_application_id;
  if a.site_id is not null then
    return;
  end if;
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
end;
$$;

-- Bins with nothing in them are free again, and a stay with nothing left and nothing planned is over.
create function private.tidy_host_stay(p_stay_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empty uuid[];
begin
  select array_agg(b.location_id) into v_empty from public.host_bins b
  where b.stay_id = p_stay_id and not exists (select 1 from public.items i where i.location_id = b.location_id and i.removed_at is null);
  update public.labels set retired_at = now()
  where target_type = 'bin' and target_id = any (v_empty) and retired_at is null;
  delete from public.host_bins where location_id = any (v_empty);
  update public.host_stays s set ended_at = now()
  where s.id = p_stay_id and s.ended_at is null and not s.practice
    and not exists (select 1 from public.host_visits v where v.stay_id = s.id and v.status in ('asked', 'booked', 'open', 'checking'))
    and not exists (select 1 from private.host_stay_items(s.id));
end;
$$;

create function private.end_host_visit(p_visit_id uuid, p_status text, p_by text, p_words text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stay uuid;
begin
  update public.host_visits set status = p_status, ended_by = p_by, words = nullif(trim(p_words), ''), ended_at = now(),
    answered_at = coalesce(answered_at, now())
  where id = p_visit_id returning stay_id into v_stay;
  perform private.tidy_host_stay(v_stay);
end;
$$;

-- The visit for one of its two sides, with everything it touches locked. The application comes first,
-- as everywhere else.
create function private.lock_host_visit(p_visit_id uuid, p_side text)
returns public.host_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits;
begin
  select * into v from public.host_visits where id = p_visit_id;
  if p_side = 'host' then
    perform private.require_host_place(v.application_id);
  else
    perform 1 from public.host_applications a join public.host_stays s on s.application_id = a.id
    where s.id = v.stay_id and s.renter_id = auth.uid() for update of a;
    if not found then
      raise exception 'That is not a visit of yours' using errcode = '42501';
    end if;
  end if;
  perform 1 from public.host_stays where id = v.stay_id for update;
  select * into v from public.host_visits where id = p_visit_id for update;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- The renter
-- ---------------------------------------------------------------------------
create function public.find_hosts(p_bins integer, p_large integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_rent(auth.uid()) then
    raise exception 'Storing with a host is not open yet' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'host', private.first_name(a.host_id), 'area', a.area,
      'place_kind', a.place_kind, 'intro', a.intro, 'timezone', a.timezone,
      'opening', private.host_shown(a) -> 'opening', 'bins_left', r.bins, 'large_left', r.large,
      'bin_price_cents', a.bin_price_cents, 'large_price_cents', a.large_price_cents,
      'bin_intake_cents', a.bin_intake_cents, 'thing_intake_cents', a.thing_intake_cents)
      order by a.bin_price_cents * p_bins + a.large_price_cents * p_large, a.area, a.id)
    from public.host_applications a cross join lateral private.host_room_left(a.id) r
    where a.status = 'approved' and private.host_listed(a) and r.bins >= p_bins and r.large >= p_large
      and a.host_id <> auth.uid()
      and not exists (select 1 from public.host_helpers h where h.application_id = a.id and h.profile_id = auth.uid())
  ), '[]');
end;
$$;

-- When someone can come: to a host they can book, or where they store.
create function public.host_free_times(p_application_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.host_stays where application_id = p_application_id and renter_id = auth.uid()
      and ended_at is null)
    and not (private.can_rent(auth.uid()) and exists (
      select 1 from public.host_applications a where a.id = p_application_id and private.host_listed(a))) then
    raise exception 'You cannot book there' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(t) from private.host_free_times(p_application_id) t), '[]');
end;
$$;

-- Ask to bring things. The phone gives the id, so sending it twice asks once.
create function public.ask_host(
  p_visit_id uuid, p_application_id uuid, p_what text, p_bins integer, p_large integer, p_starts_at timestamptz,
  p_photos text[], p_rules_version integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  s public.host_stays;
  v public.host_visits;
  v_left record;
begin
  if not private.can_rent(auth.uid()) then
    raise exception 'Storing with a host is not open yet' using errcode = '42501';
  end if;
  select * into a from public.host_applications where id = p_application_id for update;
  if exists (select 1 from public.host_visits x join public.host_stays y on y.id = x.stay_id
    where x.id = p_visit_id and y.renter_id = auth.uid()) then
    return;
  end if;
  if a.id is null or a.host_id = auth.uid() or not private.host_listed(a) or exists (
    select 1 from public.host_helpers h where h.application_id = a.id and h.profile_id = auth.uid()) then
    raise exception 'This host takes nothing in now. Choose another one' using errcode = '55000';
  end if;
  if p_rules_version is null then
    raise exception 'Say yes to the rules first' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_what, ''))) not between 3 and 1000 then
    raise exception 'Say what you want to bring' using errcode = '22023';
  end if;
  if coalesce(p_bins, -1) < 0 or coalesce(p_large, -1) < 0 or p_bins + p_large = 0 then
    raise exception 'Say how many bins or large things you bring' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_photos) p where p !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'Those are not your photos' using errcode = '42501';
  end if;
  select * into v_left from private.host_room_left(a.id);
  if p_bins > v_left.bins or p_large > v_left.large then
    raise exception 'That does not fit there any more' using errcode = '55000';
  end if;
  if p_starts_at is null or not exists (select 1 from private.host_free_times(a.id) t where t = p_starts_at) then
    raise exception 'That time is taken or closed. Pick another one' using errcode = '55000';
  end if;
  select * into s from public.host_stays where application_id = a.id and renter_id = auth.uid() and ended_at is null for update;
  if s.practice then
    raise exception 'You are in a practice with this host. It has to end first' using errcode = '55000';
  elsif s.ends_on is not null then
    raise exception 'This storage ends soon. Collect your things, or take the notice back first' using errcode = '55000';
  elsif exists (select 1 from public.host_visits x where x.stay_id = s.id and x.status in ('asked', 'booked', 'open', 'checking')) then
    raise exception 'You have a visit planned with this host already' using errcode = '55000';
  end if;
  if s.id is null then
    insert into public.host_stays (application_id, renter_id, created_by) values (a.id, auth.uid(), auth.uid()) returning * into s;
  end if;
  insert into public.host_visits (id, stay_id, application_id, kind, status, starts_at, what, bins, large, photos,
    bin_price_cents, large_price_cents, bin_intake_cents, thing_intake_cents, rules_version, code)
  values (p_visit_id, s.id, a.id, 'in', 'asked', p_starts_at, trim(p_what), p_bins, p_large, coalesce(p_photos, '{}'),
    a.bin_price_cents, a.large_price_cents, a.bin_intake_cents, a.thing_intake_cents, p_rules_version, private.new_host_code())
  returning * into v;
  perform private.tell_host(v, private.first_name(auth.uid()) || ' wants to store with you',
    'They want to come ' || private.host_when(v) || ' with ' || p_bins || ' bins and ' || p_large
      || E' large things.\n\nSay yes or no within 3 days.');
end;
$$;

create function public.move_host_visit(p_visit_id uuid, p_starts_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'renter');
begin
  if v.status not in ('asked', 'booked') then
    raise exception 'This visit cannot be moved any more' using errcode = '55000';
  end if;
  if v.starts_at = p_starts_at then
    return;
  end if;
  if p_starts_at is null or not exists (select 1 from private.host_free_times(v.application_id) t where t = p_starts_at) then
    raise exception 'That time is taken or closed. Pick another one' using errcode = '55000';
  end if;
  update public.host_visits set starts_at = p_starts_at where id = v.id returning * into v;
  perform private.tell_host(v, private.first_name(auth.uid()) || ' comes at another time', 'The new time is ' || private.host_when(v) || '.');
end;
$$;

-- Collect all of it, or some. The host's opening times are the yes.
create function public.book_host_collection(p_visit_id uuid, p_stay_id uuid, p_item_ids uuid[], p_starts_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
  v public.host_visits;
begin
  perform 1 from public.host_applications a join public.host_stays y on y.application_id = a.id
  where y.id = p_stay_id and y.renter_id = auth.uid() for update of a;
  select * into s from public.host_stays where id = p_stay_id and renter_id = auth.uid() and ended_at is null and not practice for update;
  if not found then
    raise exception 'You do not store there' using errcode = '42501';
  end if;
  if exists (select 1 from public.host_visits where id = p_visit_id and stay_id = s.id) then
    return;
  end if;
  if exists (select 1 from public.host_visits x where x.stay_id = s.id and x.status in ('asked', 'booked', 'open', 'checking')) then
    raise exception 'You have a visit planned with this host already' using errcode = '55000';
  end if;
  if coalesce(cardinality(p_item_ids), 0) = 0 then
    raise exception 'Pick what you want back' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_item_ids) x where x not in (select item_id from private.host_stay_items(s.id))) then
    raise exception 'Not all of that is there' using errcode = '42501';
  end if;
  if p_starts_at is null or not exists (select 1 from private.host_free_times(s.application_id) t where t = p_starts_at) then
    raise exception 'That time is taken or closed. Pick another one' using errcode = '55000';
  end if;
  insert into public.host_visits (id, stay_id, application_id, kind, status, starts_at, code, answered_at)
  values (p_visit_id, s.id, s.application_id, 'out', 'booked', p_starts_at, private.new_host_code(), now()) returning * into v;
  insert into public.host_visit_items (visit_id, item_id) select distinct v.id, x from unnest(p_item_ids) x;
  perform private.tell_host(v, private.first_name(auth.uid()) || ' comes to collect',
    'They come ' || private.host_when(v) || ' for ' || (select count(*) from public.host_visit_items where visit_id = v.id) || ' of their things.');
end;
$$;

-- The renter looked at everything. Not right: it goes back to the host. Right: it is done.
create function public.confirm_host_visit(p_visit_id uuid, p_right boolean, p_problem text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'renter');
  v_item public.items;
  v_list text;
begin
  if v.status = 'done' and p_right then
    return;
  end if;
  if v.status <> 'checking' then
    raise exception 'Your host is not done yet' using errcode = '55000';
  end if;
  if not p_right then
    if length(trim(coalesce(p_problem, ''))) not between 3 and 1000 then
      raise exception 'Say what is not right' using errcode = '22023';
    end if;
    update public.host_visits set status = 'open', problem = trim(p_problem), checked_at = null where id = v.id;
    return;
  end if;
  select string_agg(coalesce(i.title, 'Thing') || coalesce(', in ' || l.name || coalesce(' with seal ' || b.seal, ''), ''), E'\n' order by l.name, i.title)
  into v_list
  from public.host_visit_items x join public.items i on i.id = x.item_id
  left join public.locations l on l.id = i.location_id and l.kind = 'bin'
  left join public.host_bins b on b.location_id = l.id
  where x.visit_id = v.id;
  if v.kind = 'out' then
    perform set_config('storage.host_work', 'on', true);
    for v_item in select i.* from public.items i join public.host_visit_items x on x.item_id = i.id where x.visit_id = v.id order by i.id for update of i
    loop
      perform private.transition_item(v_item.id, 'returned');
      perform private.set_item_custody(v_item.id, null, null);
      update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
      insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id)
      values (v_item.id, v_item.label_id, v.opened_by, 'handed_over', v_item.status, 'returned', v_item.location_id);
    end loop;
    perform set_config('storage.host_work', '', true);
  end if;
  perform private.end_host_visit(v.id, 'done', null, null);
  perform private.tell_renter(v, case when v.kind = 'in' then 'Your things are with your host' else 'You collected your things' end,
    E'You both confirmed this:\n\n' || v_list);
  perform private.tell_host(v, case when v.kind = 'in' then 'You are looking after new things' else 'Things were collected' end,
    E'You both confirmed this:\n\n' || v_list);
end;
$$;

-- ---------------------------------------------------------------------------
-- The host
-- ---------------------------------------------------------------------------
-- What people read before a yes.
create function public.save_host_listing(p_area text, p_intro text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  if length(trim(coalesce(p_area, ''))) not between 3 and 80 then
    raise exception 'Give the part of town, such as "Uphill, Nelson"' using errcode = '22023';
  end if;
  if p_area ~ '\d' then
    raise exception 'Leave numbers out of the part of town: people get the address after you say yes' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_intro, ''))) not between 10 and 500 then
    raise exception 'Say a little about the space, in at most 500 letters' using errcode = '22023';
  end if;
  update public.host_applications set area = trim(p_area), intro = trim(p_intro) where id = a.id;
  perform private.add_host_event(a.id, 'changed', 'What people read');
end;
$$;

-- Only the host says yes or no, not a helper.
create function public.answer_host_visit(p_visit_id uuid, p_yes boolean, p_words text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'host');
  a public.host_applications;
  v_left record;
  v_why text;
begin
  select * into a from public.host_applications where id = v.application_id;
  if a.host_id <> auth.uid() then
    raise exception 'Only the host can answer' using errcode = '42501';
  end if;
  if p_yes and v.status = 'booked' then
    return;
  end if;
  if v.status <> 'asked' then
    raise exception 'They no longer ask for this' using errcode = '55000';
  end if;
  if not p_yes then
    perform private.end_host_visit(v.id, 'declined', 'host', p_words);
    perform private.tell_renter(v, 'This host cannot store it', coalesce(nullif(trim(p_words), '') || E'\n\n', '') || 'You can ask another host.');
    return;
  end if;
  v_why := private.host_cannot_take_in(a, false);
  if v_why is not null then
    raise exception '%', v_why using errcode = '55000';
  end if;
  if v.starts_at < now() then
    raise exception 'That time has passed' using errcode = '55000';
  end if;
  select * into v_left from private.host_room_left(a.id);
  if v.bins > v_left.bins or v.large > v_left.large then
    raise exception 'You do not have room for that' using errcode = '55000';
  end if;
  perform private.make_host_site(a.id);
  update public.host_visits set status = 'booked', answered_at = now() where id = v.id;
  update public.host_stays set accepted_at = coalesce(accepted_at, now()) where id = v.stay_id;
  perform private.tell_renter(v, private.first_name(a.host_id) || ' said yes',
    'Bring your things ' || private.host_when(v) || ' to ' || a.address
      || E'.\n\nThe app shows a code that day. Give it to your host when you are there.');
end;
$$;

-- With the code on the renter's phone. False when it is wrong; after 5 times there is a new one.
create function public.open_host_visit(p_visit_id uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'host');
  a public.host_applications;
  v_why text;
begin
  if v.status in ('open', 'checking') then
    return true;
  end if;
  if v.status <> 'booked' then
    raise exception 'This visit is not booked' using errcode = '55000';
  end if;
  if now() < v.starts_at - interval '3 hours' then
    raise exception 'It is too early. They come %', private.host_when(v) using errcode = '55000';
  end if;
  if v.kind = 'in' then
    select * into a from public.host_applications where id = v.application_id;
    v_why := private.host_cannot_take_in(a, false);
    if v_why is not null then
      raise exception '%', v_why using errcode = '55000';
    end if;
  end if;
  if regexp_replace(coalesce(p_code, ''), '\s', '', 'g') <> v.code then
    update public.host_visits set wrong_codes = (v.wrong_codes + 1) % 5,
      code = case when v.wrong_codes >= 4 then private.new_host_code() else code end where id = v.id;
    return false;
  end if;
  update public.host_visits set status = 'open', opened_at = now(), opened_by = auth.uid() where id = v.id;
  return true;
end;
$$;

create function private.open_visit(p_stay_id uuid, p_kind text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.host_visits where stay_id = p_stay_id and kind = p_kind and status = 'open';
$$;

-- Something went in or out of this bin, so its seal is off.
create function private.unseal_host_bin(p_visit_id uuid, p_bin_id uuid, p_whole boolean default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.host_visit_bins (visit_id, bin_id, seal_was, seal_whole)
  select p_visit_id, b.location_id, b.seal, p_whole from public.host_bins b
  where b.location_id = p_bin_id and p_visit_id is not null
  on conflict (visit_id, bin_id) do update set seal_new = null, seal_whole = coalesce(p_whole, host_visit_bins.seal_whole);
  update public.host_bins set seal = null where location_id = p_bin_id and p_visit_id is not null;
$$;

create function public.seal_host_bin(p_visit_id uuid, p_bin_id uuid, p_seal text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'host');
  v_seal text := upper(regexp_replace(coalesce(p_seal, ''), '\s', '', 'g'));
begin
  if v.status <> 'open' then
    raise exception 'Type their code first' using errcode = '55000';
  end if;
  if v_seal !~ '^[A-Z0-9-]{3,20}$' then
    raise exception 'Type the number that is on the seal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.host_bins where location_id = p_bin_id and stay_id = v.stay_id) then
    raise exception 'That bin is not theirs' using errcode = '42501';
  end if;
  if exists (select 1 from public.host_visit_bins x join public.host_visits y on y.id = x.visit_id
      where y.application_id = v.application_id and v_seal in (x.seal_was, x.seal_new) and (x.visit_id, x.bin_id) <> (v.id, p_bin_id))
    or exists (select 1 from public.host_visit_bins where visit_id = v.id and bin_id = p_bin_id and seal_was = v_seal) then
    raise exception 'That number was used before. Take a new seal' using errcode = '23505';
  end if;
  insert into public.host_visit_bins (visit_id, bin_id, seal_new) values (v.id, p_bin_id, v_seal)
  on conflict (visit_id, bin_id) do update set seal_new = excluded.seal_new;
  update public.host_bins set seal = v_seal where location_id = p_bin_id;
end;
$$;

-- At a collection: is the seal whole, with the number we have? Then it comes off.
create function public.check_host_seal(p_visit_id uuid, p_bin_id uuid, p_whole boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'host');
begin
  if v.status <> 'open' or v.kind <> 'out' then
    raise exception 'Type their code first' using errcode = '55000';
  end if;
  if p_whole is null or not exists (select 1 from public.host_visit_items x join public.items i on i.id = x.item_id
    where x.visit_id = v.id and i.location_id = p_bin_id) then
    raise exception 'Nothing goes out of that bin' using errcode = '22023';
  end if;
  if exists (select 1 from public.host_visit_bins where visit_id = v.id and bin_id = p_bin_id and seal_whole is not null) then
    update public.host_visit_bins set seal_whole = p_whole where visit_id = v.id and bin_id = p_bin_id;
  else
    perform private.unseal_host_bin(v.id, p_bin_id, p_whole);
  end if;
end;
$$;

-- What keeps the host from being done, or null.
create function private.host_visit_missing(v public.host_visits)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case when v.kind = 'in' and not exists (select 1 from public.host_visit_items where visit_id = v.id)
      then 'Take something in first' end,
    case when v.kind = 'in' then (select 'There is no photo of ' || coalesce(i.title, 'something') || '. Take it off and add it again'
      from public.host_visit_items x join public.items i on i.id = x.item_id
      where x.visit_id = v.id and not exists (select 1 from public.item_photos p where p.item_id = i.id)
      order by i.created_at limit 1) end,
    case when v.kind = 'out' then (select 'Check the seal of ' || l.name || ' first'
      from public.host_visit_items x join public.items i on i.id = x.item_id
      join public.locations l on l.id = i.location_id and l.kind = 'bin'
      left join public.host_visit_bins b on b.visit_id = v.id and b.bin_id = l.id
      where x.visit_id = v.id and b.seal_whole is null order by l.name limit 1) end,
    -- What stays has to be closed.
    (select 'Put a new seal on ' || l.name || ' first'
      from public.host_bins b join public.locations l on l.id = b.location_id
      where b.stay_id = v.stay_id and b.seal is null and exists (select 1 from public.items i
        where i.location_id = l.id and i.removed_at is null
          and (v.kind = 'in' or not exists (select 1 from public.host_visit_items x where x.visit_id = v.id and x.item_id = i.id)))
      order by l.name limit 1));
$$;

-- The host is done: the renter looks at it on their own phone. Off again when something was forgotten.
create function public.finish_host_visit(p_visit_id uuid, p_on boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'host');
  v_missing text;
begin
  if not p_on and v.status = 'checking' then
    update public.host_visits set status = 'open', checked_at = null where id = v.id;
    return;
  end if;
  if not p_on or v.status = 'checking' then
    return;
  end if;
  if v.status <> 'open' then
    raise exception 'Type their code first' using errcode = '55000';
  end if;
  v_missing := private.host_visit_missing(v);
  if v_missing is not null then
    raise exception '%', v_missing using errcode = '55000';
  end if;
  update public.host_visits set status = 'checking', checked_at = now(), problem = null where id = v.id;
  insert into public.notifications (user_id, kind, title, body)
  select renter_id, 'host_visit', 'Check it before you leave', 'Look at the list, the photos and the seal numbers, then confirm.'
  from public.host_stays where id = v.stay_id;
end;
$$;

-- Either side, until the visit starts. After that only the host, and everything that came in goes back.
create function public.cancel_host_visit(p_visit_id uuid, p_words text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits;
  v_renter boolean := exists (select 1 from public.host_visits x join public.host_stays s on s.id = x.stay_id
    where x.id = p_visit_id and s.renter_id = auth.uid());
  v_item uuid;
  v_open text;
begin
  v := private.lock_host_visit(p_visit_id, case when v_renter then 'renter' else 'host' end);
  if v.status = 'cancelled' then
    return;
  end if;
  if v.status not in ('asked', 'booked', 'open', 'checking') then
    raise exception 'This visit is over' using errcode = '55000';
  end if;
  if v_renter and v.status in ('open', 'checking') then
    raise exception 'You are there now. Ask your host to call it off' using errcode = '55000';
  end if;
  if not v_renter and length(trim(coalesce(p_words, ''))) < 3 then
    raise exception 'Say why. They read it' using errcode = '22023';
  end if;
  if v.kind = 'in' and v.status in ('open', 'checking') then
    for v_item in select item_id from public.host_visit_items where visit_id = v.id order by item_id loop
      perform private.host_thing_gone(v_item, 'The visit was called off');
    end loop;
  end if;
  if v.status in ('open', 'checking') then
    select l.name into v_open from public.host_bins b join public.locations l on l.id = b.location_id
    where b.stay_id = v.stay_id and b.seal is null
      and exists (select 1 from public.items i where i.location_id = l.id and i.removed_at is null) order by l.name limit 1;
    if v_open is not null then
      raise exception 'Put a new seal on % first', v_open using errcode = '55000';
    end if;
  end if;
  perform private.end_host_visit(v.id, 'cancelled', case when v_renter then 'renter' else 'host' end, p_words);
  if v_renter then
    perform private.tell_host(v, private.first_name(auth.uid()) || ' does not come', 'The visit of ' || private.host_when(v) || ' is off.');
  else
    perform private.tell_renter(v, 'Your host called the visit off', 'The visit of ' || private.host_when(v) || E' is off.\n\nWhy: ' || trim(p_words));
  end if;
end;
$$;

-- Either side ends it, with notice. Who gave it can take it back.
create function public.give_host_notice(p_stay_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
  a public.host_applications;
  v_side text;
  v_day date;
  v_other uuid;
begin
  select x.* into a from public.host_applications x join public.host_stays y on y.application_id = x.id
  where y.id = p_stay_id for update of x;
  select * into s from public.host_stays where id = p_stay_id for update;
  v_side := case auth.uid() when s.renter_id then 'renter' when a.host_id then 'host' end;
  if v_side is null then
    raise exception 'That is not yours to end' using errcode = '42501';
  end if;
  if s.ended_at is not null or s.accepted_at is null or s.practice then
    raise exception 'There is nothing to end' using errcode = '55000';
  end if;
  v_other := case v_side when 'renter' then a.host_id else s.renter_id end;
  if not p_on then
    if s.notice_by is distinct from v_side then
      raise exception 'You did not give notice' using errcode = '55000';
    end if;
    update public.host_stays set notice_by = null, ends_on = null where id = s.id;
    perform private.tell_person(v_other, 'The notice is taken back',
      private.first_name(auth.uid()) || ' took the notice back. The storage goes on.',
      case v_side when 'host' then 'See it under Transfer, Store with a host.' else 'See it in the STOR.IST Staff app.' end);
    return;
  end if;
  select (now() at time zone a.timezone)::date + case v_side when 'renter' then host_notice_renter_days else host_notice_host_days end
  into v_day from public.settings;
  if s.ends_on is not null and s.ends_on <= v_day then
    raise exception 'It ends on % already', to_char(s.ends_on, 'FMMonth FMDD') using errcode = '55000';
  end if;
  update public.host_stays set notice_by = v_side, ends_on = v_day where id = s.id;
  if v_side = 'host' then
    perform private.tell_person(s.renter_id, 'Your host stops storing your things',
      'Please collect everything by ' || to_char(v_day, 'FMMonth FMDD, YYYY') || '. Pick a time in the app.', 'See it under Transfer, Store with a host.');
  else
    perform private.tell_person(a.host_id, private.first_name(s.renter_id) || ' stops storing with you',
      'They collect everything by ' || to_char(v_day, 'FMMonth FMDD, YYYY') || '.', 'See it in the STOR.IST Staff app.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- What each side sees
-- ---------------------------------------------------------------------------
create function private.host_visit_bins_shown(p_visit_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('bin_id', b.bin_id, 'name', l.name, 'seal_was', b.seal_was,
    'seal_whole', b.seal_whole, 'seal_new', b.seal_new) order by l.name), '[]')
  from public.host_visit_bins b join public.locations l on l.id = b.bin_id where b.visit_id = p_visit_id;
$$;

create function private.photo_of(p_item_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select storage_path from public.item_photos where item_id = p_item_id order by kind = 'intake' desc, created_at desc limit 1;
$$;

-- For the renter. The address only after a yes, and the code only for them.
create function public.my_host_storage()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'can_find', private.can_rent(auth.uid()),
    'notice_days', (select jsonb_build_object('you', host_notice_renter_days, 'host', host_notice_host_days) from public.settings),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'application_id', a.id, 'host', private.first_name(a.host_id), 'area', a.area,
        'address', case when s.accepted_at is not null and s.ended_at is null then a.address end,
        'timezone', a.timezone, 'opening', private.host_shown(a) -> 'opening',
        'accepted', s.accepted_at is not null, 'ended', s.ended_at is not null,
        'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'bins', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'seal', b.seal) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id where b.stay_id = s.id), '[]'),
        'things', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing'), 'bin_id', t.bin_id,
            'photo', private.photo_of(i.id)) order by i.created_at, i.id)
          from private.host_stay_items(s.id) t join public.items i on i.id = t.item_id), '[]'),
        'visit', case when v.status in ('asked', 'booked', 'open', 'checking')
          or (v.status in ('declined', 'cancelled', 'expired') and v.ended_at > now() - interval '14 days') then
          jsonb_build_object('id', v.id, 'kind', v.kind, 'status', v.status, 'starts_at', v.starts_at, 'what', v.what,
            'bins', v.bins, 'large', v.large, 'words', v.words, 'ended_by', v.ended_by, 'problem', v.problem,
            'code', case when v.status = 'booked' then v.code end,
            'bin_price_cents', v.bin_price_cents, 'large_price_cents', v.large_price_cents,
            'bin_intake_cents', v.bin_intake_cents, 'thing_intake_cents', v.thing_intake_cents,
            'items', coalesce((select jsonb_agg(x.item_id) from public.host_visit_items x where x.visit_id = v.id), '[]'),
            'seals', private.host_visit_bins_shown(v.id)) end
      ) order by s.ended_at is not null, s.created_at desc)
      from public.host_stays s join public.host_applications a on a.id = s.application_id
      left join lateral (select * from public.host_visits x where x.stay_id = s.id
        order by x.status in ('asked', 'booked', 'open', 'checking') desc, x.asked_at desc limit 1) v on true
      where s.renter_id = auth.uid() and not s.practice
        and (s.ended_at is null or (s.ended_at > now() - interval '14 days' and v.status in ('declined', 'cancelled', 'expired')
          -- Only the last word of each host.
          and not exists (select 1 from public.host_visits y join public.host_stays z on z.id = y.stay_id
            where z.application_id = a.id and z.renter_id = s.renter_id and y.asked_at > v.asked_at)))), '[]'));
$$;

create or replace function public.host_work()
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
    'bins_max', a.bins_max, 'large_max', a.large_max, 'timezone', a.timezone, 'listed', private.host_listed(a),
    'notice_days', (select host_notice_host_days from public.settings),
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'stay_id', v.stay_id, 'renter', private.first_name(s.renter_id),
        'kind', v.kind, 'status', v.status, 'starts_at', v.starts_at, 'what', v.what, 'bins', v.bins, 'large', v.large,
        'photos', v.photos, 'problem', v.problem,
        'missing', case when v.status = 'open' then private.host_visit_missing(v) end,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing'), 'bin_id', t.bin_id)
            order by i.created_at, i.id)
          from public.host_visit_items x join public.items i on i.id = x.item_id
          left join private.host_stay_items(v.stay_id) t on t.item_id = i.id where x.visit_id = v.id), '[]'),
        'seals', private.host_visit_bins_shown(v.id)) order by v.starts_at, v.id)
      from public.host_visits v join public.host_stays s on s.id = v.stay_id
      where v.application_id = a.id and v.status in ('asked', 'booked', 'open', 'checking')), '[]'),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'renter', private.first_name(s.renter_id), 'practice', s.practice,
        'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'cannot_take_in', coalesce(private.host_cannot_take_in(a, s.practice),
          case when not s.practice and private.open_visit(s.id, 'in') is null then 'You take things in at a booked visit, after their code' end),
        'bins', coalesce((
          select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'code', lb.code, 'seal', b.seal) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id
          left join public.labels lb on lb.target_type = 'bin' and lb.target_id = l.id and lb.retired_at is null
          where b.stay_id = s.id), '[]'),
        'things', coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'code', il.code,
            'bin_id', t.bin_id, 'at', i.created_at, 'photo', private.photo_of(i.id)) order by i.created_at desc, i.id)
          from private.host_stay_items(s.id) t join public.items i on i.id = t.item_id
          left join public.labels il on il.id = i.label_id), '[]')
      ) order by s.created_at, s.id)
      from public.host_stays s where s.application_id = a.id and s.ended_at is null and s.accepted_at is not null), '[]')
  ) || private.host_room_used(a.id) order by a.host_id = auth.uid() desc, a.created_at), '[]')
  from public.host_applications a where a.id in (select private.my_host_places());
$$;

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
    'listed', private.host_listed(a),
    'asked', (select count(*) from public.host_visits v where v.application_id = a.id and v.status = 'asked'),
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

-- With the visits too.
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
        'ended_at', s.ended_at, 'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'bins', (select count(*) from public.host_bins b where b.stay_id = s.id),
        'things', (select count(*) from private.host_stay_items(s.id)),
        'visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'status', v.status,
          'starts_at', v.starts_at, 'words', v.words, 'broken_seals', (select count(*) from public.host_visit_bins b
            where b.visit_id = v.id and not b.seal_whole)) order by v.starts_at desc)
          from public.host_visits v where v.stay_id = s.id), '[]')) order by s.created_at desc, s.id), '[]')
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
-- The work of step 2, now only at a visit
-- ---------------------------------------------------------------------------
create or replace function private.check_host_intake(s public.host_stays)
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
  perform private.check_host_open(s);
end;
$$;

create function private.check_host_open(s public.host_stays)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not s.practice and private.open_visit(s.id, 'in') is null then
    raise exception 'That is only possible at a booked visit, after their code' using errcode = '55000';
  end if;
end;
$$;

create or replace function public.host_add_bin(p_stay_id uuid, p_bin_id uuid, p_label_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_stay(p_stay_id);
  v_nr integer;
begin
  if exists (select 1 from public.host_bins where location_id = p_bin_id and stay_id = s.id) then
    return;
  end if;
  perform private.check_host_intake(s);
  if (select bins from private.host_room_left(s.application_id)) <= 0 then
    raise exception 'It is full: there is no room for another bin' using errcode = '55000';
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

create or replace function private.host_target(s public.host_stays, p_bin_id uuid, p_label_code text, p_labelled boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid := private.host_room(s.application_id);
  v_spot uuid;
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
  if (select large from private.host_room_left(s.application_id)) <= 0 then
    raise exception 'It is full: there is no room for another large thing' using errcode = '55000';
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

create or replace function public.host_take_in(
  p_stay_id uuid, p_item_id uuid, p_title text, p_bin_id uuid default null, p_label_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays := private.host_stay(p_stay_id);
  v_visit uuid := private.open_visit(p_stay_id, 'in');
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
  if v_visit is not null then
    insert into public.host_visit_items (visit_id, item_id) values (v_visit, p_item_id);
    perform private.unseal_host_bin(v_visit, p_bin_id);
  end if;
end;
$$;

create or replace function public.host_move_thing(p_item_id uuid, p_bin_id uuid default null, p_label_code text default null)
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
  perform private.check_host_open(s);
  v_to := private.host_target(s, p_bin_id, p_label_code, v_item.label_id is not null);
  perform private.unseal_host_bin(private.open_visit(s.id, 'in'), v_item.location_id);
  perform private.unseal_host_bin(private.open_visit(s.id, 'in'), p_bin_id);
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

create or replace function public.host_rename_thing(p_item_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_host_open(private.host_thing(p_item_id));
  if length(trim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'Say what it is' using errcode = '22023';
  end if;
  update public.items set title = trim(p_title) where id = p_item_id;
end;
$$;

-- Added by mistake. Within the hour, and before the visit is done.
create or replace function public.host_take_back(p_item_id uuid)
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
  perform private.check_host_open(s);
  if s.practice and v_item.created_at < now() - interval '1 hour' then
    raise exception 'It was added more than an hour ago. Ask us to take it off' using errcode = '55000';
  end if;
  if not s.practice and not exists (select 1 from public.host_visit_items
    where item_id = v_item.id and visit_id = private.open_visit(s.id, 'in')) then
    raise exception 'It came with an earlier visit. They have to collect it' using errcode = '55000';
  end if;
  perform private.unseal_host_bin(private.open_visit(s.id, 'in'), v_item.location_id);
  delete from public.host_visit_items where item_id = v_item.id;
  perform private.host_thing_gone(v_item.id, 'Added by mistake');
  perform private.add_host_event(s.application_id, 'taken_back', v_item.title);
end;
$$;

-- People book it themselves now, so an admin only adds a practice.
create or replace function public.add_host_stay(p_application_id uuid, p_email text, p_practice boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_application_id);
  v_renter uuid;
  v_id uuid;
begin
  if not coalesce(p_practice, false) then
    raise exception 'People book a host themselves. Here you can only add a practice' using errcode = '55000';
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
  perform private.make_host_site(a.id);
  insert into public.host_stays (application_id, renter_id, practice, created_by, accepted_at)
  values (a.id, v_renter, true, auth.uid(), now())
  on conflict (application_id, renter_id) where ended_at is null do nothing
  returning id into v_id;
  if v_id is null then
    raise exception 'They store there already' using errcode = '23505';
  end if;
  perform private.add_host_event(a.id, 'stay_added', 'Practice');
  return v_id;
end;
$$;

-- An admin ends a practice. A stay that was booked ends by itself, when everything is collected.
create or replace function public.end_host_stay(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
  v_item uuid;
begin
  perform private.require_admin();
  -- The application first, as the host's own functions do.
  perform 1 from public.host_applications x join public.host_stays y on y.application_id = x.id where y.id = p_id for update of x;
  select * into s from public.host_stays where id = p_id for update;
  if s.id is null or s.ended_at is not null then
    raise exception 'That has ended already' using errcode = 'P0002';
  end if;
  if not s.practice then
    raise exception 'It ends when they have collected everything' using errcode = '55000';
  end if;
  for v_item in select item_id from private.host_stay_items(s.id) order by item_id loop
    perform private.host_thing_gone(v_item, 'Practice ended');
  end loop;
  update public.labels l set retired_at = now()
  where l.target_type = 'bin' and l.retired_at is null
    and l.target_id in (select location_id from public.host_bins where stay_id = s.id);
  update public.host_stays set ended_at = now() where id = s.id;
  perform private.add_host_event(s.application_id, 'stay_ended', 'Practice');
end;
$$;

create or replace function public.save_host_times(p_times jsonb)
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
  if jsonb_array_length(p_times) = 0 and exists (select 1 from public.host_stays
    where application_id = a.id and ended_at is null and accepted_at is not null and not practice) then
    raise exception 'People who store with you have to be able to come. Keep at least one day' using errcode = '55000';
  end if;
  delete from public.host_times where application_id = a.id;
  insert into public.host_times (application_id, weekday, opens, closes)
  select a.id, t.weekday, t.opens, t.closes
  from jsonb_to_recordset(p_times) as t (weekday smallint, opens time, closes time);
  perform private.add_host_event(a.id, 'changed', 'Opening times');
end;
$$;

-- Who only asked gets a no. Someone who had a yes keeps it from ending.
create or replace function private.withdraw_host(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits;
begin
  if exists (select 1 from public.host_stays where application_id = p_id and ended_at is null and accepted_at is not null) then
    raise exception 'You still keep things for someone. They have to be collected first'
      using errcode = '55000';
  end if;
  for v in select * from public.host_visits where application_id = p_id and status = 'asked' loop
    perform private.end_host_visit(v.id, 'declined', 'host', null);
    perform private.tell_renter(v, 'This host cannot store it', 'You can ask another host.');
  end loop;
  update public.host_applications set status = 'withdrawn', address = null, key_holders = null where id = p_id;
  delete from public.host_helpers where application_id = p_id;
  perform private.add_host_event(p_id, 'withdrawn');
end;
$$;

create or replace function private.forget_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.host_applications where host_id = new.id;
  delete from public.host_helpers where profile_id = new.id;
  delete from public.host_stays where renter_id = new.id;
  return null;
end;
$$;

-- The renter confirms at the visit itself, so nothing is sent for each thing.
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
  if new.in_own_place or exists (select 1 from public.locations where id = new.location_id and hosted) then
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

-- With a visit that is planned.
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
    where a.host_id = p_customer_id and s.ended_at is null and s.accepted_at is not null) then
    v_out := v_out || 'You still keep things for someone as a host. They have to be collected first.'::text;
  end if;
  if exists (select 1 from public.host_visits v join public.host_stays s on s.id = v.stay_id
    where s.renter_id = p_customer_id and v.status in ('asked', 'booked', 'open', 'checking')) then
    v_out := v_out || 'You have a visit planned with a host. Cancel it first.'::text;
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

create function public.set_host_renter_invited(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set host_renter_invited = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- What nobody did
-- ---------------------------------------------------------------------------
create function private.tidy_host_visits()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.host_visits;
  r record;
begin
  -- The application first, as everywhere else.
  for r in select x.id from public.host_visits x join public.host_applications a on a.id = x.application_id
    where x.status = 'asked' and (x.asked_at < now() - interval '3 days' or x.starts_at < now()) order by x.id for update of a skip locked
  loop
    select * into v from public.host_visits where id = r.id and status = 'asked' for update;
    continue when not found;
    perform private.end_host_visit(v.id, 'expired', null, null);
    perform private.tell_renter(v, 'Your host did not answer', 'You can ask another host, or this one again.');
  end loop;
  -- Nobody typed a code: they did not meet.
  for r in select x.id from public.host_visits x join public.host_applications a on a.id = x.application_id
    where x.status = 'booked' and x.starts_at < now() - interval '1 day' order by x.id for update of a skip locked
  loop
    select * into v from public.host_visits where id = r.id and status = 'booked' for update;
    continue when not found;
    perform private.end_host_visit(v.id, 'expired', null, null);
    perform private.tell_renter(v, 'Your visit did not happen', 'The visit of ' || private.host_when(v) || ' is off. Pick a new time if you still want to come.');
    perform private.tell_host(v, 'A visit did not happen', 'The visit of ' || private.host_when(v) || ' is off, as no code was typed.');
  end loop;
  -- A week before the end, and on the last day.
  for r in select s.renter_id, s.ends_on, s.ends_on - (now() at time zone a.timezone)::date as days
    from public.host_stays s join public.host_applications a on a.id = s.application_id
    where s.ended_at is null and s.ends_on - (now() at time zone a.timezone)::date in (0, 7)
      and extract(hour from now() at time zone a.timezone) = 9
  loop
    perform private.tell_person(r.renter_id, 'Collect your things ' || case r.days when 0 then 'today' else 'within a week' end,
      'Your storage with a host ends on ' || to_char(r.ends_on, 'FMMonth FMDD, YYYY') || '.', 'See it under Transfer, Store with a host.');
  end loop;
end;
$$;
select cron.schedule('tidy-host-visits', '23 * * * *', $$ select private.tidy_host_visits() $$);

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.can_rent(uuid), private.new_host_code(), private.host_listed(public.host_applications),
  private.host_room_left(uuid), private.host_free_times(uuid), private.host_when(public.host_visits),
  private.tell_person(uuid, text, text, text), private.tell_renter(public.host_visits, text, text),
  private.tell_host(public.host_visits, text, text), private.host_stay_items(uuid), private.make_host_site(uuid),
  private.tidy_host_stay(uuid), private.end_host_visit(uuid, text, text, text), private.lock_host_visit(uuid, text),
  private.open_visit(uuid, text), private.unseal_host_bin(uuid, uuid, boolean),
  private.host_visit_missing(public.host_visits), private.host_visit_bins_shown(uuid), private.photo_of(uuid),
  private.check_host_open(public.host_stays), private.tidy_host_visits()
from public, anon, authenticated;

revoke execute on function
  public.find_hosts(integer, integer), public.host_free_times(uuid),
  public.ask_host(uuid, uuid, text, integer, integer, timestamptz, text[], integer),
  public.move_host_visit(uuid, timestamptz), public.book_host_collection(uuid, uuid, uuid[], timestamptz),
  public.confirm_host_visit(uuid, boolean, text), public.save_host_listing(text, text),
  public.answer_host_visit(uuid, boolean, text), public.open_host_visit(uuid, text),
  public.seal_host_bin(uuid, uuid, text), public.check_host_seal(uuid, uuid, boolean),
  public.finish_host_visit(uuid, boolean), public.cancel_host_visit(uuid, text), public.give_host_notice(uuid, boolean),
  public.my_host_storage(), public.set_host_renter_invited(uuid, boolean)
from public, anon;
grant execute on function
  public.find_hosts(integer, integer), public.host_free_times(uuid),
  public.ask_host(uuid, uuid, text, integer, integer, timestamptz, text[], integer),
  public.move_host_visit(uuid, timestamptz), public.book_host_collection(uuid, uuid, uuid[], timestamptz),
  public.confirm_host_visit(uuid, boolean, text), public.save_host_listing(text, text),
  public.answer_host_visit(uuid, boolean, text), public.open_host_visit(uuid, text),
  public.seal_host_bin(uuid, uuid, text), public.check_host_seal(uuid, uuid, boolean),
  public.finish_host_visit(uuid, boolean), public.cancel_host_visit(uuid, text), public.give_host_notice(uuid, boolean),
  public.my_host_storage(), public.set_host_renter_invited(uuid, boolean)
to authenticated;
