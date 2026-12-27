-- Shared spaces: a place, or a thing, that belongs to the team instead of to one person.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set sam    '''00000000-0000-4000-a000-0000000000a1'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set crawl  '''a1000000-0000-4000-a000-000000000002'''
\set shelf  '''a1000000-0000-4000-a000-000000000003'''
\set bin    '''a1000000-0000-4000-a000-000000000004'''
\set office '''a1000000-0000-4000-a000-000000000005'''
\set desk   '''a1000000-0000-4000-a000-000000000006'''
\set cabin  '''a1000000-0000-4000-a000-000000000007'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set diary  '''a2000000-0000-4000-a000-000000000002'''
\set tent   '''a2000000-0000-4000-a000-000000000003'''
\set skis   '''a2000000-0000-4000-a000-000000000004'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :sam, 'authenticated', 'authenticated', 'sam@storage.test', now(), '{}',
  '{"full_name":"Sam Helper"}', now(), now());
insert into public.labels (code) values ('PKHME222'), ('PKHME223'), ('PKHME224'), ('PKHME225');
update public.profiles set own_places = true, home_unlimited = true where id = :maya;
update public.settings set card_required = false;

create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null order by invited_at desc limit 1 $$;
create function pg_temp.shared_place(p_id uuid) returns boolean language sql security definer as $$
  select shared from public.locations where id = p_id $$;
create function pg_temp.shared_thing(p_id uuid) returns boolean language sql security definer as $$
  select shared from public.items where id = p_id $$;
create function pg_temp.mail(p_email text) returns text language sql security definer as $$
  select subject || ' | ' || body from public.emails where to_email = p_email order by created_at desc limit 1 $$;
create function pg_temp.place(p_name text) returns uuid language sql security definer as $$
  select id from public.locations where name = p_name $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Maya's home: a crawlspace the family uses, and an office of her own ----------------------------
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'Left shelf', :crawl);
select public.add_own_place(:bin, 'bin', 'Bin 1', :shelf, 'PKHME222');
select public.add_own_place(:office, 'locker', 'Office', :home);
select public.add_own_place(:desk, 'bin', 'Drawer', :office, 'PKHME223');
select public.add_own_things(:bin, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select public.add_own_things(:desk, '[{"id":"a2000000-0000-4000-a000-000000000002","title":"Diary"}]');
select is((select count(*)::int from public.own_places() where shared), 0, 'a place is private to begin with');
select is((select row(name, shared, own)::text from public.my_team_space()), '(,f,t)', 'and the team has nothing');

-- Naming the team --------------------------------------------------------------------------------
select lives_ok($$ select public.name_team('  The   Millers ') $$, 'she names the team');
select is((select name from public.my_team_space()), 'The Millers', 'tidied');
select throws_ok(format($$ select public.name_team(%L) $$, repeat('x', 41)), '22023', 'Use a shorter name', 'not too long');
select lives_ok($$ select public.name_team(' ') $$, 'no name is fine');
select is((select name from public.my_team_space()), null, 'then it has none');
select public.name_team('The Millers http://evil.test');

-- Someone who gets only what is shared -----------------------------------------------------------
select lives_ok($$ select public.invite_to_team('sam@storage.test', 'view', '{}') $$, 'Sam gets what the team shares and no more');
select ok(pg_temp.mail('sam@storage.test') like '%invited you to The Millers http evil test on STOR.IST | %what the team keeps%',
  'the email names the team, without a link');
select public.name_team('The Millers');
select tests.act_as(:sam);
select public.answer_team_invitation(pg_temp.seat(), true);
select is((select count(*)::int from public.items) + (select count(*)::int from public.locations), 0, 'nothing is shared yet, so Sam sees nothing');
select is((select row(team_name, shared, own, everything)::text from public.teams_i_am_on()), '("The Millers",f,f,f)', 'just the team');
select throws_ok(format($$ select public.share_own_place(%L, true) $$, :crawl), '42501', null, 'and cannot share it for her');

-- Sharing the crawlspace -------------------------------------------------------------------------
select tests.act_as(:maya);
select throws_ok(format($$ select public.share_own_place(%L, true) $$, :bin), '22023', 'Share the area it is in', 'not one bin');
select lives_ok(format($$ select public.share_own_place(%L, true) $$, :crawl), 'she shares the crawlspace');
select set_eq($$ select name from public.own_places() where shared $$, array['Crawlspace', 'Left shelf', 'Bin 1'], 'with what is in it');
select ok(pg_temp.shared_thing(:lamp), 'and the things');
select ok(not pg_temp.shared_thing(:diary), 'but not her diary');
select is((select row(shared, own)::text from public.my_team_space()), '(t,t)', 'now there is both');
select is((select owner_id from public.items where id = :lamp), :maya, 'her account still holds them');

select tests.act_as(:sam);
select is((select array_agg(title) from public.items), array['Lamp'], 'Sam sees the lamp only');
select set_eq($$ select name from public.locations $$, array['Crawlspace', 'Left shelf', 'Bin 1'], 'and the places of the team');
select set_eq(format($$ select name from public.own_places(%L) $$, :maya), array['Crawlspace', 'Left shelf', 'Bin 1'], 'in the app too');
select is((select row(team_name, shared, own)::text from public.teams_i_am_on()), '("The Millers",t,f)', 'as the team''s');
select set_eq(format($$ select p ->> 'name' from jsonb_array_elements(public.site_map(%L)) p $$, :crawl), array['Crawlspace', 'Left shelf', 'Bin 1'], 'its map starts there');
select is(public.site_map(:home), '[]'::jsonb, 'not at her home');
select is(public.lookup_label('PKHME222')->>'location_name', 'Bin 1', 'its label opens');
select is(public.lookup_label('PKHME223')->>'location_name', null, 'the one in her office does not');
select ok(private.place_photo_access(:crawl::text, false) and not private.place_photo_access(:office::text, false), 'photos follow');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'shelf', 'X', %L) $$, :crawl), '42501', null, 'Sam only looks');
select throws_ok(format($$ select public.update_my_item(%L, 'x', '') $$, :lamp), '42501', null, 'at things too');

-- Someone who manages ----------------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.change_team_member(%L, 'manage', '{}') $$, pg_temp.seat()), 'Sam may help manage');
select tests.act_as(:sam);
select lives_ok(format($$ select public.add_own_place('a1000000-0000-4000-a000-000000000008', 'bin', 'Bin 2', %L, 'PKHME224') $$, :shelf), 'Sam adds a bin');
select ok(pg_temp.shared_place('a1000000-0000-4000-a000-000000000008'), 'which is the team''s');
select lives_ok($$ select public.add_own_things('a1000000-0000-4000-a000-000000000008',
  '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Tent"}]') $$, 'and a thing');
select is((select row(owner_id, shared)::text from public.items where id = :tent), row(:maya::uuid, true)::text, 'the team''s as well');
select lives_ok(format($$ select public.update_my_item(%L, 'Lamp', 'Brass') $$, :lamp), 'Sam can write notes');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'shelf', 'X', %L) $$, :office), '42501', null, 'not in the office');
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000009","title":"X"}]') $$, :desk), '42501', null, 'nor put things there');
select throws_ok(format($$ select public.share_own_place(%L, false) $$, :crawl), '42501', 'Only the person whose account holds it can change that', 'nor take the crawlspace from the team');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'site', 'X', null, null, %L) $$, :maya), '42501', null, 'nor add a private place for her');
select lives_ok(format($$ select public.add_own_place(%L, 'site', 'Cabin', null, null, %L, true) $$, :cabin, :maya), 'but a new one for the team');
select ok(pg_temp.shared_place(:cabin), 'is shared');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, current_date, '1 Main Street', '[]', null, %L) $$, pg_temp.place('Nelson unit'), :maya),
  '42501', null, 'a pickup still needs everything');
select tests.reset_role();
select ok(public.can_manage_item(:sam, :lamp) and not public.can_manage_item(:sam, :diary), 'the server says the same');

-- Moving from one to the other -------------------------------------------------------------------
select tests.act_as(:maya);
-- A move leaves whose a thing is as it was: 63_owner_of_each_thing.
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :lamp, :desk), 'a thing she moves to her office');
select ok(pg_temp.shared_thing(:lamp), 'is the team''s still');
select public.move_own_thing(:lamp, :bin);
select lives_ok(format($$ select public.move_own_place(%L, %L) $$, :shelf, :office), 'a shelf she moves to her office');
select ok(not pg_temp.shared_place(:shelf) and not pg_temp.shared_place(:bin), 'is hers, with the bin on it');
select ok(pg_temp.shared_thing(:lamp), 'and the lamp in there the team''s');
select public.move_own_place(:shelf, :crawl);
select ok(pg_temp.shared_place(:bin), 'and it comes back the same way');

-- The whole home, with a room kept private -------------------------------------------------------
select public.share_own_place(:home, true);
select ok(pg_temp.shared_place(:office) and pg_temp.shared_thing(:diary), 'sharing the home shares every room');
select public.share_own_place(:office, false);
select ok(pg_temp.shared_place(:home) and not pg_temp.shared_place(:desk) and not pg_temp.shared_thing(:diary), 'and she can keep one to herself');
select tests.act_as(:sam);
select is((select count(*)::int from public.items where id = :diary), 0, 'Sam does not see it');

-- Into our storage and back ----------------------------------------------------------------------
select tests.act_as(:maya);
select tests.reset_role();
insert into public.agreement_acceptances (customer_id, version) values (:maya, private.current_agreement()) on conflict do nothing;
select tests.act_as(:maya);
select lives_ok(format($$ select public.book_pickup('5b000000-0000-4000-a000-000000000001', %1$L,
  (select min(d) from public.pickup_dates(%1$L, 4) d), '1 Main Street',
  '[{"id":"a2000000-0000-4000-a000-000000000003"},{"id":"a2000000-0000-4000-a000-000000000004","title":"Skis","shared":true},
    {"id":"a2000000-0000-4000-a000-000000000005","title":"Guitar"}]') $$, pg_temp.place('Nelson unit')), 'a pickup of things from home and new ones');
select ok(pg_temp.shared_thing(:tent), 'what was the team''s stays so');
select ok(pg_temp.shared_thing(:skis), 'a new thing can be the team''s');
select ok(not pg_temp.shared_thing('a2000000-0000-4000-a000-000000000005'), 'or hers');
select tests.reset_role();
select set_config('storage.transition', 'on', true), set_config('storage.custody', 'on', true);
update public.items set status = 'in_transit' where id = :skis;
update public.items set status = 'stored', location_id = pg_temp.place('B-30') where id = :skis;
select set_config('storage.transition', '', true), set_config('storage.custody', '', true);
select tests.act_as(:sam);
select is((select status::text from public.items where id = :skis), 'stored', 'Sam sees the team''s things with us');
select is((select count(*)::int from public.items where title = 'Guitar' or title = 'Stand mixer'), 0, 'and not Maya''s own');

-- Others -----------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((select count(*)::int from public.items where shared) + (select count(*)::int from public.locations where shared)
  + (select count(*)::int from public.own_places(:maya)), 0, 'Jordan is on no team and sees nothing');
select is(public.lookup_label('PKHME222')->>'location_name', null, 'nor what a label is on');
select tests.act_as(:admin);
select is((select count(*)::int from public.locations where shared) + (select count(*)::int from public.items where in_own_place), 0, 'admins see none of it at home');
select throws_ok(format($$ select public.share_own_place(%L, false) $$, :crawl), '42501', null, 'nor change it');
select throws_ok($$ select public.name_team('X') $$, '42501', null, 'and have no team');
select tests.act_as_anon();
select throws_ok(format($$ select public.share_own_place(%L, false) $$, :crawl), '42501', null, 'visitors cannot');
select throws_ok($$ select * from public.my_team_space() $$, '42501', null, 'see or change a team');
select tests.reset_role();
select throws_ok($$ update public.locations set shared = true where name = 'Nelson unit' $$, '23514', null, 'and our own places are never shared');

-- Leaving, and taking it back --------------------------------------------------------------------
select tests.act_as(:sam);
select lives_ok($$ select public.remove_team_member((select id from public.teams_i_am_on())) $$, 'Sam leaves');
select is((select count(*)::int from public.items) + (select count(*)::int from public.locations), 0, 'and what the team has stays behind');
select tests.act_as(:maya);
select is((select count(*)::int from public.items where id = :tent), 1, 'Maya still has the tent Sam added');
select public.share_own_place(:home, false);
select is((select count(*)::int from public.own_places() where shared and name <> 'Cabin'), 0, 'she takes it all back');

select * from finish();
rollback;
