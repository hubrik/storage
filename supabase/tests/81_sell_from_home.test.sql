-- A thing at home that its owner sells through our shop and sends to the buyer.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set rope   '''a2000000-0000-4000-a000-000000000002'''
\set token  '''a3000000-0000-4000-a000-000000000001'''
\set token2 '''a3000000-0000-4000-a000-000000000002'''

update public.profiles set own_places = true, home_unlimited = true where id = :maya;
create function pg_temp.mixer() returns uuid language sql security definer as $$
  select id from public.items where title = 'Stand mixer' $$;
create function pg_temp.lamp() returns text language sql security definer as $$
  select concat_ws(' ', i.status, i.in_own_place, l.name) from public.items i
  left join public.locations l on l.id = i.location_id where i.id = 'a2000000-0000-4000-a000-000000000001' $$;
create function pg_temp.list(p uuid, p_price integer default 8000, p_ship integer default 1500) returns void language sql as $$
  select public.list_own_thing(p, 'Brass lamp', 'Works. New cord.', 'furniture', 'good', p_price, p_ship) $$;
create function pg_temp.pay(p_session text, p_item uuid, p_amount integer, p_ship integer, p_token uuid) returns text language sql as $$
  select outcome::text from public.record_home_payment(p_session, 'pi_' || p_session, p_item, p_amount, p_ship, p_token,
    'Bea Buyer', 'bea@buyer.test', null, '{"line1":"1 Oak St","city":"Trail","province":"BC","postal_code":"V1R 1A1"}') $$;
create function pg_temp.sale(p_token uuid) returns uuid language sql security definer as $$
  select id from public.orders where buyer_token = p_token $$;
create function pg_temp.owed() returns text language sql security definer as $$
  select concat_ws(' ', balance, pending_credit, payable) from private.payout_position('00000000-0000-4000-a000-000000000011') $$;
create function pg_temp.mailed(p_to text, p_subject text) returns boolean language sql security definer as $$
  select exists (select 1 from public.emails where to_email = p_to and subject = p_subject) $$;
create function pg_temp.later() returns void language sql security definer as $$ select private.tidy_home_sales() $$;
create function pg_temp.exec(p text) returns void language plpgsql security definer as $$ begin execute p; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;
-- A clean start for the sums.
select private.post_ledger(:maya, 'adjustment', -(select coalesce(sum(amount), 0)::integer from public.ledger_entries where customer_id = :maya), 'Zero', null, null, 'zero');

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp from Aunt Jo"},{"id":"a2000000-0000-4000-a000-000000000002","title":"Rope"}]');

-- Into the shop ------------------------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.list(%L) $$, :lamp), '22023', 'Add a photo first. Buyers want to see it.', 'not without a photo');
insert into public.item_photos (item_id, storage_path, kind) values (:lamp, :lamp || '/a.jpg', 'customer_pre'), (:rope, :rope || '/a.jpg', 'customer_pre');
select throws_ok(format($$ select pg_temp.list(%L, 999) $$, :lamp), '22023', 'Set a price of at least $10.00', 'not below the least');
select throws_ok(format($$ select pg_temp.list(%L, 8000, null) $$, :lamp), '22023', null, 'shipping has to be said');
select throws_ok(format($$ select public.list_own_thing(%L, 'Lamp', null, 'moon', 'good', 8000, 0) $$, :lamp), '22023', 'Choose what kind of thing it is', 'a kind we do not know');
select throws_ok(format($$ select public.list_own_thing(%L, ' ', null, 'furniture', 'good', 8000, 0) $$, :lamp), '22023', 'Say what it is', 'it needs a name');
select throws_ok($$ select pg_temp.list(pg_temp.mixer()) $$, '22023', null, 'not for what we store');
select tests.act_as(:jordan);
select throws_ok(format($$ select pg_temp.list(%L) $$, :lamp), '42501', null, 'nor by someone else');
select tests.act_as(:admin);
select throws_ok(format($$ select pg_temp.list(%L) $$, :lamp), '42501', null, 'nor by our team');
select tests.act_as(:maya);
select lives_ok(format($$ select pg_temp.list(%L) $$, :lamp), 'the lamp is in the shop');
select throws_ok(format($$ insert into public.home_listings (item_id, title, price_cents, shipping_cents) values (%L, 'x', 100, 0) $$, :rope), '42501', null, 'only through the function');
select is(pg_temp.lamp(), 'stored t Home', 'and still at home');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select ok(exists (select 1 from public.listing_photo_work() where storage_path = :lamp || '/a.jpg' and action = 'publish'), 'its photo goes public');
select ok(not exists (select 1 from public.listing_photo_work() where storage_path = :rope || '/a.jpg'), 'that of the rope does not');
select public.mark_listing_photo(id, true) from public.item_photos where item_id = :lamp;
set local role anon;
select is((select concat_ws('|', title, description, price, shipping_cents, pickup_city, cardinality(photos)) from public.storefront_items where id = :lamp),
  'Brass lamp|Works. New cord.|8000|1500|1', 'buyers see what she wrote, not her own name for it');
select is(public.search_shop('brass') -> 'items' -> 0 ->> 'id', :lamp, 'and find it');
select is((public.search_shop('aunt jo') ->> 'total')::integer, 0, 'but not by her own words');
select throws_ok($$ select * from public.home_listings $$, '42501', null, 'the rest is not public');
select tests.act_as(:maya);
select lives_ok(format($$ select pg_temp.list(%L, 9000, 1000) $$, :lamp), 'she changes the price');
select lives_ok(format($$ select public.unlist_own_thing(%L) $$, :lamp), 'and takes it out');
select is((select count(*) from public.storefront_items where id = :lamp), 0::bigint, 'it is gone from the shop');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select ok(exists (select 1 from public.listing_photo_work() where storage_path = :lamp || '/a.jpg' and action = 'unpublish'), 'and so is its photo');
select tests.act_as(:maya);
select pg_temp.list(:lamp);
select pg_temp.list(:rope, 2000, 0);
select public.sell_own_thing(:rope, 1000, 'kijiji');
select is((select count(*) from public.home_listings), 1::bigint, 'what sold elsewhere leaves the shop');

-- An admin takes one out ---------------------------------------------------------------------------
select throws_ok(format($$ select public.block_home_listing(%L, 'No') $$, :lamp), '42501', null, 'customers do not');
select throws_ok($$ select * from public.home_listings_to_check() $$, '42501', null, 'or see the list');
select tests.act_as(:staff);
select throws_ok($$ select * from public.home_listings_to_check() $$, '42501', null, 'staff neither');
select tests.act_as(:admin);
select is((select title from public.home_listings_to_check()), 'Brass lamp', 'admins see what is in the shop');
select is((select count(*) from public.home_listings), 0::bigint, 'through that function alone');
select lives_ok(format($$ select public.block_home_listing(%L, 'We do not sell these.') $$, :lamp), 'it is taken out');
select is((select count(*) from public.storefront_items where id = :lamp), 0::bigint, 'and not for sale');
select tests.act_as(:maya);
select throws_ok(format($$ select pg_temp.list(%L) $$, :lamp), '22023', null, 'she cannot put it back');
select public.unlist_own_thing(:lamp);
select is((select blocked_reason from public.home_listings), 'We do not sell these.', 'and sees why');
select tests.act_as(:admin);
select public.block_home_listing(:lamp);
select is((select count(*) from public.storefront_items where id = :lamp), 1::bigint, 'it is back once we agree');

-- Someone buys it ----------------------------------------------------------------------------------
select tests.act_as(:maya);
select throws_ok(format($$ select pg_temp.pay('x', %L, 9500, 1500, %L) $$, :lamp, :token), '42501', null, 'only the webhook records a sale');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.pay('s0', :lamp, 9000, 1500, gen_random_uuid()), 'refund', 'an old, lower price is paid back');
select is(pg_temp.pay('s1', :lamp, 9500, 1500, :token), 'order', 'the first who pays gets it');
select is(pg_temp.pay('s1', :lamp, 9500, 1500, :token), 'order', 'told twice');
select is(pg_temp.pay('s2', :lamp, 9500, 1500, :token2), 'refund', 'the second gets the money back');
select is((select count(*) from public.orders where item_id = :lamp), 1::bigint, 'one order');
select is(pg_temp.owed(), '-8700 8700 0', 'the price and shipping less 10% of the price, held');
select is(public.buyer_order(:token) ->> 'state', 'paid', 'the buyer sees the order');
select is(public.buyer_order(:token) -> 'sending' -> 'ship_to' ->> 'city', 'Trail', 'and where it goes');
select throws_ok(format($$ select public.buyer_says(%L, true) $$, :token), '22023', 'Its owner has not sent it yet', 'it cannot have arrived');
select is((select title from public.storefront_sold where id = :lamp), 'Brass lamp', 'an old link says it sold');
select tests.act_as(:maya);
select is(pg_temp.lamp(), 'stored t Home', 'it stays in its place until it is sent');
select is((select ship_to ->> 'line1' from public.home_sales), '1 Oak St', 'she sees where to send it');
select throws_ok(format($$ select public.sell_own_thing(%L) $$, :lamp), '22023', null, 'she cannot sell it twice');
select throws_ok(format($$ select public.delete_things(array[%L]::uuid[]) $$, :lamp), '22023', null, 'or delete it');
select throws_ok(format($$ select pg_temp.list(%L) $$, :lamp), '22023', 'It is sold already. Send it to the buyer.', 'or list it again');
select ok('Something you sold has not reached its buyer yet.' = any (public.account_deletion_blockers()), 'or delete her account');
select tests.act_as(:jordan);
select is((select count(*) from public.home_sales), 0::bigint, 'nobody else sees the address');
select throws_ok(format($$ select public.send_own_thing(%L) $$, pg_temp.sale(:token)), '42501', null, 'or sends it');
select throws_ok(format($$ select public.cancel_own_thing_sale(%L) $$, pg_temp.sale(:token)), '42501', null, 'or cancels');
select tests.act_as(:staff);
select is((select count(*) from public.home_sales), 0::bigint, 'staff do not see it');

-- She sends it, and it arrives ---------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.send_own_thing(%L, 'Canada Post', '1234') $$, pg_temp.sale(:token)), 'she sent it');
select lives_ok(format($$ select public.send_own_thing(%L, 'Canada Post', '12345') $$, pg_temp.sale(:token)), 'and corrects the number');
select is(pg_temp.lamp(), 'handed_over t', 'it left its place');
select is((select price_cents || ' ' || marketplace from public.own_sales where item_id = :lamp), '8000 storist', 'and is under Sold');
select ok(pg_temp.mailed('bea@buyer.test', 'Brass lamp is on its way'), 'the buyer hears of it');
select throws_ok(format($$ select public.cancel_own_thing_sale(%L) $$, pg_temp.sale(:token)), '22023', null, 'too late to cancel');
select throws_ok(format($$ select public.undo_own_sale(%L) $$, :lamp), '22023', null, 'or to say it did not sell');
select pg_temp.later();
select is(pg_temp.owed(), '-8700 8700 0', 'still held');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok(format($$ select public.buyer_says(%L, true) $$, :token), 'it arrived');
select lives_ok(format($$ select public.buyer_says(%L, true) $$, :token), 'said twice');
select throws_ok(format($$ select public.buyer_says(%L, false, 'Hm') $$, :token), '22023', null, 'after that it is closed');
select is(pg_temp.owed(), '-8700 0 8700', 'she can have the money');
select is(public.buyer_order(:token) ->> 'state', 'handed_over', 'the order is done');

-- The bank takes the money back later --------------------------------------------------------------
select public.record_order_dispute('pi_s1', 'dp_1', 'lost', 9500);
select is(pg_temp.owed(), '0 0 0', 'the credit and the fee are undone');
select tests.act_as(:maya);
select lives_ok(format($$ select public.undo_own_sale(%L) $$, :lamp), 'and it came back to her');
select is(pg_temp.lamp(), 'stored t Home', 'to where it was');

-- She calls it off ---------------------------------------------------------------------------------
select pg_temp.list(:lamp);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.pay('s4', :lamp, 9500, 1500, 'a3000000-0000-4000-a000-000000000004'), 'order', 'sold again');
select tests.act_as(:maya);
select lives_ok($$ select public.cancel_own_thing_sale(pg_temp.sale('a3000000-0000-4000-a000-000000000004'), 'It broke.') $$, 'she cancels');
select throws_ok($$ select public.send_own_thing(pg_temp.sale('a3000000-0000-4000-a000-000000000004')) $$, '22023', 'This sale is cancelled. Do not send it.', 'and does not send it');
select throws_ok($$ select * from public.home_refund_work() $$, '42501', null, 'refunds are the job of the server');
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select payment_intent_id || ' ' || reason from public.home_refund_work()), 'pi_s4 It broke.', 'the money has to go back');
select is(public.buyer_order('a3000000-0000-4000-a000-000000000004') ->> 'state', 'refunded', 'the buyer sees that at once');
select lives_ok($$ select public.cancel_order(pg_temp.sale('a3000000-0000-4000-a000-000000000004'), 're_4', 'x') $$, 'it did');
select lives_ok($$ select public.cancel_order(pg_temp.sale('a3000000-0000-4000-a000-000000000004'), 're_4', 'x') $$, 'told twice');
select is((select count(*) from public.home_refund_work()), 0::bigint, 'nothing left to do');
select is(pg_temp.owed(), '0 0 0', 'she is owed nothing');
select is(pg_temp.lamp(), 'stored t Home', 'the lamp is at home');
select is((select count(*) from public.storefront_items where id = :lamp), 0::bigint, 'and not in the shop by itself');

-- Not sent in time ---------------------------------------------------------------------------------
select tests.act_as(:maya);
select pg_temp.list(:lamp);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.pay('s5', :lamp, 9500, 1500, 'a3000000-0000-4000-a000-000000000005'), 'order', 'sold once more');
select pg_temp.exec($$ update public.home_sales set ship_by = now() + interval '1 day', sold_at = now() - interval '4 days' where done_at is null and refunded_at is null $$);
select pg_temp.later(), pg_temp.later();
select is((select count(*) from public.emails where to_email = 'maya@storage.test' and subject like 'Send Brass lamp by %'), 1::bigint, 'one reminder');
select is((select count(*) from public.home_refund_work()), 0::bigint, 'she still has a day');
select pg_temp.exec($$ update public.home_sales set ship_by = now() - interval '1 minute' where done_at is null and refunded_at is null $$);
select pg_temp.later();
select is((select reason from public.home_refund_work()), 'It was not sent in time.', 'then the buyer gets the money back');
select public.cancel_order(pg_temp.sale('a3000000-0000-4000-a000-000000000005'), 're_5', 'x');

-- Something is wrong -------------------------------------------------------------------------------
select tests.act_as(:maya);
select pg_temp.list(:lamp);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(pg_temp.pay('s6', :lamp, 9500, 1500, 'a3000000-0000-4000-a000-000000000006'), 'order', 'and again');
select tests.act_as(:maya);
select public.send_own_thing(pg_temp.sale('a3000000-0000-4000-a000-000000000006'));
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok($$ select public.buyer_says('a3000000-0000-4000-a000-000000000006', false, ' ') $$, '22023', 'Say what is wrong', 'in words');
select lives_ok($$ select public.buyer_says('a3000000-0000-4000-a000-000000000006', false, 'It is broken') $$, 'it arrived broken');
select ok(pg_temp.mailed('admin@storage.test', 'A problem with an order from home: Brass lamp'), 'an admin hears of it');
select pg_temp.exec($$ update public.home_sales set settles_at = now() - interval '1 day' $$);
select pg_temp.later();
select is(pg_temp.owed(), '-8700 8700 0', 'she is not paid by itself');
select tests.act_as(:maya);
select throws_ok($$ select public.settle_home_sale(pg_temp.sale('a3000000-0000-4000-a000-000000000006')) $$, '42501', null, 'and does not settle it herself');
select tests.act_as(:admin);
select is((select problem from public.home_sales where problem is not null), 'It is broken', 'an admin reads the problem');
select lives_ok($$ select public.settle_home_sale(pg_temp.sale('a3000000-0000-4000-a000-000000000006')) $$, 'and sides with her');
select is(pg_temp.owed(), '-8700 0 8700', 'she is paid');
select is((select count(*) from public.home_sales where done_at is not null and refunded_at is null), 1::bigint, 'and it is over');
select pg_temp.exec($$ update public.home_sales set done_at = now() - interval '91 days', refunded_at = case when refunded_at is not null then now() - interval '91 days' end $$);
select pg_temp.later();
select is((select count(*) from public.home_sales where ship_to is not null), 0::bigint, 'the addresses are forgotten in time');

-- Closed -------------------------------------------------------------------------------------------
select pg_temp.exec($$ update public.settings set home_sales_open = false $$);
select tests.act_as(:maya);
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000003","title":"Bowl"}]');
select throws_ok($$ select pg_temp.list('a2000000-0000-4000-a000-000000000003') $$, '22023', 'Selling from home in our shop is closed right now', 'switched off');

select * from finish();
rollback;
