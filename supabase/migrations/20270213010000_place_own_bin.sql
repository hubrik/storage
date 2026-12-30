-- Move a bin to a place on a shelf with levels, at home: on another shelf, or another level of the same one.
-- `p_bins` is where every bin on that shelf is after it, as `save_shelf` takes it, so that no other bin
-- seems to move. All of it or nothing.
create function public.place_own_bin(p_id uuid, p_shelf_id uuid, p_slots integer, p_bins jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bin public.locations := private.own_place(p_id);
  v_shelf public.locations := private.own_place(p_shelf_id);
begin
  if v_bin.kind <> 'bin' or v_shelf.kind <> 'shelf' or v_shelf.shelf_levels is null then
    raise exception 'Only a bin goes on a level of a shelf' using errcode = '22023';
  end if;
  if not exists (select 1 from jsonb_array_elements(p_bins) b where b ->> 'id' = p_id::text) then
    raise exception 'Say where on the shelf it goes' using errcode = '22023';
  end if;
  -- Writes the scan events, and does nothing when it stays on this shelf.
  perform public.move_own_place(p_id, p_shelf_id);
  perform public.save_shelf(p_shelf_id, v_shelf.shelf_levels, p_slots, p_bins);
end;
$$;
revoke execute on function public.place_own_bin(uuid, uuid, integer, jsonb) from public, anon;
grant execute on function public.place_own_bin(uuid, uuid, integer, jsonb) to authenticated;
