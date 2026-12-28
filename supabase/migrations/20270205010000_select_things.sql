-- Moving several things at once, sending them to our storage and giving them to someone, from My stuff.
-- All of them or none, as with delete_things. Each function does what the one for a single thing does,
-- with its checks and its scans.

create function private.check_chosen(p_ids uuid[])
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 1000 then
    raise exception 'Choose between 1 and 1000 things' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function private.check_chosen(uuid[]) from public, anon, authenticated;

-- In the order of their ids, so that two calls never wait for each other.
create function public.move_own_things(p_ids uuid[], p_location_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.check_chosen(p_ids);
  for v_id in select distinct x from unnest(p_ids) x order by x loop
    perform public.move_own_thing(v_id, p_location_id);
  end loop;
end;
$$;

create function public.pickup_own_things(p_ids uuid[], p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.check_chosen(p_ids);
  for v_id in select distinct x from unnest(p_ids) x order by x loop
    perform public.pickup_own_thing(v_id, p_on);
  end loop;
end;
$$;

create function public.give_things(p_ids uuid[], p_owner_id uuid, p_shared boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.check_chosen(p_ids);
  for v_id in select distinct x from unnest(p_ids) x order by x loop
    perform public.give_thing(v_id, p_owner_id, p_shared);
  end loop;
end;
$$;

-- Who the caller could give these to. `item_ids` can go to them now; the others are counted by what is in
-- the way, as in private.thing_goes_to.
create function public.things_go_to(p_ids uuid[])
returns table (owner_id uuid, shared boolean, whose text, item_ids uuid[], stored integer, place integer)
language sql
stable
security definer
set search_path = ''
as $$
  select g.owner_id, g.shared, g.whose,
    coalesce(array_agg(i.id order by i.id) filter (where g.blocked is null), '{}'),
    (count(*) filter (where g.blocked = 'stored'))::integer,
    (count(*) filter (where g.blocked = 'place'))::integer
  from public.items i cross join lateral private.thing_goes_to(i) g
  where i.id = any (p_ids) and i.owner_id = auth.uid() and i.removed_at is null
  group by g.owner_id, g.shared, g.whose
  order by g.whose nulls first;
$$;

-- Where all of these can go. None when one of them cannot be moved by the caller. Things of the same owner
-- in the places of the same holder can go to the same places, so one of each kind is enough to look at.
create function public.places_for_things(p_ids uuid[])
returns table (
  id uuid, parent_id uuid, kind public.location_kind, name text, label text, things integer,
  width integer, depth integer, height integer, photo_path text,
  floor smallint, levels smallint, slots smallint, level smallint, slot smallint, shared boolean,
  owner_id uuid, whose text
)
language sql
stable
security definer
set search_path = ''
as $$
  with chosen as (
    select i.id, i.owner_id, i.shared, l.owner_id as holder_id, w.can_change, w.can_move
    from public.whose_things(p_ids) w
    join public.items i on i.id = w.item_id
    left join public.locations l on l.id = i.location_id
  ),
  kinds as (
    select distinct on (c.owner_id, c.shared, c.holder_id, c.can_change) c.id
    from chosen c order by c.owner_id, c.shared, c.holder_id, c.can_change, c.id
  ),
  found as (
    select p as place, count(*) over (partition by p.id) as fits
    from kinds k cross join lateral public.places_for_thing(k.id) p
  )
  select distinct on ((f.place).id) (f.place).*
  from found f
  where f.fits = (select count(*) from kinds)
    and (select count(*) from chosen c where c.can_move) = (select count(distinct x) from unnest(p_ids) x)
  order by (f.place).id;
$$;

revoke execute on function public.move_own_things(uuid[], uuid), public.pickup_own_things(uuid[], boolean),
  public.give_things(uuid[], uuid, boolean), public.things_go_to(uuid[]), public.places_for_things(uuid[])
  from public, anon;
grant execute on function public.move_own_things(uuid[], uuid), public.pickup_own_things(uuid[], boolean),
  public.give_things(uuid[], uuid, boolean), public.things_go_to(uuid[]), public.places_for_things(uuid[])
  to authenticated;
