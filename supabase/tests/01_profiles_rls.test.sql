-- Phase 0 check: a customer cannot read another customer's profile.
begin;
select plan(14);

-- Seeded users
\set admin    '''00000000-0000-4000-a000-000000000001'''
\set staff    '''00000000-0000-4000-a000-000000000002'''
\set driver   '''00000000-0000-4000-a000-000000000003'''
\set maya     '''00000000-0000-4000-a000-000000000011'''
\set jordan   '''00000000-0000-4000-a000-000000000012'''

select is(
  (select role::text from public.profiles where id = :maya),
  'customer', 'sign-up trigger gives new users the customer role');
select is(
  (select role::text from public.profiles where id = :staff),
  'staff', 'invited team members get the role from app_metadata');

-- Customer Maya
select tests.act_as(:maya);
select is((select count(*)::int from public.profiles), 1, 'a customer sees exactly one profile');
select is((select id from public.profiles), :maya::uuid, 'and it is their own');
select is_empty($$ select * from public.profiles where id = '00000000-0000-4000-a000-000000000012' $$,
  'a customer cannot read another customer''s profile');
select lives_ok($$ update public.profiles set full_name = 'Maya M.' where id = '00000000-0000-4000-a000-000000000011' $$,
  'a customer can edit their own name');
select throws_ok($$ update public.profiles set role = 'admin' where id = '00000000-0000-4000-a000-000000000011' $$,
  '42501', null, 'a customer cannot change their own role');
select results_eq($$ with u as (update public.profiles set full_name = 'x' where id = '00000000-0000-4000-a000-000000000012' returning 1) select count(*)::int from u $$,
  array[0], 'a customer cannot edit another customer''s profile');
select throws_ok($$ select public.set_user_role('00000000-0000-4000-a000-000000000011', 'admin') $$,
  '42501', null, 'a customer cannot call set_user_role');
select is_empty($$ select * from public.locations where kind in ('region', 'site', 'locker', 'shelf') $$,
  'a customer cannot read the location tree beyond their own bins');

-- Staff
select tests.act_as(:staff);
select ok((select count(*) from public.profiles) >= 5, 'staff can read all profiles');
select ok((select count(*) from public.locations where kind = 'bin') = 40, 'staff see the 40 seeded bins');

-- Admin
select tests.act_as(:admin);
select lives_ok($$ select public.set_user_role('00000000-0000-4000-a000-000000000012', 'driver') $$,
  'an admin can change a role');

-- Anonymous
select tests.act_as_anon();
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anonymous visitors cannot read profiles');

select * from finish();
rollback;
