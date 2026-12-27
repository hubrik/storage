-- Admins edit customers; nobody else edits anyone but themselves.
begin;
select plan(11);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

insert into public.profile_emails (profile_id, email) values
  (:maya, 'maya.old@storage.test'), (:maya, 'maya.work@storage.test'), (:staff, 'sam.home@storage.test');

select tests.act_as_anon();
select throws_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000011', 'maya.old@storage.test') $$, '42501', null, 'not visitors');
select tests.act_as(:jordan);
select throws_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000011', 'maya.old@storage.test') $$, '42501', 'Only admins can do this', 'not another customer');
select tests.act_as(:staff);
select throws_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000011', 'maya.old@storage.test') $$, '42501', 'Only admins can do this', 'not staff');
update public.profiles set full_name = 'Changed' where id = :maya;
select isnt((select full_name from public.profiles where id = :maya), 'Changed', 'staff read a customer but do not change them');

select tests.act_as(:admin);
update public.profiles set full_name = 'Maya New', phone = '250 555 0199' where id = :maya;
select is((select full_name || ' ' || phone from public.profiles where id = :maya), 'Maya New 250 555 0199', 'an admin changes the name and phone');
select lives_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000011', ' Maya.Old@storage.test ') $$, 'an admin takes an extra email off');
select is((select array_agg(email) from public.profile_emails where profile_id = :maya), array['maya.work@storage.test'], 'only that one');
select lives_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000011', 'maya.old@storage.test') $$, 'a repeated press is harmless');
select lives_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000012', 'maya.work@storage.test') $$, 'the wrong customer');
select is((select count(*)::int from public.profile_emails where email = 'maya.work@storage.test'), 1, 'does not lose someone else their email');
select throws_ok($$ select public.remove_customer_email('00000000-0000-4000-a000-000000000002', 'sam.home@storage.test') $$, '22023', 'That is not a customer', 'the team is not edited here');

select * from finish();
rollback;
