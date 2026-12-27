-- Deleting things that are at home or wait for a pickup, and what that does to the pickup.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set home   '''d1000000-0000-4000-a000-000000000001'''
\set bin    '''d1000000-0000-4000-a000-000000000002'''
\set lamp   '''d2000000-0000-4000-a000-000000000001'''
\set rope   '''d2000000-0000-4000-a000-000000000002'''
\set box1   '''d2000000-0000-4000-a000-000000000003'''
\set box2   '''d2000000-0000-4000-a000-000000000004'''
\set box3   '''d2000000-0000-4000-a000-000000000005'''
\set p1     '''d3000000-0000-4000-a000-000000000001'''
\set p2     '''d3000000-0000-4000-a000-000000000002'''

select d as day from public.pickup_dates(:site, 1) d \gset
insert into public.labels (code) values ('DEST2222'), ('DEST2223');
create function pg_temp.gone(p_id uuid) returns boolean language sql security definer as $$
  select removed_at is not null and home_location_id is null from public.items where id = p_id $$;
create function pg_temp.pickup(p_id uuid) returns text language sql security definer as $$
  select status || ' ' || (select count(*) from public.pickup_items where pickup_id = p_id)
  from public.pickups where id = p_id $$;
create function pg_temp.book(p_pickup text, p_site text, p_day text, p_ids text[]) returns void language sql as $$
  select public.book_pickup(p_pickup::uuid, p_site::uuid, p_day::date, '12 Baker St, Nelson',
    (select jsonb_agg(jsonb_build_object('id', x, 'title', 'Box')) from unnest(p_ids) x)) $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'My house');
select public.add_own_place(:bin, 'bin', 'D-01', :home, 'DEST2222');
select public.add_own_things(:bin, '[{"id":"d2000000-0000-4000-a000-000000000001","title":"Lamp"},{"id":"d2000000-0000-4000-a000-000000000002","title":"Rope"}]');
select public.label_own('DEST2223', 'item', :rope);

-- Who, and what ------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select throws_ok(format($$ select public.delete_things(array[%L]::uuid[]) $$, :lamp), '42501', null, 'not someone else''s');
select tests.act_as(:staff);
select throws_ok(format($$ select public.delete_things(array[%L]::uuid[]) $$, :lamp), '42501', null, 'nor by staff');
select tests.act_as(:maya);
select throws_ok($$ select public.delete_things('{}') $$, '22023', null, 'something has to be chosen');
select throws_ok(format($$ select public.delete_things(array[%L, (select id from public.items where title = 'Stand mixer')]::uuid[]) $$, :lamp),
  '22023', 'Stand mixer is not at your place, so it cannot be deleted. Bring it home first.', 'what we store cannot be deleted');
select ok(not pg_temp.gone(:lamp), 'and then nothing is');

-- At home ------------------------------------------------------------------------------------------
select is(public.delete_things(array[:lamp, :lamp]::uuid[]), 1, 'a thing at home is deleted, once');
select ok(pg_temp.gone(:lamp), 'and gone');
select is((select count(*)::int from public.items where id = :lamp), 0, 'from the list too');
select is(public.delete_things(array[:lamp]::uuid[]), 0, 'sending it again does nothing');

-- Booked for a pickup --------------------------------------------------------------------------------
select pg_temp.book(:p1, :site, :'day', array[:rope, :box1, :box2]);
select is(pg_temp.pickup(:p1), 'booked 3', 'three things are booked');
select is(public.delete_things(array[:rope, :box1]::uuid[]), 2, 'two of them are deleted');
select is(pg_temp.pickup(:p1), 'booked 1', 'and off the pickup, which goes on for the last');
select is((select count(*)::int from public.items where id in (:rope, :box1)), 0, 'not on the list either');
select lives_ok(format($$ select public.remove_own_place(%L) $$, :bin), 'the bin it came from does not wait for it');
select tests.reset_role();
select ok((select retired_at is not null from public.labels where code = 'DEST2223'), 'its label stops working');
select tests.act_as(:maya);
select is(public.delete_things(array[:box2]::uuid[]), 1, 'the last one is deleted');
select is(pg_temp.pickup(:p1), 'cancelled 0', 'and nobody comes for nothing');

-- Left from a cancelled pickup -----------------------------------------------------------------------
select pg_temp.book(:p1, :site, :'day', array[:box3]);
select pg_temp.book(:p2, :site, :'day', array[:box1, :box3]);
select is(pg_temp.pickup(:p2), 'booked 2', 'another pickup can be booked, also with what was deleted');
select public.cancel_pickup(:p2);
select is(public.delete_things(array[:box3]::uuid[]), 1, 'what waits for a next pickup is deleted');
select is(pg_temp.pickup(:p2), 'cancelled 2', 'and an old pickup keeps its list');

-- While we are at the door ------------------------------------------------------------------------
select tests.reset_role();
delete from public.pickups where id = :p2;
select tests.act_as(:maya);
select pg_temp.book(:p2, :site, :'day', array[:box1, :box2]);
select tests.reset_role();
select private.transition_item(:box1, 'in_transit');
select tests.act_as(:maya);
select throws_ok(format($$ select public.delete_things(array[%L]::uuid[]) $$, :box2), '22023',
  'We are picking up your things right now. Ask the driver to leave Box out.', 'not while the driver packs');
select throws_ok(format($$ select public.delete_things(array[%L]::uuid[]) $$, :box1), '22023', null, 'nor what is in the van');

select * from finish();
rollback;
