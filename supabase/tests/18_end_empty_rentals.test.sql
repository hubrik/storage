-- A rental ends when its bin or spot empties, and the bill follows.
begin;
select plan(17);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated;
insert into ids select 'bin', l.id, lb.code from public.locations l
  join public.labels lb on lb.target_id = l.id and lb.retired_at is null where l.name = 'B-30';
insert into ids select 'shelf', l.id, lb.code from public.locations l
  join public.labels lb on lb.target_id = l.id and lb.retired_at is null where l.name = 'A2 collection';
insert into ids select 'thing' || row_number() over (order by i.id), i.id, null
  from public.items i where i.location_id = (select id from ids where k = 'bin');
insert into ids select 'maya', i.id, null from public.items i
  join public.locations l on l.id = i.location_id and l.kind = 'bin'
  where i.owner_id = :maya and i.status = 'stored' order by i.id limit 1;
insert into public.labels (code) values ('PKT22222'), ('PKT33333');

create function pg_temp.open_rentals() returns integer language sql security definer as $$
  select count(*)::int from public.rentals where location_id = (select id from ids where k = 'bin') and ended_at is null $$;
create function pg_temp.all_rentals() returns integer language sql security definer as $$
  select count(*)::int from public.rentals where location_id = (select id from ids where k = 'bin') $$;
grant execute on function pg_temp.open_rentals(), pg_temp.all_rentals() to authenticated;

select is((select count(*)::int from ids where k like 'thing%'), 2, 'the bin holds two things');
-- The rental began well before this month.
update public.rentals set started_at = now() - interval '3 months' where location_id = (select id from ids where k = 'bin');

-- Emptying the bin ---------------------------------------------------------------------------
select tests.act_as(:staff);
select lives_ok(format($$ select public.move_item(%L, %L, 'PKT22222') $$,
  (select id from ids where k = 'thing1'), (select id from ids where k = 'shelf')), 'one thing leaves');
select is(pg_temp.open_rentals(), 1, 'the rental goes on while something is in the bin');
select lives_ok(format($$ select public.move_bin_to_shelf(%L, %L) $$,
  (select code from ids where k = 'bin'), (select code from ids where k = 'shelf')), 'moving the bin itself');
select is(pg_temp.open_rentals(), 1, 'does not end it');
select lives_ok(format($$ select public.move_item(%L, %L, 'PKT33333') $$,
  (select id from ids where k = 'thing2'), (select id from ids where k = 'shelf')), 'the last thing leaves');
select is(pg_temp.open_rentals(), 0, 'and the rental ends');

-- The bill -------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((public.bill_preview(null, now() + interval '2 months') ->> 'storage')::int, 0,
  'later months charge nothing for the empty bin');
select is((public.bill_preview() ->> 'bins')::int, 0, 'and the app shows no bin');
select cmp_ok((public.bill_preview() ->> 'storage')::int, '>', 0, 'this month is charged up to today');

-- Refilled the same day: one rental, not two charges for one day --------------------------------
select tests.act_as(:staff);
select lives_ok(format($$ select public.move_item(%L, %L) $$,
  (select id from ids where k = 'thing1'), (select id from ids where k = 'bin')), 'the thing goes back');
select is(array[pg_temp.open_rentals(), pg_temp.all_rentals()], array[1, 1], 'the same rental carries on');
select throws_ok(format($$ select public.scan_item_into_bin(%L, %L) $$,
  (select code from ids where k = 'bin'), (select id from ids where k = 'maya')), '23514', null,
  'nobody else can use the bin while it is rented');

-- Refilled on a later day: a new rental, so the empty days are free --------------------------------
select lives_ok(format($$ select public.move_item(%L, %L) $$,
  (select id from ids where k = 'thing1'), (select id from ids where k = 'shelf')), 'it leaves again');
select tests.reset_role();
update public.rentals set ended_at = now() - interval '5 days' where location_id = (select id from ids where k = 'bin');
select tests.act_as(:staff);
select public.move_item((select id from ids where k = 'thing1'), (select id from ids where k = 'bin'));
select is(array[pg_temp.open_rentals(), pg_temp.all_rentals()], array[1, 2], 'a later day opens a new rental');

-- Someone else's turn --------------------------------------------------------------------------
select public.move_item((select id from ids where k = 'thing1'), (select id from ids where k = 'shelf'));
select lives_ok(format($$ select public.scan_item_into_bin(%L, %L) $$,
  (select code from ids where k = 'bin'), (select id from ids where k = 'maya')),
  'an emptied bin takes another customer''s things');
select tests.reset_role();
select is((select customer_id from public.rentals where location_id = (select id from ids where k = 'bin') and ended_at is null),
  :maya::uuid, 'and is charged to them');

select * from finish();
rollback;
