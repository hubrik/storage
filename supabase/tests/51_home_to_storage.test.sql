-- From a customer's own place to our storage: the list, the pickup, and back home when we do not take it.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set home   '''b1000000-0000-4000-a000-000000000001'''
\set room   '''b1000000-0000-4000-a000-000000000002'''
\set bin    '''b1000000-0000-4000-a000-000000000003'''
\set empty  '''b1000000-0000-4000-a000-000000000004'''
\set lamp   '''b2000000-0000-4000-a000-000000000001'''
\set rope   '''b2000000-0000-4000-a000-000000000002'''
\set skis   '''b2000000-0000-4000-a000-000000000003'''
\set tent   '''b2000000-0000-4000-a000-000000000004'''
\set p1     '''b3000000-0000-4000-a000-000000000001'''
\set p2     '''b3000000-0000-4000-a000-000000000002'''
\set p3     '''b3000000-0000-4000-a000-000000000003'''

select d as day from public.pickup_dates(:site, 1) d \gset
select lb.code as shelfcode from public.locations l join public.labels lb on lb.target_id = l.id and lb.retired_at is null
  where l.kind = 'shelf' and private.location_site_id(l.id) = :site order by l.name limit 1 \gset
insert into public.labels (code) values ('PSTR2222'), ('PSTR2223'), ('PSTR2224'), ('PSTR2225'), ('PSTR2226');
update public.profiles set home_unlimited = true where id = :maya;
create function pg_temp.how(p_id uuid) returns text language sql security definer as $$
  select concat_ws(' ', status, coalesce((select name from public.locations where id = location_id), 'nowhere'),
    case when in_own_place then 'home' end, case when to_storage_at is not null then 'listed' end,
    case when home_location_id is not null then 'leaving' end) from public.items where id = p_id $$;
create function pg_temp.book(p_pickup text, p_site text, p_day text, p_ids text[]) returns void language sql as $$
  select public.book_pickup(p_pickup::uuid, p_site::uuid, p_day::date, '12 Baker St, Nelson',
    (select jsonb_agg(jsonb_build_object('id', x, 'title', 'Thing')) from unnest(p_ids) x)) $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'My house');
select public.add_own_place(:room, 'locker', 'Crawlspace', :home);
select public.add_own_place(:bin, 'bin', 'F-02', :room, 'PSTR2222');
select public.add_own_place(:empty, 'bin', 'F-03', :room, 'PSTR2223');
select public.add_own_things(:bin, '[{"id":"b2000000-0000-4000-a000-000000000001","title":"Lamp"},{"id":"b2000000-0000-4000-a000-000000000002","title":"Rope"}]');
select public.add_own_things(:room, '[{"id":"b2000000-0000-4000-a000-000000000003","title":"Skis","size":"large"},{"id":"b2000000-0000-4000-a000-000000000004","title":"Tent"}]');
select public.label_own('PSTR2224', 'item', :skis);

-- The list ---------------------------------------------------------------------------------------
select is(public.pickup_own_place(:bin, true), 2, 'everything in the bin goes on the list');
select is(pg_temp.how(:lamp), 'stored F-02 home listed', 'and stays where it is');
select is(pg_temp.how(:skis), 'stored Crawlspace home', 'what is next to it does not');
select is(public.pickup_own_place(:room, true), 4, 'a room takes what is in its bins along');
select is(public.pickup_own_place(:room, false), 4, 'and off again');
select is(pg_temp.how(:lamp), 'stored F-02 home', 'off the list');
select throws_ok(format($$ select public.pickup_own_place(%L, true) $$, :empty), '22023', 'There is nothing in F-03', 'an empty bin has nothing to list');
select lives_ok(format($$ select public.pickup_own_thing(%L, true) $$, :skis), 'one thing goes on the list');
select lives_ok(format($$ select public.pickup_own_thing(%L, true) $$, :skis), 'twice is fine');
select is(pg_temp.how(:skis), 'stored Crawlspace home listed', 'and is on it');
select throws_ok($$ select public.pickup_own_thing(id, true) from public.items where title = 'Stand mixer' $$, '22023', null, 'what we store already cannot be listed');
select throws_ok(format($$ update public.items set to_storage_at = null where id = %L $$, :skis), '42501', null, 'nobody writes it directly');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.pickup_own_place(%L, true) $$, :bin), '42501', null, 'another customer cannot list it');
select throws_ok(format($$ select public.pickup_own_thing(%L, true) $$, :lamp), '42501', null, 'nor a thing in it');
select tests.act_as(:admin);
select throws_ok(format($$ select public.pickup_own_place(%L, true) $$, :bin), '42501', null, 'nor can an admin');
select is((select count(*)::int from public.items where id = :skis), 0, 'who does not see what is on a list');

-- Booking, and cancelling ------------------------------------------------------------------------
select tests.act_as(:maya);
select public.pickup_own_place(:bin, true);
select lives_ok(format($$ select pg_temp.book(%L, %L, %L, array[%L, %L, %L]) $$, :p1, :site, :'day', :lamp, :rope, :skis), 'Maya books what is on the list');
select is(pg_temp.how(:lamp), 'expected nowhere leaving', 'which is ours to collect now');
select is(pg_temp.how(:skis), 'expected nowhere leaving', 'all of it');
select is(pg_temp.how(:tent), 'stored Crawlspace home', 'and nothing else');
select throws_ok(format($$ select public.remove_own_place(%L) $$, :bin), '22023', 'Things from F-02 are booked for a pickup. Remove it after we have been.', 'the bin has to stay until then');
select tests.act_as(:staff);
select is((select count(*)::int from public.items where id in (:lamp, :rope, :skis, :tent)), 3, 'staff see what is booked, and only that');
select is((select count(*)::int from public.locations where owner_id is not null), 0, 'but not where it is');
select is((select count(*)::int from public.scan_events where from_location_id in (:bin, :room)), 0, 'in its history either');
select lives_ok(format($$ select public.cancel_pickup(%L) $$, :p1), 'staff cancel the pickup');
select is((select count(*)::int from public.items where id in (:lamp, :rope, :skis)), 0, 'and it is private again');
select is(pg_temp.how(:lamp), 'stored F-02 home listed', 'home, on the list for the next one');
select is(pg_temp.how(:skis), 'stored Crawlspace home listed', 'each where it was');
select throws_ok(format($$ select public.move_item(%L, (select id from public.locations where name = 'B-01'), null) $$, :lamp), '42501', null, 'and staff still cannot touch it');
select tests.reset_role();
select is((select code from public.labels l join public.items i on i.label_id = l.id where i.id = :skis), 'PSTR2224', 'with its label');

-- At the door ------------------------------------------------------------------------------------
select tests.act_as(:maya);
select pg_temp.book(:p2, :site, :'day', array[:lamp, :rope, :skis, :tent]);
select tests.act_as(:staff);
select public.assign_pickup(:p2, :driver);
select tests.act_as(:driver);
select lives_ok(format($$ select public.door_scan(%L, %L, 'PSTR2224') $$, :p2, :skis), 'a label from home works at the door');
select lives_ok(format($$ select public.remove_pickup_thing(%L, %L) $$, :p2, :tent), 'the driver takes the tent off the list');
select is(pg_temp.how(:tent), 'stored Crawlspace home', 'which goes back, instead of being hidden');
select is((select count(*)::int from public.items where id = :tent), 0, 'out of the driver''s sight');
select lives_ok(format($$ select public.take_out_thing(%L, %L) $$, :p2, :skis), 'the skis come back out');
select lives_ok(format($$ select public.load_bin(gen_random_uuid(), %L, 'PSTR2225', jsonb_build_array(jsonb_build_object('id', %L, 'title', 'Lamp'))) $$, :p2, :lamp), 'the lamp is packed');
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 1) $$, :p2), 'and signed for');
select is(pg_temp.how(:rope), 'expected nowhere leaving', 'the rest waits, as the list can still be opened again');
select tests.act_as(:staff);
select is(public.receive_bin('PSTR2225', :'shelfcode'), 1, 'the lamp arrives');
select alike(pg_temp.how(:lamp), 'stored B-%', 'it is with us');
select unalike(pg_temp.how(:lamp), '%leaving%', 'for good');
select is(pg_temp.how(:rope), 'stored F-02 home', 'and what was left behind is home, off the list');
select is(pg_temp.how(:skis), 'stored Crawlspace home', 'the skis too');
select is((select count(*)::int from public.pickup_items where pickup_id = :p2), 1, 'the pickup lists what came');
select tests.reset_role();
select is((select count(*)::int from public.notifications where item_id in (:rope, :skis, :tent)), 0, 'no "it is stored" for things at home');
select is((select count(*)::int from public.ledger_entries where ref_id in (:rope, :skis, :tent)), 0, 'and no fee');

-- A label from home, packed in our bin -----------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.remove_own_place(%L) $$, :empty), 'an empty bin can go');
select public.label_own('PSTR2226', 'item', :skis);
select pg_temp.book(:p3, :site, :'day', array[:skis]);
select tests.act_as(:staff);
select public.assign_pickup(:p3, :driver);
select tests.act_as(:driver);
select lives_ok(format($$ select public.load_bin(gen_random_uuid(), %L, 'PSTR2225', jsonb_build_array(jsonb_build_object('id', %L, 'title', 'Skis'))) $$, :p3, :skis), 'the skis go in the same bin');
select tests.reset_role();
select is((select label_id from public.items where id = :skis), null, 'and share its label');
select isnt((select retired_at from public.labels where code = 'PSTR2226'), null, 'their own stops working');
select * from finish();
rollback;
