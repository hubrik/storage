-- Floors, between a site and its lockers.
begin;
select plan(18);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set region '''10000000-0000-4000-a000-000000000001'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set lockb  '''10000000-0000-4000-a000-0000000000b0'''
\set b1     '''10000000-0000-4000-a000-0000000000b1'''
\set main   '''20000000-0000-4000-a000-0000000000f1'''
\set up     '''20000000-0000-4000-a000-0000000000f2'''
\set other  '''20000000-0000-4000-a000-0000000000f3'''

select tests.act_as(:staff);
select lives_ok(format($$ insert into public.locations (id, parent_id, kind, name) values
  (%L, %L, 'floor', 'Main floor') $$, :main, :site), 'staff add a floor to a site');
insert into public.locations (id, parent_id, kind, name) values (:up, :site, 'floor', 'Upstairs');
select results_eq($$ select floor_number::int from public.locations where kind = 'floor' order by name $$,
  $$ values (1), (2) $$, 'each new floor goes on top');
select lives_ok(format($$ update public.locations set floor_number = 0 where id = %L $$, :up),
  'staff can say it is below');
select throws_ok(format($$ update public.locations set floor_number = 1 where id = %L $$, :lockb),
  '23514', null, 'a locker has no floor number');
select throws_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'floor', 'X') $$, :lockb),
  '23514', null, 'a locker has no floors');
select throws_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'shelf', 'X') $$, :main),
  '23514', null, 'a shelf still goes in a locker');
select lives_ok(format($$ insert into public.locations (parent_id, kind, name) values
  (%L, 'locker', 'Locker B'), (%L, 'spot', 'F-1'), (%L, 'bin', 'X-1') $$, :up, :up, :up),
  'a floor holds lockers, spots and bins, and two floors can have a Locker B');

select lives_ok(format($$ select public.save_map(%L, 600, 300, 'left', '[]') $$, :site), 'a site has a plan');
select lives_ok(format($$ select public.save_map(%L, 600, 300, 'left', '[]') $$, :main), 'and so does a floor');
select lives_ok(format($$ select public.set_floor(%L, %L) $$, :lockb, :main), 'staff put a locker on a floor');
select is((select p ->> 'parent_id' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'id' = :lockb),
  :main, 'the map shows it there');
select is((select p ->> 'floor' from jsonb_array_elements(public.site_map(:site)) p where p ->> 'id' = :main),
  '1', 'and the order of the floors');
select throws_ok(format($$ select public.set_floor(%L, %L) $$, :b1, :main),
  '22023', null, 'a shelf does not move this way');
select throws_ok(format($$ select public.move_item((select id from public.items where status = 'stored' limit 1), %L) $$, :main),
  '22023', 'Put the item in a bin, on a shelf or in a spot', 'a thing is never just on a floor');

select tests.reset_role();
insert into public.locations (id, parent_id, kind, name)
values ('20000000-0000-4000-a000-0000000000e0', :region, 'site', 'Another unit');
insert into public.locations (id, parent_id, kind, name)
values (:other, '20000000-0000-4000-a000-0000000000e0', 'floor', 'Main floor');
select is((select private.item_site(id) from public.items i where i.location_id in
    (select id from public.locations where parent_id in (select id from public.locations where parent_id = :lockb)) limit 1),
  private.item_site((select id from public.items where location_id =
    (select id from public.locations where name = 'O-2'))),
  'things on a floor are still at the site');

select tests.act_as(:staff);
select throws_ok(format($$ select public.set_floor(%L, %L) $$, :lockb, :other),
  '22023', 'Pick a floor of the same site', 'a locker does not leave its site');
select lives_ok(format($$ select public.set_floor(%L, %L) $$, :lockb, :site), 'it can come off the floor again');
select tests.act_as(:maya);
select throws_ok(format($$ select public.set_floor(%L, %L) $$, :lockb, :main),
  '42501', null, 'a customer cannot move a locker');

select * from finish();
rollback;
