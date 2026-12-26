-- A size and a picture for every place, ours and those at a customer's home.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set room   '''a1000000-0000-4000-a000-000000000002'''
\set shelf  '''a1000000-0000-4000-a000-000000000003'''
\set bin    '''a1000000-0000-4000-a000-000000000004'''
\set bin2   '''a1000000-0000-4000-a000-000000000005'''

create function pg_temp.at(p_name text) returns uuid language sql security definer as $$
  select id from public.locations where name = p_name and owner_id is null $$;
create function pg_temp.sizes(p_id uuid) returns text language sql security definer as $$
  select concat_ws(' ', coalesce(size_width::text, '-'), coalesce(size_depth::text, '-'), coalesce(size_height::text, '-'),
    'map', coalesce(map_width::text, '-'), coalesce(map_depth::text, '-'), 'at', coalesce(map_x::text, '-'), coalesce(map_y::text, '-'))
  from public.locations where id = p_id $$;
create function pg_temp.member() returns uuid language sql security definer as $$
  select id from public.team_members where member_id = '00000000-0000-4000-a000-000000000012' $$;
grant execute on all functions in schema pg_temp to authenticated;
update public.profiles set home_unlimited = true, own_places = true where id = :maya;

-- At home ----------------------------------------------------------------------------------------
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:room, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'Left shelf', :room);
select public.add_own_place(:bin, 'bin', 'Bin 1', :shelf);
select public.add_own_place(:bin2, 'bin', 'Bin 2', :shelf);

select lives_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, :bin), 'she measures a bin');
select is((select array[width, depth, height] from public.own_places() where id = :bin), array[24, 18, 12], 'and reads it back');
select lives_ok(format($$ select public.set_place_size(%L, p_height => 14) $$, :bin2), 'only the height is fine');
select throws_ok(format($$ select public.set_place_size(%L, 24) $$, :bin), '22023', 'Give both the width and the depth', 'only the width is not');
select throws_ok(format($$ select public.set_place_size(%L, 24, 0, 12) $$, :bin), '22023', null, 'nor nothing deep');
select throws_ok(format($$ select public.set_place_size(%L, 24, 18, 12001) $$, :bin), '22023', null, 'nor a tower');
select lives_ok(format($$ select public.set_place_size(%L) $$, :bin2), 'a size can be cleared');
select is((select array[width, depth, height] from public.own_places() where id = :bin2), array[null, null, null]::integer[], 'and is gone');

-- A room's width and depth are the ones on the map.
select lives_ok(format($$ select public.set_place_size(%L, 200, 100, 48) $$, :room), 'she measures the room');
select is(pg_temp.sizes(:room), '- - 48 map 200 100 at - -', 'which the map uses');
select is((select array[width, depth, height] from public.own_places() where id = :room), array[200, 100, 48], 'and she reads back');
select throws_ok(format($$ select public.set_place_size(%L, 6, 100) $$, :room), '22023', null, 'not a room of half a foot');

-- The map follows the size of a shelf.
select public.save_map(:room, 200, 100, null, jsonb_build_array(
  jsonb_build_object('id', :shelf, 'x', 180, 'y', 40, 'width', 18, 'depth', 48)));
select lives_ok(format($$ select public.set_place_size(%L, 60, 24, 72) $$, :shelf), 'she measures a shelf that is turned on the map');
select is(pg_temp.sizes(:shelf), '60 24 72 map 24 60 at 176 40', 'it stays turned, and inside the room');
select lives_ok(format($$ select public.set_place_size(%L, 60, 24, 80) $$, :shelf), 'a new height');
select is(pg_temp.sizes(:shelf), '60 24 80 map 24 60 at 176 40', 'moves nothing');
select lives_ok(format($$ select public.set_place_size(%L, 300, 24, 80) $$, :shelf), 'one longer than the room');
select is(pg_temp.sizes(:shelf), '300 24 80 map 24 60 at 176 40', 'is drawn as it was');
select throws_ok(format($$ select public.set_place_size(%L, 190, 100, 48) $$, :room), '22023',
  'Left shelf would be outside the room. Move it on the map first.', 'a room does not shrink away from its shelf');
select lives_ok(format($$ select public.set_place_size(%L, 200, 100, 50) $$, :room), 'its height can change');
select public.save_map(:room, 200, 100, null, '[]', '[{"x":0,"y":0,"width":20,"depth":20}]');
select throws_ok(format($$ select public.set_place_size(%L, 220, 100, 48) $$, :room), '22023', null, 'one with a corner cut out changes on the map');
select lives_ok(format($$ select public.set_place_size(%L, 200, 100, 49) $$, :room), 'but not its height');

-- Pictures ---------------------------------------------------------------------------------------
select throws_ok(format($$ select public.set_place_photo(%1$L, %1$L || '/a.jpg') $$, :bin), '22023', null, 'a picture that was not sent is refused');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %1$L || '/a.jpg'), ('place-photos', %1$L || '/b.jpg') $$, :bin), 'she sends two');
select throws_ok(format($$ select public.set_place_photo(%L, %L || '/a.jpg') $$, :shelf, :bin), '22023', null, 'one of the bin is not one of the shelf');
select is(public.set_place_photo(:bin, :bin || '/a.jpg'), null, 'the bin gets one');
select is((select photo_path from public.own_places() where id = :bin), :bin || '/a.jpg', 'and she reads it back');
select is(public.set_place_photo(:bin, :bin || '/b.jpg'), :bin || '/a.jpg', 'another one replaces it, and it says which to remove');
select is(public.set_place_photo(:bin, :bin || '/b.jpg'), null, 'sent twice nothing is removed');
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 2, 'she sees her pictures');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %L || '/a.jpg') $$, pg_temp.at('B-02')), '42501', null, 'none of ours');
select throws_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, pg_temp.at('B-02')), '42501', null, 'nor a size');
select throws_ok(format($$ select public.set_place_photo(%L) $$, pg_temp.at('B-02')), '42501', null, 'nor takes ours off');
select throws_ok(format($$ update public.locations set photo_path = null where id = %L $$, :bin), '42501', null, 'and never writes the table');

-- Nobody else, unless they are on her team.
select tests.act_as(:jordan);
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 0, 'Jordan sees none');
select throws_ok(format($$ select public.set_place_size(%L, 1, 1, 1) $$, :bin), '42501', null, 'and measures nothing');
select tests.reset_role();
insert into public.team_members (owner_id, member_id, joined_at, email, role, everything)
select :maya, :jordan, now(), email, 'view', false from public.profiles where id = :jordan;
insert into public.team_member_spaces (team_member_id, location_id) values (pg_temp.member(), :shelf);
select tests.act_as(:jordan);
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 0, 'with only the shelf, not the picture of the bin');
select tests.reset_role();
update public.team_member_spaces set location_id = :bin;
select tests.act_as(:jordan);
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 2, 'with the bin he does');
select throws_ok(format($$ select public.set_place_photo(%L) $$, :bin), '42501', null, 'but he only looks');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %L || '/c.jpg') $$, :bin), '42501', null, 'and sends nothing');

-- Our own places ---------------------------------------------------------------------------------
select tests.act_as(:staff);
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 0, 'staff see no picture of a home');
select throws_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, :bin), '42501', null, 'and measure nothing there');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %L || '/s.jpg') $$, :bin), '42501', null, 'and send nothing');
select lives_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, pg_temp.at('B-02')), 'they measure one of our bins');
select is((select array[size_width, size_depth, size_height] from public.locations where id = pg_temp.at('B-02')), array[24, 18, 12], 'and read it');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %L || '/a.jpg') $$, pg_temp.at('B-02')), 'and send a picture');
select lives_ok(format($$ select public.set_place_photo(%1$L, %1$L || '/a.jpg') $$, pg_temp.at('B-02')), 'and use it');
select throws_ok(format($$ select public.set_place_size(id, 24, 18, 12) from public.locations where kind = 'region' $$), 'P0002', null, 'a region has no size');
select throws_ok($$ select public.set_place_size(gen_random_uuid(), 24, 18, 12) $$, 'P0002', null, 'nor something that is not there');
select throws_ok(format($$ update public.locations set size_height = 1 where id = %L $$, pg_temp.at('B-02')), '42501', null, 'only through the function');
select tests.act_as(:driver);
select throws_ok(format($$ select public.set_place_size(%L, 1, 1, 1) $$, pg_temp.at('B-02')), '42501', null, 'a driver does not');
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 0, 'and sees no pictures');
-- Maya has things in some of our bins. The pictures of our places stay with us.
select tests.act_as(:maya);
select is((select count(*)::int from storage.objects where bucket_id = 'place-photos'), 2, 'a customer sees only her own');

select * from finish();
rollback;
