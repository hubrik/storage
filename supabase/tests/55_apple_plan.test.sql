-- The plan for home bought in the iPhone app, paid through Apple.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform tests.reset_role();
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
end $$;
create function pg_temp.apple(p_id text, p_token uuid, p_caller uuid, p_status text) returns uuid language sql as $$
  select public.record_apple_plan(p_id, p_token, p_caller, p_status, 1499, 'CAD', true, now() + interval '1 month',
    false, case when p_status in ('active', 'past_due') then null else now() end);
$$;
create function pg_temp.told(p_user uuid, p_kind text) returns bigint language sql as $$
  select count(*) from public.notifications where user_id = p_user and kind::text = p_kind;
$$;
update public.profiles set home_unlimited = false where id in (:maya, :jordan);

-- Bought, and paid ----------------------------------------------------------------------------------
select pg_temp.as_service();
select is(pg_temp.apple('7001', :maya, :maya, 'active'), :maya::uuid, 'it goes to the account that bought it');
select is(pg_temp.apple('7001', :maya, null, 'active'), :maya::uuid, 'the same news again');
select is((select count(*)::int from public.home_plans where external_id = '7001'), 1, 'is kept once');
select public.record_apple_plan_payment('7001', '7001', :maya, 1499, 'CAD', 0, now());
select public.record_apple_plan_payment('7001', '7001', :maya, 1499, 'CAD', 0, now());
select public.record_apple_plan_payment('7999', '7999', :maya, 1499, 'CAD', 0, now());
select results_eq($$ select customer_id, amount_cents, refunded_cents from public.home_plan_payments $$,
  $$ values ('00000000-0000-4000-a000-000000000011'::uuid, 1499, 0) $$, 'the payment is kept once');

select tests.act_as(:maya);
select results_eq($$ select unlimited, price_cents, status, source, currency from public.home_plan() $$,
  $$ values (true, 1499, 'active', 'apple', 'CAD') $$, 'she has it, and sees where it is paid');
select throws_ok($$ select public.record_apple_plan('1', auth.uid(), null, 'active', 1, 'CAD', false, now(), false) $$,
  '42501', null, 'she cannot give herself one');
select throws_ok($$ select public.record_apple_plan_payment('7001', '2', null, 1, 'CAD', 0, now()) $$,
  '42501', null, 'or a payment');
select tests.act_as(:jordan);
select results_eq($$ select unlimited, status, source from public.home_plan() $$,
  $$ values (false, null::text, null::text) $$, 'Jordan has none');

-- Whose it is --------------------------------------------------------------------------------------
select tests.reset_role();
select pg_temp.as_service();
select is(pg_temp.apple('7001', :maya, :jordan, 'active'), :maya::uuid, 'someone else who asks does not get it');
select is(pg_temp.apple('7001', null, :jordan, 'active'), :maya::uuid, 'not without a name on it either');
select is(pg_temp.apple('7002', gen_random_uuid(), null, 'active'), null, 'nobody we know');
select is(pg_temp.apple('7002', :staff, null, 'active'), null, 'the team has no plan');
select ok(not exists (select 1 from public.home_plans where external_id = '7002'), 'and nothing is kept');
select is(pg_temp.apple('7002', null, :jordan, 'active'), :jordan::uuid, 'bought outside the app: for who asks');
select pg_temp.apple('7002', null, null, 'canceled');

-- A payment that fails, and the end ----------------------------------------------------------------
delete from public.notifications where user_id in (:maya, :jordan);
select pg_temp.apple('7001', :maya, null, 'past_due');
select pg_temp.apple('7001', :maya, null, 'past_due');
select is(pg_temp.told(:maya, 'payment_failed'), 1::bigint, 'she hears once that a payment failed');
select ok((select body like 'Apple could not take%' from public.notifications where user_id = :maya), 'and where to look');
select ok(private.has_unlimited_home(:maya), 'she keeps the plan while Apple gives her time');
select pg_temp.apple('7001', :maya, null, 'unpaid');
select ok(not private.has_unlimited_home(:maya), 'then it stops');
select pg_temp.apple('7001', :maya, null, 'canceled');
select is(pg_temp.told(:maya, 'plan_ended'), 1::bigint, 'and she hears that once');

select public.record_apple_plan_payment('7001', '7001', :maya, 1499, 'CAD', 1499, now());
select is((select refunded_cents from public.home_plan_payments), 1499, 'Apple gives the money back');

-- The same Apple account buys again from another account of ours -----------------------------------
select is(pg_temp.apple('7001', :jordan, null, 'active'), :jordan::uuid, 'the subscription goes along');
select ok(private.has_unlimited_home(:jordan) and not private.has_unlimited_home(:maya), 'only the last one has it');
select is((select customer_id from public.home_plan_payments), :maya::uuid, 'the old payment stays with who paid it');

-- They deleted their account and came back ---------------------------------------------------------
select tests.reset_role();
update public.profiles set deleted_at = now() where id = :jordan;
select pg_temp.as_service();
select is(pg_temp.apple('7001', :jordan, null, 'active'), null, 'a deleted account keeps no plan');
select is(pg_temp.apple('7001', :jordan, :maya, 'active'), :maya::uuid, 'the new account can have it back');
select is(pg_temp.apple('7001', :jordan, null, 'active'), :maya::uuid, 'and keeps it');

-- A plan at Stripe is left alone -------------------------------------------------------------------
update public.profiles set stripe_customer_id = 'cus_apple_maya' where id = :maya;
select public.record_home_plan('cus_apple_maya', 'sub_a', 'active', 1500, now() + interval '1 month', false);
select pg_temp.apple('sub_a', :maya, null, 'canceled');
select results_eq($$ select source, status from public.home_plans where external_id = 'sub_a' $$,
  $$ values ('web', 'active') $$, 'Apple news never changes a plan at Stripe');

select * from finish();
rollback;
