-- A customer has whole bins brought home: booking, the van, the door, the bill, and who may do what.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set olga   '''00000000-0000-4000-a000-0000000000f1'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set other  '''12000000-0000-4000-a000-000000000002'''
\set d1     '''60000000-0000-4000-a000-000000000001'''
\set d2     '''60000000-0000-4000-a000-000000000002'''

select (private.site_today(:site) + 2)::text as day, (private.site_today(:site) + 3)::text as day3 \gset
update public.locations set pickup_weekdays = array[extract(dow from :'day'::date)]::smallint[], pickup_notice_days = 1 where id = :site;

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated;
insert into ids select l.name, l.id, lb.code from public.locations l
  join public.labels lb on lb.target_id = l.id and lb.retired_at is null where l.name in ('B-01', 'B-09', 'B-14', 'B-21', 'B-30');
insert into ids select title, id, null from public.items;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
create function pg_temp.code(p_k text) returns text language sql stable as $$ select code from ids where k = p_k $$;
grant execute on function pg_temp.id(text), pg_temp.code(text) to authenticated;

-- Olga works at another site, which does not deliver.
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :olga, 'authenticated', 'authenticated', 'olga@storage.test',
  '{"role":"staff"}', '{"full_name":"Olga Other"}', now(), now());
insert into public.locations (id, parent_id, kind, name, timezone, pickup_weekdays, pickup_notice_days) values
  (:other, '10000000-0000-4000-a000-000000000001', 'site', 'Other unit', 'America/Vancouver', '{6}', 1);
insert into public.site_members (site_id, profile_id) values (:other, :olga);

-- The price --------------------------------------------------------------------------------------
select tests.act_as(:staff);
select throws_ok(format($$ update public.locations set delivery_price_cents = 100 where id = %L $$, :site), '42501',
  'Only admins change the delivery price', 'staff do not set the price');
select tests.act_as(:admin);
select lives_ok(format($$ update public.locations set delivery_price_cents = 2500 where id = %L $$, :site), 'an admin does');
select throws_ok($$ update public.locations set delivery_price_cents = 1 where id = pg_temp.id('B-01') $$, '23514', null, 'for sites only');

-- Booking ----------------------------------------------------------------------------------------
select tests.act_as(:maya);
select results_eq($$ select name, price_cents, things, sold from public.bins_to_deliver() $$,
  $$ values ('B-09', 2500, array['Holiday decorations', 'Winter tires (4)'], 0),
    ('B-14', 2500, array['4-person tent', 'Snowboard and bindings'], 0),
    ('B-21', 2500, array['Box of books', 'Kids'' bike', 'Stand mixer'], 0) $$, 'Maya sees her bins, what is in them and the price');
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-09')], %L, '12 Baker St, Nelson') $$, :d1, :'day3'),
  '22023', 'Pick one of the offered days', 'only on a day we drive');
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-30')], %L, '12 Baker St, Nelson') $$, :d1, :'day'),
  '42501', null, 'not Jordan''s bin');
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-01')], %L, '12 Baker St, Nelson') $$, :d1, :'day'),
  '42501', null, 'nor an empty one');
select throws_ok(format($$ select public.book_delivery(%L, '{}', %L, '12 Baker St, Nelson') $$, :d1, :'day'), '22023', null, 'at least one bin');
select lives_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-09'), pg_temp.id('B-21')], %L, ' 12 Baker St, Nelson ', 'Side door') $$, :d1, :'day'),
  'Maya books two bins');
select lives_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-09')], %L, '12 Baker St, Nelson') $$, :d1, :'day'),
  'sending it again changes nothing');
select is((select count(*)::int from public.delivery_items), 5, 'all five things are on it');
select is((select price_cents from public.deliveries), 2500, 'at the price of today, once for both bins');
select is((select count(*)::int from public.items where status = 'return_requested'), 5, 'and are coming home, also the bike that was for sale');
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-14')], %L, '12 Baker St, Nelson') $$, :d2, :'day'),
  '23505', null, 'one open delivery at a time');
select throws_ok($$ select public.keep_stored(pg_temp.id('Stand mixer')) $$, '22023', null, 'one thing cannot stay behind on its own');
select throws_ok($$ select public.book_collection(gen_random_uuid(),
  (select id from public.collection_windows order by starts_at limit 1), array[pg_temp.id('Stand mixer')]) $$, '22023', null, 'or be collected as well');
select throws_ok(format($$ insert into public.deliveries (site_id, customer_id, delivery_date, address, price_cents) values (%L, %L, %L, '12 Baker St', 0) $$, :site, :maya, :'day'),
  '42501', null, 'nothing is written past the functions');
select throws_ok(format($$ select public.complete_delivery(%L, 'Maya') $$, :d1), '42501', null, 'she cannot say it was delivered');
select throws_ok(format($$ select public.load_delivery_bin(%L, %L) $$, :d1, pg_temp.code('B-09')), '42501', null, 'or loaded');
select throws_ok(format($$ select public.assign_delivery(%L, null) $$, :d1), '42501', null, 'or pick the driver');
select throws_ok(format($$ select public.delivery_stops(%L) $$, :'day'), '42501', null, 'or see everyone''s deliveries');

-- Others -----------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((select count(*)::int from public.deliveries) + (select count(*)::int from public.delivery_bins)
  + (select count(*)::int from public.delivery_items), 0, 'Jordan sees none of it');
select is((select count(*)::int from public.bins_to_deliver(:maya)), 0, 'nor her bins');
select throws_ok(format($$ select public.cancel_delivery(%L) $$, :d1), '42501', null, 'and cannot cancel it');
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-14')], %L, '12 Baker St, Nelson', null, %L) $$, :d2, :'day', :maya),
  '42501', null, 'or book for her');
select tests.act_as(:olga);
select is(jsonb_array_length(public.delivery_stops(:'day')), 0, 'staff at another site see none');
select is((select count(*)::int from public.deliveries), 0, 'in no other way either');
select throws_ok(format($$ select public.assign_delivery(%L, null) $$, :d1), '42501', null, 'and cannot assign it');
select throws_ok(format($$ select public.cancel_delivery(%L) $$, :d1), '42501', null, 'cancel it');
select throws_ok(format($$ select public.load_delivery_bin(%L, %L) $$, :d1, pg_temp.code('B-09')), '42501', null, 'load it');
select throws_ok(format($$ select public.complete_delivery(%L, 'Olga') $$, :d1), '42501', null, 'or finish it');
select tests.act_as(:driver);
select is(jsonb_array_length(public.delivery_stops(:'day')), 0, 'a driver sees none that is not theirs');
select throws_ok(format($$ select public.load_delivery_bin(%L, %L) $$, :d1, pg_temp.code('B-09')), '42501', null, 'and loads none');

-- Cancelling and booking again -------------------------------------------------------------------
select tests.act_as(:maya);
select is((select (public.cancel_delivery(:d1)).status::text), 'cancelled', 'Maya cancels');
select is((select count(*)::int from public.items where status = 'stored' and location_id in (pg_temp.id('B-09'), pg_temp.id('B-21'))), 5,
  'and everything is stored again');
select public.book_collection('50000000-0000-4000-a000-000000000009', (select id from public.collection_windows order by starts_at limit 1),
  array[pg_temp.id('Box of books')]);
select throws_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-21')], %L, '12 Baker St, Nelson') $$, :d2, :'day'), '22023', null,
  'a bin with a thing to be collected is refused');
select public.keep_stored(pg_temp.id('Box of books'));
select lives_ok(format($$ select public.book_delivery(%L, array[pg_temp.id('B-09'), pg_temp.id('B-21')], %L, '12 Baker St, Nelson') $$, :d2, :'day'), 'until that is off');

-- The van ----------------------------------------------------------------------------------------
select tests.act_as(:staff);
select throws_ok(format($$ select public.assign_delivery(%L, %L) $$, :d2, :olga), '22023', null, 'only someone who works at the site drives');
select lives_ok(format($$ select public.assign_delivery(%L, %L) $$, :d2, :driver), 'Dee gets it');
select tests.act_as(:driver);
select is(jsonb_array_length(public.delivery_stops(:'day', :'day')), 1, 'and sees it');
select is(public.delivery_stops(:'day') #>> '{0,bins,0,name}', 'B-09', 'with the bins');
select is(jsonb_array_length(public.delivery_stops((:'day'::date + 1))), 1, 'also after its day, until it is done');
select is(jsonb_array_length(public.delivery_stops((:'day'::date + 1), (:'day'::date + 2))), 0, 'but not between other days');
select is(public.delivery_stops(:'day') #>> '{0,bins,0,path,0,name}', 'B3', 'and where they are');
select throws_ok(format($$ select public.complete_delivery(%L, 'Maya') $$, :d2), '22023', null, 'nothing is delivered before it is loaded');
select throws_ok(format($$ select public.load_delivery_bin(%L, %L) $$, :d2, pg_temp.code('B-14')), '22023', 'That is not a bin on this delivery', 'the wrong bin is refused');
select is(public.load_delivery_bin(:d2, pg_temp.code('B-09')), 'B-09', 'the right one goes in');
select is(public.load_delivery_bin(:d2, pg_temp.code('B-09')), 'B-09', 'twice is harmless');

-- Since the booking, staff moved the mixer out of B-21 and sold something from it.
select tests.act_as(:staff);
select lives_ok($$ select public.move_item(pg_temp.id('Stand mixer'), pg_temp.id('B-14')) $$, 'the mixer goes to another bin');
select tests.reset_role();
select set_config('storage.transition', 'on', true);
update public.items set status = 'sold' where id = pg_temp.id('Kids'' bike');
select set_config('storage.transition', '', true);
select tests.act_as(:driver);
select throws_ok(format($$ select public.load_delivery_bin(%L, %L) $$, :d2, pg_temp.code('B-21')), '22023',
  'Take this out of the bin first, and move it to another place: Kids'' bike', 'a sold thing does not go along');
select tests.act_as(:staff);
select public.move_item(pg_temp.id('Kids'' bike'), pg_temp.id('B-14'));
select tests.act_as(:driver);
select is(public.load_delivery_bin(:d2, pg_temp.code('B-21')), 'B-21', 'without it the bin goes in');
select tests.reset_role();
select is((select status::text from public.items where id = pg_temp.id('Stand mixer')), 'stored', 'the mixer stays stored');
select is((select count(*)::int from public.items where status = 'ready'), 3, 'three things are in the van');
select is((select array_agg(kind::text) from public.notifications where user_id = :maya and kind in ('item_ready', 'delivery_loaded')), array['delivery_loaded'],
  'Maya hears once that it is coming, and not to come and collect');
select tests.act_as(:maya);
select throws_ok(format($$ select public.cancel_delivery(%L) $$, :d2), '22023', null, 'and cannot cancel any more');

-- Nobody home ------------------------------------------------------------------------------------
select tests.act_as(:driver);
savepoint door;
select lives_ok(format($$ select public.cancel_delivery(%L) $$, :d2), 'when nobody is home the driver brings it back');
select tests.reset_role();
select is((select count(*)::int from public.items where status = 'ready'), 0, 'everything is stored again');
select is((select count(*)::int from public.ledger_entries where ref_id = :d2), 0, 'free of charge');
select is((select count(*)::int from public.rentals where location_id in (pg_temp.id('B-09'), pg_temp.id('B-21')) and ended_at is null), 2, 'in bins that are still rented');
rollback to savepoint door;

-- The door ---------------------------------------------------------------------------------------
select tests.act_as(:driver);
select throws_ok(format($$ select public.complete_delivery(%L, ' ') $$, :d2), '22023', null, 'someone has to take it in');
select is((select (public.complete_delivery(:d2, 'Maya')).status::text), 'delivered', 'Maya takes it in');
select lives_ok(format($$ select public.complete_delivery(%L, 'Maya') $$, :d2), 'twice is harmless');
select throws_ok(format($$ select public.cancel_delivery(%L) $$, :d2), '22023', null, 'done is done');
select tests.reset_role();
select is((select count(*)::int from public.items where status = 'returned' and location_id is null and label_id is null), 3, 'the things are home');
select is((select count(*)::int from public.scan_events where action = 'handed_over' and note = 'Delivered to the door'), 3, 'each with a line in its history');
select results_eq(format($$ select customer_id, type::text, amount from public.ledger_entries where ref_id = %L $$, :d2),
  format($$ values (%L::uuid, 'intake', 2500) $$, :maya), 'the trip is on the bill once');
select is((select count(*)::int from public.rentals where location_id in (pg_temp.id('B-09'), pg_temp.id('B-21')) and ended_at is null), 0, 'and the empty bins are not rented any more');

-- What a delivery needs --------------------------------------------------------------------------
update public.settings set card_required = true;
select tests.act_as(:maya);
select throws_ok($$ select public.book_delivery(gen_random_uuid(), array[pg_temp.id('B-14')], (select min(d) from public.pickup_dates('10000000-0000-4000-a000-000000000002') d), '12 Baker St, Nelson') $$,
  '22023', 'Add a card for your bill first', 'a card first');
select tests.reset_role();
update public.locations set delivery_price_cents = null where id = :site;
select tests.act_as(:maya);
select is((select count(*)::int from public.bins_to_deliver()), 0, 'a site without a price does not deliver');
select throws_ok($$ select public.book_delivery(gen_random_uuid(), array[pg_temp.id('B-14')], (select min(d) from public.pickup_dates('10000000-0000-4000-a000-000000000002') d), '12 Baker St, Nelson') $$,
  '22023', 'We do not deliver from there yet', 'also when asked directly');

-- Afterwards -------------------------------------------------------------------------------------
select tests.reset_role();
update public.profiles set deleted_at = now() where id = :maya;
select is((select array_agg(distinct address) from public.deliveries where customer_id = :maya), array['Removed'], 'a deleted account leaves no address');

select * from finish();
rollback;
