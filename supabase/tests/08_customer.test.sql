-- Phase 3 checks: each customer action changes status only as the table allows;
-- customers act only on their own things; the bill preview adds up; notifications queue.
begin;
select plan(32);

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set staff  '''00000000-0000-4000-a000-000000000002'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids
select 'tent', id from public.items where title = '4-person tent'
union all select 'bike', id from public.items where title = 'Kids'' bike'
union all select 'books', id from public.items where title = 'Box of books'
union all select 'mixer', id from public.items where title = 'Stand mixer'
union all select 'stove', id from public.items where title = 'Camping stove';

select tests.act_as(:maya);

-- Sell: stored -> for_sale
select lives_ok($$ select public.sell_item((select id from ids where k = 'tent'), 12000, 9000) $$, 'Maya puts the tent up for sale');
select is((select status::text from public.items where id = (select id from ids where k = 'tent')), 'for_sale', 'the tent is for sale');
select is((select list_price from public.items where id = (select id from ids where k = 'tent')), 12000, 'at her asking price');
select lives_ok($$ select public.sell_item((select id from ids where k = 'tent'), 11000, 9000) $$, 'she can change the price while it is for sale');
select is((select list_price from public.items where id = (select id from ids where k = 'tent')), 11000, 'and the new price sticks');
select throws_ok($$ select public.sell_item((select id from ids where k = 'books'), 1000, 2000) $$, '22023', null,
  'the asking price cannot be below the lowest price');
select throws_ok($$ select public.sell_item((select id from ids where k = 'books'), 1000, 50) $$, '22023', null,
  'the lowest price must be at least $1');

-- Withdraw: for_sale -> stored, and only from for_sale
select lives_ok($$ select public.withdraw_item((select id from ids where k = 'tent')) $$, 'she takes the tent off sale');
select is((select status::text from public.items where id = (select id from ids where k = 'tent')), 'stored', 'it is stored again');
select throws_ok($$ select public.withdraw_item((select id from ids where k = 'books')) $$, '22023', null,
  'a stored item cannot be withdrawn from sale');

-- Bring home: stored or for_sale -> return_requested
select lives_ok($$ select public.bring_home((select id from ids where k = 'bike')) $$, 'a for-sale item can be brought home');
select lives_ok($$ select public.bring_home((select id from ids where k = 'mixer')) $$, 'a stored item can be brought home');
select is((select status::text from public.items where id = (select id from ids where k = 'mixer')), 'return_requested', 'it is coming home');
select throws_ok($$ select public.sell_item((select id from ids where k = 'mixer'), 5000, 4000) $$, '22023', null,
  'something coming home cannot be put up for sale');
select throws_ok($$ select public.withdraw_item((select id from ids where k = 'mixer')) $$, '22023', null,
  'nor withdrawn');
select throws_ok($$ select public.bring_home((select id from ids where k = 'mixer')) $$, '22023', null,
  'nor asked for twice');

-- Details
select lives_ok($$ select public.update_my_item((select id from ids where k = 'books'), 'Box of paperbacks', '30 or so, mostly mysteries') $$,
  'she renames her box of books');
select is((select title from public.items where id = (select id from ids where k = 'books')), 'Box of paperbacks', 'the new name sticks');

-- Every status change leaves a line in the history
select is((select count(*)::int from public.scan_events where item_id = (select id from ids where k = 'tent') and action = 'status_changed'), 2,
  'selling and withdrawing are in the tent''s history');

-- Not her things
select throws_ok($$ select public.sell_item((select id from ids where k = 'stove'), 5000, 4000) $$, '42501', null,
  'Maya cannot sell Jordan''s stove');
select throws_ok($$ select public.bring_home((select id from ids where k = 'stove')) $$, '42501', null,
  'nor bring it home');
select throws_ok($$ select public.update_my_item((select id from ids where k = 'stove'), 'Mine now', null) $$, '42501', null,
  'nor rename it');
select throws_ok($$ select public.bill_preview('00000000-0000-4000-a000-000000000012') $$, '42501', null,
  'nor see Jordan''s bill');

-- Bill preview: storage from open rentals, prorated by default; intake from the ledger.
select tests.reset_role();
update public.settings set prorate_rentals = false;
select tests.act_as(:maya);
select is(
  (select (public.bill_preview()->>'storage')::int),
  (select count(*) filter (where kind = 'bin') * s.bin_price_cents + count(*) filter (where kind = 'oversized') * s.oversized_price_cents
   from public.rentals r, public.settings s
   where r.customer_id = '00000000-0000-4000-a000-000000000011' and r.ended_at is null group by s.bin_price_cents, s.oversized_price_cents)::int,
  'without proration, storage is bins and spots at the prices in settings');
select tests.reset_role();
insert into public.ledger_entries (customer_id, type, amount, description, idempotency_key)
values (:maya, 'sale_credit', -10000, 'Test sale', 'test:sale'), (:maya, 'commission', 3000, 'Test commission', 'test:commission');
select tests.act_as(:maya);
select is((public.bill_preview()->>'credit')::int, 7000, 'credit is the sale less the selling fee');
select is((public.bill_preview()->>'due')::int,
  greatest((public.bill_preview()->>'charges')::int - 7000, 0), 'due is charges less credit, never below zero');

-- Notifications: arrived, sold, ready
select tests.reset_role();
select private.transition_item((select id from ids where k = 'mixer'), 'ready');
select is((select count(*)::int from public.notifications where item_id = (select id from ids where k = 'mixer') and kind = 'item_ready'), 1,
  'ready to collect queues a notification for the owner');

-- Only the sender (service role) may claim notifications to send.
select tests.act_as(:maya);
select throws_ok($$ select * from public.claim_notifications(10) $$, '42501', null, 'customers cannot claim notifications');
select is((select count(*)::int from public.notifications where kind = 'item_ready' and item_id = (select id from ids where k = 'mixer')), 1,
  'a customer reads her own notifications');

-- Push tokens: each person sees only their own; a phone moves to whoever signed in last.
select public.register_push_token('ExponentPushToken[shared-phone]', 'ios');
select tests.act_as(:jordan);
select is((select count(*)::int from public.push_tokens), 0, 'Jordan cannot see Maya''s phone');
select public.register_push_token('ExponentPushToken[shared-phone]', 'ios');
select tests.reset_role();
select is((select user_id from public.push_tokens where token = 'ExponentPushToken[shared-phone]'), :jordan::uuid,
  'the phone now belongs to Jordan');
select is((select count(*)::int from public.claim_notifications(1000) where kind = 'item_ready'), 1,
  'the sender claims the queued notification');

select * from finish();
rollback;
