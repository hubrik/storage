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

-- 19 or older ---------------------------------------------------------------------------------
update public.profiles set adult_at = null where id = :maya;
select tests.act_as_anon();
select throws_ok($$ select public.confirm_adult() $$, '42501', null, 'a visitor has nothing to confirm');
select tests.act_as(:maya);
select throws_like($$ select public.accept_app_terms(1, true) $$, '%19 or older%', 'the terms are not for someone who did not say their age');
select throws_ok(format($$ update public.profiles set adult_at = now() where id = %L $$, :maya), '42501', null, 'it is only written by saying so');
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x","session_id":"00000000-0000-4000-a000-0000000000ff"}')::text, true);
select throws_like($$ select public.confirm_adult() $$, 'Only you can say this%', 'an AI does not say it for someone');
select tests.act_as(:maya);
select is(public.confirm_adult(), now(), 'they say that they are 19 or older');
select is((select adult_at from public.profiles where id = :maya), now(), 'and when is kept');
select tests.act_as('00000000-0000-4000-a000-000000000001');
select lives_ok($$ update public.settings set business_name = 'Example Ltd.', business_address = '1 Main St, Nelson', support_email = 'help@example.com', support_phone = '250-555-0100' where id $$, 'an admin says who sells the plan');
select tests.act_as_anon();
select is((select business_name from public.storefront_settings), 'Example Ltd.', 'and anyone can see it');

-- Accepting ------------------------------------------------------------------------------------
select tests.act_as_anon();
select ok((select draft from public.legal_documents where kind = 'app_terms'), 'anyone can read them, and they are a draft');
select throws_ok($$ select public.accept_app_terms(1, true) $$, '42501', null, 'visitors cannot accept');
select tests.act_as(:maya);
select throws_ok($$ select public.accept_app_terms(2, true) $$, 'P0001', null, 'only the version in force can be accepted');
select throws_ok($$ select public.accept_app_terms(null, true) $$, 'P0001', null, 'and not none');
select throws_ok(format($$ insert into public.app_terms_acceptances (customer_id, version) values (%L, 1) $$, :maya), '42501', null,
  'it is only written by accepting');
select ok(public.accept_app_terms(1, true) is not null, 'a customer accepts the version they read');
select ok(public.accept_app_terms(1, true) is not null, 'and again for another order');
select is((select count(*)::int from public.app_terms_acceptances), 2, 'each order is written down');
select throws_like($$ select public.accept_app_terms(1, false) $$, '%British Columbia%', 'it is not sold to someone who lives elsewhere');
select throws_like($$ select public.accept_app_terms(1, null) $$, '%British Columbia%', 'or who did not say where');
select is((select count(*)::int from public.agreement_acceptances where accepted_at = now()), 0, 'it is not the storage agreement');
select tests.act_as(:jordan);
select is((select count(*)::int from public.app_terms_acceptances), 0, 'others do not see it');
select tests.act_as(:staff);
select is((select count(*)::int from public.app_terms_acceptances where customer_id = :maya), 2, 'staff at the site can see who accepted');

-- An AI of theirs does not accept for them.
select tests.act_as(:jordan);
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x","session_id":"00000000-0000-4000-a000-0000000000ff"}')::text, true);
select throws_like($$ select public.accept_app_terms(1, true) $$, 'Only you can accept%', 'an AI does not accept for someone');

-- The copy -------------------------------------------------------------------------------------
select pg_temp.stripe('incomplete');
select is(pg_temp.copies('maya@storage.test'), 0, 'nothing is sent before it is paid');
select pg_temp.stripe('active');
select is(pg_temp.copies('maya@storage.test'), 1, 'a copy is sent when the plan starts');
select ok(pg_temp.copy('maya@storage.test') like '%Price: $15.00 CAD a month%Total: $15.00 CAD a month%', 'with the price and the total');
select ok(pg_temp.copy('maya@storage.test') like '%The next payment is on February 1, 2027.%', 'the next payment');
select ok(pg_temp.copy('maya@storage.test') like '%Sold by: Example Ltd., operating as STOR.IST, 1 Main St, Nelson, 250-555-0100, help@example.com%Sold to: Maya%Order: sub_terms_maya%Agreed on: %Pacific time%', 'who sells it to whom, and when they agreed');
select ok(pg_temp.copy('maya@storage.test') like '%Our privacy policy, version %', 'the privacy policy');
select ok(pg_temp.copy('maya@storage.test') like '%{{site}}/places/plan%', 'how to cancel');
select ok(pg_temp.copy('maya@storage.test') like '%the terms you accepted, version 1:%British Columbia%', 'and all of the terms');
select ok(pg_temp.copy('maya@storage.test') !~ '\*\*|## |\]\(', 'without marks for headings, bold words and links');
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
select throws_ok($$ select public.accept_app_terms(1, true) $$, 'P0001', null, 'the old one can no longer be accepted');
select ok(public.accept_app_terms(2, true) is not null, 'the new one can');

select * from finish();
rollback;
