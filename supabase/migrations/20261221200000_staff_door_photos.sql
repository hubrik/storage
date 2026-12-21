-- Staff and admins can work any pickup (private.works_pickup), but only drivers could save
-- the door photo, so a staff member doing a pickup got an RLS error on item_photos.
drop policy "Staff add item photos" on public.item_photos;
create policy "Staff add item photos" on public.item_photos for insert to authenticated
with check (
  (select private.is_staff())
  and kind in ('intake', 'listing', 'door_verification')
  and storage_path like item_id::text || '/%'
);
