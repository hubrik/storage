-- Storage with us and selling can be hidden from customers until they open. Who has early access, and
-- who uses them already, keeps seeing them. Only what is shown changes: the rules stay where they are.

alter table public.settings
  add column storage_open boolean not null default true,
  add column selling_open boolean not null default true;
comment on column public.settings.storage_open is
  'Everyone sees pickups, drop-offs and deliveries. While it is off, only those with early access and those who use them.';
comment on column public.settings.selling_open is
  'Everyone sees selling and the shop in their menu. While it is off, only those with early access and those who sell.';
grant update (storage_open, selling_open) on public.settings to authenticated; -- the policy lets only admins

alter table public.profiles add column early_access boolean not null default false;
comment on column public.profiles.early_access is
  'Sees storage, selling, bills and hosting while those are not open to everyone.';
-- Who is here now is testing with us.
update public.profiles set early_access = true where role = 'customer' and deleted_at is null;

create function public.set_early_access(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set early_access = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;

-- What to show to who is signed in. Money is also for who pays for Unlimited, or is a host.
create function public.my_openings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with whose as (
    select auth.uid() as id
    union select m.owner_id from private.my_teams(false) m
  ), me as (
    select p.id, p.early_access from public.profiles p where p.id = auth.uid()
  ), seen as (
    select
      me.early_access or s.storage_open
        or exists (select 1 from public.items i where i.owner_id in (select id from whose)
          and not i.in_own_place and i.removed_at is null and i.status not in ('returned', 'sold', 'handed_over'))
        or exists (select 1 from public.pickups k where k.customer_id in (select id from whose))
        or exists (select 1 from public.rentals r where r.customer_id in (select id from whose))
        or exists (select 1 from public.host_stays h where h.renter_id = me.id) as storage,
      me.early_access or s.selling_open
        or exists (select 1 from public.items i where i.owner_id in (select id from whose)
          and i.status in ('for_sale', 'sold', 'handed_over'))
        or exists (select 1 from public.home_listings l join public.items i on i.id = l.item_id
          where i.owner_id in (select id from whose))
        or exists (select 1 from public.home_sales h where h.owner_id in (select id from whose))
        or exists (select 1 from public.own_posts o join public.items i on i.id = o.item_id
          where i.owner_id in (select id from whose))
        or exists (select 1 from public.own_sales o join public.items i on i.id = o.item_id
          where i.owner_id in (select id from whose)) as selling
    from me, public.settings s
  )
  select jsonb_build_object(
    'storage', seen.storage,
    'selling', seen.selling,
    'money', seen.storage or seen.selling
      or exists (select 1 from public.statements t where t.customer_id = auth.uid())
      or exists (select 1 from public.home_plans h where h.customer_id = auth.uid())
      or exists (select 1 from public.host_applications a where a.host_id = auth.uid() and a.status <> 'withdrawn'))
  from seen;
$$;

revoke execute on function public.set_early_access(uuid, boolean), public.my_openings() from public, anon;
grant execute on function public.set_early_access(uuid, boolean), public.my_openings() to authenticated;

-- Early access also counts for hosting, which has settings of its own.
create or replace function private.can_apply_to_host(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p, public.settings s
    where p.id = p_user and p.role = 'customer' and p.deleted_at is null
      and (s.hosts_open or p.host_invited or p.early_access)
  );
$$;
