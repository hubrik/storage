-- Labels on whole places, floors and areas at home, as 'room'. Four functions as before, but for that.
-- Scanning one shows what is in there. Moving, removing and changing its kind already leave the label
-- on it or retire it, as for a bin.
create or replace function private.is_own_place(p_type public.label_target, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_type in ('bin', 'shelf', 'spot', 'room')
    then exists (select 1 from public.locations where id = p_target and owner_id is not null)
    else exists (select 1 from public.items where id = p_target and in_own_place)
  end;
$$;

create or replace function private.check_label_site(p_type public.label_target, p_target uuid)
returns void
language sql
stable
security definer
set search_path = ''
as $$
  select private.check_site(case
    when p_type in ('bin', 'shelf', 'spot', 'room') then private.location_site_id(p_target)
    else private.item_work_site(p_target)
  end);
$$;

-- And for 'room': a place, floor or area of a customer.
create or replace function private.bind_label_internal(p_code text, p_target_type public.label_target, p_target_id uuid)
returns public.labels
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_kind public.location_kind;
  v_item public.items;
begin
  v_label := private.label_by_code(p_code);
  if v_label.target_id is not null then
    if v_label.target_type = p_target_type and v_label.target_id = p_target_id then
      return v_label;
    end if;
    raise exception 'Label % is already in use', v_label.code using errcode = '23505';
  end if;

  if p_target_type in ('bin', 'shelf', 'spot') then
    select kind into v_kind from public.locations where id = p_target_id;
    if v_kind is distinct from private.label_target_kind(p_target_type) then
      raise exception 'That is not a %', p_target_type using errcode = '22023';
    end if;
  elsif p_target_type = 'room' then
    -- Only at home: ours have no use for one, and the staff app would not know it.
    if not exists (select 1 from public.locations where id = p_target_id and owner_id is not null
      and removed_at is null and kind in ('site', 'floor', 'locker')) then
      raise exception 'That is not a place, floor or area at home' using errcode = '22023';
    end if;
  elsif p_target_type = 'item' then
    select * into v_item from public.items where id = p_target_id for update;
    if not found then
      raise exception 'No such item' using errcode = 'P0002';
    end if;
  end if;

  update public.labels set retired_at = now()
  where target_type = p_target_type and target_id = p_target_id and retired_at is null;

  update public.labels
  set target_type = p_target_type, target_id = p_target_id, assigned_at = now()
  where id = v_label.id
  returning * into v_label;

  if p_target_type = 'item' then
    perform private.set_item_custody(v_item.id, v_item.location_id, v_label.id);
  end if;

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_location_id, to_location_id)
  values (
    case when p_target_type = 'item' then p_target_id end,
    v_label.id,
    case when p_target_type in ('bin', 'shelf', 'spot', 'room') then p_target_id end,
    auth.uid(), 'label_bound',
    v_item.location_id, v_item.location_id
  );
  return v_label;
end;
$$;

-- As before, and what is behind the label of a place, floor or area at home.
create or replace function private.lookup_label(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_item public.items;
  v_loc public.locations;
  v_own boolean;
begin
  select * into v_label from public.labels where code = private.normalize_label_code(p_code);
  if not found then
    return jsonb_build_object('found', false);
  end if;

  if v_label.target_type = 'item' then
    select * into v_item from public.items where id = v_label.target_id;
  elsif v_label.target_type in ('bin', 'shelf', 'spot', 'room') then
    select * into v_loc from public.locations where id = v_label.target_id;
  end if;
  v_own := coalesce(v_item.in_own_place, false) or v_loc.owner_id is not null;

  if v_own and v_label.retired_at is null and private.user_role() = 'customer' and (
    auth.uid() in (v_item.owner_id, v_loc.owner_id)
    or v_item.id in (select private.team_items(false))
    or v_loc.owner_id in (select private.team_owners(false))
    or (v_loc.shared and private.on_team_of(v_loc.owner_id, false))
    or v_loc.id in (select private.team_locations())
  ) then
    return jsonb_build_object('found', true, 'code', v_label.code, 'bound', true,
      'target_type', v_label.target_type, 'target_id', v_label.target_id, 'own_place', true,
      'location_name', v_loc.name,
      'item_count', case when v_loc.id is not null then
        (select count(*) from public.items i where i.location_id = v_loc.id) end,
      'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status,
      'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id)));
  end if;

  if v_own or not private.is_staff() or (not private.is_admin() and coalesce(
    case when v_label.target_type in ('bin', 'shelf', 'spot', 'room') then private.location_site_id(v_label.target_id)
      else private.item_work_site(v_label.target_id) end not in (select private.my_sites()), false)) then
    -- Owners see their own item; everyone else, and staff of other sites, only learn it is a STOR.IST label.
    if v_label.retired_at is null and v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code,
      'bound', v_label.target_id is not null and v_label.retired_at is null);
  end if;

  return jsonb_build_object(
    'found', true,
    'code', v_label.code,
    'bound', v_label.target_id is not null,
    'retired', v_label.retired_at is not null,
    'target_type', v_label.target_type,
    'target_id', v_label.target_id,
    'location_name', v_loc.name,
    'item_count', case when v_loc.id is not null then
      (select count(*) from public.items i where i.location_id = v_loc.id) end,
    'item_id', v_item.id,
    'title', v_item.title,
    'status', v_item.status,
    -- Things packed into this bin at a customer's door and not stored yet.
    'arriving', case when v_loc.kind = 'bin' then private.arriving_count(v_loc.id) end,
    -- For a thing, its owner and where it is. For a bin or spot, who rents it and what holds it.
    'owner_name', coalesce(
      (select p.full_name from public.profiles p where p.id = v_item.owner_id),
      (select p.full_name from public.rentals r join public.profiles p on p.id = r.customer_id
       where r.location_id = v_loc.id and r.item_id is null and r.ended_at is null limit 1)),
    'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id))
  );
end;
$$;
