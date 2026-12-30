-- A bin at home to another level of its shelf, and to a level of another one.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a7400000-0000-4000-a000-000000000001'''
\set area   '''a7400000-0000-4000-a000-000000000002'''
\set one    '''a7400000-0000-4000-a000-000000000003'''
\set two    '''a7400000-0000-4000-a000-000000000004'''
\set plain  '''a7400000-0000-4000-a000-000000000005'''
\set bin    '''a7400000-0000-4000-a000-000000000006'''
\set other  '''a7400000-0000-4000-a000-000000000007'''

update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :jordan);
create function pg_temp.at(p_id uuid) returns text language sql security definer as $$
  select format('%s %s/%s', p.name, l.bin_level, l.bin_slot)
  from public.locations l join public.locations p on p.id = l.parent_id where l.id = p_id $$;
create function pg_temp.moves() returns bigint language sql security definer as $$
  select count(*) from public.scan_events
  where subject_location_id = 'a7400000-0000-4000-a000-000000000006' and action = 'bin_moved' $$;
create function pg_temp.put(p_shelf uuid, p_level int, p_slot int) returns void language sql as $$
  select public.place_own_bin('a7400000-0000-4000-a000-000000000006', p_shelf, 2,
    jsonb_build_array(jsonb_build_object(
      'id', 'a7400000-0000-4000-a000-000000000006', 'level', p_level, 'slot', p_slot))) $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:area, 'locker', 'Den', :home);
select public.add_own_place(:one, 'shelf', 'One', :area);
select public.add_own_place(:two, 'shelf', 'Two', :area);
select public.add_own_place(:plain, 'shelf', 'Plain', :area);
select public.add_own_place(:bin, 'bin', 'Bin 1', :one);
select public.add_own_place(:other, 'bin', 'Bin 2', :one);
select public.save_shelf(:one, 2, 2, format('[{"id": "%s", "level": 1, "slot": 1}]', :bin)::jsonb);
select public.save_shelf(:two, 3, 1, '[]');

select public.place_own_bin(:bin, :one, 2, format(
  '[{"id": "%s", "level": 2, "slot": 1}, {"id": "%s", "level": 1, "slot": 2}]', :bin, :other)::jsonb);
select is(pg_temp.at(:bin), 'One 2/1', 'it goes up a level of its own shelf');
select is(pg_temp.at(:other), 'One 1/2', 'and the other bin is where it was shown');
select is(pg_temp.moves(), 0::bigint, 'which is not a move to another place');

select pg_temp.put(:two, 3, 2);
select is(pg_temp.at(:bin), 'Two 3/2', 'it goes to a level of another shelf');
select is(pg_temp.moves(), 1::bigint, 'and that is in its history');

select throws_ok(format($$ select pg_temp.put(%L, 3, 1) $$, :one), '22023', null, 'not to a level that is not there');
select is(pg_temp.at(:bin), 'Two 3/2', 'and then it has not moved at all');
select throws_ok(format($$ select pg_temp.put(%L, 1, 1) $$, :plain), '22023', null, 'nor on a shelf without levels');
select throws_ok(format($$ select public.place_own_bin(%L, %L, 2, '[]') $$, :bin, :one), '22023', null,
  'its own place has to be said');

select tests.act_as(:jordan);
select throws_ok(format($$ select pg_temp.put(%L, 1, 1) $$, :one), '42501', null, 'not somebody else''s bin');
select tests.act_as(:admin);
select throws_ok(format($$ select pg_temp.put(%L, 1, 1) $$, :one), '42501', null, 'nor for an admin');

select * from finish();
rollback;
