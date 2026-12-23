-- Extra emails: confirmed with a code, copied on what we send, and never a second account.
begin;
select plan(31);

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set staff  '''00000000-0000-4000-a000-000000000002'''

create function pg_temp.code(p_email text) returns text language sql security definer as $$
  select substring(body from '\m\d{6}\M') from public.emails
  where to_email = p_email and subject like '%code to add%' order by created_at desc, ctid desc limit 1 $$;
create function pg_temp.mail(p_email text, p_subject text) returns int language sql security definer as $$
  select count(*)::int from public.emails where to_email = p_email and subject like p_subject $$;
create function pg_temp.new_user(p_email text, p_confirmed boolean) returns void language sql security definer as $$
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', p_email,
    case when p_confirmed then now() end, '{}', '{}', now(), now()) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select tests.act_as_anon();
select throws_ok($$ select public.request_email_code('a@b.test') $$, '42501', null, 'visitors cannot ask for a code');
select throws_ok($$ select * from public.profile_emails $$, '42501', null, 'visitors cannot read emails');

select tests.act_as(:maya);
select throws_ok($$ select public.request_email_code('nope') $$, 'P0001', 'Enter a valid email address', 'it has to be an email');
select throws_ok($$ select public.request_email_code('Maya@storage.test') $$, 'P0001', 'That is already your main email', 'not the main one again');
select throws_ok($$ insert into public.profile_emails (profile_id, email) values ('00000000-0000-4000-a000-000000000011', 'x@y.test') $$,
  '42501', null, 'no email without a code');
select lives_ok($$ select public.request_email_code(' Maya.Work@storage.test ') $$, 'a code is sent');
select is(public.confirm_email_code('maya.work@storage.test', 'abc'), 'wrong', 'a wrong code does not add it');
select tests.act_as(:jordan);
select is(public.confirm_email_code('maya.work@storage.test', pg_temp.code('maya.work@storage.test')), 'wrong', 'the code is only for who asked');
select tests.act_as(:maya);
select is(public.confirm_email_code('maya.work@storage.test', pg_temp.code('maya.work@storage.test')), 'added', 'the right code adds it');
select is(public.confirm_email_code('maya.work@storage.test', pg_temp.code('maya.work@storage.test')), 'wrong', 'a code works once');
select is((select array_agg(email) from public.profile_emails), array['maya.work@storage.test'], 'she sees it');
select is(pg_temp.mail('maya@storage.test', 'An email was added%'), 1, 'the main email is told');
select is(pg_temp.mail('maya.work@storage.test', 'An email was added%'), 0, 'the new one is not');
select throws_ok($$ select public.request_email_code('maya.work@storage.test') $$, 'P0001', 'That email is already on your account', 'not twice');

select tests.act_as(:jordan);
select is((select count(*)::int from public.profile_emails), 0, 'other customers do not see it');
select lives_ok($$ select public.request_email_code('maya.work@storage.test') $$, 'asking does not say that it is taken');
select is(public.confirm_email_code('maya.work@storage.test', pg_temp.code('maya.work@storage.test')), 'taken', 'an email is on one account only');
select public.request_email_code('maya@storage.test');
select is(public.confirm_email_code('maya@storage.test', pg_temp.code('maya@storage.test')), 'taken', 'nor can it be the main one of another');
select public.remove_email('maya.work@storage.test');
select tests.act_as(:staff);
select is((select count(*)::int from public.profile_emails), 1, 'others cannot remove it, and staff see it');

-- Five wrong tries end a code.
select tests.act_as(:jordan);
select public.request_email_code('jo2@storage.test');
select public.confirm_email_code('jo2@storage.test', 'x') from generate_series(1, 5);
select is(public.confirm_email_code('jo2@storage.test', pg_temp.code('jo2@storage.test')), 'wrong', 'the sixth try fails, even when right');
select public.request_email_code('jo2@storage.test') from generate_series(1, 3);
select throws_ok($$ select public.request_email_code('jo3@storage.test') $$, 'P0001', 'Too many codes for now. Try again in an hour.', 'six codes an hour');

-- Copies.
select tests.reset_role();
insert into public.emails (to_email, to_name, subject, body) values ('maya@storage.test', 'Maya', 'Bill test', 'x');
select is(pg_temp.mail('maya.work@storage.test', 'Bill test'), 1, 'an extra email gets a copy, once');
select is(pg_temp.mail('maya@storage.test', 'Bill test'), 1, 'the main one gets one');

-- Accounts and extra emails do not overlap.
select throws_ok($$ select pg_temp.new_user('Maya.Work@storage.test', true) $$, '23505', null, 'an extra email cannot open a second account');
delete from private.email_codes;
select pg_temp.new_user('ghost@storage.test', false);
select tests.act_as(:maya);
select public.request_email_code('ghost@storage.test');
select is(public.confirm_email_code('ghost@storage.test', pg_temp.code('ghost@storage.test')), 'added', 'an account nobody opened gives way');

-- A new main email.
select tests.reset_role();
update auth.users set email = 'maya.work@storage.test' where id = :maya;
select is((select email from public.profiles where id = :maya), 'maya.work@storage.test', 'the profile follows the sign-in');
select set_eq($$ select email from public.profile_emails where profile_id = '00000000-0000-4000-a000-000000000011' $$,
  array['ghost@storage.test', 'maya@storage.test'], 'the old one stays as an extra');
select is(pg_temp.mail('maya@storage.test', 'Your main email was changed'), 1, 'and is told');

select tests.act_as(:maya);
select public.remove_email('GHOST@storage.test');
select is((select count(*)::int from public.profile_emails), 1, 'she removes one');

-- Deleting the account. What blocks it is set aside: only the emails matter here.
select tests.reset_role();
create or replace function private.deletion_blockers(p_customer_id uuid) returns text[] language sql as $$ select '{}'::text[] $$;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.erase_account(:maya);
reset role;
select is((select count(*)::int from public.profile_emails where profile_id = :maya), 0, 'extra emails go with the account');
update auth.users set email = 'scrambled', deleted_at = now() where id = :maya;
select is((select email from public.profiles where id = :maya), null, 'and the scrambled sign-in email does not come back to the profile');

select * from finish();
rollback;
