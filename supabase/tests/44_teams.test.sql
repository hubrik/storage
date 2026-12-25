-- Teams: who sees and manages whose things, and what stays the owner's alone.
begin;
select plan(69);

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set sam    '''00000000-0000-4000-a000-0000000000a1'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :sam, 'authenticated', 'authenticated', 'sam@storage.test', now(), '{}',
  '{"full_name":"Sam Helper"}', now(), now());
update public.profiles set full_name = 'Maya http://evil.test/x Customer' where id = :maya;
update public.settings set card_required = false;

create function pg_temp.item(p_title text) returns uuid language sql security definer as $$
  select id from public.items where title = p_title $$;
create function pg_temp.place(p_name text) returns uuid language sql security definer as $$
  select id from public.locations where name = p_name $$;
create function pg_temp.seat(p_email text) returns uuid language sql security definer as $$
  select id from public.team_members where email = p_email and removed_at is null order by invited_at desc limit 1 $$;
create function pg_temp.mail(p_email text) returns text language sql security definer as $$
  select subject || ' | ' || body from public.emails where to_email = p_email order by created_at desc limit 1 $$;
create function pg_temp.status(p_title text) returns text language sql security definer as $$
  select status::text from public.items where title = p_title $$;
create function pg_temp.agree() returns void language sql security definer as $$
  insert into public.agreement_acceptances (customer_id, version)
  select '00000000-0000-4000-a000-000000000011', private.current_agreement() on conflict do nothing $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;
insert into public.item_photos (item_id, storage_path, kind)
values (pg_temp.item('Stand mixer'), pg_temp.item('Stand mixer') || '/a.jpg', 'intake');
insert into storage.objects (bucket_id, name) values ('item-photos', pg_temp.item('Stand mixer') || '/a.jpg');

-- Inviting ---------------------------------------------------------------------------------------
select tests.act_as_anon();
select throws_ok($$ select public.invite_to_team('a@b.test', 'view') $$, '42501', null, 'visitors have no team');
select throws_ok($$ select * from public.team_members $$, '42501', null, 'and cannot read one');
select tests.act_as(:staff);
select throws_ok($$ select public.invite_to_team('a@b.test', 'view') $$, '42501', null, 'staff have no team');
select tests.act_as(:maya);
select throws_ok($$ select * from public.team_members $$, '42501', null, 'the table itself is closed');
select throws_ok($$ select public.invite_to_team('nope', 'view') $$, 'P0001', 'Enter a valid email address', 'it has to be an email');
select throws_ok($$ select public.invite_to_team('Maya@storage.test', 'view') $$, 'P0001', 'That is your own email', 'not herself');
select throws_ok($$ select public.invite_to_team('sam@storage.test', 'view', '{}') $$, '22023', null, 'no places is a mistake');
select throws_ok(format($$ select public.invite_to_team('sam@storage.test', 'view', array[%L::uuid]) $$, pg_temp.place('B-30')),
  '22023', 'Nothing of yours is there', 'nor a place with only somebody else''s things');
select lives_ok($$ select public.invite_to_team(' Sam@storage.test ', 'view') $$, 'Sam is invited to look');
select throws_ok($$ select public.invite_to_team('sam@storage.test', 'manage') $$, 'P0001', 'That person is already on your team', 'once');
select is((select row(email, name, joined)::text from public.my_team()), '(sam@storage.test,,f)', 'she sees that Sam has not answered');
select ok(pg_temp.mail('sam@storage.test') like 'Maya http evil test x Customer invited you%', 'the email holds no link from her name');

-- Before saying yes ------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((select count(*)::int from public.teams_i_am_on()), 0, 'Jordan sees no invitation');
select throws_ok(format($$ select public.answer_team_invitation(%L, true) $$, pg_temp.seat('sam@storage.test')), 'P0002', null, 'and cannot take Sam''s');
select public.remove_team_member(pg_temp.seat('sam@storage.test'));
select tests.act_as(:sam);
select is((select owner_name || ' ' || joined from public.teams_i_am_on()), 'Maya http://evil.test/x Customer false', 'Sam sees it');
select is((select count(*)::int from public.items), 0, 'and nothing of hers yet');
select lives_ok(format($$ select public.answer_team_invitation(%L, true) $$, pg_temp.seat('sam@storage.test')), 'Sam says yes');

-- To look, everything ----------------------------------------------------------------------------
select is((select count(*)::int from public.items where owner_id = :maya), 8, 'Sam sees all of her things');
select is((select count(*)::int from public.items where owner_id <> :maya), 0, 'and nobody else''s');
select is((select count(*)::int from public.item_photos), 1, 'with photos');
select is((select count(*)::int from storage.objects), 1, 'and their files');
select is((select count(*)::int from public.locations), 4, 'and where they are');
select is((select count(*)::int from public.profiles), 1, 'but not her account');
select is((select count(*)::int from public.rentals) + (select count(*)::int from public.ledger_entries)
  + (select count(*)::int from public.statements) + (select count(*)::int from public.payouts), 0, 'nor her money');
select throws_ok(format($$ select public.bill_preview(%L) $$, :maya), '42501', null, 'nor her bill');
select throws_ok(format($$ select public.sell_item(%L, 5000, 4000) $$, pg_temp.item('Stand mixer')), '42501', 'That is not one of your things', 'Sam cannot sell');
select throws_ok(format($$ select public.update_my_item(%L, 'x', '') $$, pg_temp.item('Stand mixer')), '42501', null, 'nor rename');
select throws_ok(format($$ insert into public.item_photos (id, item_id, storage_path, kind) values (gen_random_uuid(), %1$L, %1$L || '/b.jpg', 'customer_pre') $$,
  pg_temp.item('Stand mixer')), '42501', null, 'nor add a photo');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('item-photos', %L || '/b.jpg') $$, pg_temp.item('Stand mixer')),
  '42501', null, 'nor its file');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, current_date, '1 Main Street', '[]', null, %L) $$, pg_temp.place('Nelson unit'), :maya),
  '42501', 'You cannot book pickups for them', 'nor book a pickup');
select is((select count(*)::int from public.my_team()) + (select count(*)::int from public.team_changes()), 0, 'nor see her team');
select throws_ok(format($$ select public.change_team_member(%L, 'manage') $$, pg_temp.seat('sam@storage.test')), 'P0002', null, 'nor do more by themselves');

-- To manage one bin ------------------------------------------------------------------------------
select tests.act_as(:maya);
select is((select array_agg(name order by name) from public.my_spaces()), array['B-09', 'B-14', 'B-21', 'O-2'], 'her places to choose from');
select lives_ok(format($$ select public.change_team_member(%L, 'manage', array[%L::uuid]) $$, pg_temp.seat('sam@storage.test'), pg_temp.place('B-21')),
  'Sam may manage one bin');
select tests.act_as(:sam);
select is((select array_agg(title order by title) from public.items), array['Box of books', 'Kids'' bike', 'Stand mixer'], 'Sam sees that bin only');
select is((select count(*)::int from public.locations), 1, 'and no other place');
select lives_ok(format($$ select public.update_my_item(%L, 'Stand mixer', 'Red') $$, pg_temp.item('Stand mixer')), 'Sam can write notes');
select lives_ok(format($$ select public.sell_item(%L, 5000, 4000) $$, pg_temp.item('Stand mixer')), 'and sell');
select lives_ok(format($$ insert into public.item_photos (id, item_id, storage_path, kind) values (gen_random_uuid(), %1$L, %1$L || '/b.jpg', 'customer_pre') $$,
  pg_temp.item('Stand mixer')), 'and add a photo');
select throws_ok(format($$ select public.sell_item(%L, 5000, 4000) $$, pg_temp.item('4-person tent')), '42501', null, 'not from another bin');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, current_date, '1 Main Street', '[]', null, %L) $$, pg_temp.place('Nelson unit'), :maya),
  '42501', null, 'and a pickup is about everything');
select is((select count(*)::int from public.pickups), 0, 'whose address stays hidden');

-- Collecting -------------------------------------------------------------------------------------
select tests.reset_role();
select set_config('t.w1', (select id::text from public.collection_windows where starts_at > now() order by starts_at limit 1), true);
select set_config('t.w2', (select id::text from public.collection_windows where starts_at > now() order by starts_at offset 1 limit 1), true);
select tests.act_as(:sam);
select ok((select count(*) > 0 from public.collection_slots(pg_temp.item('Stand mixer'))), 'Sam is offered times');
select ok(public.item_site(pg_temp.item('Stand mixer')) is not null, 'and the place');
select lives_ok(format($$ select public.book_collection('5a000000-0000-4000-a000-000000000001', %L, array[%L::uuid]) $$,
  current_setting('t.w1'), pg_temp.item('Stand mixer')), 'and books one');
select is((select customer_id from public.collection_bookings), :maya::uuid, 'in her name');
select lives_ok(format($$ select public.move_collection('5a000000-0000-4000-a000-000000000001', %L) $$, current_setting('t.w2')), 'moves it');
select tests.act_as(:maya);
select lives_ok(format($$ select public.book_collection('5a000000-0000-4000-a000-000000000002', %L, array[%L, %L]::uuid[]) $$,
  current_setting('t.w1'), pg_temp.item('Box of books'), pg_temp.item('4-person tent')), 'she books things from two bins');
select tests.act_as(:sam);
select throws_ok($$ select public.cancel_collection('5a000000-0000-4000-a000-000000000002') $$, '42501', 'That is not your booking',
  'Sam cannot cancel one that is partly about another bin');
select lives_ok($$ select public.cancel_collection('5a000000-0000-4000-a000-000000000001') $$, 'but can cancel the first');
select lives_ok(format($$ select public.keep_stored(%L) $$, pg_temp.item('Stand mixer')), 'and keep it stored');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.book_collection(gen_random_uuid(), %L, array[%L, %L]::uuid[]) $$,
  current_setting('t.w1'), pg_temp.item('Camping stove'), pg_temp.item('Stand mixer')), '42501', null, 'Jordan is on no team');

-- A pickup ---------------------------------------------------------------------------------------
select tests.act_as(:maya);
select public.change_team_member(pg_temp.seat('sam@storage.test'), 'manage');
select pg_temp.agree();
select tests.act_as(:sam);
select lives_ok(format($$ select public.book_pickup('5b000000-0000-4000-a000-000000000001', %1$L,
  (select min(d) from public.pickup_dates(%1$L, 4) d), '1 Main Street',
  '[{"id":"5c000000-0000-4000-a000-000000000001","title":"Lamp"}]', null, %2$L) $$, pg_temp.place('Nelson unit'), :maya),
  'managing everything includes pickups');
select is((select owner_id from public.items where title = 'Lamp'), :maya::uuid, 'what is on it is hers');
select is((select booked_by from public.pickups where customer_id = :maya), :sam::uuid, 'and it says who booked');
select lives_ok($$ select public.cancel_pickup('5b000000-0000-4000-a000-000000000001') $$, 'Sam can cancel it');
select tests.act_as(:maya);
select ok((select bool_and(who = 'Sam Helper') and array_agg(what) @> array['for_sale', 'return_requested', 'stored', 'pickup']
  from public.team_changes()), 'she sees what Sam did');

-- The server functions ---------------------------------------------------------------------------
select throws_ok(format($$ select public.can_manage_item(%L, %L) $$, :sam, pg_temp.item('Stand mixer')), '42501', null, 'only the server asks for others');
select tests.reset_role();
select ok(public.can_manage_item(:sam, pg_temp.item('Stand mixer')), 'Sam can, says the server');
select ok(not public.can_manage_item(:jordan, pg_temp.item('Stand mixer')), 'Jordan cannot');

-- Staff ------------------------------------------------------------------------------------------
select tests.act_as(:staff);
select is((select name || ' ' || role || ' ' || (spaces is null) from public.customer_team(:maya)), 'Sam Helper manage true', 'staff see who is on her team');
select tests.act_as(:jordan);
select throws_ok(format($$ select * from public.customer_team(%L) $$, :maya), '42501', null, 'customers do not');

-- Leaving ----------------------------------------------------------------------------------------
select tests.act_as(:maya);
select public.remove_team_member(pg_temp.seat('sam@storage.test'));
select tests.act_as(:sam);
select is((select count(*)::int from public.items) + (select count(*)::int from public.teams_i_am_on())
  + (select count(*)::int from public.collection_bookings), 0, 'taken off, Sam sees nothing');
select tests.act_as(:maya);
select ok((select count(*) > 0 from public.team_changes()), 'what Sam did is still there');
select public.invite_to_team('sam@storage.test', 'manage');
select tests.act_as(:sam);
select public.answer_team_invitation(pg_temp.seat('sam@storage.test'), true);
select public.remove_team_member(pg_temp.seat('sam@storage.test'));
select is((select count(*)::int from public.items), 0, 'Sam can leave too');
select tests.act_as(:maya);
select is((select count(*)::int from public.my_team()), 0, 'and is off the list');
select public.invite_to_team('p' || n || '@storage.test', 'view') from generate_series(1, 8) n;
select throws_ok($$ select public.invite_to_team('p9@storage.test', 'view') $$, 'P0001', 'Too many invitations for now. Try again in an hour.', 'ten an hour');

-- Someone who starts working for us, or deletes their account, leaves their teams.
select tests.reset_role();
update public.team_members set member_id = :sam, joined_at = now() where email = 'p1@storage.test';
update public.profiles set role = 'staff' where id = :sam;
select is((select count(*)::int from public.team_members where member_id = :sam), 0, 'staff are on no team');
update public.profiles set deleted_at = now() where id = :maya;
select is((select count(*)::int from public.team_members where owner_id = :maya), 0, 'a deleted account has none');
select * from finish();
rollback;
