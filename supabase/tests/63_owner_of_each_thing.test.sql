-- Each thing has its own owner: a person's own in a shared space, and a team's in someone's own place.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set sam    '''00000000-0000-4000-a000-0000000000a1'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set crawl  '''a1000000-0000-4000-a000-000000000002'''
\set bin    '''a1000000-0000-4000-a000-000000000004'''
\set office '''a1000000-0000-4000-a000-000000000005'''
\set flat   '''a1000000-0000-4000-a000-000000000008'''
\set closet '''a1000000-0000-4000-a000-000000000009'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set diary  '''a2000000-0000-4000-a000-000000000002'''
\set guitar '''a2000000-0000-4000-a000-000000000003'''
\set coat   '''a2000000-0000-4000-a000-000000000004'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :sam, 'authenticated', 'authenticated', 'sam@storage.test', now(), '{}',
  '{"full_name":"Sam Helper"}', now(), now());
insert into public.labels (code) values ('PKHME222');
update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :sam);

create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null order by invited_at desc limit 1 $$;
-- "Sam, own" / "Maya, team", and where it is.
create function pg_temp.of(p_id uuid) returns text language sql security definer as $$
  select split_part(p.full_name, ' ', 1) || ', ' || case when i.shared then 'team' else 'own' end || ', ' || coalesce(l.name, 'nowhere')
  from public.items i join public.profiles p on p.id = i.owner_id left join public.locations l on l.id = i.location_id
  where i.id = p_id $$;
create function pg_temp.goes_to(p_id uuid) returns text[] language sql as $$
  select array_agg(coalesce(g ->> 'whose', 'me') || coalesce(': ' || (g ->> 'blocked'), ''))
  from jsonb_array_elements(public.whose_thing(p_id) -> 'goes_to') g $$;
create function pg_temp.noted(p_id uuid, p_note text) returns boolean language sql security definer as $$
  select exists (select 1 from public.scan_events where item_id = p_id and note = p_note) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Maya's home, with a crawlspace the family uses and an office. Sam has a flat -------------------
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:bin, 'bin', 'Bin 1', :crawl, 'PKHME222');
select public.add_own_place(:office, 'locker', 'Office', :home);
select public.add_own_things(:bin, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select public.add_own_things(:office, '[{"id":"a2000000-0000-4000-a000-000000000002","title":"Diary"}]');
select is(pg_temp.goes_to(:diary), null, 'without a team there is nobody to give it to');
select public.name_team('The Millers');
select is(pg_temp.goes_to(:diary), array['The Millers'], 'with one there is');
select public.share_own_place(:crawl, true);
select public.invite_to_team('sam@storage.test', 'manage', '{}');
select tests.act_as(:sam);
select public.add_own_place(:flat, 'site', 'Flat');
select public.add_own_place(:closet, 'locker', 'Closet', :flat);
select public.add_own_things(:closet, '[{"id":"a2000000-0000-4000-a000-000000000004","title":"Coat"}]');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :coat, :bin), '42501', null, 'nothing before Sam is on the team');
select public.answer_team_invitation(pg_temp.seat(), true);

-- Sam's own things in the shared crawlspace ------------------------------------------------------
select lives_ok($$ select public.add_own_things('a1000000-0000-4000-a000-000000000002',
  '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Guitar","own":true}]') $$, 'Sam adds a guitar of their own');
select is(pg_temp.of(:guitar), 'Sam, own, Crawlspace', 'which is Sam''s');
select lives_ok($$ select public.add_own_things('a1000000-0000-4000-a000-000000000002',
  '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Guitar","own":true}]') $$, 'sent twice adds one');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :coat, :bin), 'and brings a coat from the flat');
select is(pg_temp.of(:coat), 'Sam, own, Bin 1', 'a move does not give it away');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :coat, :office), '42501', null, 'not into Maya''s office');
select throws_ok(format($$ select public.add_own_things(%L, '[{"id":"a2000000-0000-4000-a000-000000000009","title":"X","own":true}]') $$, :office),
  '42501', null, 'nor add something there');

-- Maya sees and moves them, and that is all ------------------------------------------------------
select tests.act_as(:maya);
select is((select array_agg(title order by title) from public.items where owner_id = :sam), array['Coat', 'Guitar'], 'Maya sees what is in the crawlspace');
select is(public.whose_thing(:guitar) - 'goes_to', '{"whose":"Sam Helper","can_change":false,"can_move":true}', 'and whose it is');
select set_eq(format($$ select whose, as_place, can_change, can_move from public.whose_things(array[%L, %L]::uuid[]) $$, :guitar, :lamp),
  $$ values ('Sam Helper', false, false, true), ('The Millers', true, true, true) $$, 'in a list too');
select is(public.whose_thing(:guitar) -> 'goes_to', '[]', 'but cannot give it away');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :guitar, :bin), 'Maya can move it around in there');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :guitar, :office), '42501', 'It cannot go there, because its owner could not get to it',
  'not to where Sam cannot get to it');
select throws_ok(format($$ select public.update_my_item(%L, 'Mine now', '') $$, :guitar), '42501', null, 'not change it');
select throws_ok(format($$ select public.remove_own_thing(%L) $$, :guitar), '42501', null, 'not remove it');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :guitar, :maya), '42501', 'Only its owner can give it to someone', 'not take it');
select throws_ok(format($$ update public.items set owner_id = %L where id = %L $$, :maya, :guitar), '42501', null, 'not in the table either');
select is(public.pickup_own_place(:crawl, true), 1, 'and only the lamp goes on Maya''s pickup');
select public.pickup_own_place(:crawl, false);
select throws_ok(format($$ select public.move_own_place(%L, %L) $$, :bin, :office), '22023',
  'Something in Bin 1 belongs to someone else, who could not get to it there. Move that first.', 'a bin with Sam''s things stays shared');
select set_eq(format($$ select name from public.places_for_thing(%L) $$, :guitar), array['Crawlspace', 'Bin 1'], 'the choice of places says the same');

select tests.reset_role();
select ok(not public.can_manage_item(:maya, :guitar) and public.can_manage_item(:sam, :guitar), 'photos and the rest follow');
select tests.act_as(:maya);

-- Giving -----------------------------------------------------------------------------------------
select public.add_own_things(:office, '[{"id":"a2000000-0000-4000-a000-000000000006","title":"Letters"}]');
select is(pg_temp.goes_to(:diary), array['The Millers'], 'Maya can give the diary to the team');
select lives_ok(format($$ select public.give_thing(%L, %L, true) $$, :diary, :maya), 'and does');
select is(pg_temp.of(:diary), 'Maya, team, Office', 'the team''s, in Maya''s own office');
select tests.act_as(:sam);
select is((select title from public.items where id = :diary), 'Diary', 'so Sam sees it');
select is((select name from public.locations where id = :office), 'Office', 'and where to find it');
select is((select count(*)::int from public.own_places(:maya) where id = :office), 0, 'without the office on the list of places');
select is((select count(*)::int from public.items where location_id = :office and id <> :diary), 0, 'or anything else in it');
select is(pg_temp.goes_to(:diary), null, 'Sam manages, but cannot claim it');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :diary, :sam), '42501',
  'Only the person whose account holds the team can give this to someone', 'whatever is sent');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :diary, :closet), 'but can take it to the flat');
select is(pg_temp.of(:diary), 'Maya, team, Closet', 'where it is the team''s still');
select is(pg_temp.goes_to(:guitar), array['The Millers'], 'Sam can give the guitar to the team');
select lives_ok(format($$ select public.give_thing(%L, %L, true) $$, :guitar, :maya), 'and does');
select is(pg_temp.of(:guitar), 'Maya, team, Bin 1', 'then the team''s account holds it');
select ok(pg_temp.noted(:guitar, 'Given to the team'), 'its story says so');

select tests.act_as(:maya);
select is((select title from public.items where id = :diary), 'Diary', 'Maya still sees the diary in Sam''s flat');
select is((select count(*)::int from public.own_places(:sam)), 0, 'and not the flat on a list');
select is(pg_temp.goes_to(:guitar), array['me', 'Sam Helper'], 'Maya can hand out what the team has');
select lives_ok(format($$ select public.give_thing(%L, %L, false) $$, :guitar, :sam), 'and gives the guitar to Sam');
select is(pg_temp.of(:guitar), 'Sam, own, Bin 1', 'where it is');
select lives_ok(format($$ select public.give_thing(%L, %L, false) $$, :lamp, :maya), 'and takes the lamp');
select is(pg_temp.of(:lamp), 'Maya, own, Bin 1', 'in the shared crawlspace');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :lamp, :jordan), '42501', 'It cannot go to them', 'not to someone off the team');
select public.give_thing(:lamp, :maya, true);
select public.move_own_thing(:lamp, :office);
select is(pg_temp.goes_to(:lamp), array['me', 'Sam Helper: place'], 'what is in the office cannot be Sam''s');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :lamp, :sam), '22023',
  'It is in a private place. Move it to a shared space first.', 'before it is moved');
select public.move_own_thing(:lamp, :bin);

-- In our storage, another account would pay for it -----------------------------------------------
select tests.reset_role();
select set_config('storage.transition', 'on', true), set_config('storage.custody', 'on', true);
update public.items set status = 'expected', location_id = null where id = :lamp;
update public.items set status = 'in_transit' where id = :lamp;
update public.items set status = 'stored', location_id = (select id from public.locations where name = 'B-30') where id = :lamp;
select set_config('storage.transition', '', true), set_config('storage.custody', '', true);
select tests.act_as(:maya);
select is(pg_temp.goes_to(:lamp), array['me', 'Sam Helper: stored'], 'with us it can only change within Maya''s account');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :lamp, :sam), '22023', 'We store it on your account. Bring it home first.', 'not go to Sam''s');
select lives_ok(format($$ select public.give_thing(%L, %L, false) $$, :lamp, :maya), 'Maya can make it their own');

-- Others -----------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is(public.whose_thing(:guitar), null, 'Jordan learns nothing');
select is((select count(*)::int from public.whose_things(array[:guitar, :lamp]::uuid[])) + (select count(*)::int from public.places_for_thing(:guitar)), 0, 'in no list');
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :guitar, :jordan), '42501', 'That is not one of your things', 'and takes nothing');
select tests.act_as(:admin);
select throws_ok(format($$ select public.give_thing(%L, %L, false) $$, :guitar, :admin), '42501', null, 'nor do admins');
select is((select count(*)::int from public.items where in_own_place), 0, 'who see none of it');
select tests.act_as_anon();
select throws_ok(format($$ select public.whose_thing(%L) $$, :guitar), '42501', null, 'visitors cannot ask');

-- No longer shared, and leaving ------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.share_own_place(%L, false) $$, :crawl), 'Maya takes the crawlspace back');
select is(pg_temp.of(:guitar), 'Sam, own, nowhere', 'the guitar stays on Sam''s list');
select is((select count(*)::int from public.items where owner_id = :sam), 0, 'and is gone from Maya''s');
select public.share_own_place(:crawl, true);
select tests.act_as(:sam);
select ok((select in_own_place and status = 'stored' from public.items where id = :guitar), 'at home still, as far as we know');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :guitar, :crawl), 'Sam can put it back');
select lives_ok($$ select public.remove_team_member((select id from public.teams_i_am_on())) $$, 'Sam leaves the team');
select is(pg_temp.of(:guitar), 'Sam, own, nowhere', 'and keeps the guitar');
select is(pg_temp.of(:diary), 'Maya, team, nowhere', 'the diary stays the team''s');
select is((select array_agg(title order by title) from public.items), array['Coat', 'Guitar'], 'Sam has their own things');
select tests.act_as(:maya);
select is((select count(*)::int from public.items where id in (:guitar, :coat)), 0, 'and Maya no longer sees them');
select is((select title from public.items where id = :diary), 'Diary', 'but has the diary');

select * from finish();
rollback;
