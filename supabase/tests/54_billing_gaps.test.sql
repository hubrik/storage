-- Messages from Stripe that stopped halfway, and payments for the plan at home.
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
update public.profiles set stripe_customer_id = 'cus_gap_maya' where id = :maya;

-- Messages -----------------------------------------------------------------------------------------
select pg_temp.as_service();
select ok(public.stripe_event_first_seen('evt_gap', 'invoice.paid'), 'a new message is handled');
select throws_ok($$ select public.stripe_event_first_seen('evt_gap', 'invoice.paid') $$, '55P03', null,
  'sent again while that can still be going on, Stripe has to come back');
update public.stripe_events set received_at = now() - interval '11 minutes' where id = 'evt_gap';
select ok(public.stripe_event_first_seen('evt_gap', 'invoice.paid'), 'when the first try stopped halfway it is handled after all');
select throws_ok($$ select public.stripe_event_first_seen('evt_gap', 'invoice.paid') $$, '55P03', null, 'by one at a time');
select public.stripe_event_handled('evt_gap');
update public.stripe_events set received_at = now() - interval '1 day' where id = 'evt_gap';
select ok(not public.stripe_event_first_seen('evt_gap', 'invoice.paid'), 'once it is done, never again');
select ok(exists (select 1 from cron.job where jobname = 'check-plans'), 'plans are checked every day');

-- Payments -----------------------------------------------------------------------------------------
select public.record_home_plan('cus_gap_maya', 'sub_gap', 'active', 1500, now() + interval '1 month', false);
select public.record_home_plan_payment('sub_gap', 'in_gap', 'pi_gap', 1500, now());
select public.record_home_plan_payment('sub_gap', 'in_gap', 'pi_gap', 1500, now());
select public.record_home_plan_payment('sub_nobody', 'in_other', 'pi_other', 1500, now());
select results_eq($$ select customer_id, amount_cents, refunded_cents, dispute from public.home_plan_payments $$,
  $$ values ('00000000-0000-4000-a000-000000000011'::uuid, 1500, 0, null::text) $$, 'a payment is kept once');
select is((select count(*)::int from public.ledger_entries where customer_id = :maya and description ilike '%plan%'), 0,
  'and is not on the bill for storage');

select ok(public.record_home_plan_money_back('pi_gap', 500), 'a part goes back');
select ok(public.record_home_plan_money_back('pi_gap', 500), 'told twice');
select is((select refunded_cents from public.home_plan_payments), 500, 'it counts once');
select ok(not public.record_home_plan_money_back('pi_storage', 500), 'a payment for something else is not ours');
select public.record_home_plan_money_back('pi_gap', 500, 'open');
select is((select dispute from public.home_plan_payments), 'open', 'she asks her bank');
select public.record_home_plan_money_back('pi_gap', 500);
select is((select dispute from public.home_plan_payments), 'open', 'a refund does not end that');
select public.record_home_plan_money_back('pi_gap', 500, 'lost');
select public.record_home_plan_money_back('pi_gap', 500, 'open');
select is((select dispute from public.home_plan_payments), 'lost', 'an old message does not open it again');

-- Who sees and changes them ------------------------------------------------------------------------
select tests.act_as(:maya);
select is((select count(*)::int from public.home_plan_payments), 1, 'she sees her payment');
select throws_ok($$ update public.home_plan_payments set refunded_cents = 0 $$, '42501', null, 'and cannot change it');
select throws_ok($$ select public.record_home_plan_payment('sub_gap', 'in_x', 'pi_x', 1, now()) $$, '42501', null, 'or add one');
select throws_ok($$ select public.record_home_plan_money_back('pi_gap', 0) $$, '42501', null, 'or say money went back');
select throws_ok($$ select public.stripe_event_handled('evt_gap') $$, '42501', null, 'or finish a message');
select tests.act_as(:jordan);
select is((select count(*)::int from public.home_plan_payments), 0, 'Jordan does not see it');
select tests.act_as(:staff);
select is((select count(*)::int from public.home_plan_payments), 0, 'nor do staff');
select tests.act_as(:admin);
select is((select count(*)::int from public.home_plan_payments), 1, 'an admin does');

select tests.reset_role();
select * from finish();
rollback;
