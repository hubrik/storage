-- Staff records, hours, pay and activity. Admins manage the team in the back office; each person sees
-- and edits their own account in the staff app. Nothing here moves money: pay is worked out before
-- overtime, vacation pay, tax and deductions, and an admin records when it was paid.

-- Bills and pay are on one clock, wherever the site is.
create or replace function private.office_date(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone 'America/Vancouver')::date;
$$;
revoke execute on function private.office_date(timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.staff_members (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  -- Where they usually work. Null: anywhere.
  site_id uuid references public.locations (id) on delete set null,
  started_on date not null default private.office_date(now()),
  -- Set when they leave the team; their role is then 'customer', so every door is closed.
  ended_on date,
  address text check (length(address) <= 300),
  emergency_name text check (length(emergency_name) <= 120),
  emergency_phone text check (length(emergency_phone) <= 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.staff_members is
  'One row per person who is or was on the team. profiles.role decides access; a trigger keeps this in step.';
create index staff_members_site_idx on public.staff_members (site_id);
create trigger staff_members_set_updated_at before update on public.staff_members
for each row execute function private.set_updated_at();

create table public.staff_pay_rates (
  profile_id uuid not null references public.staff_members (profile_id) on delete cascade,
  effective_from date not null,
  hourly_cents integer not null default 0 check (hourly_cents between 0 and 100000),
  per_pickup_cents integer not null default 0 check (per_pickup_cents between 0 and 100000),
  per_period_cents integer not null default 0 check (per_period_cents between 0 and 10000000),
  created_at timestamptz not null default now(),
  primary key (profile_id, effective_from)
);
comment on table public.staff_pay_rates is
  'What someone earns from a date on: per hour, per pickup, a fixed amount each pay period, or any mix.';

create table public.staff_shifts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.staff_members (profile_id) on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  break_minutes integer not null default 0 check (break_minutes between 0 and 600),
  -- Set when an admin adds or corrects it, so the person can see that.
  changed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint staff_shifts_end_after_start check (ended_at is null or ended_at >= started_at)
);
comment on column public.staff_shifts.break_minutes is 'Unpaid break.';
create unique index staff_shifts_one_open on public.staff_shifts (profile_id) where ended_at is null;
create index staff_shifts_person_idx on public.staff_shifts (profile_id, started_at desc);

create table public.staff_pay (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.staff_members (profile_id) on delete restrict,
  period_start date not null,
  period_end date not null,
  minutes integer not null,
  hours_amount integer not null,
  pickups integer not null,
  pickups_amount integer not null,
  fixed_amount integer not null,
  adjustment integer not null default 0,
  adjustment_note text check (length(adjustment_note) <= 300),
  total integer not null generated always as (hours_amount + pickups_amount + fixed_amount + adjustment) stored,
  paid_at timestamptz not null default now(),
  unique (profile_id, period_start),
  constraint staff_pay_not_negative check (hours_amount + pickups_amount + fixed_amount + adjustment >= 0),
  constraint staff_pay_adjustment_explained check (adjustment = 0 or length(trim(adjustment_note)) > 0)
);
comment on table public.staff_pay is
  'Pay an admin recorded as paid, as it was worked out then. In cents, before tax and deductions.';

-- Who did a pickup, which can be someone other than the driver it was given to.
alter table public.pickups add column collected_by uuid references public.profiles (id) on delete set null;
update public.pickups set collected_by = driver_id where status = 'collected';
create index pickups_collected_by_idx on public.pickups (collected_by, signed_off_at);
create index scan_events_actor_idx on public.scan_events (actor_id, occurred_at);

create or replace function private.pickup_collected()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.collected_by := coalesce(auth.uid(), new.driver_id);
  return new;
end;
$$;
revoke execute on function private.pickup_collected() from public, anon, authenticated;
create trigger pickup_collected
before update of status on public.pickups
for each row when (new.status = 'collected' and old.status <> 'collected')
execute function private.pickup_collected();

-- ---------------------------------------------------------------------------
-- 2. Who can read and change what: your own, or everyone's for admins
-- ---------------------------------------------------------------------------
alter table public.staff_members enable row level security;
alter table public.staff_pay_rates enable row level security;
alter table public.staff_shifts enable row level security;
alter table public.staff_pay enable row level security;
revoke all on public.staff_members, public.staff_pay_rates, public.staff_shifts, public.staff_pay
  from anon, authenticated;
grant select on public.staff_members, public.staff_pay_rates, public.staff_shifts, public.staff_pay
  to authenticated;
-- The rest of the row is the job, which only an admin sets (set_staff_job).
grant update (address, emergency_name, emergency_phone) on public.staff_members to authenticated;

create policy "Read own staff record; admins read all" on public.staff_members for select to authenticated
using (profile_id = (select auth.uid()) or (select private.is_admin()));
create policy "Update own staff details; admins update any" on public.staff_members for update to authenticated
using ((profile_id = (select auth.uid()) and ended_on is null) or (select private.is_admin()))
with check ((profile_id = (select auth.uid()) and ended_on is null) or (select private.is_admin()));
create policy "Read own pay rates; admins read all" on public.staff_pay_rates for select to authenticated
using (profile_id = (select auth.uid()) or (select private.is_admin()));
create policy "Read own shifts; admins read all" on public.staff_shifts for select to authenticated
using (profile_id = (select auth.uid()) or (select private.is_admin()));
create policy "Read own pay; admins read all" on public.staff_pay for select to authenticated
using (profile_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- 3. Joining and leaving follow the role
-- ---------------------------------------------------------------------------
create or replace function private.team_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role <> 'customer' then
    if tg_op = 'UPDATE' and old.role = 'customer' then
      if new.deleted_at is not null then
        raise exception 'That account was deleted' using errcode = '22023';
      end if;
      -- Only customers are billed, so someone with things here has to stay one.
      if exists (select 1 from public.items where owner_id = new.id)
         or exists (select 1 from public.rentals where customer_id = new.id)
         or exists (select 1 from public.statements where customer_id = new.id)
         or exists (select 1 from public.pickups where customer_id = new.id) then
        raise exception 'This person is a customer with things or bills here. Use another email for work.'
          using errcode = '22023';
      end if;
    end if;
    insert into public.staff_members (profile_id) values (new.id)
    on conflict (profile_id) do update set started_on = private.office_date(now()), ended_on = null
      where staff_members.ended_on is not null;
  elsif tg_op = 'UPDATE' and old.role <> 'customer' then
    update public.staff_members set ended_on = private.office_date(now()) where profile_id = new.id;
    update public.staff_shifts set ended_at = greatest(now(), started_at), changed_at = now()
    where profile_id = new.id and ended_at is null;
    update public.pickups set driver_id = null where driver_id = new.id and status = 'booked';
  end if;
  return new;
end;
$$;
revoke execute on function private.team_changed() from public, anon, authenticated;
create trigger team_changed_insert after insert on public.profiles
for each row when (new.role <> 'customer') execute function private.team_changed();
create trigger team_changed_update after update of role on public.profiles
for each row when (new.role is distinct from old.role) execute function private.team_changed();

insert into public.staff_members (profile_id, started_on)
select id, (created_at at time zone 'America/Vancouver')::date from public.profiles where role <> 'customer';

-- A deleted account keeps its hours and pay, which we have to keep, but not these.
create or replace function private.clear_staff_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.staff_members set address = null, emergency_name = null, emergency_phone = null
  where profile_id = new.id;
  return new;
end;
$$;
revoke execute on function private.clear_staff_details() from public, anon, authenticated;
create trigger clear_staff_details after update of deleted_at on public.profiles
for each row when (new.deleted_at is not null and old.deleted_at is null)
execute function private.clear_staff_details();

-- ---------------------------------------------------------------------------
-- 4. Helpers
-- ---------------------------------------------------------------------------
create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.require_admin() from public, anon, authenticated;

create or replace function private.require_self_or_admin(p_profile_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or (p_profile_id is distinct from auth.uid() and not private.is_admin()) then
    raise exception 'You can only see your own' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.require_self_or_admin(uuid) from public, anon, authenticated;

-- Pay periods are the 1st to the 15th and the 16th to the end of the month.
create or replace function private.pay_period(p_on date, out starts date, out ends date)
language sql
immutable
set search_path = ''
as $$
  select case when extract(day from p_on) <= 15 then date_trunc('month', p_on)::date
              else date_trunc('month', p_on)::date + 15 end,
         case when extract(day from p_on) <= 15 then date_trunc('month', p_on)::date + 14
              else (date_trunc('month', p_on) + interval '1 month - 1 day')::date end;
$$;
revoke execute on function private.pay_period(date) from public, anon, authenticated;

create or replace function private.shift_minutes(p_start timestamptz, p_end timestamptz, p_break integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select greatest(floor(extract(epoch from p_end - p_start) / 60)::int - p_break, 0);
$$;
revoke execute on function private.shift_minutes(timestamptz, timestamptz, integer) from public, anon, authenticated;

create or replace function private.pay_is_recorded(p_profile_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.staff_pay
    where profile_id = p_profile_id and p_day between period_start and period_end);
$$;
revoke execute on function private.pay_is_recorded(uuid, date) from public, anon, authenticated;

-- What one pay period comes to, at the rate in force on each day.
create or replace function private.work_out_pay(
  p_profile_id uuid, p_start date, p_end date,
  out minutes integer, out hours_amount integer, out pickups integer, out pickups_amount integer,
  out fixed_amount integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  select coalesce(sum(m), 0), coalesce(sum(round(m * coalesce(hourly, 0) / 60.0)), 0)
  into minutes, hours_amount
  from (
    select private.shift_minutes(s.started_at, s.ended_at, s.break_minutes) as m,
      (select r.hourly_cents from public.staff_pay_rates r
       where r.profile_id = p_profile_id and r.effective_from <= private.office_date(s.started_at)
       order by r.effective_from desc limit 1) as hourly
    from public.staff_shifts s
    where s.profile_id = p_profile_id and s.ended_at is not null
      and private.office_date(s.started_at) between p_start and p_end
  ) x;
  select count(*), coalesce(sum(coalesce(per_pickup, 0)), 0) into pickups, pickups_amount
  from (
    select (select r.per_pickup_cents from public.staff_pay_rates r
       where r.profile_id = p_profile_id and r.effective_from <= private.office_date(p.signed_off_at)
       order by r.effective_from desc limit 1) as per_pickup
    from public.pickups p
    where p.collected_by = p_profile_id and p.status = 'collected'
      and private.office_date(p.signed_off_at) between p_start and p_end
  ) y;
  select coalesce((select r.per_period_cents from public.staff_pay_rates r
    where r.profile_id = p_profile_id and r.effective_from <= p_end
    order by r.effective_from desc limit 1), 0)
  into fixed_amount;
end;
$$;
revoke execute on function private.work_out_pay(uuid, date, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The clock
-- ---------------------------------------------------------------------------
create or replace function public.clock_in()
returns public.staff_shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.staff_shifts;
begin
  perform 1 from public.staff_members where profile_id = auth.uid() and ended_on is null for update;
  if not found then
    raise exception 'Only the team can clock in' using errcode = '42501';
  end if;
  select * into v_shift from public.staff_shifts where profile_id = auth.uid() and ended_at is null;
  if found then
    return v_shift;
  end if;
  if private.pay_is_recorded(auth.uid(), private.office_date(now())) then
    raise exception 'Your pay for these days is already recorded. Ask an admin.' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_shifts where profile_id = auth.uid() and ended_at > now()) then
    raise exception 'You have a shift that ends later than now. Ask an admin to correct it.' using errcode = '22023';
  end if;
  insert into public.staff_shifts (profile_id) values (auth.uid()) returning * into v_shift;
  return v_shift;
end;
$$;
revoke execute on function public.clock_in() from public, anon;
grant execute on function public.clock_in() to authenticated;

create or replace function public.clock_out(p_break_minutes integer default 0)
returns public.staff_shifts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.staff_shifts;
begin
  select * into v_shift from public.staff_shifts where profile_id = auth.uid() and ended_at is null for update;
  if not found then
    raise exception 'You are not clocked in' using errcode = '22023';
  end if;
  if p_break_minutes is null or p_break_minutes < 0
     or p_break_minutes * 60 > extract(epoch from now() - v_shift.started_at) then
    raise exception 'The break is longer than the shift' using errcode = '22023';
  end if;
  update public.staff_shifts set ended_at = now(), break_minutes = p_break_minutes
  where id = v_shift.id returning * into v_shift;
  return v_shift;
end;
$$;
revoke execute on function public.clock_out(integer) from public, anon;
grant execute on function public.clock_out(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. What admins do
-- ---------------------------------------------------------------------------
create or replace function public.set_staff_job(
  p_profile_id uuid, p_role public.user_role, p_site_id uuid, p_started_on date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_role = 'customer' then
    raise exception 'Pick a role on the team' using errcode = '22023';
  end if;
  perform 1 from public.staff_members where profile_id = p_profile_id and ended_on is null for update;
  if not found then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  if p_site_id is not null and not exists (select 1 from public.locations where id = p_site_id and kind = 'site') then
    raise exception 'Pick a site' using errcode = '22023';
  end if;
  perform public.set_user_role(p_profile_id, p_role);
  update public.staff_members set site_id = p_site_id, started_on = p_started_on where profile_id = p_profile_id;
end;
$$;
revoke execute on function public.set_staff_job(uuid, public.user_role, uuid, date) from public, anon;
grant execute on function public.set_staff_job(uuid, public.user_role, uuid, date) to authenticated;

create or replace function public.remove_staff(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_profile_id = auth.uid() then
    raise exception 'You cannot remove yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.staff_members where profile_id = p_profile_id and ended_on is null) then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  perform public.set_user_role(p_profile_id, 'customer');
end;
$$;
revoke execute on function public.remove_staff(uuid) from public, anon;
grant execute on function public.remove_staff(uuid) to authenticated;

create or replace function public.set_staff_pay_rate(
  p_profile_id uuid, p_from date, p_hourly integer, p_per_pickup integer, p_per_period integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  perform 1 from public.staff_members where profile_id = p_profile_id for update;
  if not found then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.staff_pay where profile_id = p_profile_id and period_end >= p_from) then
    raise exception 'Pay for that date is already recorded. Pick a later date.' using errcode = '22023';
  end if;
  insert into public.staff_pay_rates (profile_id, effective_from, hourly_cents, per_pickup_cents, per_period_cents)
  values (p_profile_id, p_from, p_hourly, p_per_pickup, p_per_period)
  on conflict (profile_id, effective_from) do update set
    hourly_cents = excluded.hourly_cents, per_pickup_cents = excluded.per_pickup_cents,
    per_period_cents = excluded.per_period_cents;
end;
$$;
revoke execute on function public.set_staff_pay_rate(uuid, date, integer, integer, integer) from public, anon;
grant execute on function public.set_staff_pay_rate(uuid, date, integer, integer, integer) to authenticated;

-- Add a shift (a new id) or correct one, such as after a forgotten clock-out.
create or replace function public.save_staff_shift(
  p_id uuid, p_profile_id uuid, p_started_at timestamptz, p_ended_at timestamptz, p_break_minutes integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.staff_shifts;
begin
  perform private.require_admin();
  perform 1 from public.staff_members where profile_id = p_profile_id for update;
  if not found then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  select * into v_old from public.staff_shifts where id = p_id for update;
  if found and v_old.profile_id <> p_profile_id then
    raise exception 'That shift is someone else''s' using errcode = '22023';
  end if;
  if p_started_at is null or p_ended_at is null or p_ended_at <= p_started_at then
    raise exception 'The end must be after the start' using errcode = '22023';
  end if;
  if p_ended_at > now() then
    raise exception 'A shift cannot end in the future' using errcode = '22023';
  end if;
  if p_ended_at - p_started_at > interval '24 hours' then
    raise exception 'A shift can be 24 hours at most' using errcode = '22023';
  end if;
  if p_break_minutes * 60 > extract(epoch from p_ended_at - p_started_at) then
    raise exception 'The break is longer than the shift' using errcode = '22023';
  end if;
  if private.pay_is_recorded(p_profile_id, private.office_date(p_started_at))
     or (v_old.id is not null and private.pay_is_recorded(p_profile_id, private.office_date(v_old.started_at))) then
    raise exception 'Pay for that day is already recorded. Undo it first.' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_shifts where profile_id = p_profile_id and id <> p_id
      and started_at < p_ended_at and coalesce(ended_at, 'infinity') > p_started_at) then
    raise exception 'It overlaps another shift' using errcode = '22023';
  end if;
  insert into public.staff_shifts (id, profile_id, started_at, ended_at, break_minutes, changed_at)
  values (p_id, p_profile_id, p_started_at, p_ended_at, p_break_minutes, now())
  on conflict (id) do update set started_at = excluded.started_at, ended_at = excluded.ended_at,
    break_minutes = excluded.break_minutes, changed_at = now();
end;
$$;
revoke execute on function public.save_staff_shift(uuid, uuid, timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.save_staff_shift(uuid, uuid, timestamptz, timestamptz, integer) to authenticated;

create or replace function public.delete_staff_shift(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.staff_shifts;
begin
  perform private.require_admin();
  -- The person first, as everywhere, so that pay cannot be recorded in between.
  perform 1 from public.staff_members
  where profile_id = (select profile_id from public.staff_shifts where id = p_id) for update;
  select * into v_shift from public.staff_shifts where id = p_id for update;
  if not found then
    return;
  end if;
  if private.pay_is_recorded(v_shift.profile_id, private.office_date(v_shift.started_at)) then
    raise exception 'Pay for that day is already recorded. Undo it first.' using errcode = '22023';
  end if;
  delete from public.staff_shifts where id = p_id;
end;
$$;
revoke execute on function public.delete_staff_shift(uuid) from public, anon;
grant execute on function public.delete_staff_shift(uuid) to authenticated;

-- One pay period: as recorded, or as it stands now.
create or replace function public.staff_pay_period(p_profile_id uuid, p_on date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_period record;
  v_now record;
  v_paid public.staff_pay;
begin
  perform private.require_self_or_admin(p_profile_id);
  select * into v_period from private.pay_period(coalesce(p_on, private.office_date(now())));
  select * into v_paid from public.staff_pay where profile_id = p_profile_id and period_start = v_period.starts;
  if found then
    return jsonb_build_object('period_start', v_paid.period_start, 'period_end', v_paid.period_end,
      'minutes', v_paid.minutes, 'hours_amount', v_paid.hours_amount, 'pickups', v_paid.pickups,
      'pickups_amount', v_paid.pickups_amount, 'fixed_amount', v_paid.fixed_amount,
      'adjustment', v_paid.adjustment, 'adjustment_note', v_paid.adjustment_note, 'total', v_paid.total,
      'paid_at', v_paid.paid_at, 'clocked_in', false, 'long_days', '[]'::jsonb);
  end if;
  select * into v_now from private.work_out_pay(p_profile_id, v_period.starts, v_period.ends);
  return jsonb_build_object('period_start', v_period.starts, 'period_end', v_period.ends,
    'minutes', v_now.minutes, 'hours_amount', v_now.hours_amount, 'pickups', v_now.pickups,
    'pickups_amount', v_now.pickups_amount, 'fixed_amount', v_now.fixed_amount,
    'adjustment', 0, 'adjustment_note', null,
    'total', v_now.hours_amount + v_now.pickups_amount + v_now.fixed_amount, 'paid_at', null,
    'clocked_in', exists (select 1 from public.staff_shifts where profile_id = p_profile_id and ended_at is null
      and private.office_date(started_at) between v_period.starts and v_period.ends),
    -- Overtime is not worked out here, so point at the days that may have some.
    'long_days', coalesce((select jsonb_agg(d.day order by d.day) from (
      select private.office_date(started_at) as day from public.staff_shifts
      where profile_id = p_profile_id and ended_at is not null
        and private.office_date(started_at) between v_period.starts and v_period.ends
      group by 1 having sum(private.shift_minutes(started_at, ended_at, break_minutes)) > 480) d), '[]'::jsonb));
end;
$$;
revoke execute on function public.staff_pay_period(uuid, date) from public, anon;
grant execute on function public.staff_pay_period(uuid, date) to authenticated;

-- Records that a period was paid. p_seen is the total on the admin's screen, before the adjustment.
create or replace function public.record_staff_pay(
  p_profile_id uuid, p_period_start date, p_seen integer, p_adjustment integer, p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.staff_members;
  v_period record;
  v_now record;
begin
  perform private.require_admin();
  select * into v_member from public.staff_members where profile_id = p_profile_id for update;
  if not found then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  select * into v_period from private.pay_period(p_period_start);
  if v_period.starts <> p_period_start then
    raise exception 'That is not the start of a pay period' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_pay where profile_id = p_profile_id and period_start = p_period_start) then
    raise exception 'This pay is already recorded' using errcode = '22023';
  end if;
  if v_period.starts > private.office_date(now())
     or (v_period.ends >= private.office_date(now()) and v_member.ended_on is null) then
    raise exception 'This pay period is not over yet' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_shifts where profile_id = p_profile_id and ended_at is null
      and private.office_date(started_at) <= v_period.ends) then
    raise exception 'They are still clocked in. Correct that shift first.' using errcode = '22023';
  end if;
  select * into v_now from private.work_out_pay(p_profile_id, v_period.starts, v_period.ends);
  if v_now.hours_amount + v_now.pickups_amount + v_now.fixed_amount is distinct from p_seen then
    raise exception 'The hours or pay changed since you opened this page. Check the new total.' using errcode = '22023';
  end if;
  if coalesce(p_adjustment, 0) <> 0 and nullif(trim(p_note), '') is null then
    raise exception 'Say what the adjustment is for' using errcode = '22023';
  end if;
  if p_seen + coalesce(p_adjustment, 0) < 0 then
    raise exception 'Pay cannot be less than zero' using errcode = '22023';
  end if;
  insert into public.staff_pay (profile_id, period_start, period_end, minutes, hours_amount, pickups,
    pickups_amount, fixed_amount, adjustment, adjustment_note)
  values (p_profile_id, v_period.starts, v_period.ends, v_now.minutes, v_now.hours_amount, v_now.pickups,
    v_now.pickups_amount, v_now.fixed_amount, coalesce(p_adjustment, 0), nullif(trim(p_note), ''));
end;
$$;
revoke execute on function public.record_staff_pay(uuid, date, integer, integer, text) from public, anon;
grant execute on function public.record_staff_pay(uuid, date, integer, integer, text) to authenticated;

create or replace function public.undo_staff_pay(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  delete from public.staff_pay where id = p_id;
end;
$$;
revoke execute on function public.undo_staff_pay(uuid) from public, anon;
grant execute on function public.undo_staff_pay(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. What someone got done, from the scans they made
-- ---------------------------------------------------------------------------
create or replace function public.staff_activity(p_profile_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_from::timestamp at time zone 'America/Vancouver';
  v_to timestamptz := (p_to + 1)::timestamp at time zone 'America/Vancouver';
  v_scans record;
begin
  perform private.require_self_or_admin(p_profile_id);
  select
    count(distinct item_id) filter (where action in ('scanned_into_bin', 'item_moved')
      and to_status = 'stored' and from_status is distinct from 'stored') as stored,
    count(*) filter (where action = 'bin_moved')
      + count(*) filter (where action in ('scanned_into_bin', 'item_moved')
        and from_status is not null and from_status <> 'in_transit') as moved,
    count(*) filter (where action = 'handed_over') as handed_over
  into v_scans
  from public.scan_events
  where actor_id = p_profile_id and occurred_at >= v_from and occurred_at < v_to;
  return jsonb_build_object(
    'minutes', (select coalesce(sum(private.shift_minutes(started_at, coalesce(ended_at, now()), break_minutes)), 0)
      from public.staff_shifts where profile_id = p_profile_id and started_at >= v_from and started_at < v_to),
    'pickups', (select count(*) from public.pickups where collected_by = p_profile_id and status = 'collected'
      and signed_off_at >= v_from and signed_off_at < v_to),
    'stored', v_scans.stored, 'moved', v_scans.moved, 'handed_over', v_scans.handed_over,
    'answered', (select count(*) from public.item_questions where answered_by = p_profile_id
      and answered_at >= v_from and answered_at < v_to));
end;
$$;
revoke execute on function public.staff_activity(uuid, date, date) from public, anon;
grant execute on function public.staff_activity(uuid, date, date) to authenticated;
