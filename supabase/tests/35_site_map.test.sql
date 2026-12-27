-- The floor plan of a site and its lockers.
begin;
select plan(17);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set lockb  '''10000000-0000-4000-a000-0000000000b0'''
\set lockc  '''10000000-0000-4000-a000-0000000000c0'''
\set b1     '''10000000-0000-4000-a000-0000000000b1'''
\set b2     '''10000000-0000-4000-a000-0000000000b2'''

select throws_ok($$ update public.locations set map_width = 10, map_depth = 10 where kind = 'region' $$,
  '23514', null, 'a region has no floor plan');
select throws_ok(format($$ update public.locations set map_x = 1 where id = %L $$, :b1),
  '23514', null, 'a position has both numbers');
select throws_ok(format($$ update public.locations set map_door = 'top' where id = %L $$, :b1),
  '23514', null, 'a shelf has no door');

select tests.act_as(:maya);
select throws_ok(format($$ select public.save_map(%L, 120, 120, null, '[]') $$, :lockb),
  '42501', null, 'a customer cannot change a map');
select is((select count(*)::int from jsonb_array_elements(public.site_map(:site)) p where p ->> 'kind' <> 'bin'
  and p ->> 'kind' <> 'spot'), 0, 'or see how a site is laid out');

select tests.act_as(:staff);
select is(jsonb_array_length(public.site_map(:site)), 58, 'staff see the site and all 57 places in it');
select is((select (p ->> 'things')::int from jsonb_array_elements(public.site_map(:site)) p where p ->> 'name' = 'B-21'),
  3, 'with how many things are in each');
select is((select p ->> 'in_use' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'name' = 'B-01'),
  'false', 'and which are free');

select lives_ok(format($$ select public.save_map(%L, 120, 96, 'bottom', jsonb_build_array(
  jsonb_build_object('id', %L, 'x', 0, 'y', 0, 'width', 48, 'depth', 18),
  jsonb_build_object('id', %L, 'x', 102, 'y', 0, 'width', 18, 'depth', 72))) $$, :lockb, :b1, :b2),
  'staff save a locker''s plan');
select results_eq(format($$ select map_x, map_y, map_width, map_depth from public.locations where id = %L $$, :b2),
  $$ values (102, 0, 18, 72) $$, 'the shelf is where it was put');
select results_eq(format($$ select map_width, map_depth, map_door from public.locations where id = %L $$, :lockb),
  $$ values (120, 96, 'bottom') $$, 'the locker has its size and door');

select throws_ok(format($$ select public.save_map(%L, 120, 96, null, jsonb_build_array(
  jsonb_build_object('id', %L, 'x', 100, 'y', 0, 'width', 48, 'depth', 18))) $$, :lockb, :b1),
  '22023', 'B1 does not fit in the room', 'nothing goes through a wall');
select throws_ok(format($$ select public.save_map(%L, 120, 96, null, jsonb_build_array(
  jsonb_build_object('id', %L, 'x', 0, 'y', 0, 'width', 48, 'depth', 18))) $$, :lockc, :b1),
  'P0002', null, 'a shelf of another locker is refused');

select public.save_map(:site, 480, 360, null, jsonb_build_array(
  jsonb_build_object('id', :lockb, 'x', 12, 'y', 12, 'width', 120, 'depth', 300)));
select results_eq(format($$ select map_x, map_width from public.locations where id = %L $$, :lockb),
  $$ values (12, 120) $$, 'a site''s plan moves a locker and keeps its size');

select public.save_map(:lockb, 120, 96, null, jsonb_build_array(
  jsonb_build_object('id', :b1, 'x', 6, 'y', 0, 'width', 48, 'depth', 18)));
select is((select map_x from public.locations where id = :b2), null, 'a place left out has no position');

select tests.reset_role();
update public.locations set parent_id = :lockc where id = :b1;
select is((select map_x from public.locations where id = :b1), null, 'nor one that moved to another locker');
select is((select map_width from public.locations where id = :b1), 48, 'which keeps its size');

select * from finish();
rollback;
