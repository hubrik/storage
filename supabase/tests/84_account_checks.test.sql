-- What only the person does, the path of a photo, and the password of a sign-up.
begin;
select no_plan();

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set at_ai  '''c5000000-0000-4000-a000-000000000001'''

insert into auth.sessions (id, user_id, created_at, updated_at) values (:at_ai, :maya, now(), now());
update public.profiles set home_unlimited = true where id = :maya;

create function pg_temp.act_as_ai(p_user uuid, p_session uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true);
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'client_id', 'c6000000-0000-4000-a000-000000000001', 'session_id', p_session)::text, true);
$$;
\set words '''Only you can do this yourself, in the app or on stor.ist'''

-- The person ---------------------------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok($$ select public.invite_to_team('first@storage.test', 'view') $$, 'the person invites someone');
select lives_ok($$ select public.request_email_code('maya-extra@storage.test') $$, 'and adds an email');
select tests.act_as(:jordan);
select lives_ok(format($$ select public.invite_to_team(%L, 'view') $$, 'maya@storage.test'), 'somebody invites her');
select tests.reset_role();
select id as first from public.team_members where email = 'first@storage.test' \gset
select id as asked from public.team_members where owner_id = :jordan \gset

-- Their AI -----------------------------------------------------------------------------------------
select pg_temp.act_as_ai(:maya, :at_ai);
select throws_ok($$ select public.invite_to_team('second@storage.test', 'manage') $$, '42501', :words, 'an AI invites nobody');
select throws_ok(format($$ select public.change_team_member(%L, 'manage') $$, :'first'), '42501', :words, 'gives nobody more');
select throws_ok(format($$ select public.answer_team_invitation(%L, true) $$, :'asked'), '42501', :words, 'joins no team');
select throws_ok($$ select public.request_email_code('second@storage.test') $$, '42501', :words, 'adds no email');
select lives_ok(format($$ select public.remove_team_member(%L) $$, :'first'), 'it can take someone off');
select lives_ok(format($$ select public.answer_team_invitation(%L, false) $$, :'asked'), 'and say no to an invitation');
select tests.reset_role();

-- The rest is on the tables.
select set_config('request.jwt.claims', json_build_object('sub', :maya, 'role', 'authenticated', 'client_id', 'x')::text, true);
select throws_ok(format($$ insert into public.payouts (id, customer_id, amount) values (gen_random_uuid(), %L, 5000) $$, :maya), '42501', :words, 'an AI asks for no payout');
select throws_ok(format($$ insert into public.profile_emails (profile_id, email) values (%L, 'third@storage.test') $$, :maya), '42501', :words, 'confirms no email');
select throws_ok(format($$ insert into public.agreement_acceptances (customer_id, version) values (%L, 1) $$, :maya), '42501', :words, 'agrees to nothing');
select throws_ok($$ insert into public.host_helpers (application_id, name, email) values (gen_random_uuid(), 'Helper', 'helper@storage.test') $$, '42501', :words, 'and brings in no helper');
select tests.reset_role();

-- Photos --------------------------------------------------------------------------------------------
select id as mine from public.items where owner_id = :maya limit 1 \gset
select id as other from public.items where owner_id = :jordan limit 1 \gset
select tests.act_as(:maya);
select lives_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%L, %L, 'customer_pre') $$,
  :'mine', :'mine' || '/5a9c-1_b.jpg'), 'a photo in the folder of its thing');
select throws_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%L, %L, 'customer_pre') $$,
  :'mine', :'mine' || rest), '23514', null, 'not ' || rest)
from unnest(array['/../' || :'other' || '/x.jpg', '/%2e%2e/x.jpg', '/a/b.jpg', '/..', '/x.jpg?a', E'/x.jpg\n', '/.jpg', '/']) rest;
select tests.reset_role();

-- Signing up ----------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, confirmation_sent_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'c7000000-0000-4000-a000-000000000001', 'authenticated', 'authenticated', 'typed@storage.test', 'typed', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c7000000-0000-4000-a000-000000000002', 'authenticated', 'authenticated', 'made@storage.test', 'made', null, '{}', '{}', now(), now());
update auth.users set email_confirmed_at = now() where id::text like 'c7000000%';
select is(array_agg(encrypted_password::text order by id), array['', 'made'], 'a password from signing up is gone, one of ours is not')
  from auth.users where id::text like 'c7000000%';
update auth.users set encrypted_password = 'later' where id = 'c7000000-0000-4000-a000-000000000001';
select is(encrypted_password::text, 'later', 'one set later stays') from auth.users where id = 'c7000000-0000-4000-a000-000000000001';

select * from finish();
rollback;
