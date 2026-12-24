-- Shelves with several levels: which bin is above which.
begin;
select plan(12);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set b1     '''10000000-0000-4000-a000-0000000000b1'''
\set b2     '''10000000-0000-4000-a000-0000000000b2'''

create temporary table bins on commit drop as
select name, id from public.locations where name in ('B-01', 'B-02', 'B-07');
grant select on bins to authenticated;
select id as b01 from bins where name = 'B-01' \gset
select id as b02 from bins where name = 'B-02' \gset
select id as b07 from bins where name = 'B-07' \gset

select throws_ok($$ update public.locations set shelf_levels = 2, shelf_slots = 2 where name = 'Locker B' $$,
  '23514', null, 'only a shelf has levels');
select throws_ok(format($$ update public.locations set bin_level = 1 where id = %L $$, :'b01'),
  '23514', null, 'a place on a shelf has a level and a slot');

select tests.act_as(:maya);
select throws_ok(format($$ select public.save_shelf(%L, 2, 4, '[]') $$, :b1),
  '42501', null, 'a customer cannot arrange a shelf');

select tests.act_as(:staff);
select lives_ok(format($$ select public.save_shelf(%L, 2, 4, jsonb_build_array(
  jsonb_build_object('id', %L, 'level', 1, 'slot', 1),
  jsonb_build_object('id', %L, 'level', 2, 'slot', 1))) $$, :b1, :'b01', :'b07'),
  'staff put one bin above another');
select is((select p -> 'level' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'name' = 'B-07'),
  '2'::jsonb, 'the map knows its level');
select is((select p -> 'levels' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'name' = 'B1'),
  '2'::jsonb, 'and how many levels the shelf has');
select lives_ok(format($$ select public.save_shelf(%L, 2, 4, jsonb_build_array(
  jsonb_build_object('id', %L, 'level', 2, 'slot', 1),
  jsonb_build_object('id', %L, 'level', 1, 'slot', 1))) $$, :b1, :'b01', :'b07'),
  'two bins can trade places');
select throws_ok(format($$ select public.save_shelf(%L, 2, 4, jsonb_build_array(
  jsonb_build_object('id', %L, 'level', 1, 'slot', 1),
  jsonb_build_object('id', %L, 'level', 1, 'slot', 1))) $$, :b1, :'b01', :'b07'),
  '22023', 'B-07 is in the same place as another bin', 'two bins are never in one place');
select throws_ok(format($$ select public.save_shelf(%L, 2, 4, jsonb_build_array(
  jsonb_build_object('id', %L, 'level', 3, 'slot', 1))) $$, :b1, :'b01'),
  '22023', 'B-01 is not on a level of this shelf', 'nor on a level that is not there');
select throws_ok(format($$ select public.save_shelf(%L, 2, 4, jsonb_build_array(
  jsonb_build_object('id', %L, 'level', 1, 'slot', 1))) $$, :b1, :'b02'),
  'P0002', null, 'a bin on another shelf is refused');

select tests.reset_role();
update public.locations set parent_id = :b2 where id = :'b01';
select results_eq(format($$ select bin_level, bin_slot from public.locations where id = %L $$, :'b01'),
  $$ values (null::smallint, null::smallint) $$, 'a bin moved to another shelf has no level there yet');
select is((select bin_level::int from public.locations where id = :'b07'), 1, 'and the others stay where they are');

select * from finish();
rollback;
