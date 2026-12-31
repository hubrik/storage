-- A host and their helpers take in a renter's things, in their own space only, and see no value,
-- bill, surname or other place. Nothing else puts things there or takes them out.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set sam    '''ba000000-0000-4000-a000-0000000000aa'''
\set home   '''ba000000-0000-4000-a000-000000000001'''
\set garage '''ba000000-0000-4000-a000-000000000002'''
\set bin1   '''ba000000-0000-4000-a000-000000000011'''
\set bin2   '''ba000000-0000-4000-a000-000000000012'''
\set lamp   '''ba000000-0000-4000-a000-000000000021'''
\set sofa   '''ba000000-0000-4000-a000-000000000022'''
\set cup    '''ba000000-0000-4000-a000-000000000023'''

insert into auth.users (id, email, aud, role) values (:sam, 'sam-helper@storage.test', 'authenticated', 'authenticated');
update public.profiles set full_name = 'Sam Helper' where id = :sam;
update public.profiles set own_places = true, home_unlimited = true, payouts_ready = true, host_invited = true where id = :maya;
update public.profiles set full_name = 'Jordan Secretname', intake_fee_waived = false where id = :jordan;
insert into public.labels (code) values ('HSTAAAA2'), ('HSTAAAA3'), ('HSTAAAA4'), ('HSTAAAA5'), ('HSTAAAA6');

create function pg_temp.app() returns uuid language sql security definer as $$
  select id from public.host_applications where host_id = '00000000-0000-4000-a000-000000000011' and status <> 'withdrawn' $$;
create function pg_temp.stay() returns uuid language sql security definer as $$
  select id from public.host_stays where application_id = pg_temp.app() and ended_at is null $$;
create function pg_temp.helper() returns uuid language sql security definer as $$
  select id from public.host_helpers where application_id = pg_temp.app() $$;
create function pg_temp.fees() returns bigint language sql security definer as $$
  select count(*) from public.ledger_entries where customer_id = '00000000-0000-4000-a000-000000000012' $$;
create function pg_temp.thing(p_id uuid) returns public.items language sql security definer as $$
  select * from public.items where id = p_id $$;
create function pg_temp.site() returns uuid language sql security definer as $$
  select site_id from public.host_applications where id = pg_temp.app() $$;
grant execute on all functions in schema pg_temp to authenticated;
create temp table was as select pg_temp.fees() as fees,
  (select count(*) from public.rentals where customer_id = :jordan) as rentals,
  (select count(*) from public.items where owner_id = :jordan) as items;
grant select on was to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:garage, 'locker', 'Garage', :home);
select is(public.host_work(), '[]'::jsonb, 'nothing before applying');
select public.save_host_application(:garage, '1 Baker Street, Nelson', 'A dry garage with a lock.', 'Saturdays', 'own', null, 2, 1, 1800, 3000, 1000, 300);

-- Opening times and helpers.
select throws_ok($$ select public.save_host_times('[{"weekday": 6, "opens": "12:00", "closes": "09:00"}]') $$, '22023', 'Each day has to close after it opens');
select throws_ok($$ select public.save_host_times('{}') $$, '22023', 'Give the times for each day');
select public.save_host_times('[{"weekday": 6, "opens": "09:00", "closes": "12:00"}, {"weekday": 2, "opens": "17:00", "closes": "19:30"}]');
select is(public.my_hosting() #> '{application,opening}',
  '[{"weekday": 2, "opens": "17:00", "closes": "19:30"}, {"weekday": 6, "opens": "09:00", "closes": "12:00"}]'::jsonb, 'the week');
select throws_ok($$ select public.add_host_helper('Sam', 'nope') $$, '22023', 'Give their name and email');
select public.add_host_helper('Sam', ' Sam-Helper@storage.test ');
select public.add_host_helper('Sam', 'sam-helper@storage.test');
select is(jsonb_array_length(public.my_hosting() #> '{application,helpers}'), 1, 'once');
select is(public.my_hosting() #>> '{application,helpers,0,cleared}', 'false', 'not before we checked them');
select throws_ok($$ select public.clear_host_helper(pg_temp.helper(), current_date, current_date + 300) $$, '42501', 'Only admins can do this');
select is((public.my_hosting() -> 'application') ? 'site_id', false);
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'jordan@storage.test', true) $$, '42501', 'Only admins can do this');
select throws_ok($$ select * from public.host_stays $$, '42501');
select throws_ok($$ select * from public.host_helpers $$, '42501');

-- An admin adds a practice: before approval that is the only kind.
select tests.act_as(:staff);
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'jordan@storage.test', true) $$, '42501', 'Only admins can do this');
select tests.act_as(:admin);
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'jordan@storage.test', false) $$, '55000', 'People book a host themselves. Here you can only add a practice');
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'nobody@storage.test', true) $$, 'P0002', 'No customer has that email');
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'maya@storage.test', true) $$, '22023', 'Choose someone who does not work there');
-- Another host with the same first name is there already.
select tests.reset_role();
select set_config('storage.host_work', 'on', true);
insert into public.locations (kind, name, hosted) values ('region', 'Hosts', true) on conflict do nothing;
insert into public.locations (kind, name, parent_id)
select 'site', 'Maya''s space', id from public.locations where kind = 'region' and hosted;
select set_config('storage.host_work', '', true);
select tests.act_as(:admin);
select public.add_host_stay(pg_temp.app(), 'Jordan@storage.test', true);
select tests.reset_role();
select is((select name from public.locations where id = (select site_id from public.host_applications where id = pg_temp.app())),
  'Maya''s space 2', 'two hosts can have the same first name');
select tests.act_as(:admin);
select throws_ok($$ select public.add_host_stay(pg_temp.app(), 'jordan@storage.test', true) $$, '23505', 'They store there already');
select is((select count(*)::integer from public.service_sites() where id = pg_temp.site()), 0, 'nobody books a pickup to a host');
select is(public.get_host(pg_temp.app()) #>> '{stays,0,practice}', 'true');

-- Training first, then the work.
select tests.act_as(:maya);
select throws_ok($$ select public.host_add_bin(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000011', 'HSTAAAA2') $$, '55000', 'Finish the training first');
select public.finish_host_training(pg_temp.app());
select is(public.host_work() #>> '{0,trained}', 'true');
select is(public.host_work() #> '{0,stays,0,cannot_take_in}', 'null'::jsonb);
select public.host_add_bin(pg_temp.stay(), :bin1, 'HSTAAAA2');
select lives_ok($$ select public.host_add_bin(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000011', 'HSTAAAA2') $$, 'sent twice is one bin');
select is(public.host_work() #>> '{0,bins_used}', '1');
select throws_ok($$ select public.host_add_bin(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000012', 'HSTAAAA2') $$, '23505', null, 'a label is for one bin');
select public.host_add_bin(pg_temp.stay(), :bin2, 'HSTAAAA3');
select throws_ok($$ select public.host_add_bin(pg_temp.stay(), gen_random_uuid(), 'HSTAAAA6') $$, '55000', 'It is full: there is no room for another bin');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000021', ' ', 'ba000000-0000-4000-a000-000000000011') $$, '22023', 'Say what it is');
select public.host_take_in(pg_temp.stay(), :lamp, 'Lamp', :bin1);
select lives_ok($$ select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000021', 'Lamp', 'ba000000-0000-4000-a000-000000000011') $$, 'sent twice is one thing');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000022', 'Sofa') $$, '22023', 'Outside a bin it needs its own label. Scan a new label for it');
select public.host_take_in(pg_temp.stay(), :sofa, 'Sofa', null, 'HSTAAAA4');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'Bed', null, 'HSTAAAA5') $$, '55000', 'It is full: there is no room for another large thing');
select is((pg_temp.thing(:lamp)).owner_id, :jordan::uuid, 'the renter''s');
select is((pg_temp.thing(:lamp)).in_own_place, false);
select is((select count(*)::integer from public.scan_events where item_id = :lamp), 0, 'the history is not for the host');

-- What they see: a first name and the things. Nothing about money, the surname or where people live.
select tests.reset_role();
update public.items set estimated_value = 98765, list_price = 87654, floor_price = 76543, replacement_cost = 65432 where id = :lamp;
select tests.act_as(:maya);
select is(public.host_work() #>> '{0,stays,0,renter}', 'Jordan');
select is(jsonb_array_length(public.host_work() #> '{0,stays,0,things}'), 2);
select ok(public.host_work()::text !~ '98765|87654|76543|65432|Secretname|jordan@|Baker', 'no value, price, surname, email or address');
select is((select count(*)::integer from public.items where owner_id = :jordan), 0, 'not from the table');
select is((select count(*)::integer from public.profiles where id = :jordan), 0);
select is((select count(*)::integer from public.ledger_entries where customer_id = :jordan), 0);
select is((select count(*)::integer from public.locations where hosted), 0);

-- Photos: of what is there, and of nothing else.
select lives_ok($$ insert into public.item_photos (item_id, storage_path, kind) values ('ba000000-0000-4000-a000-000000000021', 'ba000000-0000-4000-a000-000000000021/a.jpg', 'intake') $$, 'adds a photo');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('item-photos', 'ba000000-0000-4000-a000-000000000021/a.jpg') $$);
select is((select count(*)::integer from storage.objects where name = 'ba000000-0000-4000-a000-000000000021/a.jpg'), 1);
select is(jsonb_path_query_first(public.host_work(), '$[0].stays[0].things[*] ? (@.title == "Lamp").photo') #>> '{}', 'ba000000-0000-4000-a000-000000000021/a.jpg');
select throws_ok($$ insert into public.item_photos (item_id, storage_path, kind) values ('ba000000-0000-4000-a000-000000000021', 'x/a.jpg', 'intake') $$, '42501');
select throws_ok($$ insert into public.item_photos (item_id, storage_path, kind) values ('ba000000-0000-4000-a000-000000000021', 'ba000000-0000-4000-a000-000000000021/b.jpg', 'listing') $$, '42501');
select throws_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values ('%1$s', '%1$s/a.jpg', 'intake') $$, i), '42501', null, 'not of other things')
from (select gen_random_uuid() as i) x;

-- Moving, a new name, and a mistake.
select public.host_move_thing(:lamp, :bin2);
select is((pg_temp.thing(:lamp)).location_id, :bin2::uuid);
select public.host_move_thing(:sofa, :bin1);
select is((pg_temp.thing(:sofa)).size_category, null, 'no longer a large thing');
select throws_ok($$ select public.host_move_thing('ba000000-0000-4000-a000-000000000021') $$, '22023', 'Outside a bin it needs its own label. Scan a new label for it');
select public.host_move_thing(:sofa);
select is((pg_temp.thing(:sofa)).size_category::text, 'oversized', 'its own label is still on it');
select public.host_rename_thing(:lamp, 'Desk lamp');
select is((pg_temp.thing(:lamp)).title, 'Desk lamp');
select public.host_take_in(pg_temp.stay(), :cup, 'Cup', :bin1);
select public.host_take_back(:cup);
select is((pg_temp.thing(:cup)).status::text, 'returned');
select isnt((pg_temp.thing(:cup)).removed_at, null);
select tests.reset_role();
alter table public.items disable trigger user;
update public.items set created_at = now() - interval '2 hours' where id = :lamp;
alter table public.items enable trigger user;
select tests.act_as(:maya);
select throws_ok($$ select public.host_take_back('ba000000-0000-4000-a000-000000000021') $$, '55000', 'It was added more than an hour ago. Ask us to take it off');

-- No rent or fee of ours.
select tests.reset_role();
select is(pg_temp.fees(), (select fees from was), 'no intake fee of ours');
select is((select count(*) from public.rentals where customer_id = :jordan), (select rentals from was), 'no rent of ours');
select is((select count(*)::integer from public.notifications where user_id = :jordan and item_id = :sofa), 0, 'one message for the visit, not one for each thing');

-- The renter sees them. Selling and collecting are not there yet.
select tests.act_as(:jordan);
select is((select count(*)::integer from public.items where id in (:lamp, :sofa)), 2);
select throws_ok($$ select public.sell_item('ba000000-0000-4000-a000-000000000021', 2000, 1500) $$, '22023', 'It is with a host. That is not possible there yet.');
select throws_ok($$ select public.bring_home('ba000000-0000-4000-a000-000000000021') $$, '22023', 'It is with a host. That is not possible there yet.');
select is(public.host_work(), '[]'::jsonb, 'and does not work there');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'Mine', 'ba000000-0000-4000-a000-000000000011') $$, '42501', 'You do not work at that space');
select throws_ok($$ select public.host_rename_thing('ba000000-0000-4000-a000-000000000021', 'Mine') $$, '42501');

-- Our team leaves it alone. Staff do not see it at all.
select tests.act_as(:staff);
select is((select count(*)::integer from public.items where id = :lamp), 0);
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'Mine', 'ba000000-0000-4000-a000-000000000011') $$, '42501');
select tests.act_as(:admin);
select throws_ok($$ select public.move_item('ba000000-0000-4000-a000-000000000021', (select id from public.locations where kind = 'bin' and not hosted and owner_id is null limit 1)) $$, '22023', 'It is with a host. That is not possible there yet.');
select throws_ok($$ select public.intake_item(gen_random_uuid(), 'HSTAAAA2', '00000000-0000-4000-a000-000000000012', 'small', 'Vase') $$, '22023', 'It is with a host. That is not possible there yet.');
select throws_ok($$ insert into public.locations (kind, name, parent_id) values ('bin', 'Sneaky', pg_temp.site()) $$, '22023', 'Only the host changes the space at a host');
select tests.reset_role();
select throws_ok($$ update public.locations set parent_id = (select id from public.locations where kind = 'locker' and not hosted and owner_id is null limit 1) where id = 'ba000000-0000-4000-a000-000000000011' $$, '22023', 'Only the host changes the space at a host');
update public.locations set hosted = false where id = :bin1;
select is((select hosted from public.locations where id = :bin1), true, 'it follows what it is in');
select tests.act_as(:admin);

-- A helper works there once we cleared them and they did the training, and stops at once.
select throws_ok($$ select public.clear_host_helper(pg_temp.helper(), current_date, null) $$, '22023', 'Give the last day this is good for');
select tests.act_as(:sam);
select is(public.host_work(), '[]'::jsonb, 'not cleared yet');
select tests.act_as(:admin);
select public.clear_host_helper(pg_temp.helper(), current_date, current_date + 300);
select tests.act_as(:sam);
select is(public.host_work() #>> '{0,mine}', 'false');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000024', 'Book', 'ba000000-0000-4000-a000-000000000011') $$, '55000', 'Finish the training first');
select public.finish_host_training(pg_temp.app());
select lives_ok($$ select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000024', 'Book', 'ba000000-0000-4000-a000-000000000011') $$, 'a helper takes in');
select is(public.my_hosting() -> 'application', 'null'::jsonb, 'but not the application');
select throws_ok($$ select public.remove_host_helper(pg_temp.helper()) $$, 'P0002', 'No such helper');
select tests.reset_role();
update public.host_helpers set checked_on = current_date - 400, expires_on = current_date - 5;
select tests.act_as(:sam);
select is(public.host_work(), '[]'::jsonb, 'ran out');
select tests.act_as(:maya);
select public.remove_host_helper(pg_temp.helper());

-- Leaving: not while someone's things are there.
select throws_ok($$ select public.withdraw_host_application() $$, '55000', 'You still keep things for someone. They have to be collected first');
select tests.reset_role();
select ok(exists (select 1 from unnest(private.deletion_blockers(:maya)) b where b like 'You still keep things%'), 'nor delete the account');

-- The practice ends: all of it is cleared away.
select tests.act_as(:admin);
select public.end_host_stay(pg_temp.stay());
select throws_ok($$ select public.end_host_stay((select (public.get_host(pg_temp.app()) #>> '{stays,0,id}')::uuid)) $$, 'P0002', 'That has ended already');
select is((pg_temp.thing(:lamp)).status::text, 'returned');
select is((pg_temp.thing(:lamp)).location_id, null);
select tests.act_as(:jordan);
select is((select count(*) from public.items where owner_id = :jordan), (select items from was), 'nothing is left of it for the renter');
select tests.act_as(:maya);
select is(public.host_work() #>> '{0,bins_used}', '0', 'the room is free again');
select throws_ok($$ select public.host_rename_thing('ba000000-0000-4000-a000-000000000021', 'Mine') $$, '42501', 'That is not in your space');

-- An approved host, at a booked visit (80_host_booking). It only ends when the things are gone, and a pause stops new ones.
select tests.act_as(:admin);
select public.record_host_check(pg_temp.app(), k, true, current_date,
  case when k in ('criminal_record', 'zoning', 'insurance') then current_date + 300 end)
from unnest(enum_range(null::public.host_check_kind)) k where k <> 'key_holders';
select public.approve_host(pg_temp.app());
select tests.reset_role();
insert into public.host_stays (application_id, renter_id, accepted_at) values (pg_temp.app(), :jordan, now());
insert into public.host_visits (id, stay_id, application_id, kind, status, starts_at, what, bins, bin_price_cents, large_price_cents,
  bin_intake_cents, thing_intake_cents, rules_version, code)
values (gen_random_uuid(), pg_temp.stay(), pg_temp.app(), 'in', 'open', now(), 'Skis', 2, 1800, 3000, 1000, 300, 1, '123456');
select tests.act_as(:maya);
select public.host_add_bin(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000013', 'HSTAAAA5');
select public.host_take_in(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000025', 'Skis', 'ba000000-0000-4000-a000-000000000013');
select tests.reset_role();
select set_config('storage.host_work', 'on', true);
update public.locations set name = 'Bin 7' where id = 'ba000000-0000-4000-a000-000000000013';
select set_config('storage.host_work', '', true);
select tests.act_as(:maya);
select public.host_add_bin(pg_temp.stay(), 'ba000000-0000-4000-a000-000000000014', 'HSTAAAA6');
select is(public.host_work() #>> '{0,stays,0,bins,1,name}', 'Bin 8', 'a new bin never has a name that is taken');
select tests.act_as(:admin);
select throws_ok($$ select public.end_host_stay(pg_temp.stay()) $$, '55000', 'It ends when they have collected everything');
select public.pause_host(pg_temp.app(), true, 'A check');
select tests.act_as(:maya);
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'Poles', 'ba000000-0000-4000-a000-000000000013') $$, '55000', 'We paused hosting here. Nothing new can come in for now');
select is(jsonb_array_length(public.host_work() #> '{0,stays,0,things}'), 1, 'still sees what is there');
select tests.act_as_anon();
select throws_ok($$ select public.host_work() $$, '42501');

select * from finish();
rollback;
