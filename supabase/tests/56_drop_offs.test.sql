-- A customer brings their things to us: a pickup with a time at our counter instead of a drive.
begin;
select plan(38);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set d1     '''30000000-0000-4000-a000-000000000001'''
\set d2     '''30000000-0000-4000-a000-000000000002'''
\set w1     '''50000000-0000-4000-a000-000000000001'''
\set w2     '''50000000-0000-4000-a000-000000000002'''
\set past   '''50000000-0000-4000-a000-000000000003'''
\set skis   '''20000000-0000-4000-a000-000000000001'''
\set lamp   '''20000000-0000-4000-a000-000000000002'''

update public.locations set pickup_price_cents = 2000 where id = :site;
insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity) values
  (:w1, :site, now() + interval '30 days', now() + interval '30 days 2 hours', 1),
  (:w2, :site, now() + interval '31 days', now() + interval '31 days 2 hours', 2),
  (:past, :site, now() - interval '3 hours', now() - interval '1 hour', 5);
insert into public.labels (code) values ('DRP22222');
create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated;
insert into ids
select 'tires', id, null from public.items where title = 'Winter tires (4)'
union all select 'bike', id, null from public.items where title = 'Kids'' bike';
insert into ids
select 'free_bin', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null
where l.kind = 'bin' and private.location_site_id(l.id) = :site
  and not exists (select 1 from public.rentals r where r.location_id = l.id and r.ended_at is null)
  and not exists (select 1 from public.items i where i.location_id = l.id)
order by l.name limit 1;

-- Who can ask.
select tests.act_as_anon();
select throws_ok(format($$ select * from public.visit_times(%L) $$, :site), '42501', null, 'times are for people who are signed in');
select throws_ok('select * from public.things_to_retrieve()', '42501', null, 'and so are things');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[]') $$, :w1), '42501', null, 'and booking');
select tests.act_as(:staff);
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s","title":"Skis"}]') $$, :w1, :skis),
  '42501', null, 'staff do not book a drop-off');

-- Booking one.
select tests.act_as(:maya);
select is((select spots_left from public.visit_times(:site) where id = :w1), 1, 'Maya sees the open times');
select is((select count(*)::int from public.visit_times(:site) where id = :past), 0, 'but not those that have passed');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s","title":"Skis"}]') $$, :past, :skis),
  '22023', null, 'which cannot be booked either');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[]') $$, :w1), '22023', null, 'a drop-off needs things');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s","title":"Skis"}]', null, %L) $$, :w1, :skis, :jordan),
  '42501', null, 'nobody books for someone whose team they are not on');
select lives_ok(format($$ select public.book_drop_off(%L, %L, '[{"id":"%s","title":"Skis","size":"large"},{"id":"%s","title":"Lamp"}]', 'Heavy') $$,
  :d1, :w1, :skis, :lamp), 'Maya books a drop-off of two things');
select lives_ok(format($$ select public.book_drop_off(%L, %L, '[{"id":"%s","title":"Skis"}]') $$, :d1, :w1, :skis), 'sending it twice is harmless');
select results_eq(format($$ select window_id, site_id, price_cents, notes, status::text from public.pickups where id = %L $$, :d1),
  format($$ values (%L::uuid, %L::uuid, 0, 'Heavy', 'booked') $$, :w1, :site), 'it is at that time, and free');
select is((select pickup_date from public.pickups where id = :d1),
  (select (starts_at at time zone 'America/Vancouver')::date from public.collection_windows where id = :w1), 'on the day of that time');
select is((select count(*)::int from public.pickup_items where pickup_id = :d1), 2, 'with both things');
select is((select status::text from public.items where id = :skis), 'expected', 'which are not here yet');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s","title":"Desk"}]') $$, :w2, gen_random_uuid()),
  '23505', null, 'one at a time');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, (select min(d) from public.pickup_dates(%L, 1) d), '12 Baker St, Nelson', '[{"id":"%s","title":"Desk"}]') $$,
  :site, :site, gen_random_uuid()), '23505', null, 'and no pickup next to it');

-- It takes a spot from everyone who wants to come then.
select is((select spots_left from public.visit_times(:site) where id = :w1), 0, 'the time is full');
select is((select spots_left from public.collection_slots((select id from ids where k = 'tires')) where id = :w1), 0, 'also for collecting');
select throws_ok(format($$ select public.book_collection(gen_random_uuid(), %L, array[(select id from ids where k = 'tires')]) $$, :w1),
  '23514', null, 'so nobody can collect then');
select tests.act_as(:jordan);
select is((select count(*)::int from public.pickups where id = :d1), 0, 'Jordan does not see it');
select public.cancel_pickup(id) from public.pickups where customer_id = :jordan and status = 'booked';
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s","title":"Desk"}]') $$, :w1, gen_random_uuid()),
  '23514', null, 'nor can Jordan bring something');
select throws_ok(format($$ select public.book_drop_off(gen_random_uuid(), %L, '[{"id":"%s"}]') $$, :w2, :skis),
  '22023', null, 'and Jordan cannot bring Maya''s skis');

-- At the counter: the same as at a door.
select tests.act_as(:admin);
select throws_ok(format($$ select public.assign_pickup(%L, %L) $$, :d1, :driver), 'P0002', null, 'there is no one to send');
select throws_ok(format($$ delete from public.collection_windows where id = %L $$, :w1), '23503', null, 'a booked time stays');
select tests.act_as(:driver);
select is((select count(*)::int from public.pickups where id = :d1), 0, 'a driver does not see it');
select tests.act_as(:staff);
select lives_ok(format($$ select public.door_scan(%L, %L, 'DRP22222') $$, :d1, :skis), 'staff label and scan the skis');
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 1) $$, :d1), 'and Maya signs off');
select results_eq(format($$ select status::text, collected_by from public.pickups where id = %L $$, :d1),
  $$ values ('collected', null::uuid) $$, 'it is in, and nobody is paid for a pickup');
select lives_ok(format($$ select public.receive_item(%L, 'DRP22222') $$, (select code from ids where k = 'free_bin')), 'the skis go in a bin');
select tests.reset_role();
select is((select count(*)::int from public.ledger_entries where ref_id = :d1), 0, 'no pickup is on the bill');
select is((select count(*)::int from public.ledger_entries where ref_id = :skis and type = 'intake'), 1, 'only the fee for the skis');

-- Cancelling gives the spot back.
select tests.act_as(:maya);
select lives_ok(format($$ select public.book_drop_off(%L, %L, '[{"id":"%s"}]') $$, :d2, :w2, :lamp), 'the lamp that stayed home comes another time');
select public.cancel_pickup(:d2);
select is((select spots_left from public.visit_times(:site) where id = :w2), 2, 'and cancelling frees the spot');

-- What can be collected.
select ok(exists (select 1 from public.things_to_retrieve() where item_id = :skis and site_id = :site), 'the skis can be collected from there');
select ok(not exists (select 1 from public.things_to_retrieve() where item_id = :lamp), 'the lamp is not here');
select public.book_collection(gen_random_uuid(), :w2, array[:skis::uuid]);
select ok(not exists (select 1 from public.things_to_retrieve() where item_id = :skis), 'and once booked, the skis are not offered again');
select is((select count(*)::int from public.things_to_retrieve(:jordan)), 0, 'nobody sees the things of someone whose team they are not on');

select * from finish();
rollback;
