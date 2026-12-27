-- The order of the floors in a customer's own place, and the levels of their shelves.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a7000000-0000-4000-a000-000000000001'''
\set main   '''a7000000-0000-4000-a000-000000000002'''
\set upper  '''a7000000-0000-4000-a000-000000000003'''
\set cellar '''a7000000-0000-4000-a000-000000000004'''
\set area   '''a7000000-0000-4000-a000-000000000005'''
\set shelf  '''a7000000-0000-4000-a000-000000000006'''
\set bin    '''a7000000-0000-4000-a000-000000000007'''

update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :jordan);
create function pg_temp.floors() returns text language sql as $$
  select string_agg(name, ', ' order by floor desc) from public.own_places() where kind = 'floor' $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:main, 'floor', 'Main', :home);
select public.add_own_place(:upper, 'floor', 'Upstairs', :home);
select public.add_own_place(:cellar, 'floor', 'Basement', :home);
select is(pg_temp.floors(), 'Basement, Upstairs, Main', 'a new floor goes on top');
select lives_ok(format($$ select public.move_own_floor(%L, false) $$, :cellar), 'the basement goes down');
select is(pg_temp.floors(), 'Upstairs, Basement, Main', 'one floor');
select public.move_own_floor(:cellar, false);
select public.move_own_floor(:cellar, false);
select is(pg_temp.floors(), 'Upstairs, Main, Basement', 'and no further than the bottom');
select public.move_own_floor(:main, true);
select is(pg_temp.floors(), 'Main, Upstairs, Basement', 'a floor goes up too');
select throws_ok(format($$ select public.move_own_floor(%L, true) $$, :home), '22023', null, 'a whole place does not');

select public.add_own_place(:area, 'locker', 'Den', :main);
select public.add_own_place(:shelf, 'shelf', 'Shelf 1', :area);
select public.add_own_place(:bin, 'bin', 'Bin 1', :shelf);
select public.save_shelf(:shelf, 3, 2, format('[{"id": "%s", "level": 2, "slot": 1}]', :bin)::jsonb);
select results_eq(
  format($$ select levels::int, slots::int from public.own_places() where id = %L $$, :shelf),
  $$ values (3, 2) $$, 'a shelf says how many levels it has');
select results_eq(
  format($$ select level::int, slot::int from public.own_places() where id = %L $$, :bin),
  $$ values (2, 1) $$, 'and a bin which one it is on');

select tests.act_as(:jordan);
select throws_ok(format($$ select public.move_own_floor(%L, true) $$, :cellar), '42501', null, 'not somebody else''s floor');
select tests.act_as(:admin);
select throws_ok(format($$ select public.move_own_floor(%L, true) $$, :cellar), '42501', null, 'nor for an admin');

select * from finish();
rollback;
