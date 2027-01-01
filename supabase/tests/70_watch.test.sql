-- The Apple Watch app: what it shows, and where a thing goes out to and back to.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set sam    '''00000000-0000-4000-a000-0000000000a1'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set crawl  '''a1000000-0000-4000-a000-000000000002'''
\set shelf  '''a1000000-0000-4000-a000-000000000003'''
\set office '''a1000000-0000-4000-a000-000000000005'''
\set flat   '''a1000000-0000-4000-a000-000000000008'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set diary  '''a2000000-0000-4000-a000-000000000002'''
\set guitar '''a2000000-0000-4000-a000-000000000003'''

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :sam, 'authenticated', 'authenticated', 'sam@storage.test', now(), '{}',
  '{"full_name":"Sam Helper"}', now(), now());
update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :sam);
-- The moves here are all in one transaction, and the last one has to be known.
alter table public.scan_events alter column occurred_at set default clock_timestamp();
create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members order by invited_at desc limit 1 $$;
-- "place > out / back" of a thing, as the watch gets it.
create function pg_temp.shows(p_id uuid) returns text language sql as $$
  with w as (select public.watch_home() as h),
  p as (select x->>'id' as id, x->>'name' as name from w, jsonb_array_elements(w.h->'places') x)
  select concat_ws(' ', t->>'place', '>', coalesce((select name from p where id = t->>'out_to'), '-'), '/',
    coalesce((select name from p where id = t->>'back_to'), '-'))
  from w, jsonb_array_elements(w.h->'things') t where t->>'id' = p_id::text $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:shelf, 'shelf', 'Left shelf', :crawl);
select public.add_own_place(:office, 'locker', 'Office', :home);
select public.add_own_things(:shelf, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select public.add_own_things(:office, '[{"id":"a2000000-0000-4000-a000-000000000002","title":"Diary"}]');

select is(pg_temp.shows(:lamp), 'Left shelf > Home / -', 'a thing on a shelf can be taken out');
select public.move_own_thing(:lamp, :home);
select is(pg_temp.shows(:lamp), 'Home > - / Left shelf', 'and goes back where it was');
select public.move_own_thing(:lamp, :shelf);
select is(pg_temp.shows(:lamp), 'Left shelf > Home / -', 'and is put away then');
select public.move_own_thing(:diary, :home);
select is(pg_temp.shows(:diary), 'Home > - / -', 'what was loose in an area was not put away');
select public.move_own_thing(:diary, :office);

select public.add_own_place('a1000000-0000-4000-a000-000000000009', 'bin', 'Bin 1', :office);
select is((select count(*)::int from jsonb_array_elements(public.watch_home()->'places') x
  where not (x->>'can_put')::boolean), 0, 'things can go anywhere at home, also in a bin without a label');

-- What we store ----------------------------------------------------------------------------------
select ok(exists (select 1 from jsonb_array_elements(public.watch_home()->'things') t
  where (t->>'with_us')::boolean), 'what we store is there to find');
select ok(not exists (select 1 from jsonb_array_elements(public.watch_home()->'things') t
  where (t->>'with_us')::boolean and ((t->>'can_move')::boolean or t->>'out_to' is not null or t->>'place' is not null)),
  'but not to move, and without our shelves');

-- Someone who shares the crawlspace, with a thing of their own in it ------------------------------
select public.name_team('The Millers');
select public.share_own_place(:crawl, true);
select public.invite_to_team('sam@storage.test', 'manage', '{}');
select tests.act_as(:sam);
select public.answer_team_invitation(pg_temp.seat(), true);
select public.add_own_place(:flat, 'site', 'Flat');
select public.add_own_things(:shelf, '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Guitar","own":true}]');
select is(pg_temp.shows(:guitar), 'Left shelf > Crawlspace / -', 'Sam''s guitar goes no further than what is shared');
select is(pg_temp.shows(:diary), null, 'Maya''s office stays private');
select is((select x->>'whose' from jsonb_array_elements(public.watch_home()->'places') x where x->>'id' = :crawl), 'The Millers',
  'a shared place says whose it is');
select tests.act_as(:maya);
select is(pg_temp.shows(:guitar), 'Left shelf > Crawlspace / -', 'and Maya cannot take it into the private part');
select lives_ok(format($$ select public.move_own_thing(%L, %L) $$, :guitar, :crawl), 'where it says it goes, it can go');
select is(pg_temp.shows(:guitar), 'Crawlspace > - / Left shelf', 'and back');
select public.move_own_thing(:lamp, :crawl);
select public.remove_own_place(:shelf);
select is(pg_temp.shows(:guitar), 'Crawlspace > - / -', 'not to a shelf that is gone');

-- Others -----------------------------------------------------------------------------------------
select tests.act_as(:jordan);
select is(pg_temp.shows(:lamp), null, 'Jordan sees none of it');
select tests.act_as(:staff);
select is(pg_temp.shows(:lamp), null, 'nor does our team');
set local role anon;
select throws_ok($$ select public.watch_home() $$, '42501', null, 'signed out there is nothing');

select * from finish();
rollback;
