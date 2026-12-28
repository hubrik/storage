-- Someone on a team who has not given a name yet is shown by their email.
begin;
select no_plan();

\set maya '''00000000-0000-4000-a000-000000000011'''
\set kim  '''00000000-0000-4000-a000-0000000000a1'''
\set home '''a1000000-0000-4000-a000-000000000001'''
\set lamp '''a2000000-0000-4000-a000-000000000001'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :kim, 'authenticated', 'authenticated', 'kim@storage.test', now(), '{}', '{}', now(), now());
update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :kim);
create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null order by invited_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select public.name_team('The Millers');
select public.share_own_place(:home, true);
select public.invite_to_team('kim@storage.test', 'manage');
select tests.act_as(:kim);
select public.answer_team_invitation(pg_temp.seat(), true);

select tests.act_as(:maya);
select is((select array_agg(g ->> 'whose' order by g ->> 'whose' nulls first)
  from jsonb_array_elements(public.whose_thing(:lamp) -> 'goes_to') g),
  array[null, 'kim@storage.test'], 'before giving it, it says to whom');
select public.give_thing(:lamp, :kim, false);
select is(public.whose_thing(:lamp) ->> 'whose', 'kim@storage.test', 'and after, whose it is');

-- The other way around: a team without a name, of someone without a name.
select public.name_team(null);
reset role;
update public.profiles set full_name = ' ' where id = :maya;
select tests.act_as(:kim);
select is((select owner_name from public.teams_i_am_on()), 'maya@storage.test', 'the list of teams says whose it is');
select is(public.whose_thing(:lamp) -> 'goes_to' -> 0 ->> 'whose', 'maya@storage.test’s team', 'and so does giving it');

-- A name wins as soon as there is one.
reset role;
update public.profiles set full_name = 'Kim Miller' where id = :kim;
select tests.act_as(:maya);
select is(public.whose_thing(:lamp) ->> 'whose', 'Kim Miller', 'a name is used once there is one');

select tests.act_as(:kim);
select throws_ok($$ select private.name_or_email('00000000-0000-4000-a000-000000000011') $$, '42501', null, 'nobody can ask for a name or email directly');

select * from finish();
rollback;
