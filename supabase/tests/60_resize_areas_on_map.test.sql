-- The size of an area, changed on the map of the floor or site that it is on.
begin;
select plan(12);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set floor  '''a1000000-0000-4000-a000-000000000002'''
\set room   '''a1000000-0000-4000-a000-000000000003'''
\set shelf  '''a1000000-0000-4000-a000-000000000004'''

create function pg_temp.drawn(p_id uuid) returns text language sql security definer as $$
  select concat_ws(' ', map_x, map_y, coalesce(map_width::text, '-'), coalesce(map_depth::text, '-'), 'high', size_height)
  from public.locations where id = p_id $$;
create function pg_temp.save(p_width integer, p_depth integer, p_resize boolean) returns void language sql as $$
  select public.save_map('a1000000-0000-4000-a000-000000000002', 324, 342, null, jsonb_build_array(jsonb_strip_nulls(
    jsonb_build_object('id', 'a1000000-0000-4000-a000-000000000003', 'x', 0, 'y', 186,
      'width', p_width, 'depth', p_depth, 'resize', p_resize)))) $$;
grant execute on all functions in schema pg_temp to authenticated;
update public.profiles set home_unlimited = true, own_places = true where id = :maya;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:floor, 'floor', '2nd Floor', :home);
select public.add_own_place(:room, 'locker', 'Office Closet', :floor);
select public.add_own_place(:shelf, 'shelf', 'Top shelf', :room);

select pg_temp.save(48, 36, null);
select is(pg_temp.drawn(:room), '0 186 - - high', 'a plan that only moves an area does not measure it');
select lives_ok($$ select pg_temp.save(48, 36, true) $$, 'she gives it a size on the map of the floor');
select is(pg_temp.drawn(:room), '0 186 48 36 high', 'and it has it');
select public.set_place_size(:room, 48, 36, 96);
select pg_temp.save(72, 60, false);
select is(pg_temp.drawn(:room), '0 186 48 36 high 96', 'without resize it keeps its size');
select pg_temp.save(72, 60, true);
select is(pg_temp.drawn(:room), '0 186 72 60 high 96', 'with it the size changes, and the height stays');

select public.save_map(:room, 72, 60, null, jsonb_build_array(
  jsonb_build_object('id', :shelf, 'x', 12, 'y', 0, 'width', 48, 'depth', 18)));
select throws_ok($$ select pg_temp.save(54, 60, true) $$, '22023',
  'Top shelf would be outside the room. Move it on the map first.', 'not smaller than what is in it');
select lives_ok($$ select pg_temp.save(60, 18, true) $$, 'just big enough is fine');
select throws_ok($$ select pg_temp.save(330, 60, true) $$, '22023',
  'Office Closet does not fit in the room', 'nor bigger than the floor');
select throws_ok($$ select pg_temp.save(60, 6, true) $$, '22023', null, 'nor half a foot deep');

select public.save_map(:room, 60, 36, null, '[]', '[{"x": 48, "y": 24, "width": 12, "depth": 12}]');
select throws_ok($$ select pg_temp.save(72, 36, true) $$, '22023', null, 'one with a corner cut out changes on its own map');
select lives_ok($$ select pg_temp.save(60, 36, true) $$, 'but it can be moved');

select tests.act_as(:staff);
select throws_ok($$ select pg_temp.save(72, 36, true) $$, '42501', null, 'staff do not touch a home');

select * from finish();
rollback;
