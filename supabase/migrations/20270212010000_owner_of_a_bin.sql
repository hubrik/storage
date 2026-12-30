-- A bin in a shared space can belong to one person instead of to the team.
--
-- Only whose the bin is changes. It stays in the shared space, so everyone on the team still sees it,
-- those who manage can still move it, and each thing in it keeps its own owner.

alter table public.locations add column belongs_to uuid references public.profiles (id) on delete set null,
  add constraint locations_only_bins_belong check (belongs_to is null or (kind = 'bin' and shared));
comment on column public.locations.belongs_to is
  'The person a bin in a shared space belongs to. Null: whoever has the place it is in, such as the team.';
create index locations_belongs_to on public.locations (belongs_to) where belongs_to is not null;

create or replace function private.locations_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shared boolean;
begin
  if new.parent_id is not null then
    select owner_id, shared into new.owner_id, v_shared from public.locations where id = new.parent_id;
    -- What is new takes after what it is in, and so does a shelf or bin that moves. An area that its
    -- owner kept to themselves stays theirs when it moves.
    if tg_op = 'INSERT' or (new.parent_id is distinct from old.parent_id and new.kind in ('shelf', 'bin', 'spot')) then
      new.shared := v_shared;
    end if;
  end if;
  -- Out of the shared space, it is of whoever has that place.
  if not new.shared or (tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id) then
    new.belongs_to := null;
  end if;
  if new.owner_id is not null or (tg_op = 'UPDATE' and old.owner_id is not null) then
    perform private.refuse_team();
  end if;
  return new;
end;
$$;

-- As it was, and the bins of someone who leaves are the team's again.
create or replace function private.left_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.locations set belongs_to = null where owner_id = old.owner_id and belongs_to = old.member_id;
  perform private.take_out_of_place(array(
    select i.id from public.items i join public.locations l on l.id = i.location_id
    where (i.owner_id = old.member_id and l.owner_id = old.owner_id)
       or (i.owner_id = old.owner_id and l.owner_id = old.member_id)), 'No longer on the same team');
  return null;
end;
$$;

-- Who the caller could give a bin to. The one whose account holds the team can give it to the team or
-- to anyone on it. The person it belongs to can give it back to the team.
create function private.bin_goes_to(p_bin public.locations)
returns table (owner_id uuid, shared boolean, whose text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.owner_id, t.shared, private.whose(t.owner_id, t.shared)
  from (
    select p_bin.owner_id, true as shared
    where p_bin.belongs_to is not null and auth.uid() in (p_bin.owner_id, p_bin.belongs_to)
    union all
    select p.id, false from (
      select p_bin.owner_id as id
      union
      select m.member_id from public.team_members m
      where m.owner_id = p_bin.owner_id and m.joined_at is not null and m.removed_at is null
    ) p
    where p_bin.owner_id = auth.uid() and p.id is distinct from p_bin.belongs_to
  ) t
  where p_bin.kind = 'bin' and p_bin.shared and p_bin.removed_at is null and private.user_role() = 'customer';
$$;
revoke execute on function private.bin_goes_to(public.locations) from public, anon, authenticated;

-- For someone who sees the bin. The caller comes first in goes_to, then the team. Null when it is not
-- a bin in a shared space.
create function public.whose_bin(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'whose', private.whose(coalesce(l.belongs_to, l.owner_id), l.belongs_to is null),
    'goes_to', (select coalesce(jsonb_agg(jsonb_build_object('owner_id', g.owner_id, 'shared', g.shared,
      'whose', g.whose, 'blocked', null) order by g.whose is null desc, g.shared desc, g.whose), '[]')
      from private.bin_goes_to(l) g))
  from public.locations l
  where l.id = p_id and l.kind = 'bin' and l.shared and l.removed_at is null
    and private.user_role() = 'customer'
    and (l.owner_id = auth.uid() or private.on_team_of(l.owner_id, false));
$$;

-- The bins in someone's shared spaces that belong to one person. All others are the team's.
create function public.whose_bins(p_owner_id uuid default null)
returns table (id uuid, person_id uuid, whose text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.belongs_to, private.whose(l.belongs_to, false)
  from public.locations l
  where l.owner_id = coalesce(p_owner_id, auth.uid()) and l.belongs_to is not null and l.removed_at is null
    and private.user_role() = 'customer'
    and (l.owner_id = auth.uid() or private.on_team_of(l.owner_id, false));
$$;

create function public.give_bin(p_id uuid, p_owner_id uuid, p_shared boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin public.locations;
begin
  select * into v_bin from public.locations where id = p_id and removed_at is null for update;
  if v_bin.owner_id is null or private.user_role() is distinct from 'customer'
     or not (v_bin.owner_id = auth.uid() or (v_bin.shared and private.on_team_of(v_bin.owner_id, false))) then
    raise exception 'That is not one of your places' using errcode = '42501';
  end if;
  if v_bin.kind <> 'bin' or not v_bin.shared then
    raise exception 'Only a bin in a shared space can have its own owner' using errcode = '22023';
  end if;
  if v_bin.belongs_to is not distinct from (case when not p_shared then p_owner_id end) then
    return; -- sent twice
  end if;
  if auth.uid() not in (v_bin.owner_id, coalesce(v_bin.belongs_to, v_bin.owner_id)) then
    raise exception 'Only its owner, or the person whose account holds the team, can change that' using errcode = '42501';
  end if;
  if not exists (select 1 from private.bin_goes_to(v_bin) g where g.owner_id = p_owner_id and g.shared = p_shared) then
    raise exception 'It cannot go to them' using errcode = '42501';
  end if;
  update public.locations set belongs_to = case when not p_shared then p_owner_id end where id = v_bin.id;
end;
$$;

revoke execute on function public.whose_bin(uuid), public.whose_bins(uuid), public.give_bin(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.whose_bin(uuid), public.whose_bins(uuid), public.give_bin(uuid, uuid, boolean)
  to authenticated;
