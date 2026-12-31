-- A shelf, bin or area at home that was added as the wrong one becomes another, with what is in it.
begin;
select no_plan();

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a9000000-0000-4000-a000-000000000001'''
\set crawl  '''a9000000-0000-4000-a000-000000000002'''
\set shelf  '''a9000000-0000-4000-a000-000000000003'''
\set box    '''a9000000-0000-4000-a000-000000000004'''
\set bin    '''a9000000-0000-4000-a000-000000000005'''
\set loose  '''a9000000-0000-4000-a000-000000000006'''
\set mug    '''a9000000-0000-4000-a000-000000000007'''
\set sofa   '''a9000000-0000-4000-a000-000000000008'''

update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :jordan);
insert into public.labels (code) values ('22223333');
create function pg_temp.at(p_id uuid) returns text language sql security definer as $$
  select concat_ws(' ', l.kind, 'in', p.name, 'at', coalesce(l.map_x::text, '-'), 'drawn', l.map_width, l.map_depth,
    'size', coalesce(l.size_width::text, '-'), l.size_depth, l.size_height, 'levels', coalesce(l.shelf_levels::text, '-'),
    'level', coalesce(l.bin_level::text, '-'))
  from public.locations l join public.locations p on p.id = l.parent_id where l.id = p_id $$;
create function pg_temp.label() returns text language sql security definer as $$
  select concat_ws(' ', target_type, target_id, retired_at) from public.labels where code = '22223333' $$;
create function pg_temp.mug() returns uuid language sql security definer as $$
  select location_id from public.items where id = 'a9000000-0000-4000-a000-000000000007' $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'A-1', :crawl);
select public.add_own_place(:bin, 'bin', 'B-001', :shelf);
select public.add_own_place(:box, 'shelf', 'Coffee box', :crawl, '22223333');
select public.add_own_place(:loose, 'bin', 'Loose', :home);
select public.add_own_things(:box, format('[{"id": "%s", "title": "Mug"}, {"id": "%s", "title": "Sofa", "size": "oversized"}]', :mug, :sofa)::jsonb);
select public.set_place_size(:box, 20, 12, 18);
select public.save_shelf(:shelf, 2, 10, format('[{"id": "%s", "level": 2, "slot": 3}]', :bin)::jsonb);
select public.save_map(:crawl, 360, 264, null, jsonb_build_array(
  jsonb_build_object('id', :box, 'x', 30, 'y', 0, 'width', 20, 'depth', 12)), '[]');

-- A shelf into a bin.
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :box), '22023',
  'Something in Coffee box is marked as too big for a bin. Move it, or change its size first.', 'not with a sofa on it');
select public.move_own_thing(:sofa, :crawl);
select lives_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :box), 'a shelf becomes a bin');
select lives_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :box), 'sending it twice');
select is(pg_temp.at(:box), 'bin in Crawlspace at 30 drawn 20 12 size 20 12 18 levels - level -', 'where it was, as big as it was');
select is(pg_temp.label(), 'bin ' || :box, 'its label is a bin''s');
select is(pg_temp.mug(), :box::uuid, 'and the mug is in it');
select is(public.lookup_label('22223333') ->> 'target_type', 'bin', 'scanning it finds the bin');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :shelf), '22023',
  'There are other places in A-1. Move those first.', 'a shelf with a bin on it does not');

-- Into an area: beside the one it was in.
select public.change_own_place_kind(:box, 'locker');
select is(pg_temp.at(:box), 'locker in House at - drawn 20 12 size - 18 levels - level -', 'an area in the house');
select is(pg_temp.label(), 'room ' || :box, 'with its label');
select is(pg_temp.mug(), :box::uuid, 'and the mug');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'shelf') $$, :box), '22023',
  'A locker goes in an area or on a floor. Move Coffee box there first.', 'no shelf straight in the house');
select public.change_own_place_kind(:box, 'bin');
select is(pg_temp.at(:box), 'bin in House at - drawn 20 12 size 20 12 18 levels - level -', 'back to a bin');

-- A shelf with bins on it into an area, and back.
select public.change_own_place_kind(:shelf, 'locker');
select is(pg_temp.at(:shelf), 'locker in House at - drawn size - levels - level -', 'its levels are gone');
select is(pg_temp.at(:bin), 'bin in A-1 at - drawn size - levels - level -', 'and the bin is in it, on no level');
select public.change_own_place_kind(:bin, 'shelf');
select is(pg_temp.at(:bin), 'shelf in A-1 at - drawn size - levels - level -', 'a bin becomes a shelf');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :shelf), '22023', null, 'an area with a shelf is no bin');

-- What does not go.
select throws_ok(format($$ select public.change_own_place_kind(%L, 'floor') $$, :loose), '22023', null, 'a bin is no floor');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'spot') $$, :loose), '22023', null, 'nor a spot');
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :home), '22023', null, 'nor a house a bin');
select public.share_own_place(:crawl, true);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'bin') $$, :crawl), '22023', null, 'nor a shared area in a private house');

-- The free plan.
reset role;
update public.profiles set home_unlimited = false where id = :maya;
update public.settings set free_rooms = 1;
select tests.act_as(:maya);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :loose), 'P0001',
  'The free plan has 1 room', 'has as many areas as before');

-- A bin that belongs to one person.
reset role;
update public.locations set shared = true where id in (:home, :loose);
update public.locations set belongs_to = :maya where id = :loose;
select tests.act_as(:maya);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :loose), '22023',
  'Loose belongs to one person, and only a bin can. Give it back to the team first.', 'stays a bin');

select tests.act_as(:jordan);
select throws_ok(format($$ select public.change_own_place_kind(%L, 'locker') $$, :loose), '42501', null, 'not somebody else''s');

select * from finish();
rollback;
