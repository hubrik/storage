-- Phase 6: the storefront shows for-sale things only, without owner or location; two buyers
-- paying for the same thing produce one order and one refund; the owner's credit carries the
-- right commission; a buyer books a collection time and staff hand the thing over.
begin;
select plan(44);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set win    '''40000000-0000-4000-a000-0000000000f1'''

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'board', id, null from public.items where title = 'Snowboard and bindings'
union all select 'bike', id, null from public.items where title = 'Kids'' bike'
union all select 'stove', id, null from public.items where title = 'Camping stove'
union all select 'buyer_a', gen_random_uuid(), null
union all select 'buyer_b', gen_random_uuid(), null
union all select 'buyer_c', gen_random_uuid(), null;
insert into ids
select 'collect_shelf', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null
where l.name = 'A2 collection';
insert into public.labels (code) values ('PKA77777');

-- The public shop -----------------------------------------------------------------------------
set local role anon;
select is((select count(*)::int from public.storefront_items where title in ('Snowboard and bindings', 'Kids'' bike')), 2,
  'the shop shows the two seeded things for sale');
select is((select price from public.storefront_items where title = 'Snowboard and bindings'), 22000,
  'at their asking price');
select throws_ok($$ select * from public.items $$, '42501', null, 'visitors cannot read inventory');
select throws_ok($$ select * from public.orders $$, '42501', null, 'or orders');
select throws_ok(format($$ select public.record_storefront_payment('cs_x', 'pi_x', %L, 1, gen_random_uuid(), 'x', 'x@x.test', null) $$,
  (select id from ids where k = 'board')), '42501', null, 'or record a sale');
reset role;
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.columns
   where table_schema = 'public' and table_name = 'storefront_items'),
  array['brand', 'category', 'category_name', 'color', 'condition', 'condition_note', 'depth_cm', 'description', 'height_cm', 'id',
    'listed_at', 'model', 'photos', 'pickup_city', 'price', 'shipping_cents', 'size_category', 'small_photos', 'title', 'updated_at', 'width_cm'],
  'the shop shows the city, never who owns a thing or its place');

select tests.act_as(:jordan);
select throws_ok(format($$ select public.record_storefront_payment('cs_x', 'pi_x', %L, 1, gen_random_uuid(), 'x', 'x@x.test', null) $$,
  (select id from ids where k = 'board')), '42501', null, 'customers cannot record a sale');
select throws_ok($$ select public.buyer_order(gen_random_uuid()) $$, '42501', null, 'or read orders by token');
select is((select count(*)::int from public.orders), 0, 'customers see no orders');
select tests.reset_role();

-- Two buyers pay for the snowboard at the same moment ----------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((public.record_storefront_payment('cs_a', 'pi_a', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer_a'), 'Ann Buyer', 'ann@buyer.test', '250-555-0101')).outcome, 'order',
  'the first paid buyer gets the snowboard');
select is((public.record_storefront_payment('cs_b', 'pi_b', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer_b'), 'Bo Buyer', 'bo@buyer.test', null)).outcome, 'refund',
  'the second is refunded');
select is((public.record_storefront_payment('cs_a', 'pi_a', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer_a'), 'Ann Buyer', 'ann@buyer.test', '250-555-0101')).outcome, 'order',
  'Stripe reporting the first payment again changes nothing');
select is((select count(*)::int from public.orders where item_id = (select id from ids where k = 'board')), 1,
  'exactly one order');
select is((select count(*)::int from public.storefront_payments where item_id = (select id from ids where k = 'board')), 2,
  'and two payments recorded, one to refund');
select is((select status::text from public.items where id = (select id from ids where k = 'board')), 'sold',
  'the snowboard is sold');
select is((select count(*)::int from public.storefront_items where id = (select id from ids where k = 'board')), 0,
  'and gone from the shop at once');
select is((select count(*)::int from public.scan_events
  where item_id = (select id from ids where k = 'board') and to_status = 'sold'), 1, 'the sale is in the item''s history');

-- The owner's credit: $220 less 30% commission. It waits at least the 14-day return window, and longer
-- if the buyer collects later (22_marketplace_trust.test.sql).
select is((select array_agg(type::text || ' ' || amount order by type) from public.ledger_entries
  where ref_id = (select id from public.orders where item_id = (select id from ids where k = 'board'))),
  array['sale_credit -22000', 'commission 6600'], 'Maya''s credit is $220 less $66 commission');
select ok((select bool_and(available_at between now() + interval '14 days' - interval '1 minute' and now() + interval '14 days')
  from public.ledger_entries where ref_id = (select id from public.orders where item_id = (select id from ids where k = 'board'))),
  'and can be paid out once the return window ends');

-- Emails: the buyer's receipt with a collection link, the owner's news, the refund notice.
select is((select count(*)::int from public.emails where to_email = 'ann@buyer.test' and body like '%/orders/' ||
  (select id from ids where k = 'buyer_a')::text || '%'), 1, 'the buyer gets a receipt with their order link');
select is((select count(*)::int from public.emails where to_email = (select email from public.profiles where id = :maya)
  and subject like 'Snowboard and bindings sold for $220.00' and body like '%$154.00%'), 1,
  'Maya hears it sold and what she gets');
select is((select count(*)::int from public.emails where to_email = 'bo@buyer.test' and subject = 'Sorry, Snowboard and bindings just sold'), 1,
  'the second buyer hears they are refunded');
select is((select count(*)::int from public.emails where created_at = now()), 3, 'and no other email');

-- A payment below the owner's lowest price is refunded, not sold.
select is((public.record_storefront_payment('cs_c', 'pi_c', (select id from ids where k = 'bike'), 4000,
  (select id from ids where k = 'buyer_c'), 'Cy', 'cy@buyer.test', null)).outcome, 'refund',
  'a payment below the lowest price is refunded');
select is((select status::text from public.items where id = (select id from ids where k = 'bike')), 'for_sale',
  'and the bike stays for sale');

-- The buyer's order page and collection booking -------------------------------------------------
select is((public.buyer_order((select id from ids where k = 'buyer_a')))->>'state', 'paid', 'the buyer''s link shows the order');
select is((public.buyer_order((select id from ids where k = 'buyer_b')))->>'state', 'refunded', 'a refunded buyer sees the refund');
select is((public.buyer_order(gen_random_uuid()))->>'state', 'pending', 'an unknown link shows nothing yet');

insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity)
values (:win, '10000000-0000-4000-a000-000000000002', now() + interval '2 days', now() + interval '2 days 2 hours', 1);
select ok(exists (select 1 from public.buyer_collection_slots((select id from ids where k = 'buyer_a')) where window_id = :win), 'the buyer is offered the open time');
select lives_ok(format($$ select public.book_buyer_collection(%L, %L) $$, (select id from ids where k = 'buyer_a'), :win),
  'and books it');
select lives_ok(format($$ select public.book_buyer_collection(%L, %L) $$, (select id from ids where k = 'buyer_a'), :win),
  'booking the same time twice is harmless');
select is((select count(*)::int from public.collection_bookings where window_id = :win and status = 'booked'), 1,
  'one booking');
select ok(not exists (select 1 from public.buyer_collection_slots((select id from ids where k = 'buyer_a')) where window_id = :win), 'the time is now full');
select throws_ok(format($$ select public.book_buyer_collection(%L, %L) $$, (select id from ids where k = 'buyer_b'), :win),
  '22023', null, 'a refunded buyer cannot book');
select is(((public.buyer_order((select id from ids where k = 'buyer_a')))->'booking'->>'starts_at')::timestamptz,
  (select starts_at from public.collection_windows where id = :win), 'the order page shows the time');

-- Collection day: staff pull it and hand it over; the order is done.
select set_config('request.jwt.claims', '', true);
select tests.act_as(:staff);
select ok(exists (select 1 from public.pick_list('10000000-0000-4000-a000-000000000002', ((now() + interval '2 days') at time zone 'America/Vancouver')::date)
  where item_id = (select id from ids where k = 'board')), 'the snowboard is on the pick list');
select lives_ok(format($$ select public.pull_item(%L, %L, 'PKA77777') $$, (select id from ids where k = 'board'),
  (select code from ids where k = 'collect_shelf')), 'staff pull it to the collection shelf');
select is((select status::text from public.items where id = (select id from ids where k = 'board')), 'sold', 'it stays sold');
select lives_ok($$ select public.hand_over('PKA77777') $$, 'and hand it to the buyer');
select is((select status::text from public.orders where item_id = (select id from ids where k = 'board')), 'handed_over',
  'the order is complete');
select ok((select count(*)::int from public.orders) >= 1, 'staff see orders');

-- A cancelled order: the credit and commission are reversed and the thing goes back on sale.
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.record_storefront_payment('cs_d', 'pi_d', (select id from ids where k = 'bike'), 6000,
  gen_random_uuid(), 'Di', 'di@buyer.test', null);
select public.cancel_order((select id from public.orders where item_id = (select id from ids where k = 'bike')), 're_d', 'Buyer changed their mind');
select is((select coalesce(sum(amount), 0)::int from public.ledger_entries
  where ref_id = (select id from public.orders where item_id = (select id from ids where k = 'bike'))), 0,
  'a cancelled sale leaves Maya''s balance as it was');
select is((select status::text from public.items where id = (select id from ids where k = 'bike')), 'for_sale',
  'and the bike is back in the shop');

select ok((select array_agg(jobname::text) from cron.job) @> array['send-emails', 'publish-listing-photos'],
  'emails and listing photos are kept moving every minute');

select * from finish();
rollback;
