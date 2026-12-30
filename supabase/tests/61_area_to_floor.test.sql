-- An area at home that becomes a floor, with everything in it, and back.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a8000000-0000-4000-a000-000000000001'''
\set main   '''a8000000-0000-4000-a000-000000000002'''
\set crawl  '''a8000000-0000-4000-a000-000000000003'''
\set shelf  '''a8000000-0000-4000-a000-000000000004'''
\set bin    '''a8000000-0000-4000-a000-000000000005'''
\set den    '''a8000000-0000-4000-a000-000000000006'''
\set thing  '''a8000000-0000-4000-a000-000000000007'''
\set hooks  '''a8000000-0000-4000-a000-000000000008'''

update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :jordan);
create function pg_temp.at(p_id uuid) returns text language sql security definer as $$
  select concat_ws(' ', l.kind, p.name, 'floor', coalesce(l.floor_number::text, '-'),
    'at', coalesce(l.map_x::text, '-'), 'size', l.map_width, l.map_depth, l.map_door,
    jsonb_array_length(l.map_cutouts))
  from public.locations l join public.locations p on p.id = l.parent_id where l.id = p_id $$;
-- All that is in the crawlspace, as it is stored.
create function pg_temp.inside() returns jsonb language sql security definer as $$
  select jsonb_build_array(
    (select jsonb_agg(to_jsonb(l) - 'updated_at' order by l.id) from public.locations l
      where l.id in ('a8000000-0000-4000-a000-000000000004', 'a8000000-0000-4000-a000-000000000005')),
    (select to_jsonb(i) from public.items i where i.id = 'a8000000-0000-4000-a000-000000000007')) $$;
create temp table before (inside jsonb);
grant all on before to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:main, 'floor', 'Main', :home);
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'A-1', :crawl);
select public.add_own_place(:bin, 'bin', 'B-001', :shelf);
select public.add_own_things(:crawl, format('[{"id": "%s", "title": "Tent", "size": "large"}]', :thing)::jsonb);
select public.save_shelf(:shelf, 2, 10, format('[{"id": "%s", "level": 2, "slot": 3}]', :bin)::jsonb);
select public.save_map(:crawl, 360, 264, 'left', jsonb_build_array(
  jsonb_build_object('id', :shelf, 'x', 0, 'y', 0, 'width', 24, 'depth', 200)),
  '[{"x": 240, "y": 0, "width": 120, "depth": 100}]');
select public.save_map(:home, 600, 600, null, jsonb_build_array(
  jsonb_build_object('id', :crawl, 'x', 12, 'y', 0, 'width', 360, 'depth', 264)));
select is(pg_temp.at(:crawl), 'locker House floor - at 12 size 360 264 left 1', 'an area with a map of its own');
insert into before select pg_temp.inside();

select lives_ok(format($$ select public.change_own_place_kind(%L, 'floor') $$, :crawl), 'it becomes a floor');
select is(pg_temp.at(:crawl), 'floor House floor 2 at - size 360 264 left 1', 'on top, with its size, door and cut out corner');
select is(pg_temp.inside(), (select inside from before), 'and what is in it did not change');
select lives_ok(format($$ select public.change_own_place_kind(%L, 'floor') $$, :crawl), 'sending it twice');
select is(pg_temp.at(:crawl), 'floor House floor 2 at - size 360 264 left 1', 'does it once');
select public.move_own_floor(:crawl, false);
select is(pg_temp.at(:crawl), 'floor House floor 1 at - size 360 264 left 1', 'it goes down like any floor');

select lives_ok(format($$ select public.add_own_place(%L, 'shelf', 'Hooks', %L) $$, :hooks, :crawl), 'a floor takes a new shelf');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'shelf', 'Loose', %L) $$, :home), '23514', null, 'a whole place does not');
select lives_ok($$ select public.save_map('a8000000-0000-4000-a000-000000000003', 360, 264, 'left', jsonb_build_array(
  jsonb_build_object('id', 'a8000000-0000-4000-a000-000000000004', 'x', 6, 'y', 0, 'width', 24, 'depth', 200)),
  '[{"x": 240, "y": 0, "width": 120, "depth": 100}]') $$, 'and its map can still be arranged');

-- Back again.
select public.add_own_place(:den, 'locker', 'Den', :crawl);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :crawl), '22023',
  'There are areas on Crawlspace. Move those first.', 'an area cannot be in an area');
select public.change_own_place_kind(:den, 'floor');
select is(pg_temp.at(:den), 'floor House floor 3 at - size', 'an area on a floor becomes a floor of the whole place');
select lives_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :crawl), 'a floor becomes an area');
select is(pg_temp.at(:crawl), 'locker House floor - at - size 360 264 left 1', 'with its map');

select throws_ok(format($$ select public.change_own_place_kind(%L, 'floor') $$, :shelf), '22023', null, 'a shelf does not become a floor');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :crawl), '22023', null, 'nor an area with a shelf in it a bin');
select throws_ok(format($$ select public.change_own_place_kind(%L, null) $$, :crawl), '22023', null, 'nor nothing');

-- The free plan: a floor does not become one area too many.
reset role;
update public.profiles set home_unlimited = false where id = :maya;
update public.settings set free_rooms = 1;
select tests.act_as(:maya);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :main), 'P0001',
  'The free plan has 1 room', 'the free plan has as many areas as before');
select lives_ok(format($$ select public.change_own_place_kind(%L, 'floor') $$, :crawl), 'an area becomes a floor on it');

select tests.act_as(:jordan);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :crawl), '42501', null, 'not somebody else''s');
select tests.act_as(:admin);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :crawl), '42501', null, 'nor for an admin');

select * from finish();
rollback;
