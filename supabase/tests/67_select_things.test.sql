-- Several things chosen on My stuff: moved, sent to our storage and given away, all of them or none.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set sam    '''00000000-0000-4000-a000-0000000000a1'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set crawl  '''a1000000-0000-4000-a000-000000000002'''
\set office '''a1000000-0000-4000-a000-000000000005'''
\set flat   '''a1000000-0000-4000-a000-000000000008'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set diary  '''a2000000-0000-4000-a000-000000000002'''
\set guitar '''a2000000-0000-4000-a000-000000000003'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :sam, 'authenticated', 'authenticated', 'sam@storage.test', now(), '{}',
  '{"full_name":"Sam Helper"}', now(), now());
update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :sam);
create function pg_temp.of(p_ids uuid[]) returns text[] language sql security definer as $$
  select array_agg(i.title || ': ' || split_part(p.full_name, ' ', 1) || ', ' || case when i.shared then 'team' else 'own' end
    || ', ' || l.name || case when i.to_storage_at is null then '' else ', listed' end order by i.title)
  from public.items i join public.profiles p on p.id = i.owner_id join public.locations l on l.id = i.location_id
  where i.id = any (p_ids) $$;
create function pg_temp.goes_to(p_ids uuid[]) returns text[] language sql as $$
  select array_agg(concat_ws(' ', coalesce(whose, 'me'), cardinality(item_ids), stored, place)) from public.things_go_to(p_ids) $$;
create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members order by invited_at desc limit 1 $$;
create function pg_temp.mixer() returns uuid language sql security definer as $$
  select id from public.items where title = 'Stand mixer' $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Maya's home has a crawlspace the family shares, and an office. Sam keeps a guitar in the crawlspace.
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:office, 'locker', 'Office', :home);
select public.add_own_things(:crawl, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select public.add_own_things(:office, '[{"id":"a2000000-0000-4000-a000-000000000002","title":"Diary"}]');
select is(pg_temp.goes_to(array[:lamp, :diary]::uuid[]), null, 'without a team there is nobody to give them to');
select public.name_team('The Millers');
select public.share_own_place(:crawl, true);
select public.invite_to_team('sam@storage.test', 'manage', '{}');
select tests.act_as(:sam);
select public.answer_team_invitation(pg_temp.seat(), true);
select public.add_own_place(:flat, 'site', 'Flat');
select public.add_own_things(:crawl, '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Guitar","own":true}]');

-- Moving -----------------------------------------------------------------------------------------
select tests.act_as(:maya);
select set_eq(format($$ select name from public.places_for_things(array[%L, %L]::uuid[]) $$, :lamp, :diary),
  array['Home', 'Crawlspace', 'Office'], 'Maya''s things can go anywhere at home');
select set_eq(format($$ select name from public.places_for_things(array[%L, %L]::uuid[]) $$, :diary, :guitar),
  array['Crawlspace'], 'together with Sam''s only where Sam can get to');
select is((select count(*)::int from public.places_for_things(array[:lamp, pg_temp.mixer()])), 0, 'and nowhere with something we store');
select throws_ok(format($$ select public.move_own_things(array[%L, %L]::uuid[], %L) $$, :lamp, :guitar, :office), '42501', null,
  'one that cannot go');
select is(pg_temp.of(array[:lamp]::uuid[]), array['Lamp: Maya, team, Crawlspace'], 'keeps the others where they are');
select lives_ok(format($$ select public.move_own_things(array[%L, %L, %L]::uuid[], %L) $$, :lamp, :diary, :diary, :office), 'two are moved');
select is(pg_temp.of(array[:lamp, :diary]::uuid[]), array['Diary: Maya, own, Office', 'Lamp: Maya, team, Office'], 'and keep their owner');
select throws_ok(format($$ select public.move_own_things('{}', %L) $$, :office), '22023', 'Choose between 1 and 1000 things', 'something has to be chosen');

-- To our storage ---------------------------------------------------------------------------------
select throws_ok(format($$ select public.pickup_own_things(array[%L, %L]::uuid[], true) $$, :lamp, :guitar), '42501', null,
  'Sam''s guitar is not Maya''s to send');
select lives_ok(format($$ select public.pickup_own_things(array[%L, %L]::uuid[], true) $$, :lamp, :diary), 'two go on the list');
select is(pg_temp.of(array[:lamp, :diary]::uuid[]), array['Diary: Maya, own, Office, listed', 'Lamp: Maya, team, Office, listed'], 'for the next pickup');
select public.pickup_own_things(array[:lamp, :diary]::uuid[], false);
select is(pg_temp.of(array[:lamp, :diary]::uuid[]), array['Diary: Maya, own, Office', 'Lamp: Maya, team, Office'], 'and off it');

-- Giving -----------------------------------------------------------------------------------------
select is(pg_temp.goes_to(array[:lamp, :diary, :guitar]::uuid[]), array['me 1 0 0', 'Sam Helper 0 0 1', 'The Millers 1 0 0'],
  'each choice says which can go, and what is in the way');
select is((select item_ids from public.things_go_to(array[:lamp, :diary]::uuid[]) where shared), array[:diary]::uuid[], 'only the diary is not the team''s yet');
select lives_ok(format($$ select public.give_things(array[%L]::uuid[], %L, true) $$, :diary, :maya), 'it goes to the team');
select throws_ok(format($$ select public.give_things(array[%L, %L]::uuid[], %L, false) $$, :lamp, :guitar, :maya), '42501',
  'Only its owner can give it to someone', 'Maya cannot take the guitar');
select is(pg_temp.of(array[:lamp]::uuid[]), array['Lamp: Maya, team, Office'], 'and then the lamp is not given either');
select lives_ok(format($$ select public.give_things(array[%L, %L]::uuid[], %L, false) $$, :lamp, :diary, :maya), 'both become Maya''s own');
select is(pg_temp.of(array[:lamp, :diary]::uuid[]), array['Diary: Maya, own, Office', 'Lamp: Maya, own, Office'], 'together');

-- Others -----------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is((select count(*)::int from public.things_go_to(array[:lamp]::uuid[])) + (select count(*)::int from public.places_for_things(array[:lamp]::uuid[])), 0,
  'Jordan learns nothing');
select throws_ok(format($$ select public.move_own_things(array[%L]::uuid[], %L) $$, :lamp, :crawl), '42501', null, 'moves nothing');
select throws_ok(format($$ select public.pickup_own_things(array[%L]::uuid[], true) $$, :lamp), '42501', null, 'sends nothing');
select throws_ok(format($$ select public.give_things(array[%L]::uuid[], %L, false) $$, :lamp, :jordan), '42501', null, 'and takes nothing');
select tests.act_as(:staff);
select throws_ok(format($$ select public.move_own_things(array[%L]::uuid[], %L) $$, :lamp, :crawl), '42501', null, 'nor do staff');

select * from finish();
rollback;
