-- Rooms that are not rectangles.
begin;
select plan(8);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set lockb  '''10000000-0000-4000-a000-0000000000b0'''
\set b1     '''10000000-0000-4000-a000-0000000000b1'''

select throws_ok(format($$ update public.locations set map_cutouts = '[]' where id = %L $$, :b1),
  '23514', null, 'a shelf has no parts cut out');
select tests.act_as(:maya);
select throws_ok(format($$ select public.save_map(%L, 240, 240, null, '[]', '[]') $$, :lockb),
  '42501', null, 'a customer cannot change the shape of a room');

select tests.act_as(:staff);
select lives_ok(format($$ select public.save_map(%L, 240, 240, 'top',
  jsonb_build_array(jsonb_build_object('id', %L, 'x', 0, 'y', 120, 'width', 48, 'depth', 18)),
  '[{"x": 0, "y": 0, "width": 60, "depth": 120, "note": "no"}]') $$, :lockb, :b1),
  'staff cut out a corner, and a shelf can stand right under it');
select is((select p -> 'cutouts' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'id' = :lockb),
  '[{"x": 0, "y": 0, "width": 60, "depth": 120}]'::jsonb, 'the map knows the shape');
select throws_ok(format($$ select public.save_map(%L, 240, 240, null,
  jsonb_build_array(jsonb_build_object('id', %L, 'x', 0, 'y', 114, 'width', 48, 'depth', 18)),
  '[{"x": 0, "y": 0, "width": 60, "depth": 120}]') $$, :lockb, :b1),
  '22023', 'B1 goes through a wall', 'nothing stands where there is no room');
select throws_ok(format($$ select public.save_map(%L, 240, 240, null, '[]',
  '[{"x": 200, "y": 0, "width": 60, "depth": 120}]') $$, :lockb),
  '22023', 'A part that is cut out does not fit in the room', 'a cut-out is inside the measurements');
select throws_ok(format($$ select public.save_map(%L, 240, 240, null, '[]', '[{"x": 0}]') $$, :lockb),
  '22023', null, 'and has a size');
select lives_ok(format($$ select public.save_map(%L, 240, 240, null, '[]') $$, :lockb),
  'a room can be a rectangle again');

select * from finish();
rollback;
