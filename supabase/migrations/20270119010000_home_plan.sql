-- Organizing at home is for everyone. Free: one room and fifty things. More is a monthly plan,
-- paid on the website through Stripe. What we store for someone never counts.
alter type public.notification_kind add value if not exists 'plan_ended';

-- ---------------------------------------------------------------------------
-- Prices and limits
-- ---------------------------------------------------------------------------
-- These were the most anyone could add. Now they are what is free, and the plan has no limit.
alter table public.settings rename column own_places_max to free_rooms;
alter table public.settings rename column own_things_max to free_things;
alter table public.settings
  alter column free_rooms set default 1,
  alter column free_things set default 50,
  add column home_plan_price_cents integer not null default 1500 check (home_plan_price_cents >= 100);
comment on column public.settings.free_rooms is
  'How many rooms of their own a customer can list for free. As many whole places as well.';
comment on column public.settings.free_things is 'How many things in their own places a customer can list for free.';
comment on column public.settings.home_plan_price_cents is
  'A month of unlimited rooms and things at home. Someone who pays already keeps the price they started with.';
update public.settings set free_rooms = 1, free_things = 50;
grant update (home_plan_price_cents) on public.settings to authenticated;

-- The home page shows the plan and what is free to people who are not signed in.
create or replace view public.storefront_settings as
select
  return_window_days,
  privacy_email,
  bin_price_cents,
  shelf_price_cents,
  oversized_price_cents,
  intake_fee_cents,
  bin_intake_fee_cents,
  commission_rate_bps,
  home_plan_price_cents,
  free_rooms,
  free_things
from public.settings;

-- ---------------------------------------------------------------------------
-- Who has it
-- ---------------------------------------------------------------------------
alter table public.profiles add column home_unlimited boolean not null default false;
comment on column public.profiles.home_unlimited is
  'Unlimited rooms and things at home without paying. Set by an admin.';
-- Those who tried it before it had a price keep what they had.
update public.profiles set home_unlimited = true where own_places;

alter table public.profiles alter column own_places set default true;
update public.profiles set own_places = true;
comment on column public.profiles.own_places is
  'May add and change places of their own. An admin can switch it off: then they can only look.';

create table public.home_plans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  source text not null default 'web' check (source in ('web', 'apple')),
  external_id text not null unique,
  status text not null check (status in
    ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  price_cents integer not null check (price_cents >= 0),
  period_end timestamptz not null,
  cancels boolean not null default false,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.home_plans is 'Paid plans for unlimited rooms and things at home, as Stripe last told us.';
comment on column public.home_plans.external_id is 'The subscription at Stripe.';
comment on column public.home_plans.period_end is 'Paid until then. It renews, unless it cancels.';
create index home_plans_customer_idx on public.home_plans (customer_id);
create trigger home_plans_set_updated_at before update on public.home_plans
  for each row execute function private.set_updated_at();

alter table public.home_plans enable row level security;
revoke all on public.home_plans from anon, authenticated;
grant select on public.home_plans to authenticated;
create policy "Customers read their own plan; admins read all" on public.home_plans for select to authenticated
  using (customer_id = (select auth.uid()) or (select private.is_admin()));

-- A payment that failed is tried again for a while. Until Stripe gives up the plan goes on.
create function private.is_live_plan(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status in ('trialing', 'active', 'past_due');
$$;

create function private.has_unlimited_home(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_owner_id and home_unlimited)
    or exists (select 1 from public.home_plans where customer_id = p_owner_id and private.is_live_plan(status));
$$;

create function private.rooms_of(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.locations
  where owner_id = p_owner_id and kind = 'locker' and removed_at is null;
$$;

create function private.things_at_home_of(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.items
  where owner_id = p_owner_id and in_own_place and removed_at is null;
$$;
revoke execute on function private.is_live_plan(text), private.has_unlimited_home(uuid), private.rooms_of(uuid),
  private.things_at_home_of(uuid) from public, anon, authenticated;

-- What is free, how much of it is used, and the plan. Someone on the owner's team sees how much
-- they can add, but nothing about paying.
create function public.home_plan(p_owner_id uuid default null)
returns table (
  unlimited boolean, rooms integer, things integer, free_rooms integer, free_things integer,
  price_cents integer, status text, paid_until timestamptz, cancels boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_mine boolean := v_owner = auth.uid();
begin
  if private.user_role() is distinct from 'customer'
     or not (v_mine or exists (select 1 from private.my_teams(false) m where m.owner_id = v_owner)) then
    raise exception 'That is not your plan' using errcode = '42501';
  end if;
  return query
  select private.has_unlimited_home(v_owner), private.rooms_of(v_owner), private.things_at_home_of(v_owner),
    s.free_rooms, s.free_things, coalesce(p.price_cents, s.home_plan_price_cents), p.status, p.period_end,
    coalesce(p.cancels, false)
  from public.settings s
  left join lateral (
    select h.price_cents, h.status, h.period_end, h.cancels from public.home_plans h
    where v_mine and h.customer_id = v_owner and private.is_live_plan(h.status)
    order by h.period_end desc limit 1
  ) p on true;
end;
$$;
revoke execute on function public.home_plan(uuid) from public, anon;
grant execute on function public.home_plan(uuid) to authenticated;

create function public.set_home_unlimited(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set home_unlimited = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_home_unlimited(uuid, boolean) from public, anon;
grant execute on function public.set_home_unlimited(uuid, boolean) to authenticated;

-- What Stripe says about a plan now. Safe to call again with the same news.
create function public.record_home_plan(
  p_stripe_customer_id text,
  p_subscription_id text,
  p_status text,
  p_price integer,
  p_period_end timestamptz,
  p_cancels boolean,
  p_ended_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.profiles;
  v_was text;
  v_settings public.settings;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records plans' using errcode = '42501';
  end if;
  -- One at a time for each customer.
  select * into v_customer from public.profiles where stripe_customer_id = p_stripe_customer_id for update;
  if not found then
    raise exception 'No customer for that Stripe customer' using errcode = '22023';
  end if;
  select status into v_was from public.home_plans where external_id = p_subscription_id;
  insert into public.home_plans (customer_id, external_id, status, price_cents, period_end, cancels, ended_at)
  values (v_customer.id, p_subscription_id, p_status, p_price, p_period_end, p_cancels, p_ended_at)
  on conflict (external_id) do update set status = excluded.status, price_cents = excluded.price_cents,
    period_end = excluded.period_end, cancels = excluded.cancels, ended_at = excluded.ended_at
  where home_plans.customer_id = excluded.customer_id;

  if v_customer.deleted_at is not null or v_was is null or not private.is_live_plan(v_was) then
    return;
  end if;
  if p_status = 'past_due' and v_was <> 'past_due' then
    insert into public.notifications (user_id, kind, title, body)
    values (v_customer.id, 'payment_failed', 'Your card payment did not go through',
      'We could not take this month''s payment for your unlimited rooms and things. We will try again in a few days. Check your card under Money.');
  elsif not private.has_unlimited_home(v_customer.id) then
    select * into v_settings from public.settings;
    insert into public.notifications (user_id, kind, title, body)
    values (v_customer.id, 'plan_ended', 'Your Unlimited plan has ended',
      format('Everything on your list stays. To add more, you need to be under %s and %s.',
        private.count_of(v_settings.free_rooms, 'room'), private.count_of(v_settings.free_things, 'thing')));
  end if;
end;
$$;
revoke execute on function public.record_home_plan(text, text, text, integer, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_home_plan(text, text, text, integer, timestamptz, boolean, timestamptz)
  to service_role;

create function private.count_of(p_count integer, p_word text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_count || ' ' || p_word || case when p_count = 1 then '' else 's' end;
$$;
revoke execute on function private.count_of(integer, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The limits. Someone over them keeps everything and can still move, rename and remove it.
-- ---------------------------------------------------------------------------
create or replace function public.add_own_place(
  p_id uuid,
  p_kind public.location_kind,
  p_name text,
  p_parent_id uuid default null,
  p_label_code text default null,
  p_owner_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_free integer;
begin
  if p_kind = 'region' or (p_kind = 'site') <> (p_parent_id is null) then
    raise exception 'Say where it goes' using errcode = '22023';
  end if;
  if p_parent_id is not null then
    v_owner := (private.own_place(p_parent_id)).owner_id;
  elsif not coalesce(private.changes_own_places(v_owner), false) then
    raise exception 'Only customers have places of their own' using errcode = '42501';
  end if;
  perform private.require_own_places_on(v_owner);
  -- One at a time, so that two at once cannot both pass the limits.
  perform 1 from public.profiles where id = v_owner for update;
  if exists (select 1 from public.locations where id = p_id) then
    if (select owner_id from public.locations where id = p_id) is distinct from v_owner then
      raise exception 'That id is taken' using errcode = '23505';
    end if;
    return;
  end if;
  if p_kind in ('site', 'locker') and not private.has_unlimited_home(v_owner) then
    select free_rooms into v_free from public.settings;
    if (select count(*) from public.locations where owner_id = v_owner and kind = p_kind and removed_at is null) >= v_free then
      raise exception 'The free plan has %', private.count_of(v_free, case p_kind when 'site' then 'place' else 'room' end)
        using errcode = 'P0001', hint = 'free_limit';
    end if;
  end if;
  -- Far more than anyone has. It keeps a mistake or a script from filling the database.
  if (select count(*) from public.locations where owner_id = v_owner and removed_at is null) >= 2000 then
    raise exception 'That is a lot of bins and shelves. Remove some first.' using errcode = 'P0001';
  end if;
  insert into public.locations (id, parent_id, kind, name, owner_id)
  values (p_id, p_parent_id, p_kind, private.own_place_name(p_name, p_parent_id, v_owner, p_id), v_owner);
  if p_label_code is not null then
    perform private.bind_label_internal(p_label_code, p_kind::text::public.label_target, p_id);
  end if;
end;
$$;

create or replace function public.add_own_things(p_location_id uuid, p_things jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.locations := private.own_place_for_things(p_location_id);
  v_entry record;
  v_free integer;
  v_had integer;
  v_added integer := 0;
begin
  if jsonb_typeof(p_things) is distinct from 'array' or jsonb_array_length(p_things) not between 1 and 100 then
    raise exception 'Add between 1 and 100 things at a time' using errcode = '22023';
  end if;
  perform 1 from public.profiles where id = v_place.owner_id for update;
  v_had := private.things_at_home_of(v_place.owner_id);
  for v_entry in
    select * from jsonb_to_recordset(p_things)
      as t (id uuid, title text, size public.size_category, brand text, model text, estimate integer, category text, kind text)
  loop
    if v_entry.id is null or length(trim(v_entry.title)) > 120 then
      raise exception 'Give each thing a short name' using errcode = '22023';
    end if;
    if exists (select 1 from public.items where id = v_entry.id) then
      if (select owner_id from public.items where id = v_entry.id) <> v_place.owner_id then
        raise exception 'That id is taken' using errcode = '23505';
      end if;
      continue;
    end if;
    perform private.create_item(v_place.owner_id, 'stored', v_place.id, v_entry.size,
      nullif(trim(v_entry.title), ''), v_entry.id);
    perform private.set_make(v_entry.id, v_entry.brand, v_entry.model);
    perform private.set_estimate(v_entry.id, v_entry.estimate);
    perform private.set_sorted(v_entry.id, v_entry.category, v_entry.kind);
    v_added := v_added + 1;
  end loop;
  select free_things into v_free from public.settings;
  if v_added > 0 and v_had + v_added > v_free and not private.has_unlimited_home(v_place.owner_id) then
    raise exception 'The free plan has %. The list has % already.', private.count_of(v_free, 'thing'), v_had
      using errcode = 'P0001', hint = 'free_limit';
  end if;
end;
$$;
