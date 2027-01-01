-- Paying a host: charged once for each month and each visit, whatever Stripe tells us twice.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''bc000000-0000-4000-a000-000000000001'''
\set garage '''bc000000-0000-4000-a000-000000000002'''
\set bin1   '''bc000000-0000-4000-a000-000000000011'''
\set bin2   '''bc000000-0000-4000-a000-000000000012'''
\set lamp   '''bc000000-0000-4000-a000-000000000021'''
\set sofa   '''bc000000-0000-4000-a000-000000000022'''
\set book   '''bc000000-0000-4000-a000-000000000023'''
\set v1     '''bc000000-0000-4000-a000-000000000031'''
\set v2     '''bc000000-0000-4000-a000-000000000032'''

update public.profiles set full_name = 'Maya Hostname', own_places = true, home_unlimited = true, payouts_ready = true,
  stripe_connect_account_id = 'acct_maya', host_invited = true where id = :maya;
update public.profiles set full_name = 'Jordan Secretname', host_renter_invited = true, stripe_customer_id = 'cus_jordan' where id = :jordan;
insert into public.labels (code) values ('HSVAAAA2'), ('HSVAAAA3'), ('HSVAAAA4');

create function pg_temp.app() returns uuid language sql security definer as $$
  select id from public.host_applications where host_id = '00000000-0000-4000-a000-000000000011' $$;
create function pg_temp.stay() returns uuid language sql security definer as $$
  select id from public.host_stays where application_id = pg_temp.app() and ended_at is null $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Vancouver')::date $$;
create function pg_temp.slot(p_n integer) returns timestamptz language sql as $$
  select (public.host_free_times(pg_temp.app()) ->> p_n)::timestamptz $$;
-- The nth charge, the oldest first.
create function pg_temp.c(p_n integer) returns public.host_charges language sql security definer as $$
  select * from public.host_charges order by created_at offset p_n - 1 limit 1 $$;
create function pg_temp.mails(p_like text) returns integer language sql security definer as $$
  select count(*)::integer from public.emails where subject like p_like $$;
create function pg_temp.go(p_id uuid) returns boolean language plpgsql security definer as $$
begin
  update public.host_visits set starts_at = now() + interval '1 hour' where id = p_id;
  return public.open_host_visit(p_id, (select code from public.host_visits where id = p_id));
end $$;
create function pg_temp.photo(p_id uuid) returns void language sql security definer as $$
  insert into public.item_photos (item_id, storage_path, kind) values (p_id, p_id || '/a.jpg', 'intake') $$;
create function pg_temp.service() returns void language sql as $$
  select tests.reset_role(); select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:garage, 'locker', 'Garage', :home);
select public.save_host_application(:garage, '1 Baker Street, Nelson', 'At the back, blue door.', 'Every day', 'own', null, 4, 2, 1800, 3000, 1000, 300);
select public.save_host_times((select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '12:00')) from generate_series(0, 6) d));
select public.save_host_listing('Uphill, Nelson', 'A dry garage with a lock.');
select tests.reset_role();
update public.host_applications set trained_at = now() where id = pg_temp.app();
select tests.act_as(:admin);
select public.record_host_check(pg_temp.app(), k, true, current_date,
  case when k in ('criminal_record', 'zoning', 'insurance') then current_date + 300 end)
from unnest(enum_range(null::public.host_check_kind)) k where k <> 'key_holders';
select public.approve_host(pg_temp.app());

-- No card, no booking.
select tests.act_as(:jordan);
select is(public.my_host_storage() ->> 'card', 'false');
select throws_ok($$ select public.ask_host('bc000000-0000-4000-a000-000000000031', pg_temp.app(), 'A lamp and a sofa', 1, 1, pg_temp.slot(0), '{}', 2) $$, '55000', 'Add a card first. It is charged when you both confirm what came in');
select throws_ok($$ select * from public.host_charges $$, '42501');
select throws_ok($$ select * from public.host_refunds $$, '42501');
select pg_temp.service();
select public.save_card('cus_jordan', 'pm_1', 'visa', '4242');
select tests.act_as(:jordan);
select public.ask_host(:v1, pg_temp.app(), 'A lamp and a sofa', 1, 1, pg_temp.slot(0), '{}', 2);
select tests.act_as(:maya);
select public.answer_host_visit(:v1, true);
select pg_temp.go(:v1);
select public.host_add_bin(pg_temp.stay(), :bin1, 'HSVAAAA2');
select public.host_take_in(pg_temp.stay(), :lamp, 'Lamp', :bin1);
select public.host_take_in(pg_temp.stay(), :sofa, 'Sofa', null, 'HSVAAAA3');
select pg_temp.photo(:lamp), pg_temp.photo(:sofa);
select public.seal_host_bin(:v1, :bin1, 'B100');
select public.finish_host_visit(:v1);

-- The renter reads what it costs before saying yes: a month, and the work.
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,visit,bill,cents}', '6100');
select is(public.my_host_storage() #> '{stays,0,rent}', 'null'::jsonb);
select is((select count(*)::integer from public.notifications where title like 'You paid%'), 0);
select public.confirm_host_visit(:v1, true);
select public.confirm_host_visit(:v1, true);
select is(jsonb_array_length(public.my_host_storage() -> 'payments'), 1, 'confirmed twice is charged once');
select is((pg_temp.c(1)).amount_cents, 6100, '18 and 30 for the month, 10 and 3 for the work');
select is((pg_temp.c(1)).share_cents, 960, 'a fifth of the rent');
select is((pg_temp.c(1)).host_cents, 5140, 'the rest, and all of the work');
select is((pg_temp.c(1)).period_to, (pg_temp.today() + interval '1 month')::date);
select is(public.my_host_storage() #>> '{stays,0,rent,month_cents}', '4800');

-- Only the service takes the money.
select throws_ok($$ select * from public.claim_host_charges() $$, '42501');
select throws_ok($$ select public.record_host_payment((pg_temp.c(1)).id, 'pi_x') $$, '42501');
select throws_ok($$ select public.host_payments_to_look_at() $$, '42501', 'Only admins can do this');
select throws_ok($$ select public.let_host_charge_go((pg_temp.c(1)).id) $$, '42501', 'Only admins can do this');
select throws_ok($$ select public.try_host_charge_again((pg_temp.c(1)).id) $$, '42501', 'Only admins can do this');

select pg_temp.service();
create temp table claimed as select * from public.claim_host_charges();
select results_eq('select attempt, again, amount_cents, host_cents, stripe_customer_id, payment_method_id, account_id from claimed',
  $$ values (1, false, 6100, 5140, 'cus_jordan', 'pm_1', 'acct_maya') $$);
select is((select count(*)::integer from public.claim_host_charges()), 0, 'one at a time');

-- No answer for an hour, and another card in between: the same try, with the first card.
select public.save_card('cus_jordan', 'pm_2', 'visa', '1111');
update public.host_charges set claimed_at = now() - interval '2 hours';
select results_eq('select attempt, again, payment_method_id from public.claim_host_charges()', $$ values (1, true, 'pm_1') $$);

-- The card said no, told twice.
select public.record_host_failure((pg_temp.c(1)).id, 'pi_1', 'card_declined', 1);
select public.record_host_failure((pg_temp.c(1)).id, 'pi_1', 'card_declined', 1);
select is((pg_temp.c(1)).status, 'failed');
select is((pg_temp.c(1)).failures, 1);
select is((pg_temp.c(1)).next_attempt_at, now() + interval '3 days');
select is(pg_temp.mails('Your card payment did not go through'), 1);
select ok((select bool_or(b = 'You owe $61.00 for storage with a host.') from unnest(private.deletion_blockers(:jordan)) b));
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{payments,0,status}', 'failed');
select throws_ok($$ select public.ask_host(gen_random_uuid(), pg_temp.app(), 'More', 1, 0, pg_temp.slot(1), '{}', 2) $$, '55000', 'A payment for your storage did not go through. Change your card first');
select lives_ok($$ select public.book_host_collection('bc000000-0000-4000-a000-000000000039', pg_temp.stay(), array['bc000000-0000-4000-a000-000000000021']::uuid[], pg_temp.slot(1)) $$, 'they can always collect');
select public.cancel_host_visit('bc000000-0000-4000-a000-000000000039');
select tests.act_as(:maya);
select is(public.my_host_money() #>> '{payments,0,status}', 'failed');
select ok(public.my_host_money()::text !~* 'declined|Secretname|jordan@', 'not why, or who in full');
select tests.act_as(:admin);
select is(public.host_payments_to_look_at() #>> '{0,last_error}', 'card_declined');

-- A new card is tried at once. The payment is told twice, and once more by an old failure.
select pg_temp.service();
select public.save_card('cus_jordan', 'pm_3', 'visa', '2222');
select results_eq('select attempt, again, payment_method_id from public.claim_host_charges()', $$ values (2, false, 'pm_3') $$);
select public.record_host_payment((pg_temp.c(1)).id, 'pi_2');
select public.record_host_payment((pg_temp.c(1)).id, 'pi_2');
select public.record_host_failure((pg_temp.c(1)).id, 'pi_1', 'card_declined', 1);
select is((pg_temp.c(1)).status, 'paid');
select is(pg_temp.mails('You paid $61.00 for storage'), 1);
select is(pg_temp.mails('$51.40 from Jordan'), 1);
select is(public.host_charge_customer((pg_temp.c(1)).id), 'cus_jordan');

-- Ten days later one more bin comes: the work, and the rest of the month.
update public.host_stays set rent_from = rent_from - 10, rent_to = (rent_from - 10 + interval '1 month')::date where id = pg_temp.stay();
select tests.act_as(:jordan);
select public.ask_host(:v2, pg_temp.app(), 'Books', 1, 0, pg_temp.slot(1), '{}', 2);
select tests.act_as(:maya);
select public.save_host_application(:garage, '1 Baker Street, Nelson', 'At the back, blue door.', 'Every day', 'own', null, 4, 2, 9900, 9900, 9900, 9900);
select public.answer_host_visit(:v2, true);
select pg_temp.go(:v2);
select public.host_add_bin(pg_temp.stay(), :bin2, 'HSVAAAA4');
select public.host_take_in(pg_temp.stay(), :book, 'Book', :bin2);
select pg_temp.photo(:book);
select public.seal_host_bin(:v2, :bin2, 'B200');
select public.finish_host_visit(:v2);
select tests.act_as(:jordan);
select public.confirm_host_visit(:v2, true);
select is((pg_temp.c(2)).intake_cents, 1000, 'the price of the day they asked, not the new one');
select tests.reset_role();
select is((pg_temp.c(2)).rent_cents, (select round(1800.0 * (rent_to - pg_temp.today()) / (rent_to - rent_from))::integer from public.host_stays where id = pg_temp.stay()));
select is((pg_temp.c(2)).period_to, (select rent_to from public.host_stays where id = pg_temp.stay()));

-- The next month, made once. A visit of that day goes first.
update public.host_applications set timezone = (select name from pg_timezone_names
  where extract(hour from now() at time zone name) between 10 and 20 and name like 'Etc/%' order by name limit 1);
update public.host_stays set rent_from = (private.host_today(application_id) - interval '1 month')::date, rent_to = private.host_today(application_id) where id = pg_temp.stay();
update public.host_visits set status = 'checking', ended_at = null where id = :v2;
select private.make_host_charges();
select is((select count(*)::integer from public.host_charges), 2, 'not while they are there');
update public.host_visits set status = 'done', ended_at = now() where id = :v2;
select private.make_host_charges();
select private.make_host_charges();
select is((select count(*)::integer from public.host_charges), 3);
select is((pg_temp.c(3)).kind, 'month');
select is((pg_temp.c(3)).amount_cents, 6600, 'two bins and the sofa, each at the price it came with');
select is((pg_temp.c(3)).share_cents, 1320);

-- With a last day, only up to it.
update public.host_charges set period_from = period_from - 40 where id = (pg_temp.c(3)).id;
update public.host_stays set rent_from = (private.host_today(application_id) - interval '2 months')::date, rent_to = private.host_today(application_id) - 1,
  notice_by = 'renter', ends_on = private.host_today(application_id) + 9 where id = pg_temp.stay();
select private.make_host_charges();
select is((select count(*)::integer from public.host_charges), 5, 'the month that ended, and what is left');
select is((pg_temp.c(5)).period_to, (select ends_on from public.host_stays where id = pg_temp.stay()));
select ok((pg_temp.c(5)).amount_cents < 2500);
select is((select sum((l ->> 'cents')::integer)::integer from jsonb_array_elements((pg_temp.c(5)).lines) l), (pg_temp.c(5)).amount_cents);

-- Months from the 31st.
select results_eq($$ select * from private.host_month('2027-01-31', '2027-02-28') $$, $$ values ('2027-02-28'::date, '2027-03-31'::date) $$);
select results_eq($$ select * from private.host_month('2027-01-31', '2027-02-27') $$, $$ values ('2027-01-31'::date, '2027-02-28'::date) $$);

-- The host's account is the trouble: nobody hears that a card failed.
select pg_temp.service();
update public.profiles set payouts_ready = false where id = :maya;
select is((select count(*)::integer from public.claim_host_charges(1) where account_id is null), 1);
select public.hold_host_charge(id, 'host_account', attempts) from public.host_charges where status = 'processing';
select is((select count(*)::integer from public.host_charges where last_error = 'host_account' and status = 'due' and next_attempt_at > now()), 1);
select is(pg_temp.mails('Your card payment did not go through'), 1);

-- Money back: a part, then the rest. Each counts once, from us or from the webhook.
select throws_ok($$ select public.begin_host_refund('bc000000-0000-4000-a000-000000000051', (pg_temp.c(1)).id, 6101, 'A wet corner', '00000000-0000-4000-a000-000000000001') $$, '22023', 'At most $61.00 can go back');
select is(public.begin_host_refund('bc000000-0000-4000-a000-000000000051', (pg_temp.c(1)).id, 1000, 'A wet corner', :admin), 'pi_2');
select is(public.begin_host_refund('bc000000-0000-4000-a000-000000000051', (pg_temp.c(1)).id, 1000, 'A wet corner', :admin), 'pi_2', 'sent twice');
select throws_ok($$ select public.begin_host_refund('bc000000-0000-4000-a000-000000000052', (pg_temp.c(1)).id, 5500, 'More', '00000000-0000-4000-a000-000000000001') $$, '22023', null, 'the first one counts already');
select is(public.record_host_refund('pi_2', 're_1', 1000, true, 'bc000000-0000-4000-a000-000000000051'), true);
select is(public.record_host_refund('pi_2', 're_1', 1000, true), true);
select is((pg_temp.c(1)).refunded_cents, 1000);
select is((pg_temp.c(1)).host_back_cents, 843, 'the host gives back their part of it');
select is(public.record_host_refund('pi_2', 're_2', 5100, true), true, 'made at Stripe itself');
select is((pg_temp.c(1)).host_back_cents, 5140, 'to the cent');
select is(public.record_host_refund('pi_nobody', 're_3', 100, true), false);
select is(pg_temp.mails('$10.00 comes back to you'), 1);

-- A dispute: open, lost, and a late "open".
select public.record_host_payment((pg_temp.c(2)).id, 'pi_3');
select is(public.record_host_dispute('pi_3', 'open'), true);
select is(public.record_host_dispute('pi_3', 'lost'), true);
select is(public.record_host_dispute('pi_3', 'open'), true);
select is((pg_temp.c(2)).dispute, 'lost');
select is((pg_temp.c(2)).host_back_cents, (pg_temp.c(2)).host_cents);
select throws_ok($$ select public.begin_host_refund(gen_random_uuid(), (pg_temp.c(2)).id, 100, 'Sorry', '00000000-0000-4000-a000-000000000001') $$, '22023', 'The bank decides about this one: it was disputed');
select is(public.record_host_dispute('pi_nobody', 'open'), false);

-- An admin sees it all, and can let one go.
select tests.act_as(:admin);
select is(jsonb_array_length(public.get_host(pg_temp.app()) -> 'payments'), 5);
select lives_ok($$ select public.try_host_charge_again((pg_temp.c(4)).id) $$);
select lives_ok($$ select public.let_host_charge_go((pg_temp.c(4)).id) $$);
select throws_ok($$ select public.let_host_charge_go((pg_temp.c(1)).id) $$, '55000', 'It is paid, or being charged now');
select tests.act_as(:jordan);
select is(jsonb_array_length(public.my_host_storage() -> 'payments'), 4, 'what was let go is not on their list');
select tests.act_as_anon();
select throws_ok($$ select public.my_host_money() $$, '42501');

select * from finish();
rollback;
