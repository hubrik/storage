-- Phase 5: statements match a hand calculation for five customers; repeated Stripe reports
-- change nothing; credit is not paid out before its return window ends.
begin;
select plan(45);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set ava    '''00000000-0000-4000-b000-000000000001'''
\set ben    '''00000000-0000-4000-b000-000000000002'''
\set cal    '''00000000-0000-4000-b000-000000000003'''
\set dee    '''00000000-0000-4000-b000-000000000004'''
\set eli    '''00000000-0000-4000-b000-000000000005'''
\set fay    '''00000000-0000-4000-b000-000000000006'''

-- Settings as in the plan: $15 bin, $30 spot, $3 intake, 30% commission, $25 payout minimum,
-- 14-day return window, prorated by day.
select is((select array[bin_price_cents, oversized_price_cents, intake_fee_cents, commission_rate_bps,
  payout_minimum_cents, return_window_days] from public.settings), array[1500, 3000, 300, 3000, 2500, 14],
  'prices and rules are the plan defaults');

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  '{"provider":"email","role":"customer"}', jsonb_build_object('full_name', u.name), now(), now()
from (values
  (:ava::uuid, 'ava@billing.test', 'Ava'), (:ben::uuid, 'ben@billing.test', 'Ben'),
  (:cal::uuid, 'cal@billing.test', 'Cal'), (:dee::uuid, 'dee@billing.test', 'Dee'),
  (:eli::uuid, 'eli@billing.test', 'Eli'), (:fay::uuid, 'fay@billing.test', 'Fay')
) u (id, email, name);
update public.profiles set intake_fee_waived = true where id = :eli;

-- November 2026 has 30 days. Times are at the unit (America/Vancouver).
create temp table loc as select name, id from public.locations
where name in ('B-36', 'B-37', 'B-38', 'B-39', 'B-40', 'O-5', 'O-6');
select is((select count(*)::int from public.rentals r join loc on loc.id = r.location_id), 0,
  'the test bins and spots are free');

insert into public.rentals (customer_id, location_id, kind, started_at, ended_at)
select r.customer, (select id from loc where name = r.place), r.kind::public.rental_kind,
  (r.started::timestamp at time zone 'America/Vancouver'),
  (r.ended::timestamp at time zone 'America/Vancouver')
from (values
  -- Ava: a bin and a spot all month.
  (:ava::uuid, 'B-36', 'bin', '2026-10-10 09:00', null),
  (:ava::uuid, 'O-5', 'oversized', '2026-10-10 09:00', null),
  -- Ben: a bin from 16 November (15 days).
  (:ben::uuid, 'B-37', 'bin', '2026-11-16 14:30', null),
  -- Cal: a bin all month.
  (:cal::uuid, 'B-38', 'bin', '2026-09-01 10:00', null),
  -- Dee: a bin emptied on 10 November (10 days).
  (:dee::uuid, 'B-39', 'bin', '2026-09-01 10:00', '2026-11-10 16:00'),
  -- Eli: a spot from 21 November (10 days).
  (:eli::uuid, 'O-6', 'oversized', '2026-11-21 11:00', null)
) r (customer, place, kind, started, ended);

-- Ben: three intake fees on 16 November.
insert into public.ledger_entries (customer_id, type, amount, description, idempotency_key, created_at, available_at)
select :ben, 'intake', 300, 'Intake: thing ' || n, 'test-intake:ben:' || n,
  '2026-11-16 15:00'::timestamp at time zone 'America/Vancouver', now()
from generate_series(1, 3) n;

-- Cal: sold something for $80 on 20 November (window ended 4 December).
select private.create_item(:cal, 'expected', null, 'medium', 'Record player') as cal_item \gset
select private.post_sale(:'cal_item', 8000, 'orders', '70000000-0000-4000-a000-000000000001',
  '2026-11-20 12:00'::timestamp at time zone 'America/Vancouver');
-- Created on the sale date (post_ledger stamps now(); move them back for the test).
alter table public.ledger_entries disable trigger ledger_append_only;
update public.ledger_entries set created_at = '2026-11-20 12:00'::timestamp at time zone 'America/Vancouver'
where ref_id = '70000000-0000-4000-a000-000000000001';
alter table public.ledger_entries enable trigger ledger_append_only;
select is((select array_agg(amount order by amount) from public.ledger_entries where ref_id = '70000000-0000-4000-a000-000000000001'),
  array[-8000, 2400], 'a sale posts the price as credit and 30% commission');

-- Dee: a $2 goodwill credit on 12 November.
insert into public.ledger_entries (customer_id, type, amount, description, idempotency_key, created_at)
values (:dee, 'adjustment', -200, 'Goodwill', 'test-adj:dee', '2026-11-12 10:00'::timestamp at time zone 'America/Vancouver');

-- Eli: October's $15 bill failed and is still owed.
insert into public.ledger_entries (id, customer_id, type, amount, description, idempotency_key, created_at)
values ('71000000-0000-4000-a000-000000000001', :eli, 'storage', 1500, 'Storage, October', 'test-storage:eli:oct',
  '2026-10-31 23:00'::timestamp at time zone 'America/Vancouver');
insert into public.statements (id, customer_id, period, storage, total_charges, credit_applied, amount_due, status, attempts, next_attempt_at)
values ('72000000-0000-4000-a000-000000000001', :eli, '2026-10-01', 1500, 1500, 0, 1500, 'failed', 1, now() + interval '2 days');
insert into public.statement_entries values ('72000000-0000-4000-a000-000000000001', '71000000-0000-4000-a000-000000000001');

-- Only admins (or the billing job) make statements.
select tests.act_as(:jordan);
select throws_ok($$ select public.run_statements('2026-11-01') $$, '42501', null, 'customers cannot make statements');
select tests.act_as(:admin);
select throws_ok($$ select public.run_statements((date_trunc('month', now()))::date) $$, '22023', null,
  'a month that has not ended cannot be billed');
select cmp_ok(public.run_statements('2026-11-01'), '>=', 5, 'November statements are made');
select is(public.run_statements('2026-11-01'), 0, 'running it again makes none');
select tests.reset_role();

-- Hand calculation.
--          storage           intake  tax  adjust  sales  commission  charges  credit  carried  due
-- Ava      1500 + 3000          0     0      0       0       0         4500       0       0    4500
-- Ben      1500*15/30 = 750   900     0      0       0       0         1650       0       0    1650
-- Cal      1500                 0     0      0    8000    2400         1500    1500       0       0
-- Dee      1500*10/30 = 500     0     0   -200       0       0          300       0       0     300
-- Eli      3000*10/30 = 1000    0     0      0       0       0         1000       0    1500    2500
create temp table expected (customer uuid, storage int, intake int, adjustments int, sales int, commission int,
  total_charges int, credit_applied int, carried_in int, amount_due int, status text);
insert into expected values
  (:ava, 4500, 0, 0, 0, 0, 4500, 0, 0, 4500, 'due'),
  (:ben, 750, 900, 0, 0, 0, 1650, 0, 0, 1650, 'due'),
  (:cal, 1500, 0, 0, 8000, 2400, 1500, 1500, 0, 0, 'settled'),
  (:dee, 500, 0, -200, 0, 0, 300, 0, 0, 300, 'due'),
  (:eli, 1000, 0, 0, 0, 0, 1000, 0, 1500, 2500, 'due');

select results_eq(
  $$ select s.storage, s.intake, s.adjustments, s.sales, s.commission, s.total_charges, s.credit_applied,
       s.carried_in, s.amount_due, s.status::text
     from public.statements s join expected e on e.customer = s.customer_id
     where s.period = '2026-11-01' order by e.customer $$,
  $$ select storage, intake, adjustments, sales, commission, total_charges, credit_applied, carried_in, amount_due, status
     from expected order by customer $$,
  'all five statements match the hand calculation');

select is((select sum(amount)::int from public.ledger_entries where customer_id = :ava), 4500, 'Ava''s balance is her bill');
select is((select sum(amount)::int from public.ledger_entries where customer_id = :cal), -4100,
  'Cal keeps $41 of credit after his bill');
select is((select status::text from public.statements where id = '72000000-0000-4000-a000-000000000001'), 'carried_over',
  'Eli''s failed October bill is carried into November, not charged twice');
select is((select count(*)::int from public.ledger_entries where customer_id = :ben and type = 'storage'), 1,
  'storage posts once per bin per month');
select is((select count(*)::int from public.notifications where kind = 'statement_issued'
  and user_id in (:ava, :ben, :cal, :dee, :eli)), 5, 'each customer is told their bill is ready');
select is((select count(*)::int from public.statement_entries se join public.statements s on s.id = se.statement_id
  where s.customer_id = :ben and s.period = '2026-11-01'), 4, 'Ben''s statement lists his bin and three intake fees');

-- RLS: customers see their own statements only.
select tests.act_as(:ava);
select is((select count(*)::int from public.statements), 1, 'Ava sees only her statement');
select is((select count(*)::int from public.statement_entries), 2, 'and only her lines');
select throws_ok($$ update public.statements set amount_due = 0 $$, '42501', null, 'and cannot change it');
select throws_ok($$ select public.record_statement_payment((select id from public.statements limit 1), 'pi_fake', 4500) $$,
  '42501', null, 'customers cannot mark a bill paid');
select tests.reset_role();

-- Dee gets a $1 credit after her statement was made: the card is charged only what she owes now.
insert into public.ledger_entries (customer_id, type, amount, description, idempotency_key)
values (:dee, 'adjustment', -100, 'Sorry for the wait', 'test-adj:dee:2');

-- The billing job claims due statements once.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select count(*)::int from public.claim_statement_charges(100) c where c.customer_id in (:ava, :ben, :cal, :dee, :eli)), 4,
  'the four statements with money due are claimed');
select is((select count(*)::int from public.claim_statement_charges(100) c where c.customer_id in (:ava, :ben, :cal, :dee, :eli)), 0,
  'and not claimed again while in flight');
select is((select amount_due from public.statements where customer_id = :dee and period = '2026-11-01'), 200,
  'a credit that came after the statement lowers the charge');
update public.statements set claimed_at = now() - interval '2 hours' where customer_id = :ava;
select is((select attempt from public.claim_statement_charges(100) c where c.customer_id = :ava), 1,
  'a charge stuck for an hour is claimed again with the same attempt (same idempotency key)');

-- Stripe reports Ava's payment twice (the charge response, then the webhook).
select is((public.record_statement_payment((select id from public.statements where customer_id = :ava), 'pi_ava_1', 4500)).status::text,
  'paid', 'a payment marks the bill paid');
select is((public.record_statement_payment((select id from public.statements where customer_id = :ava), 'pi_ava_1', 4500)).status::text,
  'paid', 'the same payment again is accepted');
select is((select count(*)::int from public.ledger_entries where customer_id = :ava and type = 'payment'), 1,
  'a payment reported twice is posted once');
select is((select sum(amount)::int from public.ledger_entries where customer_id = :ava), 0, 'Ava owes nothing now');

-- Ben's card is declined, reported twice.
select is((public.record_statement_failure((select id from public.statements where customer_id = :ben), 'pi_ben_1', 'card_declined')).status::text,
  'failed', 'a decline marks the bill failed');
select public.record_statement_failure((select id from public.statements where customer_id = :ben), 'pi_ben_1', 'card_declined');
select is((select count(*)::int from public.notifications where user_id = :ben and kind = 'payment_failed'), 1,
  'a decline reported twice notifies once');
select ok((select next_attempt_at between now() + interval '3 days' - interval '1 minute' and now() + interval '3 days'
  from public.statements where customer_id = :ben), 'the first retry is set 3 days later (settings)');
select is((public.record_statement_payment((select id from public.statements where customer_id = :ben), 'pi_ben_1', 1650)).status::text,
  'paid', 'a late success after a failure still settles the bill');
select is((public.record_statement_failure((select id from public.statements where customer_id = :ben), 'pi_ben_2', 'card_declined')).status::text,
  'paid', 'a failure after payment changes nothing');

-- Webhook event ids.
select ok(public.stripe_event_first_seen('evt_test_1', 'payment_intent.succeeded'), 'a new event is handled');
select public.stripe_event_handled('evt_test_1');
select ok(not public.stripe_event_first_seen('evt_test_1', 'payment_intent.succeeded'), 'the same event again is ignored');
select tests.reset_role();

-- Payouts. Cal's credit passed its return window on 4 December; Fay sells something today.
update public.profiles set payouts_ready = true, stripe_connect_account_id = 'acct_' || right(id::text, 12) where id in (:cal, :fay);
select private.create_item(:fay, 'expected', null, 'medium', 'Desk lamp') as fay_item \gset
select private.post_sale(:'fay_item', 6000, 'orders', '70000000-0000-4000-a000-000000000002');

select tests.act_as(:fay);
select is((public.payout_summary() ->> 'credit')::int, 4200, 'Fay has $42 of credit');
select is((public.payout_summary() ->> 'payable')::int, 0, 'but none of it can be paid out yet');
select throws_like($$ select public.request_payout('73000000-0000-4000-a000-000000000001') $$,
  '%Not enough credit%', 'credit cannot be paid out before its return window ends');

-- Two weeks later it can.
select tests.reset_role();
select is((private.payout_position(:fay, now() + interval '15 days')).payable, 4200,
  'after the window the credit can be paid out');

select tests.act_as(:cal);
select is((public.payout_summary() ->> 'payable')::int, 4100, 'Cal can be paid out $41');
select is((public.request_payout('73000000-0000-4000-a000-000000000002')).amount, 4100, 'Cal asks for his $41');
select throws_ok($$ select public.request_payout('73000000-0000-4000-a000-000000000003') $$, '23505', null,
  'one payout at a time');
select tests.reset_role();

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select status::text from public.begin_payout('73000000-0000-4000-a000-000000000002', :admin)), 'approved',
  'an admin approves it');
select public.complete_payout('73000000-0000-4000-a000-000000000002', 'tr_test_1');
select public.complete_payout('73000000-0000-4000-a000-000000000002', 'tr_test_1');
select tests.reset_role();
select is((select sum(amount)::int from public.ledger_entries where customer_id = :cal), 0,
  'the payout is posted once and Cal''s balance is zero');

-- The jobs are scheduled.
select ok((select array_agg(jobname::text) from cron.job)
  @> array['charge-statements', 'send-notifications', 'statements-monthly'], 'billing and notification jobs are scheduled');
select is((select schedule from cron.job where jobname = 'statements-monthly'), '0 9 1 * *',
  'statements are made on the first of the month');
select tests.act_as(:jordan);
select throws_ok($$ select public.claim_statement_charges(10) $$, '42501', null,
  'a customer is never taken for the scheduled job');
select tests.reset_role();

select * from finish();
rollback;
