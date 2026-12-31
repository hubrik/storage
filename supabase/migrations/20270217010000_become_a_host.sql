-- Becoming a host: a customer offers an area or a locker at home to store other people's things in.
-- They apply with their own prices, we check them, and an admin decides. Nothing here is bookable yet.
--
-- The offered place stays one of their own places, which the team never sees. The application has
-- its own copy of what the host tells us: the name of the place, the address and the words.
-- No documents are kept: a check is a result, a day, and a day it ends.
--
-- Nobody reads or writes these tables directly. Everything goes through the functions below.

alter table public.settings
  add column hosts_open boolean not null default false,
  add column host_max_bins integer not null default 10 check (host_max_bins between 1 and 1000);
comment on column public.settings.hosts_open is
  'Everyone can apply to be a host. While it is off, only the customers an admin invited can.';
grant update (hosts_open, host_max_bins) on public.settings to authenticated; -- the policy lets only admins

alter table public.profiles add column host_invited boolean not null default false;
comment on column public.profiles.host_invited is 'Can apply to be a host while settings.hosts_open is off.';

create type public.host_status as enum ('waiting', 'approved', 'refused', 'withdrawn');
create type public.host_check_kind as enum (
  'identity', 'criminal_record', 'right_to_use', 'zoning', 'insurance', 'visit', 'training', 'key_holders'
);

create table public.host_applications (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles (id) on delete cascade,
  location_id uuid not null references public.locations (id) on delete restrict,
  status public.host_status not null default 'waiting',
  place_name text not null,
  place_kind public.location_kind not null check (place_kind in ('locker', 'shelf')),
  -- Emptied when they withdraw.
  address text check (length(address) between 5 and 300),
  about text not null check (length(about) between 10 and 2000),
  times text not null check (length(times) between 3 and 500),
  right_to_use text not null check (right_to_use in ('own', 'rent', 'strata')),
  key_holders text check (length(key_holders) between 1 and 500),
  bins_max integer not null check (bins_max >= 1),
  large_max integer not null check (large_max between 0 and 100),
  bin_price_cents integer not null check (bin_price_cents between 100 and 50000),
  large_price_cents integer not null check (large_price_cents between 100 and 50000),
  bin_intake_cents integer not null check (bin_intake_cents between 0 and 50000),
  thing_intake_cents integer not null check (thing_intake_cents between 0 and 50000),
  -- Checks from before one of these no longer count for it.
  place_changed_at timestamptz not null default clock_timestamp(),
  keys_changed_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz,
  decided_by uuid references public.profiles (id) on delete set null,
  reason text check (length(reason) <= 2000),
  second_look_at timestamptz,
  host_paused_at timestamptz,
  team_paused_at timestamptz,
  team_pause_reason text check (length(team_pause_reason) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint host_applications_decided check (status not in ('approved', 'refused') or decided_at is not null),
  constraint host_applications_refused_with_reason check (status <> 'refused' or reason is not null),
  constraint host_applications_has_address check (status = 'withdrawn' or address is not null)
);
create unique index host_applications_one_each on public.host_applications (host_id) where status <> 'withdrawn';
create index host_applications_host on public.host_applications (host_id);
create index host_applications_location on public.host_applications (location_id);
create trigger host_applications_set_updated_at before update on public.host_applications
  for each row execute function private.set_updated_at();

-- The last one of each kind counts.
create table public.host_checks (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.host_applications (id) on delete cascade,
  kind public.host_check_kind not null,
  passed boolean not null,
  checked_on date not null,
  expires_on date check (expires_on > checked_on),
  note text check (length(note) <= 1000),
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default clock_timestamp(),
  reminded_at timestamptz,
  ended_told_at timestamptz
);
create index host_checks_application on public.host_checks (application_id, kind, id desc);
comment on column public.host_checks.note is 'The host can read it.';

-- What happened, who did it and why. Lines are only added.
create table public.host_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.host_applications (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  what text not null check (what in ('applied', 'changed', 'check_passed', 'check_failed', 'approved',
    'refused', 'second_look', 'host_paused', 'host_resumed', 'team_paused', 'team_resumed', 'withdrawn')),
  note text,
  created_at timestamptz not null default clock_timestamp()
);
create index host_events_application on public.host_events (application_id, id desc);

alter table public.host_applications enable row level security;
alter table public.host_checks enable row level security;
alter table public.host_events enable row level security;
revoke all on public.host_applications, public.host_checks, public.host_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- How an application stands
-- ---------------------------------------------------------------------------

-- A check is good through its last day everywhere: this is the last time zone to finish a day.
create function private.host_day()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'UTC' - interval '12 hours')::date;
$$;

-- The last check of each kind that still counts for what the application says now.
create function private.host_last_checks(a public.host_applications)
returns setof public.host_checks
language sql
stable
security definer
set search_path = ''
as $$
  select distinct on (c.kind) c.*
  from public.host_checks c
  where c.application_id = a.id
    and (c.kind not in ('right_to_use', 'zoning', 'insurance', 'visit') or c.recorded_at >= a.place_changed_at)
    and (c.kind <> 'key_holders' or c.recorded_at >= a.keys_changed_at)
  order by c.kind, c.id desc;
$$;

-- What is still needed before someone can be a host, or go on being one: checks, a bank account
-- and the place itself.
create function private.host_missing(a public.host_applications)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array(
    select k::text from unnest(enum_range(null::public.host_check_kind)) with ordinality as u (k, nr)
    where (k <> 'key_holders' or a.key_holders is not null)
      and not exists (
        select 1 from private.host_last_checks(a) c
        where c.kind = k and c.passed and (c.expires_on is null or c.expires_on >= private.host_day()))
    order by nr
  )
  || case when (select payouts_ready from public.profiles where id = a.host_id) then '{}'::text[] else '{bank}' end
  || case when exists (
    select 1 from public.locations l
    where l.id = a.location_id and l.owner_id = a.host_id and l.removed_at is null and l.kind = a.place_kind
  ) then '{}'::text[] else '{place}' end;
$$;

-- ready: they can take things in, once that is built. stopped: approved, but something ran out.
create function private.host_state(a public.host_applications)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when a.status <> 'approved' then a.status::text
    when a.team_paused_at is not null then 'paused_by_us'
    when cardinality(private.host_missing(a)) > 0 then 'stopped'
    when a.host_paused_at is not null then 'paused'
    else 'ready'
  end;
$$;

create function private.can_apply_to_host(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p, public.settings s
    where p.id = p_user and p.role = 'customer' and p.deleted_at is null and (s.hosts_open or p.host_invited)
  );
$$;

create function private.host_shown(a public.host_applications)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(a) - '{host_id, decided_by, place_changed_at, keys_changed_at}'::text[] || jsonb_build_object(
    'state', private.host_state(a),
    'missing', private.host_missing(a),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object('kind', c.kind, 'passed', c.passed, 'checked_on', c.checked_on,
        'expires_on', c.expires_on, 'note', c.note) order by c.kind)
      from private.host_last_checks(a) c), '[]'));
$$;

create function private.add_host_event(p_application_id uuid, p_what text, p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.host_events (application_id, actor_id, what, note)
  values (p_application_id, auth.uid(), p_what, p_note);
$$;

create function private.email_host(p_host_id uuid, p_subject text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.emails (to_email, to_name, subject, body)
  select email, full_name, p_subject,
    'Hello' || coalesce(' ' || nullif(trim(full_name), ''), '') || ',' || E'\n\n' || p_body
      || E'\n\nSee it under My places, Hosting.'
  from public.profiles where id = p_host_id and email is not null and deleted_at is null;
$$;

-- The words for a check in an email.
create function private.host_check_name(p_kind public.host_check_kind)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'identity' then 'proof of who you are'
    when 'criminal_record' then 'criminal record check'
    when 'right_to_use' then 'proof that you may use the space'
    when 'zoning' then 'business licence and zoning'
    when 'insurance' then 'insurance'
    when 'visit' then 'visit to the space'
    when 'training' then 'training'
    when 'key_holders' then 'check of the others with a key'
  end;
$$;

-- ---------------------------------------------------------------------------
-- The host
-- ---------------------------------------------------------------------------

-- Their application that is not withdrawn, locked.
create function private.my_host_application()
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
  where host_id = auth.uid() and status <> 'withdrawn' for update;
  if not found then
    raise exception 'You have not applied to be a host' using errcode = 'P0002';
  end if;
  return a;
end;
$$;

create function public.my_hosting()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'can_apply', private.can_apply_to_host(auth.uid()),
    'max_bins', s.host_max_bins,
    -- Ours, as a suggestion: a host sets their own.
    'suggested', jsonb_build_object('bin_price_cents', s.bin_price_cents,
      'large_price_cents', s.oversized_price_cents, 'bin_intake_cents', s.bin_intake_fee_cents,
      'thing_intake_cents', s.intake_fee_cents),
    'application', (select private.host_shown(a) from public.host_applications a
      where a.host_id = auth.uid() and a.status <> 'withdrawn'))
  from public.settings s;
$$;

-- Apply, or change the application. Prices, times and room can change any time; what was checked
-- cannot once they are approved.
create function public.save_host_application(
  p_location_id uuid,
  p_address text,
  p_about text,
  p_times text,
  p_right_to_use text,
  p_key_holders text,
  p_bins_max integer,
  p_large_max integer,
  p_bin_price integer,
  p_large_price integer,
  p_bin_intake integer,
  p_thing_intake integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations;
  a public.host_applications;
  v_address text := trim(p_address);
  v_keys text := nullif(trim(p_key_holders), '');
  v_max integer := (select host_max_bins from public.settings);
  v_place_changed boolean;
begin
  perform private.refuse_team();
  -- One at a time for each person.
  perform 1 from public.profiles where id = auth.uid() and deleted_at is null for update;
  select * into a from public.host_applications where host_id = auth.uid() and status <> 'withdrawn' for update;
  if a.id is null and not private.can_apply_to_host(auth.uid()) then
    raise exception 'Becoming a host is not open yet' using errcode = '42501';
  end if;
  select * into v_place from public.locations
  where id = p_location_id and owner_id = auth.uid() and removed_at is null;
  if not found then
    raise exception 'That is not one of your places' using errcode = '42501';
  end if;
  if v_place.kind not in ('locker', 'shelf') then
    raise exception 'Offer an area or a locker, not all of your home' using errcode = '22023';
  end if;
  if length(coalesce(v_address, '')) < 5 then
    raise exception 'Give the address of the space' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_about, ''))) < 10 then
    raise exception 'Say a little more about the space' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_times, ''))) < 3 then
    raise exception 'Say when people can come' using errcode = '22023';
  end if;
  if p_bins_max is null or p_bins_max < 1 or p_bins_max > greatest(v_max, coalesce(a.bins_max, 0)) then
    raise exception 'A host can take 1 to % bins', v_max using errcode = '22023';
  end if;

  if a.id is null then
    insert into public.host_applications (host_id, location_id, place_name, place_kind, address, about, times,
      right_to_use, key_holders, bins_max, large_max, bin_price_cents, large_price_cents, bin_intake_cents,
      thing_intake_cents)
    values (auth.uid(), v_place.id, v_place.name, v_place.kind, v_address, trim(p_about), trim(p_times),
      p_right_to_use, v_keys, p_bins_max, p_large_max, p_bin_price, p_large_price, p_bin_intake, p_thing_intake)
    returning * into a;
    perform private.add_host_event(a.id, 'applied');
    return;
  end if;

  v_place_changed := (a.location_id, a.place_kind, a.address, a.right_to_use)
    is distinct from (v_place.id, v_place.kind, v_address, p_right_to_use);
  if a.status = 'approved' and (v_place_changed or a.key_holders is distinct from v_keys) then
    raise exception 'The space, the address and who has a key were checked. Ask us to change them'
      using errcode = '55000';
  end if;
  update public.host_applications set
    location_id = v_place.id, place_name = v_place.name, place_kind = v_place.kind, address = v_address,
    about = trim(p_about), times = trim(p_times), right_to_use = p_right_to_use, key_holders = v_keys,
    bins_max = p_bins_max, large_max = p_large_max, bin_price_cents = p_bin_price,
    large_price_cents = p_large_price, bin_intake_cents = p_bin_intake, thing_intake_cents = p_thing_intake,
    place_changed_at = case when v_place_changed then clock_timestamp() else place_changed_at end,
    keys_changed_at = case when key_holders is distinct from v_keys then clock_timestamp() else keys_changed_at end
  where id = a.id;
  perform private.add_host_event(a.id, 'changed');
end;
$$;

-- A refused host can ask us to look again, with what changed.
create function public.ask_second_look(p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  if a.status <> 'refused' then
    raise exception 'There is no refusal to look at again' using errcode = '55000';
  end if;
  if length(trim(coalesce(p_note, ''))) not between 3 and 2000 then
    raise exception 'Say what we should look at again' using errcode = '22023';
  end if;
  update public.host_applications set status = 'waiting', second_look_at = now() where id = a.id;
  perform private.add_host_event(a.id, 'second_look', trim(p_note));
end;
$$;

-- The host takes a break, or goes on. A pause of ours stays.
create function public.pause_hosting(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  if a.status <> 'approved' then
    raise exception 'You are not a host yet' using errcode = '55000';
  end if;
  if (a.host_paused_at is not null) = p_on then
    return;
  end if;
  update public.host_applications set host_paused_at = case when p_on then now() end where id = a.id;
  perform private.add_host_event(a.id, case when p_on then 'host_paused' else 'host_resumed' end);
end;
$$;

create function private.withdraw_host(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.host_applications set status = 'withdrawn', address = null, key_holders = null where id = p_id;
  perform private.add_host_event(p_id, 'withdrawn');
end;
$$;

create function public.withdraw_host_application()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  perform private.withdraw_host(a.id);
end;
$$;

-- An account that is deleted leaves nothing here.
create function private.forget_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.host_applications where host_id = new.id;
  return null;
end;
$$;
create trigger profiles_forget_host after update of deleted_at on public.profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function private.forget_host();

-- ---------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------

create function public.set_host_invited(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set host_invited = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;

create function public.list_hosts()
returns setof jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select private.host_shown(a) || jsonb_build_object('host_name', p.full_name, 'host_email', p.email)
    from public.host_applications a join public.profiles p on p.id = a.host_id
    where a.status <> 'withdrawn'
    order by coalesce(a.second_look_at, a.created_at);
end;
$$;

-- How many wait for an admin. Nothing for the rest of the team.
create function public.count_waiting_hosts()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.host_applications where status = 'waiting' and private.is_admin();
$$;

create function public.get_host(p_id uuid)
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

create function private.lock_host(p_id uuid)
returns public.host_applications
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
begin
  perform private.require_admin();
  select * into a from public.host_applications where id = p_id and status <> 'withdrawn' for update;
  if not found then
    raise exception 'No such application, or it was withdrawn' using errcode = 'P0002';
  end if;
  return a;
end;
$$;

-- What came out of a check. Never the document itself.
create function public.record_host_check(
  p_id uuid,
  p_kind public.host_check_kind,
  p_passed boolean,
  p_checked_on date,
  p_expires_on date default null,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_id);
  v_was text := private.host_state(a);
  v_note text := nullif(trim(p_note), '');
begin
  if p_kind = 'key_holders' and a.key_holders is null then
    raise exception 'Nobody else has a key' using errcode = '22023';
  end if;
  -- A day ahead is fine: it can be tomorrow already where the admin is.
  if p_checked_on is null or p_checked_on > current_date + 1 then
    raise exception 'Give the day it was checked, not one to come' using errcode = '22023';
  end if;
  if p_passed and p_expires_on is null and p_kind in ('criminal_record', 'zoning', 'insurance') then
    raise exception 'Give the last day this is good for' using errcode = '22023';
  end if;
  if p_expires_on <= p_checked_on then
    raise exception 'The last day must be after the day it was checked' using errcode = '22023';
  end if;
  if not p_passed and v_note is null then
    raise exception 'Say why it did not pass. The host reads it' using errcode = '22023';
  end if;
  insert into public.host_checks (application_id, kind, passed, checked_on, expires_on, note, recorded_by)
  values (a.id, p_kind, p_passed, p_checked_on, case when p_passed then p_expires_on end, v_note, auth.uid());
  perform private.add_host_event(a.id, case when p_passed then 'check_passed' else 'check_failed' end,
    concat_ws(': ', p_kind, v_note));
  if v_was in ('ready', 'paused') and private.host_state(a) = 'stopped' then
    perform private.email_host(a.host_id, 'Your hosting is stopped',
      'The ' || private.host_check_name(p_kind) || ' did not pass' || coalesce(': ' || v_note, '')
        || E'\n\nYou cannot take in anything new until that is solved. You can reach us on the Contact page.');
  end if;
end;
$$;

create function public.approve_host(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_id);
  v_missing text[] := private.host_missing(a);
begin
  if a.status = 'approved' then
    return;
  end if;
  if cardinality(v_missing) > 0 then
    raise exception 'Not everything is there yet' using errcode = '55000', detail = array_to_string(v_missing, ', ');
  end if;
  update public.host_applications set status = 'approved', decided_at = now(), decided_by = auth.uid(),
    reason = nullif(trim(p_note), ''), host_paused_at = null, team_paused_at = null, team_pause_reason = null
  where id = a.id;
  perform private.add_host_event(a.id, 'approved', nullif(trim(p_note), ''));
  perform private.email_host(a.host_id, 'You are approved as a host',
    'We checked everything for ' || a.place_name || ', and you are approved. We tell you when the first people can book.');
end;
$$;

-- Say no, or end it for someone who was approved.
create function public.refuse_host(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_id);
begin
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Say why. The host reads it' using errcode = '22023';
  end if;
  if a.status = 'refused' then
    raise exception 'It is refused already' using errcode = '55000';
  end if;
  update public.host_applications set status = 'refused', decided_at = now(), decided_by = auth.uid(),
    reason = trim(p_reason) where id = a.id;
  perform private.add_host_event(a.id, 'refused', trim(p_reason));
  perform private.email_host(a.host_id,
    case when a.status = 'approved' then 'Your hosting has ended' else 'About your application to be a host' end,
    case when a.status = 'approved' then 'You are no longer a host.' else 'We cannot approve you as a host now.' end
      || E'\n\nWhy: ' || trim(p_reason)
      || E'\n\nDo you think this is wrong, or has something changed? You can ask us to look again.');
end;
$$;

create function public.pause_host(p_id uuid, p_on boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_id);
  v_reason text := nullif(trim(p_reason), '');
begin
  if a.status <> 'approved' then
    raise exception 'They are not a host' using errcode = '55000';
  end if;
  if (a.team_paused_at is not null) = p_on then
    return;
  end if;
  if p_on and v_reason is null then
    raise exception 'Say why. The host reads it' using errcode = '22023';
  end if;
  update public.host_applications set team_paused_at = case when p_on then now() end,
    team_pause_reason = case when p_on then v_reason end where id = a.id;
  perform private.add_host_event(a.id, case when p_on then 'team_paused' else 'team_resumed' end, v_reason);
  perform private.email_host(a.host_id,
    case when p_on then 'We paused your hosting' else 'Your hosting can go on' end,
    case when p_on then E'You cannot take in anything new for now.\n\nWhy: ' || v_reason
      else 'The pause we put on your hosting is over.' end);
end;
$$;

-- ---------------------------------------------------------------------------
-- What runs out. A host stops by themselves the day after; this only tells them.
-- ---------------------------------------------------------------------------
create function private.remind_hosts()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  for v in
    select c.id, c.kind, c.expires_on, c.expires_on < private.host_day() as ended, a.host_id
    from public.host_applications a cross join lateral private.host_last_checks(a) c
    where a.status = 'approved' and c.passed and case
      when c.expires_on < private.host_day() then c.ended_told_at is null
      else c.expires_on <= private.host_day() + 30 and c.reminded_at is null end
    order by c.id
  loop
    if v.ended then
      update public.host_checks set ended_told_at = now() where id = v.id;
      perform private.email_host(v.host_id, 'Your hosting is stopped',
        'Your ' || private.host_check_name(v.kind) || ' ran out on ' || to_char(v.expires_on, 'FMMonth FMDD, YYYY')
          || '. You cannot take in anything new until we have checked a new one. Tell us on the Contact page when you have it.');
    else
      update public.host_checks set reminded_at = now() where id = v.id;
      perform private.email_host(v.host_id, 'Something for your hosting runs out soon',
        'Your ' || private.host_check_name(v.kind) || ' is good until ' || to_char(v.expires_on, 'FMMonth FMDD, YYYY')
          || '. Tell us on the Contact page when you have a new one, and your hosting goes on.');
    end if;
  end loop;
end;
$$;
select cron.schedule('remind-hosts', '45 16 * * *', $$ select private.remind_hosts() $$);

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.host_day(), private.host_last_checks(public.host_applications),
  private.host_missing(public.host_applications), private.host_state(public.host_applications),
  private.can_apply_to_host(uuid), private.host_shown(public.host_applications),
  private.add_host_event(uuid, text, text), private.email_host(uuid, text, text),
  private.host_check_name(public.host_check_kind), private.my_host_application(), private.withdraw_host(uuid),
  private.forget_host(), private.lock_host(uuid), private.remind_hosts()
from public, anon, authenticated;

revoke execute on function
  public.my_hosting(),
  public.save_host_application(uuid, text, text, text, text, text, integer, integer, integer, integer, integer, integer),
  public.ask_second_look(text), public.pause_hosting(boolean), public.withdraw_host_application(),
  public.set_host_invited(uuid, boolean), public.list_hosts(), public.count_waiting_hosts(), public.get_host(uuid),
  public.record_host_check(uuid, public.host_check_kind, boolean, date, date, text),
  public.approve_host(uuid, text), public.refuse_host(uuid, text), public.pause_host(uuid, boolean, text)
from public, anon;
grant execute on function
  public.my_hosting(),
  public.save_host_application(uuid, text, text, text, text, text, integer, integer, integer, integer, integer, integer),
  public.ask_second_look(text), public.pause_hosting(boolean), public.withdraw_host_application(),
  public.set_host_invited(uuid, boolean), public.list_hosts(), public.count_waiting_hosts(), public.get_host(uuid),
  public.record_host_check(uuid, public.host_check_kind, boolean, date, date, text),
  public.approve_host(uuid, text), public.refuse_host(uuid, text), public.pause_host(uuid, boolean, text)
to authenticated;
