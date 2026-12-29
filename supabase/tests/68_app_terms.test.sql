-- The app and plan terms: accepted before the plan is bought, with a copy by email when it starts.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create function pg_temp.stripe(p_status text, p_cancels boolean default false) returns void language plpgsql as $$
begin
  perform tests.reset_role();
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.record_home_plan('cus_terms_maya', 'sub_terms_maya', p_status, 1500, '2027-02-01T20:00:00Z', p_cancels);
end $$;
create function pg_temp.copies(p_to text) returns int language sql security definer as $$
  select count(*)::int from public.emails where to_email = p_to and subject = 'Your STOR.IST Unlimited plan' $$;
create function pg_temp.copy(p_to text) returns text language sql security definer as $$
  select body from public.emails where to_email = p_to and subject = 'Your STOR.IST Unlimited plan' order by created_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
update public.profiles set stripe_customer_id = 'cus_terms_maya' where id = :maya;

-- Accepting ------------------------------------------------------------------------------------
select tests.act_as_anon();
select ok((select draft from public.legal_documents where kind = 'app_terms'), 'anyone can read them, and they are a draft');
select throws_ok($$ select public.accept_app_terms(1) $$, '42501', null, 'visitors cannot accept');
select tests.act_as(:maya);
select throws_ok($$ select public.accept_app_terms(2) $$, 'P0001', null, 'only the version in force can be accepted');
select throws_ok($$ select public.accept_app_terms(null) $$, 'P0001', null, 'and not none');
select throws_ok(format($$ insert into public.app_terms_acceptances (customer_id, version) values (%L, 1) $$, :maya), '42501', null,
  'it is only written by accepting');
select ok(public.accept_app_terms(1) is not null, 'a customer accepts the version they read');
select is(public.accept_app_terms(1), (select accepted_at from public.app_terms_acceptances), 'twice keeps the first time');
select is((select count(*)::int from public.agreement_acceptances where accepted_at = now()), 0, 'it is not the storage agreement');
select tests.act_as(:jordan);
select is((select count(*)::int from public.app_terms_acceptances), 0, 'others do not see it');
select tests.act_as(:staff);
select is((select count(*)::int from public.app_terms_acceptances where customer_id = :maya), 1, 'staff at the site can see who accepted');

-- An AI of theirs does not accept for them.
select tests.act_as(:jordan);
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x","session_id":"00000000-0000-4000-a000-0000000000ff"}')::text, true);
select throws_like($$ select public.accept_app_terms(1) $$, 'Only you can accept%', 'an AI does not accept for someone');

-- The copy -------------------------------------------------------------------------------------
select pg_temp.stripe('incomplete');
select is(pg_temp.copies('maya@storage.test'), 0, 'nothing is sent before it is paid');
select pg_temp.stripe('active');
select is(pg_temp.copies('maya@storage.test'), 1, 'a copy is sent when the plan starts');
select ok(pg_temp.copy('maya@storage.test') like '%Price: $15.00 CAD a month%', 'with the price');
select ok(pg_temp.copy('maya@storage.test') like '%The next payment is on February 1, 2027.%', 'the next payment');
select ok(pg_temp.copy('maya@storage.test') like '%{{site}}/places/plan%', 'how to cancel');
select ok(pg_temp.copy('maya@storage.test') like '%the terms you accepted on%version 1%Nothing is deleted.%The laws of British Columbia%', 'and all of the terms');
select ok(pg_temp.copy('maya@storage.test') not like '%## %', 'without marks for headings');
select pg_temp.stripe('active');
select pg_temp.stripe('past_due');
select pg_temp.stripe('active', true);
select is(pg_temp.copies('maya@storage.test'), 1, 'once, not with every payment');
select pg_temp.stripe('canceled');
select is(pg_temp.copies('maya@storage.test'), 1, 'nor when it ends');

-- Bought in an app that did not ask yet.
select lives_ok(format($$ select public.record_apple_plan('apple_terms', %L, null, 'active', 1499, 'USD', false, '2027-02-01T20:00:00Z', false) $$, :jordan), 'Apple has news');
select ok(pg_temp.copy('jordan@storage.test') like '%Price: $14.99 USD a month%Settings of your iPhone%the terms in force, version 1%', 'they get the terms in force');

-- A new version, later.
select tests.act_as('00000000-0000-4000-a000-000000000001');
select is(public.publish_legal_document('app_terms', 'App and plan terms', repeat('New words. ', 5), false), 2, 'an admin publishes a new version');
select tests.act_as(:maya);
select throws_ok($$ select public.accept_app_terms(1) $$, 'P0001', null, 'the old one can no longer be accepted');
select ok(public.accept_app_terms(2) is not null, 'the new one can');

select * from finish();
rollback;
