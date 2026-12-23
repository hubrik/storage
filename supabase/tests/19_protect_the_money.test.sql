-- Disputes and Stripe refunds on shop sales, bills by email, a card before the first pickup, unpaid
-- bills at the counter, and the lowest price.
begin;
select plan(45);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'bike', id from public.items where title = 'Kids'' bike'
union all select 'tent', id from public.items where title = '4-person tent'
union all select 'stove', id from public.items where title = 'Camping stove'
union all select 'buyer', gen_random_uuid()
union all select 'buyer2', gen_random_uuid();
create function pg_temp.id(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.o(p_pi text) returns public.orders language sql security definer as $$
  select * from public.orders where stripe_payment_intent_id = p_pi $$;
create function pg_temp.payable(p uuid) returns integer language sql security definer as $$
  select payable from private.payout_position(p) $$;
create function pg_temp.balance(p uuid) returns integer language sql security definer as $$
  select coalesce(sum(amount), 0)::int from public.ledger_entries where customer_id = p $$;
grant execute on all functions in schema pg_temp to authenticated;
update public.profiles set full_name = 'Maya Customer', email = 'maya@storage.test' where id = :maya;
delete from public.emails;
-- Start with a clean slate for Maya's money.
create temporary table start as select pg_temp.balance(:maya) as balance;

-- Disputes ------------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.record_storefront_payment('cs_m1', 'pi_m1', pg_temp.id('board'), 22000, pg_temp.id('buyer'), 'Ann Buyer', 'ann@m.test', null);
select public.record_storefront_payment('cs_m2', 'pi_m2', pg_temp.id('bike'), 6000, pg_temp.id('buyer2'), 'Bo Buyer', 'bo@m.test', null);
-- Both were collected and both windows are over, so both sales could be paid out.
create function pg_temp.collected(p boolean) returns void language sql security definer as $$
  update public.orders set status = case when p then 'handed_over' else 'paid' end::public.order_status,
    return_window_ends_at = case when p then now() - interval '1 day' end
  where stripe_payment_intent_id in ('pi_m1', 'pi_m2') $$;
select pg_temp.collected(true);
alter table public.ledger_entries disable trigger user;
update public.ledger_entries set available_at = now() - interval '1 day' where customer_id = :maya;
alter table public.ledger_entries enable trigger user;
create temporary table before as select pg_temp.payable(:maya) as payable;
delete from public.emails;

select is(public.record_order_dispute('pi_other', 'dp_0', 'open', 22000), false, 'a payment that is not a shop order''s is left to the bills');
select is(public.record_order_dispute('pi_m1', 'dp_1', 'open', 22000, now() + interval '7 days'), true, 'a buyer disputes the snowboard');
select is((pg_temp.o('pi_m1')).dispute_status, 'open', 'the order shows it');
select is((select payable from before) - pg_temp.payable(:maya), 15400, 'the owner''s share is not paid out for now');
select is(pg_temp.balance(:maya) - (select balance from start), -15400 - 4200, 'but still counts towards the bill');
select is((select count(*)::int from public.emails where subject = 'A buyer disputed a payment: Snowboard and bindings'),
  (select count(*)::int from public.profiles where role = 'admin' and email is not null), 'admins are emailed');
select public.record_order_dispute('pi_m1', 'dp_1', 'open', 22000);
select is((select count(*)::int from public.emails where subject like 'A buyer disputed%'),
  (select count(*)::int from public.profiles where role = 'admin' and email is not null), 'once, however often Stripe says so');
select pg_temp.collected(false);
select throws_ok(format($$ do $d$ begin
    perform set_config('storage.transition', 'on', true);
    perform private.transition_item(%L, 'handed_over'); end $d$ $$, pg_temp.id('board')),
  '42501', 'The buyer disputed this payment. Keep it here and ask an admin.', 'it cannot be handed over');
select pg_temp.collected(true);

select public.record_order_dispute('pi_m1', 'dp_1', 'won', 22000);
select is(pg_temp.payable(:maya), (select payable from before), 'won: the money can be paid out again');
-- From here on, neither has been collected.
select pg_temp.collected(false);
select public.record_order_dispute('pi_m1', 'dp_1', 'open', 22000);
select is((pg_temp.o('pi_m1')).dispute_status, 'won', 'a late "opened" changes nothing');

select public.record_order_dispute('pi_m1', 'dp_2', 'open', 22000);
select public.record_order_dispute('pi_m1', 'dp_2', 'lost', 22000);
select is((pg_temp.o('pi_m1')).status::text, 'refunded', 'lost: the order is undone');
select is((select status::text from public.items where id = pg_temp.id('board')), 'for_sale', 'a thing not collected is for sale again');
select is(pg_temp.balance(:maya) - (select balance from start), -4200, 'and the sale no longer counts');
select public.record_order_dispute('pi_m1', 'dp_2', 'lost', 22000);
select is(pg_temp.balance(:maya) - (select balance from start), -4200, 'once');
select is((select count(*)::int from public.emails where to_email = 'maya@storage.test' and subject = 'The sale of Snowboard and bindings was undone'),
  1, 'the owner is told once');

-- Refunds made in Stripe -----------------------------------------------------------------------
select is(public.record_order_refund('pi_other', 're_0', 100), false, 'a refund on something else is not ours');
select public.record_order_refund('pi_m2', 're_1', 1000);
select public.record_order_refund('pi_m2', 're_1', 1000);
select is((pg_temp.o('pi_m2')).stripe_refunds, '{"re_1": 1000}'::jsonb, 'part of the price: noted once');
select is((pg_temp.o('pi_m2')).status::text, 'paid', 'and the sale stands');
-- Collected, then refunded in full.
select set_config('storage.transition', 'on', true);
select private.transition_item(pg_temp.id('bike'), 'handed_over');
select set_config('storage.transition', '', true);
select is((pg_temp.o('pi_m2')).status::text, 'handed_over', 'the buyer collects it');
select public.record_order_refund('pi_m2', 're_2', 5000);
select is((pg_temp.o('pi_m2')).status::text, 'refunded', 'the rest is refunded: the sale is undone');
select is((pg_temp.o('pi_m2')).returned_at, null, 'without pretending it came back');
select is((select status::text from public.items where id = pg_temp.id('bike')), 'handed_over', 'the buyer still has it');
select is(pg_temp.balance(:maya), (select balance from start), 'the owner''s money is as before both sales');
select tests.act_as(:admin);
select throws_ok($$ select public.record_order_refund('pi_m2', 're_3', 1) $$, '42501', null, 'only the server records refunds');
select throws_ok($$ select public.record_order_dispute('pi_m2', 'dp_9', 'open', 1) $$, '42501', null, 'and disputes');

select tests.reset_role();

-- A dispute on a bill --------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.profiles set stripe_customer_id = 'cus_m' where id = :maya;
select public.record_card_reversal('cus_m', 'dispute:dp_b', 1500, 'Card payment disputed');
select public.record_card_dispute_won('cus_m', 'dispute:dp_b');
select public.record_card_dispute_won('cus_m', 'dispute:dp_b');
select is(pg_temp.balance(:maya), (select balance from start), 'winning it puts the payment back, once');
select public.record_card_dispute_won('cus_m', 'dispute:dp_unknown');
select is(pg_temp.balance(:maya), (select balance from start), 'winning one that never cost us anything does nothing');

-- Bills by email --------------------------------------------------------------------------------
delete from public.emails;
delete from public.notifications where user_id = :jordan;
update public.profiles set email = 'jordan@storage.test', stripe_payment_method_id = null, card_brand = null, card_last4 = null where id = :jordan;
select private.build_statement(:jordan, (date_trunc('month', now()) - interval '1 month')::date);
select is((select subject from public.emails where to_email = 'jordan@storage.test'),
  'Your ' || trim(to_char(now() - interval '1 month', 'FMMonth YYYY')) || ' bill: $'
    || (select to_char(amount_due / 100.0, 'FM999,990.00') from public.statements where customer_id = :jordan), 'the bill is emailed');
select ok((select body like '%Storage: $15.00%To pay: $%You have no card saved%go to Money and add a card%' from public.emails where to_email = 'jordan@storage.test'),
  'with its lines, and what to do without a card');
select ok((select body like '%Add a card in the app%' from public.notifications where user_id = :jordan and kind = 'statement_issued'),
  'the notification no longer promises to charge a card that is not there');
delete from public.emails;
select public.record_statement_failure((select id from public.statements where customer_id = :jordan), 'no_card:1', 'no_card', 0);
select ok((select subject like 'Add a card for your % bill' and body not like '%same card again%' from public.emails where to_email = 'jordan@storage.test'),
  'a bill with no card asks for one');
update public.profiles set stripe_payment_method_id = 'pm_x', card_brand = 'visa', card_last4 = '4242' where id = :jordan;
update public.statements set status = 'processing', attempts = 1 where customer_id = :jordan;
delete from public.emails;
select public.record_statement_failure((select id from public.statements where customer_id = :jordan), 'pi_x', 'card_declined', 1);
select ok((select body like '%to your Visa ending in 4242.%go to Money and change your card%try the same card again on %' from public.emails where to_email = 'jordan@storage.test'),
  'a declined card says which, and when we try again');
update public.statements set status = 'processing', attempts = 9 where customer_id = :jordan;
delete from public.emails;
select public.record_statement_failure((select id from public.statements where customer_id = :jordan), 'pi_y', 'card_declined', 9);
select ok((select body like '%We will not try again on our own%' from public.emails where to_email = 'jordan@storage.test'), 'and when we stop');

-- Unpaid bills at the counter -------------------------------------------------------------------
insert into public.labels (code) values ('PKM22222');
select set_config('request.jwt.claims', '', true);
select tests.act_as(:staff);
select public.move_item(pg_temp.id('stove'), (select id from public.locations where name = 'A2 collection'), 'PKM22222');
select tests.reset_role();
create temporary table owed as select amount_due from public.statements where customer_id = :jordan;
grant select on owed to authenticated;
select tests.act_as(:staff);
select is(public.handover_unpaid('PKM22222'), (select amount_due from owed), 'staff see what the owner has not paid');
select tests.reset_role();
insert into public.ledger_entries (customer_id, type, amount, description) values (:jordan, 'adjustment', 500 - pg_temp.balance(:jordan), 'Paid most of it in cash');
select tests.act_as(:staff);
select is(public.handover_unpaid('PKM22222'), 500, 'never more than they owe now');
select tests.act_as(:jordan);
select throws_ok($$ select public.handover_unpaid('PKM22222') $$, '42501', null, 'customers cannot ask');

-- A card before the first pickup ------------------------------------------------------------------
select tests.reset_role();
delete from public.pickup_items; delete from public.pickups;
update public.settings set card_required = true;
update public.profiles set stripe_payment_method_id = null where id = :jordan;
create function pg_temp.book() returns void language sql as $$
  insert into public.pickups (site_id, customer_id, pickup_date, address)
  values ('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000012', current_date + 7, '12 Baker St, Nelson') $$;
select throws_ok($$ select pg_temp.book() $$, '22023', 'Add a card for your bill first', 'no card, no pickup');
update public.profiles set stripe_payment_method_id = 'pm_x' where id = :jordan;
select lives_ok($$ select pg_temp.book() $$, 'with a card it books');
delete from public.pickups;
update public.profiles set stripe_payment_method_id = null where id = :jordan;
update public.settings set card_required = false;
select lives_ok($$ select pg_temp.book() $$, 'and an admin can turn the rule off');

-- The lowest price ---------------------------------------------------------------------------------
update public.settings set minimum_price_cents = 4500;
select tests.act_as(:maya);
select throws_ok(format($$ select public.sell_item(%L, 5000, 4000) $$, pg_temp.id('tent')), '22023',
  'Set a lowest price of at least $45.00', 'the lowest price has a minimum');
select lives_ok(format($$ select public.sell_item(%L, 5000, 4500) $$, pg_temp.id('tent')), 'at the minimum it goes on sale');
select tests.act_as(:maya);
update public.settings set minimum_price_cents = 100;
select tests.reset_role();
select is((select minimum_price_cents from public.settings), 4500, 'customers cannot change it');
select tests.act_as(:admin);
update public.settings set minimum_price_cents = 2000, card_required = true;
select tests.reset_role();
select is((select minimum_price_cents from public.settings), 2000, 'admins can');
select is((select column_default from information_schema.columns where table_name = 'settings' and column_name = 'minimum_price_cents'), '4500', 'it starts at $45');
select is((select column_default from information_schema.columns where table_name = 'settings' and column_name = 'card_required'), 'true', 'and a card is required from the start');

select * from finish();
rollback;
