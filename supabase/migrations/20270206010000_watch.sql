-- The Apple Watch app: everything a person can see at home, in one call, with where each thing goes when
-- they take it out and where it came from. Taking out and putting back are moves (move_own_thing), so
-- this only reads.

-- The whole place, floor or area furthest up from here where this person may put this thing: "Home", for
-- a bin in the garage. Null when it is there already, or can only stay where it is.
create function private.thing_out_to(p_item public.items)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select l as place, 0 as steps from public.locations l where l.id = p_item.location_id
    union all
    select l, up.steps + 1 from up join public.locations l on l.id = (up.place).parent_id
  )
  select nullif((
    select (up.place).id from up
    where (up.place).kind in ('site', 'floor', 'locker') and (up.place).removed_at is null
      and private.manages_place(up.place)
      and private.fits_place(p_item.owner_id, p_item.shared, (up.place).owner_id, (up.place).shared)
    order by up.steps desc limit 1), p_item.location_id);
$$;

-- Where a thing that is out was before, while it can still go back there. Only for what lies straight in
-- a whole place, floor or area: what is in a bin or on a shelf is put away.
create function private.thing_back_to(p_item public.items)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id
  from public.locations at
  cross join lateral (
    select e.to_location_id, e.from_location_id from public.scan_events e
    where e.item_id = p_item.id and e.action = 'item_moved'
    order by e.occurred_at desc, e.id desc limit 1
  ) last
  join public.locations l on l.id = last.from_location_id
  where at.id = p_item.location_id and at.kind in ('site', 'floor', 'locker')
    and last.to_location_id = at.id and l.kind in ('bin', 'shelf', 'spot') and l.removed_at is null
    and private.manages_place(l)
    and private.fits_place(p_item.owner_id, p_item.shared, l.owner_id, l.shared)
    and not (l.kind = 'bin' and p_item.size_category = 'oversized')
    and (l.kind = 'shelf' or exists (select 1 from public.labels b where b.target_id = l.id and b.retired_at is null));
$$;

create function public.watch_home()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with sees as materialized (select private.team_items(false) as id),
  places as (
    select o.id, o.parent_id, o.kind, o.name, o.floor, h.id as owner_id, o.shared,
      -- Whether something can be put in: a bin needs a label first.
      private.manages_place(l) and (o.kind not in ('bin', 'spot') or o.label is not null) as can_put
    from (select auth.uid() as id union select m.owner_id from private.my_teams(false) m) h
    cross join lateral public.own_places(h.id) o
    join public.locations l on l.id = o.id
  ),
  things as (
    select i as item from public.items i
    where i.removed_at is null and (i.owner_id = auth.uid() or i.id in (select id from sees))
      and (case when i.in_own_place then i.status = 'stored' else i.status in ('stored', 'for_sale') end)
  )
  select jsonb_build_object(
    'places', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'parent_id', p.parent_id, 'kind', p.kind, 'name', p.name, 'floor', p.floor,
        'whose', private.whose(p.owner_id, p.shared), 'can_put', p.can_put) order by p.name), '[]') from places p),
    'things', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', (t.item).id,
        'name', coalesce(nullif(trim((t.item).title), ''), 'Unnamed item'),
        -- Ours to move once we store it: the watch only says that we have it.
        'with_us', not (t.item).in_own_place,
        'place_id', l.id,
        'place', l.name,
        'can_move', m.can_move,
        'too_big', coalesce((t.item).size_category = 'oversized', false),
        'out_to', case when m.can_move then private.thing_out_to(t.item) end,
        'back_to', case when m.can_move then private.thing_back_to(t.item) end,
        'photo', (select coalesce(f.thumb_path, f.storage_path) from public.item_photos f
          where f.item_id = (t.item).id
          order by f.is_main desc, array_position(array['listing', 'intake', 'customer_pre', 'door_verification']::text[], f.kind::text), f.created_at limit 1)
      ) order by (t.item).title), '[]')
      from things t
      left join public.locations l on l.id = (t.item).location_id and (t.item).in_own_place
      cross join lateral (select (t.item).in_own_place and (private.manages_thing(t.item)
        or (l.id is not null and private.manages_place(l))) as can_move) m)
  );
$$;

revoke execute on function private.thing_out_to(public.items), private.thing_back_to(public.items) from public, anon, authenticated;
revoke execute on function public.watch_home() from public, anon;
grant execute on function public.watch_home() to authenticated;
