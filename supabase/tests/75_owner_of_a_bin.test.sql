-- A bin in a shared space that belongs to one person.
begin;
select no_plan();

\set maya '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set kim  '''00000000-0000-4000-a000-0000000000a1'''
\set lee  '''00000000-0000-4000-a000-0000000000a2'''
\set house '''a1000000-0000-4000-a000-000000000001'''
\set bin '''a1000000-0000-4000-a000-000000000002'''
\set office '''a1000000-0000-4000-a000-000000000003'''
\set own_bin '''a1000000-0000-4000-a000-000000000004'''
\set lamp '''a2000000-0000-4000-a000-000000000001'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', email, now(), '{}',
  jsonb_build_object('full_name', name), now(), now()
from (values (:kim, 'kim@storage.test', 'Kim Miller'), (:lee, 'lee@storage.test', 'Lee Miller')) p (id, email, name);
update public.profiles set own_places = true, home_unlimited = true, team_name = null where id in (:maya, :kim, :lee);
update public.profiles set team_name = 'The Millers' where id = :maya;
create function pg_temp.of(p_id uuid) returns uuid language sql security definer as $$
  select belongs_to from public.locations where id = p_id $$;
create function pg_temp.lamp() returns text language sql security definer as $$
  select owner_id::text || shared from public.items where id = 'a2000000-0000-4000-a000-000000000001' $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:house, 'site', 'House', p_shared => true);
select public.add_own_place(:bin, 'bin', 'Bin 1', :house);
select public.add_own_place(:office, 'locker', 'Office', :house);
select public.share_own_place(:office, false);
select public.add_own_place(:own_bin, 'bin', 'Bin 2', :office);
select public.invite_to_team('kim@storage.test', 'manage', '{}');
select public.invite_to_team('lee@storage.test', 'view', '{}');
select public.add_own_things(:house, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select throws_ok(format('select public.give_bin(%L, %L, false)', :bin, :kim), '42501', null, 'not to who did not join yet');
select tests.act_as(:kim);
select public.answer_team_invitation((select id from public.teams_i_am_on()), true);
select tests.act_as(:lee);
select public.answer_team_invitation((select id from public.teams_i_am_on()), true);

select tests.act_as(:maya);
select is(public.whose_bin(:bin) ->> 'whose', 'The Millers', 'to begin with it is the team''s');
select is((select jsonb_agg(g -> 'whose') from jsonb_array_elements(public.whose_bin(:bin) -> 'goes_to') g),
  '[null, "Kim Miller", "Lee Miller"]', 'and Maya can take it, or give it to anyone on the team');
select is(public.whose_bin(:own_bin), null, 'a bin in a private area is of who has the area');
select throws_ok(format('select public.give_bin(%L, %L, false)', :own_bin, :kim), '22023', null, 'and cannot be given');
select throws_ok(format('select public.give_bin(%L, %L, false)', :house, :kim), '22023', null, 'nor can a whole place');
select throws_ok(format('select public.give_bin(%L, %L, false)', :bin, :jordan), '42501', null, 'nor to someone who is not on the team');

select tests.act_as(:kim);
select is(public.whose_bin(:bin) -> 'goes_to', '[]', 'someone who manages cannot take it');
select throws_ok(format('select public.give_bin(%L, %L, false)', :bin, :kim), '42501', null, 'also not by asking');

select tests.act_as(:maya);
select public.give_bin(:bin, :kim, false);
select public.give_bin(:bin, :kim, false);
select results_eq('select id, person_id, whose from public.whose_bins()',
  format('select %L::uuid, %L::uuid, %L', :bin, :kim, 'Kim Miller'), 'now it is Kim''s');

select tests.act_as(:lee);
select is(public.whose_bin(:bin) ->> 'whose', 'Kim Miller', 'everyone on the team sees whose it is');
select isnt_empty(format('select 1 from public.own_places(%L) where id = %L', :maya, :bin), 'and still sees the bin');
select is(public.whose_bin(:bin) -> 'goes_to', '[]', 'Lee cannot change it');
select throws_ok(format('select public.give_bin(%L, %L, true)', :bin, :maya), '42501', null, 'also not by asking');
select tests.act_as(:jordan);
select is(public.whose_bin(:bin), null, 'a stranger learns nothing');
select is_empty(format('select 1 from public.whose_bins(%L)', :maya), 'nor from the list');
select throws_ok(format('select public.give_bin(%L, %L, true)', :bin, :maya), '42501', null, 'and changes nothing');

-- Kim's to give back.
select tests.act_as(:kim);
select is(public.whose_bin(:bin) ->> 'whose', null, 'for Kim it is theirs');
select is((select jsonb_agg(g -> 'whose') from jsonb_array_elements(public.whose_bin(:bin) -> 'goes_to') g),
  '["The Millers"]', 'and can go back to the team');
select public.give_bin(:bin, :maya, true);
select is(pg_temp.of(:bin), null, 'the team''s again');

-- Things in it keep their owner. In a place of one person, a bin is of that person.
select tests.reset_role();
select set_config('storage.custody', 'on', true);
update public.items set location_id = :bin where id = :lamp;
select set_config('storage.custody', '', true);
select tests.act_as(:maya);
select public.give_bin(:bin, :kim, false);
select is(pg_temp.lamp(), :maya || 'true', 'what is in it stays the team''s');
select public.move_own_place(:bin, :office);
select is(pg_temp.of(:bin), null, 'moved to a private area, it is of who has that');
select public.move_own_place(:bin, :house);
select public.give_bin(:bin, :kim, false);
select public.share_own_place(:house, false);
select is(pg_temp.of(:bin), null, 'and so when the space is no longer shared');
select public.share_own_place(:house, true);

-- Someone leaves.
select public.give_bin(:bin, :lee, false);
select public.remove_team_member((select id from public.my_team() where email = 'lee@storage.test'));
select is(pg_temp.of(:bin), null, 'the bins of someone who leaves are the team''s');

select public.give_bin(:bin, :maya, false);
select is(public.whose_bin(:bin) ->> 'whose', null, 'Maya can have one too');
select tests.act_as(:kim);
select is(public.whose_bin(:bin) ->> 'whose', 'Maya Customer', 'which Kim sees');

reset role;
set local role anon;
select throws_ok('select public.whose_bins()', '42501', null, 'not without signing in');

select * from finish();
rollback;
