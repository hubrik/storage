-- Someone on a team lets the person who started it see their own things too.
begin;
select no_plan();

\set maya '''00000000-0000-4000-a000-000000000011'''
\set kim  '''00000000-0000-4000-a000-0000000000a1'''
\set lee  '''00000000-0000-4000-a000-0000000000a2'''
\set home '''a1000000-0000-4000-a000-000000000001'''
\set lamp '''a2000000-0000-4000-a000-000000000001'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', email, now(), '{}',
  jsonb_build_object('full_name', name), now(), now()
from (values (:kim, 'kim@storage.test', 'Kim Miller'), (:lee, 'lee@storage.test', 'Lee Miller')) p (id, email, name);
update public.profiles set own_places = true, home_unlimited = true where id in (:kim, :lee);
create function pg_temp.seat(p_owner uuid, p_member uuid) returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null and owner_id = p_owner and member_id = p_member $$;
create function pg_temp.seats(p_owner uuid) returns bigint language sql security definer as $$
  select count(*) from public.team_members where removed_at is null and owner_id = p_owner $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:kim);
select public.add_own_place(:home, 'site', 'Cabin');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');

-- Maya has both on the team.
select tests.act_as(:maya);
select public.invite_to_team('kim@storage.test', 'manage');
select public.invite_to_team('lee@storage.test', 'manage');
select tests.act_as(:kim);
select throws_ok(format('select public.share_back(%L, ''view'')', (select id from public.teams_i_am_on())),
  'P0002', null, 'not before saying yes');
select public.answer_team_invitation((select id from public.teams_i_am_on()), true);
select tests.act_as(:lee);
select public.answer_team_invitation((select id from public.teams_i_am_on()), true);

select tests.act_as(:maya);
select is_empty(format('select 1 from public.items where id = %L', :lamp), 'on its own a team works one way');

select throws_ok(format('select public.share_back(%L, ''view'')', pg_temp.seat(:maya, :kim)),
  'P0002', null, 'whoever has the team cannot take it');
select tests.act_as(:lee);
select throws_ok(format('select public.share_back(%L, ''view'')', pg_temp.seat(:maya, :kim)),
  'P0002', null, 'and nobody can do it for someone else');

select tests.act_as(:kim);
select is_empty('select public.teams_i_share_with()', 'nothing is shared back yet');
select public.share_back(pg_temp.seat(:maya, :kim), 'view');
select results_eq('select public.teams_i_share_with()', format('select %L::uuid', pg_temp.seat(:maya, :kim)), 'now it is');
select results_eq('select email, role::text, everything, joined from public.my_team()',
  $$ values ('maya@storage.test', 'view', true, true) $$, 'and Maya is on the team of Kim');

select tests.act_as(:maya);
select isnt_empty(format('select 1 from public.items where id = %L', :lamp), 'Maya sees what is Kim''s');
select results_eq('select owner_id, everything, joined, own from public.teams_i_am_on()',
  format('select %L::uuid, true, true, true', :kim), 'as a list of its own, with nothing to answer');
select throws_ok(format('select public.remove_own_thing(%L)', :lamp), null, null, 'but cannot change it');
select tests.act_as(:lee);
select is_empty(format('select 1 from public.items where id = %L', :lamp), 'others on the team do not see it');

-- Again, with more.
select tests.act_as(:kim);
select public.share_back(pg_temp.seat(:maya, :kim), 'manage');
select is(pg_temp.seats(:kim), 1::bigint, 'twice is still one seat');
select is((select role::text from public.my_team()), 'manage', 'with what was chosen last');

-- And it stops.
select public.remove_team_member((select id from public.my_team()));
select is_empty('select public.teams_i_share_with()', 'Kim takes it back');
select tests.act_as(:maya);
select is_empty(format('select 1 from public.items where id = %L', :lamp), 'and Maya sees it no more');

-- An invitation Maya did not answer yet is used, not doubled.
select tests.act_as(:kim);
select public.invite_to_team('maya@storage.test', 'view', '{}');
select public.share_back(pg_temp.seat(:maya, :kim), 'view');
select is(pg_temp.seats(:kim), 1::bigint, 'an open invitation becomes the seat');
select is((select everything and joined from public.my_team()), true, 'joined, for everything');

reset role;
set local role anon;
select throws_ok('select public.teams_i_share_with()', '42501', null, 'not without signing in');

select * from finish();
rollback;
