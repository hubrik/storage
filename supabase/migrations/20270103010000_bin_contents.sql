-- Taking a thing out of a bin at the unit, from the list of what is in it. Moving it to another bin
-- is scan_item_into_bin, as before. This is for a thing that leaves storage: it went home with its
-- owner there and then, or it was put on the list by mistake.

insert into private.item_transitions (from_status, to_status) values
  ('stored', 'returned'),
  ('return_requested', 'returned');

comment on column public.items.removed_at is
  'Taken off a pickup before it was stored, or listed in storage by mistake. Hidden from everyone; its scans are kept.';

create or replace function public.take_out_of_storage(p_item_id uuid, p_mistake boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_fee integer;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status = 'returned' then
    return; -- sent twice
  end if;
  if v_item.status = 'for_sale' then
    raise exception 'It is for sale. Its owner has to take it off sale in the app first.' using errcode = '22023';
  end if;
  if v_item.status not in ('stored', 'return_requested') then
    raise exception 'A thing that is % cannot be taken out here', replace(v_item.status::text, '_', ' ')
      using errcode = '22023';
  end if;
  if (private.active_booking(v_item.id)).id is not null then
    raise exception 'It is booked for collection. Use the pick list, then Hand over.' using errcode = '22023';
  end if;

  perform private.transition_item(v_item.id, 'returned');
  -- Leaving the bin ends its rental when nothing else is in it.
  perform private.set_item_custody(v_item.id, null, null);
  update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, from_location_id, note)
  values (v_item.id, v_item.label_id, v_item.location_id, auth.uid(),
    case when p_mistake then 'status_changed' else 'handed_over' end::public.scan_action,
    v_item.status, 'returned', v_item.location_id,
    case when p_mistake then 'Listed by mistake' else 'Went home with its owner' end);

  if p_mistake then
    update public.items set removed_at = now() where id = v_item.id;
    -- Its own fee goes back. The fee for a bin packed at the door is for the bin, so that one stays.
    select amount into v_fee from public.ledger_entries where idempotency_key = 'intake:' || v_item.id::text;
    if v_fee > 0 then
      perform private.post_ledger(v_item.owner_id, 'adjustment', -v_fee,
        'Intake fee taken back: ' || coalesce(v_item.title, 'item'), 'items', v_item.id,
        'intake_undone:' || v_item.id::text);
    end if;
  end if;
end;
$$;
comment on function public.take_out_of_storage(uuid, boolean) is
  'Staff take a thing out for good: it went home with its owner, or (p_mistake) it was never here.';
revoke execute on function public.take_out_of_storage(uuid, boolean) from public, anon;
grant execute on function public.take_out_of_storage(uuid, boolean) to authenticated;

-- What an owner has not paid of their past bills, before a thing without its own label goes home.
-- The same sum as handover_unpaid.
create or replace function private.owner_unpaid(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    (select coalesce(sum(amount_due), 0) from public.statements
     where customer_id = p_owner_id and status in ('due', 'failed')),
    greatest((select coalesce(sum(amount), 0) from public.ledger_entries where customer_id = p_owner_id), 0)
  )::integer;
$$;
revoke execute on function private.owner_unpaid(uuid) from public, anon, authenticated;

create or replace function public.handover_unpaid(p_item_code text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  v_item := private.item_by_label(p_item_code);
  if v_item.status = 'sold' then
    return 0;
  end if;
  return private.owner_unpaid(v_item.owner_id);
end;
$$;

create or replace function public.item_owner_unpaid(p_item_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return coalesce(private.owner_unpaid((select owner_id from public.items where id = p_item_id)), 0);
end;
$$;
revoke execute on function public.item_owner_unpaid(uuid) from public, anon;
grant execute on function public.item_owner_unpaid(uuid) to authenticated;
