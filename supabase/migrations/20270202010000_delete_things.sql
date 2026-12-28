-- Deleting things from My stuff: what is at home, and what waits for a pickup. What we store cannot be
-- deleted, because it is still there: it has to come home first.

-- All of them or none. As everywhere, nothing is really deleted: they are hidden and keep their history.
-- Returns how many are gone now.
create function public.delete_things(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_item public.items;
  v_pickups uuid[];
  v_count integer := 0;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 1000 then
    raise exception 'Choose between 1 and 1000 things' using errcode = '22023';
  end if;

  -- The pickups first, as the driver's functions do, so that the two never wait for each other.
  select array_agg(id) into v_pickups from (
    select p.id from public.pickups p
    where p.status = 'booked' and exists (
      select 1 from public.pickup_items pi where pi.pickup_id = p.id and pi.item_id = any (p_ids))
    order by p.id for update) locked;

  for v_id in select distinct x from unnest(p_ids) x order by x loop
    v_item := private.my_item(v_id);
    if v_item.removed_at is not null then
      continue; -- sent twice
    end if;
    if v_item.in_own_place then
      perform public.remove_own_thing(v_id);
    elsif v_item.status = 'expected' then
      if exists (
        select 1 from public.pickup_items mine
        join public.pickup_items pi on pi.pickup_id = mine.pickup_id
        join public.items i on i.id = pi.item_id
        where mine.item_id = v_id and mine.pickup_id = any (v_pickups) and i.status <> 'expected'
      ) then
        raise exception 'We are picking up your things right now. Ask the driver to leave % out.',
          coalesce(nullif(trim(v_item.title), ''), 'it') using errcode = '22023';
      end if;
      delete from public.pickup_items where item_id = v_id and pickup_id = any (v_pickups);
      if v_item.label_id is not null then
        perform private.set_item_custody(v_id, null, null);
        update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
      end if;
      -- Its place at home does not have to wait for it any more.
      update public.items set removed_at = now(), home_location_id = null where id = v_id;
      insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, note)
      values (v_id, v_item.label_id, auth.uid(), 'status_changed', 'expected', 'expected', 'Deleted by its owner');
    else
      raise exception '% is not at your place, so it cannot be deleted. Bring it home first.',
        coalesce(nullif(trim(v_item.title), ''), 'That thing') using errcode = '22023', hint = 'with_us';
    end if;
    v_count := v_count + 1;
  end loop;

  -- Nobody has to come for nothing.
  update public.pickups p set status = 'cancelled'
  where p.id = any (v_pickups) and p.status = 'booked'
    and not exists (select 1 from public.pickup_items pi where pi.pickup_id = p.id);
  return v_count;
end;
$$;
revoke execute on function public.delete_things(uuid[]) from public, anon;
grant execute on function public.delete_things(uuid[]) to authenticated;

comment on column public.items.removed_at is
  'Deleted by its owner, or taken off a pickup before it was ever stored. Hidden from everyone; its scans are kept.';
