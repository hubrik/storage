-- Checks for the fixes from the Phase 1 security review.
begin;
select plan(12);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

-- Private helpers are closed to clients, except the checks RLS policies call.
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['check_request', 'driver_items', 'driver_sees_item', 'driver_sees_path', 'host_evidence_photos', 'host_items', 'host_request_photos', 'insurance_items', 'is_admin', 'is_driver', 'is_staff', 'label_target_kind', 'location_parent_allowed',
        'my_ai_access', 'my_items', 'my_locations', 'my_people', 'my_sites', 'normalize_label_code', 'own_items', 'own_locations', 'place_photo_access', 'random_label_code',
        'second_step_done', 'shared_places', 'team_bookings', 'team_items', 'team_locations', 'team_owners', 'user_role'],
  'authenticated can execute only the role checks and pure helpers in private');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('private', 'public') and p.prokind = 'f'
     and has_function_privilege('anon', p.oid, 'execute')
     and p.proname not in ('handle_new_user', 'search_shop', 'check_request')),
  0, 'anon can execute no public or private function but the shop''s search, and what the API runs before each request');
select ok(not has_table_privilege('authenticated', 'public.inventory', 'insert'),
  'the inventory view is read-only');

-- A customer cannot open a rental through the private helper.
select tests.act_as(:jordan);
select throws_ok($$ select private.ensure_rental(
  (select id from public.locations where name = 'B-02'), auth.uid()) $$, '42501', null,
  'customers cannot call private.ensure_rental');
select throws_ok($$ select private.label_by_code('ABCDEFGH') $$, '42501', null,
  'customers cannot call private.label_by_code');

-- Staff cannot move a bin without a scan event.
select tests.act_as(:staff);
select throws_ok($$ update public.locations set parent_id = (select id from public.locations where name = 'C1')
  where name = 'B-14' $$, '42501', null, 'staff cannot re-parent a bin directly');
select lives_ok($$ update public.locations set name = 'B-14' where name = 'B-14' $$,
  'staff can still rename locations');

-- Oversized items stay out of bins.
select throws_ok($$ update public.items set size_category = 'oversized' where title = 'Box of books' $$,
  '22023', null, 'an item in a bin cannot be made oversized');

-- Photo records: right folder, right kind, uploader is the caller.
select throws_ok($$ insert into public.item_photos (item_id, storage_path, kind)
  select id, 'elsewhere/x.jpg', 'intake' from public.items where title = 'Box of books' $$,
  '42501', null, 'a photo record must point into the item''s folder');
select throws_ok($$ insert into public.item_photos (item_id, storage_path, kind)
  select id, id::text || '/x.jpg', 'customer_pre' from public.items where title = 'Box of books' $$,
  '42501', null, 'staff cannot file a photo as the customer''s own');
insert into public.item_photos (item_id, storage_path, kind)
select id, id::text || '/hardening.jpg', 'intake' from public.items where title = 'Box of books';
select tests.reset_role();
select is((select created_by from public.item_photos where storage_path like '%/hardening.jpg'),
  :staff::uuid, 'the photo records who took it');

-- Drivers no longer read the whole location tree.
select tests.act_as(:driver);
select is((select count(*)::int from public.locations), 0, 'drivers see no locations yet');

select * from finish();
rollback;
