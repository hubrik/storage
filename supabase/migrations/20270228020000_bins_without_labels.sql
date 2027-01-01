-- At home a bin or spot holds things with or without a label. The label is only for finding things with a
-- scan. Our own storage keeps its rule: nothing goes in a bin there that has no label.
create or replace function private.own_place_for_things(p_location_id uuid)
returns public.locations
language sql
security definer
set search_path = ''
as $$
  select private.own_place(p_location_id, true);
$$;

-- The watch: as before, without asking for a label.
create or replace function private.thing_back_to(p_item public.items)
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
    and not (l.kind = 'bin' and p_item.size_category = 'oversized');
$$;

create or replace function public.watch_home()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with sees as materialized (select private.team_items(false) as id),
  places as (
    select o.id, o.parent_id, o.kind, o.name, o.floor, h.id as owner_id, o.shared,
      -- Whether something can be put in.
      private.manages_place(l) as can_put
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
