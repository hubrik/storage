-- Phase 0: foundation. Roles, profiles, the location tree and shared helpers.
-- Every table has RLS on, with its policies in the same migration.

create extension if not exists pgcrypto with schema extensions;

-- Helpers that RLS policies call live in a schema the API does not expose.
create schema if not exists private;
grant usage on schema private to authenticated, anon, service_role;

-- ---------------------------------------------------------------------------
-- Shared: updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Roles and profiles
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('customer', 'staff', 'driver', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'customer',
  email text,
  full_name text,
  phone text,
  stripe_customer_id text unique,
  stripe_connect_account_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'One row per signed-in person. Role decides what they can see.';

create index profiles_role_idx on public.profiles (role);

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function private.set_updated_at();

-- The caller's role. SECURITY DEFINER so policies on profiles do not recurse.
create or replace function private.user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid());
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() = 'admin', false);
$$;

-- Staff and admins: everyone who works operational data at the unit.
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() in ('staff', 'admin'), false);
$$;

create or replace function private.is_driver()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() = 'driver', false);
$$;

grant execute on function private.user_role(), private.is_admin(), private.is_staff(), private.is_driver()
  to authenticated, anon, service_role;

-- Create a profile for every new auth user. Invited team members carry their
-- role in app_metadata, which only the service role can set.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.user_role := 'customer';
begin
  if new.raw_app_meta_data ? 'role' then
    v_role := (new.raw_app_meta_data ->> 'role')::public.user_role;
  end if;
  insert into public.profiles (id, role, email, full_name, phone)
  values (
    new.id,
    v_role,
    new.email,
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(coalesce(new.phone, new.raw_user_meta_data ->> 'phone'), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;

create policy "Read own profile; staff and admins read all"
on public.profiles for select
to authenticated
using (id = (select auth.uid()) or (select private.is_staff()));

create policy "Update own profile; admins update any"
on public.profiles for update
to authenticated
using (id = (select auth.uid()) or (select private.is_admin()))
with check (id = (select auth.uid()) or (select private.is_admin()));

-- Column privileges: people may only edit their name and phone directly.
-- Role and Stripe ids change through RPCs and edge functions.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

-- Admins change roles through this RPC.
create or replace function public.set_user_role(p_user_id uuid, p_role public.user_role)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  if not private.is_admin() then
    raise exception 'Only admins can change roles' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and p_role <> 'admin' then
    raise exception 'Admins cannot remove their own admin role' using errcode = '22023';
  end if;
  update public.profiles set role = p_role where id = p_user_id returning * into v_profile;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  return v_profile;
end;
$$;
revoke all on function public.set_user_role(uuid, public.user_role) from public, anon;
grant execute on function public.set_user_role(uuid, public.user_role) to authenticated;

-- ---------------------------------------------------------------------------
-- Location tree
-- ---------------------------------------------------------------------------
create type public.location_kind as enum ('region', 'site', 'locker', 'shelf', 'bin', 'spot');
create type public.location_zone as enum ('front', 'back');

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.locations (id) on delete restrict,
  kind public.location_kind not null,
  name text not null check (length(trim(name)) > 0),
  zone public.location_zone,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint locations_root_is_region check ((parent_id is null) = (kind = 'region'))
);
comment on table public.locations is 'One tree: region > site > locker > shelf > bin. Spots hold oversized items.';
comment on column public.locations.zone is 'Front pick shelf or back storage. Set on shelves.';

create index locations_parent_idx on public.locations (parent_id);
create index locations_kind_idx on public.locations (kind);
create unique index locations_unique_name_per_parent on public.locations (parent_id, name);

create trigger locations_set_updated_at
before update on public.locations
for each row execute function private.set_updated_at();

-- Which kinds may sit under which parent kinds.
create or replace function private.location_parent_allowed(
  p_child public.location_kind,
  p_parent public.location_kind
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_child
    when 'region' then false
    when 'site' then p_parent = 'region'
    when 'locker' then p_parent = 'site'
    when 'shelf' then p_parent = 'locker'
    when 'bin' then p_parent in ('shelf', 'locker', 'site')
    when 'spot' then p_parent in ('site', 'locker')
  end;
$$;

create or replace function private.check_location_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent_kind public.location_kind;
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id then
    raise exception 'A location cannot be its own parent' using errcode = '23514';
  end if;
  select kind into v_parent_kind from public.locations where id = new.parent_id;
  if not private.location_parent_allowed(new.kind, v_parent_kind) then
    raise exception 'A % cannot sit inside a %', new.kind, v_parent_kind using errcode = '23514';
  end if;
  -- No cycles: the new parent must not be a descendant of this row.
  if tg_op = 'UPDATE' and exists (
    with recursive up as (
      select id, parent_id from public.locations where id = new.parent_id
      union all
      select l.id, l.parent_id from public.locations l join up on l.id = up.parent_id
    )
    select 1 from up where id = new.id
  ) then
    raise exception 'That move would put a location inside itself' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger locations_check_parent
before insert or update of parent_id, kind on public.locations
for each row execute function private.check_location_parent();

alter table public.locations enable row level security;

create policy "Team reads locations"
on public.locations for select
to authenticated
using ((select private.is_staff()) or (select private.is_driver()));

create policy "Staff add locations"
on public.locations for insert
to authenticated
with check ((select private.is_staff()));

create policy "Staff change locations"
on public.locations for update
to authenticated
using ((select private.is_staff()))
with check ((select private.is_staff()));

create policy "Admins remove locations"
on public.locations for delete
to authenticated
using ((select private.is_admin()));

revoke all on public.locations from anon;
grant select, insert, update, delete on public.locations to authenticated;
