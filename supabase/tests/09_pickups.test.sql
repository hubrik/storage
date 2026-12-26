-- Phase 4 checks: an item stays in_transit until scanned into a bin; the pick list matches
-- booked items exactly; an unbooked handover is blocked. Plus who can see and do what.
begin;
select plan(52);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set p1     '''30000000-0000-4000-a000-000000000001'''
\set skis   '''20000000-0000-4000-a000-000000000001'''
\set couch  '''20000000-0000-4000-a000-000000000002'''
\set lamp   '''20000000-0000-4000-a000-000000000003'''
\set records '''20000000-0000-4000-a000-000000000004'''

-- Pickups run two days from now, booked at least a day ahead.
\set site '''10000000-0000-4000-a000-000000000002'''
select (private.site_today(:site) + 2)::text as day, (private.site_today(:site) + 3)::text as day3 \gset
update public.locations set pickup_weekdays = array[extract(dow from :'day'::date)]::smallint[], pickup_notice_days = 1 where id = :site;

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated;
insert into ids
select 'tires', id, null from public.items where title = 'Winter tires (4)'
union all select 'bike', id, null from public.items where title = 'Kids'' bike'
union all select 'stove', id, null from public.items where title = 'Camping stove';
insert into ids
select 'free_bin', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null
where l.kind = 'bin'
  and not exists (select 1 from public.rentals r where r.location_id = l.id and r.ended_at is null)
  and not exists (select 1 from public.items i where i.location_id = l.id)
order by l.name limit 1;
insert into ids
select 'collect_shelf', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null
where l.name = 'A2 collection';
insert into public.labels (code) values ('PKA22222'), ('PKA33333'), ('PKA44444'), ('PKA55555'), ('PKA66666');

-- Booking days
select is((select min(d) from public.pickup_dates(:site, 4) d), :'day'::date, 'the first pickup day offered is the set day');
select is((select count(*)::int from public.pickup_dates(:site, 4) d where extract(dow from d) <> extract(dow from :'day'::date)), 0,
  'every day offered is the set weekday');

-- Maya books a pickup of three things.
select tests.act_as(:maya);
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), '10000000-0000-4000-a000-000000000002', %L::date, '12 Baker St, Nelson', '[{"id":"%s","title":"Skis","size":"large"}]') $$,
  :'day3'::date, gen_random_uuid()), '22023', null, 'a day that is not the pickup day is refused');
select lives_ok(format($$ select public.book_pickup(%L, '10000000-0000-4000-a000-000000000002', %L::date, '12 Baker St, Nelson', jsonb_build_array(
    jsonb_build_object('id', %L, 'title', 'Skis', 'size', 'large'),
    jsonb_build_object('id', %L, 'title', 'Couch', 'size', 'oversized'),
    jsonb_build_object('id', %L, 'title', 'Lamp', 'size', 'small'))) $$,
  :p1, :'day'::date, :skis, :couch, :lamp), 'Maya books a pickup of three things');
select is((select count(*)::int from public.items where id in (:skis, :couch, :lamp) and status = 'expected' and owner_id = :maya), 3,
  'each thing is expected, and hers');
select lives_ok(format($$ select public.book_pickup(%L, '10000000-0000-4000-a000-000000000002', %L::date, '12 Baker St, Nelson', '[{"id":"%s","title":"Skis"}]') $$,
  :p1, :'day'::date, :skis), 'sending the same booking again changes nothing');
select is((select count(*)::int from public.pickup_items where pickup_id = :p1), 3, 'still three things on it');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), '10000000-0000-4000-a000-000000000002', %L::date, '12 Baker St, Nelson', '[{"id":"%s","title":"Desk"}]') $$,
  :'day'::date, gen_random_uuid()), '23505', null, 'one open pickup at a time');

-- What it costs.
select is(public.pickup_price(:site), 2000, 'she sees what a pickup costs');
select is((select pickup_price_cents from public.storefront_sites where id = :site), 2000, 'and so does the home page');
select is((select price_cents from public.pickups where id = :p1), 2000, 'her pickup has that price');

select tests.act_as(:jordan);
select is((select count(*)::int from public.pickups where customer_id = :maya), 0, 'Jordan cannot see Maya''s pickup');

-- The driver sees it only once it is assigned.
select tests.act_as(:driver);
select is((select count(*)::int from public.pickups where id = :p1), 0, 'an unassigned driver does not see the pickup');
select throws_ok(format($$ select public.door_scan(%L, %L, 'PKA22222') $$, :p1, :skis), '42501', null,
  'an unassigned driver cannot scan');
select tests.act_as(:staff);
select lives_ok(format($$ select public.assign_pickup(%L, %L) $$, :p1, :driver), 'staff assign the pickup to the driver');
select tests.act_as(:driver);
select is((select count(*)::int from public.pickups where id = :p1), 1, 'the driver sees the pickup');
select is((select count(*)::int from public.items where id in (:skis, :couch, :lamp)), 3, 'and the things on it');
select is((select full_name from public.profiles where id = :maya), 'Maya Customer', 'and who to ask for at the door');
select is((select count(*)::int from public.items where owner_id = :jordan and status <> 'expected'), 0, 'but nobody else''s things');

-- At the door: label, scan.
select lives_ok(format($$ select public.door_scan(%L, %L, 'PKA22222') $$, :p1, :skis), 'the driver labels and scans the skis');
select is((select status::text from public.items where id = :skis), 'in_transit', 'the skis are in transit');
select tests.reset_role();
select is((select count(*)::int from public.scan_events where item_id = :skis and action = 'picked_up'), 1, 'the scan is in the history');
select tests.act_as(:driver);
select lives_ok(format($$ select public.door_scan(%L, %L, 'PKA22222') $$, :p1, :skis), 'a repeated scan is harmless');
select tests.reset_role();
select is((select count(*)::int from public.scan_events where item_id = :skis and action = 'picked_up'), 1, 'and adds nothing');
select tests.act_as(:driver);
select lives_ok(format($$ select public.door_scan(%L, %L, 'PKA33333') $$, :p1, :couch), 'the couch is scanned');
select lives_ok(format($$ select public.door_scan(%L, %L, 'PKA44444', 'Box of records', 'small') $$, :p1, :records),
  'a thing Maya forgot to list is added at the door');
select is((select status::text from public.items where id = :records and owner_id = :maya), 'in_transit', 'it is hers and in transit');

-- Sign-off on the count.
select throws_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 2) $$, :p1), '22023', null, 'a count that does not match is refused');
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 3) $$, :p1), 'Maya signs off on three');
select is((select status::text from public.pickups where id = :p1), 'collected', 'the pickup is collected');
select is((select status::text from public.items where id = :lamp), 'expected', 'the lamp was not scanned, so it still waits');
select is((select status::text from public.items where id = :skis), 'in_transit', 'the skis stay in transit after sign-off');

-- At the unit: only a scan into a bin or spot stores a thing.
select tests.act_as(:staff);
select throws_ok(format($$ select public.receive_item(%L, 'PKA33333') $$, (select code from ids where k = 'free_bin')), '22023', null,
  'the couch does not go in a bin');
select lives_ok(format($$ select public.receive_item(%L, 'PKA22222') $$, (select code from ids where k = 'free_bin')),
  'the skis are scanned into a bin');
select is((select status::text || ' ' || (location_id = (select id from ids where k = 'free_bin'))::text from public.items where id = :skis),
  'stored true', 'and are stored in that bin');
select tests.reset_role();
select results_eq(format($$ select customer_id, type::text, amount from public.ledger_entries where ref_id = %L $$, :p1),
  format($$ values (%L::uuid, 'intake', 2000) $$, :maya), 'now the pickup is on Maya''s bill');
select set_eq(format($$ select amount from public.ledger_entries where ref_id = %L $$, :skis), array[300], 'next to the fee for the skis');
select tests.act_as(:staff);
select public.receive_item((select code from ids where k = 'free_bin'), 'PKA44444');
select tests.reset_role();
select is((select count(*)::int from public.ledger_entries where ref_id = :p1), 1, 'once, however much is sent');
select tests.act_as(:staff);
select throws_ok(format($$ update public.locations set pickup_price_cents = 100 where id = %L $$, :site), '42501', 'Only admins change the pickup price', 'staff do not set the price');
select tests.act_as(:admin);
select lives_ok(format($$ update public.locations set pickup_price_cents = 2500 where id = %L $$, :site), 'an admin does');
select throws_ok(format($$ update public.locations set pickup_price_cents = 2500 where id = %L $$, (select id from ids where k = 'free_bin')), '23514', null, 'for sites only');
select is((select price_cents from public.pickups where id = :p1), 2000, 'a booked pickup keeps its price');
select tests.act_as(:staff);

-- Collection windows: admins set them, customers book.
select throws_ok($$ insert into public.collection_windows (site_id, starts_at, ends_at, capacity) values ('10000000-0000-4000-a000-000000000002', now() + interval '2 days', now() + interval '2 days 1 hour', 1) $$,
  '42501', null, 'staff cannot set collection windows');
select tests.act_as(:admin);
insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity) values
  ('40000000-0000-4000-a000-000000000001', :site,
   ((:'day'::date)::timestamp + interval '10 hours') at time zone 'America/Vancouver',
   ((:'day'::date)::timestamp + interval '12 hours') at time zone 'America/Vancouver', 1);

select tests.act_as(:maya);
select lives_ok(format($$ select public.book_collection('50000000-0000-4000-a000-000000000001', '40000000-0000-4000-a000-000000000001', array[%L, %L]::uuid[]) $$,
  (select id from ids where k = 'tires'), (select id from ids where k = 'bike')), 'Maya books a time to collect the tires and the bike');
select is((select count(*)::int from public.items where id in ((select id from ids where k = 'tires'), (select id from ids where k = 'bike')) and status = 'return_requested'), 2,
  'both are coming home');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.book_collection(gen_random_uuid(), '40000000-0000-4000-a000-000000000001', array[%L]::uuid[]) $$,
  (select id from ids where k = 'stove')), '23514', null, 'a full window is refused');

-- Retrieval day: the pick list is exactly the booked things.
select throws_ok(format($$ select * from public.pick_list('10000000-0000-4000-a000-000000000002', %L) $$, :'day'::date), '42501', null, 'customers do not get a pick list');
select tests.act_as(:staff);
select is((select array_agg(item_id order by item_id) from public.pick_list(:site, :'day'::date)),
  (select array_agg(bi.item_id order by bi.item_id) from public.collection_booking_items bi
   join public.collection_bookings b on b.id = bi.booking_id
   join public.collection_windows w on w.id = b.window_id
   where b.status = 'booked' and (w.starts_at at time zone 'America/Vancouver')::date = :'day'::date),
  'the pick list matches the booked things exactly');

-- Handover: unbooked things cannot go out.
select throws_ok($$ select public.hand_over('PKA22222') $$, '42501', null, 'an unbooked handover is blocked');
select lives_ok(format($$ select public.pull_item(%L, %L, 'PKA55555') $$, (select id from ids where k = 'tires'), (select code from ids where k = 'collect_shelf')),
  'the tires are pulled to the collection shelf with their own label');
select lives_ok($$ select public.hand_over('PKA55555') $$, 'and handed over');
select is((select status::text from public.items where id = (select id from ids where k = 'tires')), 'returned', 'the tires are home');

select * from finish();
rollback;
