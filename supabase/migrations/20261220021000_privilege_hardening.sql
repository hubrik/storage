-- Hardening after the Phase 1 security review (see docs/decisions.md, "Security review").

-- ---------------------------------------------------------------------------
-- 1. Functions are closed until granted.
--    Postgres lets PUBLIC execute every new function; Supabase also grants anon and
--    authenticated in public. Turn both off for functions created from here on.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;

-- Private helpers: only the role checks RLS policies call, and pure helpers, stay executable.
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.user_role(), private.is_admin(), private.is_staff(), private.is_driver()
  to authenticated, service_role;
-- Pure helpers that read no data; triggers that run as the caller use them.
grant execute on function
  private.location_parent_allowed(public.location_kind, public.location_kind),
  private.normalize_label_code(text),
  private.label_target_kind(public.label_target),
  private.random_label_code()
to authenticated, service_role;

-- The inventory view is read-only for clients.
revoke all on public.inventory from authenticated;
grant select on public.inventory to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Locations: staff rename and re-zone; moving a bin goes through move_bin_to_shelf,
--    which writes scan events. Drivers see locations only through their pickups (Phase 4).
-- ---------------------------------------------------------------------------
revoke update on public.locations from authenticated;
grant update (name, zone) on public.locations to authenticated;

drop policy "Team reads locations" on public.locations;
create policy "Staff read locations"
on public.locations for select to authenticated
using ((select private.is_staff()));

-- ---------------------------------------------------------------------------
-- 3. Oversized items live in spots, whoever edits the size.
-- ---------------------------------------------------------------------------
create or replace function private.check_item_size()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.size_category = 'oversized' and exists (
    select 1 from public.locations l where l.id = new.location_id and l.kind = 'bin'
  ) then
    raise exception 'An oversized item cannot sit in a bin; move it to a spot first'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_item_size() from public, anon, authenticated;

create trigger items_check_size
before insert or update of size_category, location_id on public.items
for each row execute function private.check_item_size();

-- ---------------------------------------------------------------------------
-- 4. Item photos: the uploader is always the signed-in user, the file sits in the
--    item's folder, and staff can only add intake or listing photos.
-- ---------------------------------------------------------------------------
revoke insert on public.item_photos from authenticated;
grant insert (id, item_id, storage_path, kind) on public.item_photos to authenticated;
alter table public.item_photos alter column created_by set default auth.uid();

drop policy "Staff add item photos" on public.item_photos;
create policy "Staff add item photos" on public.item_photos for insert to authenticated
with check (
  (select private.is_staff())
  and kind in ('intake', 'listing')
  and storage_path like item_id::text || '/%'
);

-- ---------------------------------------------------------------------------
-- 5. lookup_label: a retired label no longer opens the owner's item.
-- ---------------------------------------------------------------------------
create or replace function public.lookup_label(p_code text)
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
begin
  select * into v_label from public.labels where code = private.normalize_label_code(p_code);
  if not found then
    return jsonb_build_object('found', false);
  end if;

  if v_label.target_type = 'item' then
    select * into v_item from public.items where id = v_label.target_id;
  end if;

  if not private.is_staff() then
    -- Owners see their own item; everyone else only learns it is a Storage.ai label.
    if v_label.retired_at is null and v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code,
      'bound', v_label.target_id is not null and v_label.retired_at is null);
  end if;

  if v_label.target_type in ('bin', 'shelf', 'spot') then
    select * into v_loc from public.locations where id = v_label.target_id;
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
    'status', v_item.status
  );
end;
$$;
revoke execute on function public.lookup_label(text) from public, anon;
grant execute on function public.lookup_label(text) to authenticated;
