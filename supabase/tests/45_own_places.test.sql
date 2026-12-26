-- Own places: a customer's garage or basement. Only they and their team see and change what is in one.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set nelson '''10000000-0000-4000-a000-000000000002'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set room   '''a1000000-0000-4000-a000-000000000002'''
\set shelf  '''a1000000-0000-4000-a000-000000000003'''
\set bin    '''a1000000-0000-4000-a000-000000000004'''
\set bin2   '''a1000000-0000-4000-a000-000000000005'''
\set cabin  '''a1000000-0000-4000-a000-000000000006'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set skis   '''a2000000-0000-4000-a000-000000000002'''

insert into public.labels (code) values ('PKHME222'), ('PKHME223'), ('PKHME224'), ('PKHME225'), ('PKHME226');
create function pg_temp.owner_of(p_id uuid) returns uuid language sql security definer as $$ select owner_id from public.locations where id = p_id $$;
create function pg_temp.money() returns bigint language sql security definer as $$
  select (select count(*) from public.ledger_entries) + (select count(*) from public.rentals)
    + (select count(*) from public.notifications) + (select count(*) from public.emails) $$;
create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null order by invited_at desc limit 1 $$;
create function pg_temp.team(p_role text, p_everything boolean, p_place uuid) returns void language sql security definer as $$
  update public.team_members set role = p_role::public.team_role, everything = p_everything where removed_at is null;
  delete from public.team_member_spaces;
  insert into public.team_member_spaces (team_member_id, location_id) select pg_temp.seat(), p_place where p_place is not null $$;
grant execute on all functions in schema pg_temp to authenticated;
create temporary table before on commit drop as select pg_temp.money() as money;
grant select on before to authenticated;

-- Who may ----------------------------------------------------------------------------------------
select tests.act_as(:maya);
select throws_ok(format($$ select public.add_own_place(%L, 'site', 'Home') $$, :home), '42501', null, 'not until it is switched on');
select throws_ok($$ select public.make_own_labels(8) $$, '42501', null, 'nor labels');
select throws_ok(format($$ select public.set_own_places(%L, true) $$, :maya), '42501', null, 'which she cannot do herself');
select throws_ok($$ update public.profiles set own_places = true $$, '42501', null, 'in any way');
select tests.act_as(:staff);
select throws_ok(format($$ select public.set_own_places(%L, true) $$, :maya), '42501', null, 'staff cannot either');
select tests.act_as(:admin);
select lives_ok(format($$ select public.set_own_places(%L, true) $$, :maya), 'an admin can');
select throws_ok(format($$ select public.set_own_places(%L, true) $$, :staff), 'P0002', null, 'for customers only');
select throws_ok(format($$ select public.add_own_place(%L, 'site', 'Mine') $$, :home), '42501', null, 'an admin has no own places');

-- Adding places ----------------------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.add_own_place(%L, 'site', '  Home ') $$, :home), 'Maya adds her home');
select lives_ok(format($$ select public.add_own_place(%L, 'site', 'Home') $$, :home), 'sent twice it is added once');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'site', 'home') $$, '23505', null, 'not two of the same name');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'site', ' ') $$, '22023', null, 'nor without one');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'region', 'X') $$, '22023', null, 'nor a region');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'bin', 'X') $$, '22023', null, 'nor a bin in nothing');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'locker', 'X', %L) $$, :nelson), '42501', null, 'nor a room at ours');
select public.add_own_place(:room, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'Left shelf', :room);
select public.add_own_place(:bin, 'bin', 'Bin 1', :shelf, 'PKHME222');
select public.add_own_place(:bin2, 'bin', 'Bin 2', :shelf);
select is(pg_temp.owner_of(:bin), :maya, 'what is inside is hers too');
select set_eq($$ select kind::text, name, label, things from public.own_places() $$,
  $$ values ('site', 'Home', null, 0), ('locker', 'Crawlspace', null, 0), ('shelf', 'Left shelf', null, 0),
    ('bin', 'Bin 1', 'PKHME222', 0), ('bin', 'Bin 2', null, 0) $$, 'she sees it all');
select throws_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'bin', 'X') $$, :shelf), '42501', null, 'but never writes the table');
select throws_ok(format($$ update public.locations set owner_id = %L $$, :maya), '42501', null, 'or takes ours');

-- Things and labels ------------------------------------------------------------------------------
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]') $$, :bin2),
  'P0001', 'Put a label on Bin 2 first', 'nothing goes in a bin without a label');
select lives_ok(format($$ select public.label_own('PKHME223', 'bin', %L) $$, :bin2), 'so it gets one');
select throws_ok(format($$ select public.label_own('PKHME222', 'bin', %L) $$, :bin2), '23505', null, 'one that is in use is refused');
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp","size":"small","brand":"Ikea"}]') $$, :bin), 'a lamp goes in');
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]') $$, :bin), 'once');
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000002","title":"Skis","size":"oversized"}]') $$, :room), 'skis stand in the room');
select is((select count(*)::int from public.items where in_own_place), 2, 'two things');
select is((select brand from public.items where id = :lamp), 'Ikea', 'with the make');
select is((select label_id from public.items where id = :skis), null, 'the skis wait for a label');
select lives_ok(format($$ select public.label_own('PKHME224', 'item', %L) $$, :skis), 'and get one');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :skis, :bin), '22023', null, 'they do not fit a bin');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :lamp, :bin2), 'the lamp moves');
select is((select string_agg(action::text, ',' order by action::text) from public.scan_events where item_id = :lamp), 'created,item_moved', 'and its history says so');
select throws_ok(format($$ select public.move_own_thing(id, %L) from public.items where title = 'Stand mixer' $$, :bin), '22023', null, 'what we store does not move there by itself');
select throws_ok(format($$ select public.move_own_thing(%L, (select id from public.locations where name = 'B-02')) $$, :lamp), '42501', null, 'nor hers into our bin');
select lives_ok(format($$ select public.update_my_item(%L, 'Desk lamp', 'Green') $$, :lamp), 'she renames it as any thing');
select lives_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%1$L, %1$L || '/a.jpg', 'customer_pre') $$, :lamp), 'and adds a photo');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('item-photos', %L || '/a.jpg') $$, :lamp), 'with its file');
select throws_ok(format($$ select public.sell_item(%L, 5000, 4000) $$, :lamp), '22023', null, 'we do not sell from her home');
select is(pg_temp.money(), (select money from before), 'no fee, no rent, no message');

-- Labels she prints, and scanning ----------------------------------------------------------------
select throws_ok($$ select public.make_own_labels(101) $$, '22023', null, 'a hundred labels at a time');
select lives_ok($$ select public.make_own_labels(30) $$, 'she prints thirty');
select is((select count(*)::int from public.labels where batch_id is not null), 30, 'and can read them to print');
select is(public.lookup_label('PKHME223') - 'code' - 'path' - 'target_id' - 'item_id' - 'title' - 'status',
  '{"found": true, "bound": true, "own_place": true, "target_type": "bin", "location_name": "Bin 2", "item_count": 1}'::jsonb, 'a scan says what bin it is');
select is(jsonb_path_query_array(public.lookup_label('PKHME224') -> 'path', '$[*].name'), '["Crawlspace", "Home"]'::jsonb, 'and where the skis are');

-- The map ----------------------------------------------------------------------------------------
select is(jsonb_array_length(public.site_map(:home)), 5, 'she sees the map of her home');
select lives_ok(format($$ select public.save_map(%L, 200, 100, null, jsonb_build_array(
  jsonb_build_object('id', %L, 'x', 0, 'y', 0, 'width', 48, 'depth', 18))) $$, :room, :shelf), 'and draws it');
select lives_ok(format($$ select public.save_shelf(%L, 2, 2, '[]') $$, :shelf), 'the shelf''s levels too');
select throws_ok(format($$ select public.save_map(%L, 200, 100, null, '[]') $$, :nelson), '42501', null, 'not ours');

-- Moving, renaming, removing ---------------------------------------------------------------------
select public.add_own_place(:cabin, 'site', 'Cabin');
select throws_ok(format($$ select public.move_own_place(%L, %L) $$, :cabin, :home), '22023', null, 'a place does not go in a place');
select throws_ok(format($$ select public.move_own_place(%L, %L) $$, :shelf, :cabin), null, null, 'a shelf needs a room');
select lives_ok(format($$ select public.move_own_place(%L, %L) $$, :bin2, :cabin), 'the bin goes to the cabin');
select is((select string_agg(action::text, ',' order by action::text) from public.scan_events where item_id = :lamp), 'created,item_moved,moved_with_bin', 'with the lamp');
select lives_ok(format($$ select public.rename_own_place(%L, 'Lake cabin') $$, :cabin), 'the cabin is renamed');
select throws_ok(format($$ select public.remove_own_place(%L) $$, :cabin), '22023', 'There are still things in Lake cabin. Move or remove them first.', 'and stays while there is a lamp');
select lives_ok(format($$ select public.add_own_place(gen_random_uuid(), 'site', 'Place ' || n) from generate_series(3, 5) n $$), 'five places');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'site', 'Place 6') $$, 'P0001', null, 'not six');
select lives_ok($$ select public.remove_own_place((select id from public.locations where name = 'Place 5')) $$, 'an empty one goes');
select is((select count(*)::int from public.locations where name = 'Place 5'), 0, 'out of sight');
select lives_ok($$ select public.add_own_place(gen_random_uuid(), 'site', 'Place 5') $$, 'and its name is free again');
select lives_ok(format($$ select public.remove_own_place(%L) $$, :bin), 'an empty bin goes');
select is((public.lookup_label('PKHME222') ->> 'bound')::boolean, false, 'and its label is retired');

-- Another customer -------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((select count(*)::int from public.own_places(:maya)), 0, 'Jordan sees none of it');
select is((select count(*)::int from public.locations where owner_id is not null) + (select count(*)::int from public.items where in_own_place)
  + (select count(*)::int from public.label_batches) + jsonb_array_length(public.site_map(:home)), 0, 'in any table');
select is(public.lookup_label('PKHME223') - 'code', '{"found": true, "bound": true}'::jsonb, 'a label says nothing');
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-0000000000aa","title":"X"}]') $$, :bin2), '42501', null, 'nothing goes in');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :lamp, :room), '42501', null, 'or moves');
select throws_ok(format($$ select public.remove_own_thing(%L) $$, :lamp), '42501', null, 'or goes');
select throws_ok(format($$ select public.rename_own_place(%L, 'X') $$, :home), '42501', null, 'or is renamed');
select throws_ok(format($$ select public.remove_own_place(%L) $$, :home), '42501', null, 'or removed');
select throws_ok(format($$ select public.move_own_place(%L, %L) $$, :bin2, :room), '42501', null, 'or moved');
select throws_ok(format($$ select public.label_own('PKHME225', 'bin', %L) $$, :bin2), '42501', null, 'or labelled');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'site', 'X', null, null, %L) $$, :maya), '42501', null, 'or added for her');
select throws_ok(format($$ select public.save_map(%L, 200, 100, null, '[]') $$, :room), '42501', null, 'or drawn');

-- Our team, admins included ----------------------------------------------------------------------
create function pg_temp.sees() returns bigint language sql as $$
  select (select count(*) from public.locations where owner_id is not null) + (select count(*) from public.items where in_own_place)
    + (select count(*) from public.inventory where id in ('a2000000-0000-4000-a000-000000000001', 'a2000000-0000-4000-a000-000000000002'))
    + (select count(*) from public.item_photos where item_id = 'a2000000-0000-4000-a000-000000000001')
    + (select count(*) from storage.objects where name like 'a2000000%')
    + (select count(*) from public.scan_events where item_id in ('a2000000-0000-4000-a000-000000000001', 'a2000000-0000-4000-a000-000000000002')
        or subject_location_id::text like 'a1000000%')
    + (select count(*) from public.labels where code in ('PKHME222', 'PKHME223', 'PKHME224') and target_id is not null)
    + jsonb_array_length(public.site_map('a1000000-0000-4000-a000-000000000001')) $$;
grant execute on function pg_temp.sees() to authenticated;
select ok(pg_temp.sees() = 0, 'Jordan does not');
select tests.act_as(:maya);
select ok(pg_temp.sees() > 10, 'the count does find them, for Maya');
select tests.act_as(:driver);
select is(pg_temp.sees(), 0::bigint, 'a driver sees nothing');
select tests.act_as(:staff);
select is(pg_temp.sees(), 0::bigint, 'staff see nothing');
select tests.act_as(:admin);
select is(pg_temp.sees(), 0::bigint, 'nor does an admin');
select is((select count(*)::int from public.service_sites() where id in (:home, :cabin)), 0, 'it is no place to book a pickup');
select is(public.lookup_label('PKHME223') - 'code', '{"found": true, "bound": true}'::jsonb, 'the admin''s scan says only that it is in use');
select throws_ok($$ select public.scan_item_into_bin('PKHME223', (select id from public.items where title = 'Stand mixer')) $$, '42501', null, 'nothing goes in');
select throws_ok(format($$ select public.move_item(%L, (select id from public.locations where name = 'B-01'), null) $$, :lamp), '42501', null, 'or comes out');
select throws_ok(format($$ select public.take_out_of_storage(%L, true) $$, :lamp), '42501', null, 'or is removed');
select throws_ok(format($$ select public.set_thing_estimate(%L, 100) $$, :lamp), '42501', null, 'or priced');
select throws_ok(format($$ select public.set_item_category(%L, 'home', null) $$, :lamp), '42501', null, 'or sorted');
select throws_ok(format($$ select public.bind_label('PKHME225', 'bin', %L) $$, :bin2), '42501', null, 'or labelled');
select throws_ok($$ select public.move_bin_to_shelf('PKHME223', (select code from public.labels where target_type = 'shelf' limit 1)) $$, null, null, 'or moved to our shelf');
select throws_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'bin', 'X') $$, :shelf), '42501', null, 'or added');
select throws_ok(format($$ select public.save_map(%L, 200, 100, null, '[]') $$, :room), '42501', null, 'or drawn');
select throws_ok(format($$ select public.set_floor(%L, %L) $$, :room, :home), null, null, 'or put on a floor');
select throws_ok(format($$ select public.set_staff_sites(%L, array[%L::uuid]) $$, :staff, :home), null, null, 'or given to staff to work at');
select throws_ok(format($$ select public.label_own('PKHME225', 'bin', %L) $$, :bin2), '42501', null, 'or labelled the customer''s way');
select lives_ok(format($$ update public.locations set name = 'X' where id = %L $$, :home), 'a direct change');
select tests.reset_role();
select is((select name from public.locations where id = :home), 'Home', 'changes nothing');
-- Her team ---------------------------------------------------------------------------------------
select tests.act_as(:maya);
select public.invite_to_team('jordan@storage.test', 'view');
select tests.act_as(:jordan);
select public.answer_team_invitation(pg_temp.seat(), true);
select is((select count(*)::int from public.own_places(:maya) where name in ('Home', 'Lake cabin')), 2, 'Jordan, on her team, sees her places');
select is(public.lookup_label('PKHME223') ->> 'location_name', 'Bin 2', 'and what a label is on');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :lamp, :room), '42501', null, 'but only looks');
select throws_ok(format($$ select public.rename_own_place(%L, 'X') $$, :home), '42501', null, 'at places too');
select pg_temp.team('manage', false, :bin2);
select set_eq(format($$ select name from public.own_places(%L) $$, :maya), array['Bin 2'], 'with one bin shared, not the whole house');
select is((select array_agg(name) from public.locations where owner_id is not null), array['Bin 2'], 'only that bin');
select is((select count(*)::int from public.items where in_own_place), 1, 'and what is in it');
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Rope"}]') $$, :bin2), 'Jordan puts a rope in');
select is((select owner_id from public.items where title = 'Rope'), :maya, 'which is Maya''s');
select throws_ok(format($$ select public.move_own_thing('a2000000-0000-4000-a000-000000000003', %L) $$, :room), '42501', null, 'not elsewhere');
select throws_ok(format($$ select public.remove_own_place(%L) $$, :bin2), '42501', null, 'and the bin stays');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'bin', 'X', %L) $$, :cabin), '42501', null, 'with none next to it');
select pg_temp.team('manage', true, null);
select lives_ok(format($$ select public.rename_own_place(%L, 'Cabin') $$, :cabin), 'managing everything, Jordan renames');
select lives_ok(format($$ select public.add_own_place(gen_random_uuid(), 'bin', 'Bin 9', %L, 'PKHME225') $$, :cabin), 'and adds a bin');
select is((select owner_id from public.locations where name = 'Bin 9'), :maya, 'for Maya');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'site', 'X') $$), '42501', null, 'but has no places without the switch');
select pg_temp.team('view', false, :bin2);
select tests.act_as(:admin);
select ok((select bool_and(t::text not like '%Bin 2%' and t::text like '%Their own place%') from public.customer_team(:maya) t), 'an admin does not learn the name of a shared bin');
select tests.act_as(:maya);
select public.remove_team_member(pg_temp.seat());

-- Taking a thing off the list --------------------------------------------------------------------
select lives_ok(format($$ select public.remove_own_thing(%L) $$, :skis), 'the skis are given away');
select lives_ok(format($$ select public.remove_own_thing(%L) $$, :skis), 'once');
select is((public.lookup_label('PKHME224') ->> 'bound')::boolean, false, 'their label is retired');
select tests.act_as(:admin);
select is(pg_temp.sees(), 0::bigint, 'and an admin still does not see them');
select throws_ok($$ select public.sell_item('a2000000-0000-4000-a000-000000000001', 5000, 4000) $$, null, null, 'or sell the lamp');

-- Switched off: to read only ---------------------------------------------------------------------
select public.set_own_places(:maya, false);
select tests.act_as(:maya);
select ok((select count(*) from public.own_places()) > 5, 'everything stays readable');
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-0000000000ab","title":"X"}]') $$, :bin2), '42501', null, 'nothing is added');
select throws_ok(format($$ select public.remove_own_thing(%L) $$, :lamp), '42501', null, 'or removed');
select throws_ok(format($$ select public.save_map(%L, 200, 100, null, '[]') $$, :room), '42501', null, 'or drawn');

-- Limits -----------------------------------------------------------------------------------------
select tests.reset_role();
update public.settings set own_things_max = 2;
update public.profiles set own_places = true where id = :maya;
select tests.act_as(:maya);
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-0000000000ab","title":"X"}]') $$, :bin2), 'P0001', 'You can keep 2 things in your own places', 'there is a most');

-- A locker of ours becomes theirs ----------------------------------------------------------------
select tests.reset_role();
select throws_ok(format($$ select private.give_locker((select id from public.locations where name = 'Locker B'), %L, 'House') $$, :maya), '22023', null, 'not with somebody else''s things in it');
insert into public.locations (id, parent_id, kind, name) values
  ('a3000000-0000-4000-a000-000000000001', :nelson, 'locker', 'Den'),
  ('a3000000-0000-4000-a000-000000000002', 'a3000000-0000-4000-a000-000000000001', 'shelf', 'D1'),
  ('a3000000-0000-4000-a000-000000000003', 'a3000000-0000-4000-a000-000000000002', 'bin', 'D-1');
select private.create_item(:jordan, 'stored', 'a3000000-0000-4000-a000-000000000003', 'small', 'Den thing', 'a3000000-0000-4000-a000-000000000004');
insert into public.rentals (customer_id, location_id, kind, started_at) select :jordan, 'a3000000-0000-4000-a000-000000000003', 'bin', now() - interval '2 days'
where not exists (select 1 from public.rentals where location_id = 'a3000000-0000-4000-a000-000000000003');
select lives_ok(format($$ select private.give_locker('a3000000-0000-4000-a000-000000000001', %L, 'House') $$, :jordan), 'an own locker is given');
select is((select count(*)::int from public.rentals where location_id = 'a3000000-0000-4000-a000-000000000003' and ended_at is null), 0, 'the rent stops');
select ok((select in_own_place and location_id = 'a3000000-0000-4000-a000-000000000003' from public.items where title = 'Den thing'), 'the thing is where it was');
select tests.act_as(:jordan);
select set_eq($$ select name from public.own_places() $$, array['House', 'Den', 'D1', 'D-1'], 'Jordan has a house with the den');
select tests.act_as(:admin);
select is((select count(*)::int from public.items where title = 'Den thing') + (select count(*)::int from public.locations where name = 'Den'), 0, 'and we no longer see it');
select lives_ok($$ select * from public.inventory $$, 'the inventory still loads');

-- Deleting the account ---------------------------------------------------------------------------
select tests.reset_role();
select ok(not exists (select 1 from unnest(private.deletion_blockers(:jordan)) b where b like '%Den%'), 'things at home do not keep an account open');

select * from finish();
rollback;
