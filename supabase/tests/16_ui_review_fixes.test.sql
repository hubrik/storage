-- Fixes from the UI review: each site's address and contact, the reason for a refund, where a
-- thing is, the check before a handover, moving a collection time, and keeping a thing after all.
begin;
select plan(37);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set w1 '''40000000-0000-4000-a000-0000000000a1'''
\set w2 '''40000000-0000-4000-a000-0000000000a2'''
\set b1 '''50000000-0000-4000-a000-0000000000a1'''

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'bike', id, null from public.items where title = 'Kids'' bike'
union all select 'board', id, null from public.items where title = 'Snowboard and bindings'
union all select 'tires', id, null from public.items where title = 'Winter tires (4)'
union all select 'kayak', id, null from public.items where title = 'Sea kayak'
union all select 'site', id, null from public.locations where kind = 'site'
union all select 'locker', id, null from public.locations where name = 'Locker A'
union all select 'buyer_a', gen_random_uuid(), null
union all select 'buyer_b', gen_random_uuid(), null;
insert into ids select 'shelf', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null where l.name = 'A2 collection';
insert into public.labels (code) values ('PKR88888'), ('PKR99999');
insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity) values
  (:w1, '10000000-0000-4000-a000-000000000002', now() + interval '2 days', now() + interval '2 days 2 hours', 5),
  (:w2, '10000000-0000-4000-a000-000000000002', now() + interval '3 days', now() + interval '3 days 2 hours', 1);

-- Sites ---------------------------------------------------------------------------------------
select tests.act_as(:maya);
update public.locations set address = 'Mine now' where id = (select id from ids where k = 'site');
select tests.act_as(:staff);
select is((select address from public.locations where id = (select id from ids where k = 'site')), null,
  'a customer cannot set a site''s address');
select lives_ok(format($$ update public.locations set address = '601 Front St, Nelson', city = 'Nelson',
  phone = '250-555-0177', email = 'nelson@storage.test' where id = %L $$, (select id from ids where k = 'site')),
  'staff can');
select throws_ok(format($$ update public.locations set address = 'x' where id = %L $$, (select id from ids where k = 'locker')),
  '23514', null, 'only a site has an address');
select tests.reset_role();
set local role anon;
select is((select pickup_city from public.storefront_items where id = (select id from ids where k = 'board')), 'Nelson',
  'the shop shows the city');
select throws_ok($$ select address from public.locations $$, '42501', null, 'but visitors cannot read addresses');
reset role;

-- Two buyers, one snowboard -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.record_storefront_payment('cs_ui1', 'pi_ui1', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer_a'), 'Ann Buyer', 'ann@ui.test', null);
select public.record_storefront_payment('cs_ui2', 'pi_ui2', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer_b'), 'Bo Buyer', 'bo@ui.test', null);
select is(public.buyer_order((select id from ids where k = 'buyer_a')) -> 'site',
  '{"name":"Nelson unit","timezone":"America/Vancouver","address":"601 Front St, Nelson","city":"Nelson","phone":"250-555-0177","email":"nelson@storage.test"}'::jsonb,
  'the buyer sees where to collect and who to ask');
select ok((select body like '%unit in Nelson:' || E'\n' || '601 Front St, Nelson' || E'\n\n' || 'Book a collection time%'
  || '250-555-0177 or nelson@storage.test%' from public.emails where to_email = 'ann@ui.test'), 'and so does the receipt');
select is(public.buyer_order((select id from ids where k = 'buyer_b')) ->> 'why', 'already_sold',
  'the second buyer is told someone else bought it');

-- An order cancelled before collection.
select public.cancel_order((select id from public.orders where buyer_token = (select id from ids where k = 'buyer_a')), 're_ui1', 'Broken');
select is(public.buyer_order((select id from ids where k = 'buyer_a')) ->> 'why', 'cancelled', 'a cancelled order says so');

-- With no address yet, the receipt still reads well.
update public.locations set address = null, city = null, phone = null, email = null where kind = 'site';
select public.record_storefront_payment('cs_ui3', 'pi_ui3', (select id from ids where k = 'board'), 22000,
  gen_random_uuid(), 'Cy Buyer', 'cy@ui.test', null);
select ok((select body like '%Pick it up at the Storage.ai unit. Book a collection time here:%' and body not like '%Questions%'
  from public.emails where to_email = 'cy@ui.test'), 'a site without details leaves them out');

-- A Facebook sale: pay at the handover ---------------------------------------------------------
select tests.act_as(:staff);
select public.record_facebook_sale(gen_random_uuid(), (select id from ids where k = 'bike'), 5500, 'Fay Buyer', '250-555-0144');
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.book_buyer_collection((select buyer_token from public.orders where item_id = (select id from ids where k = 'bike') and status = 'paid'), :w1);
select set_config('request.jwt.claims', '', true);
select tests.act_as(:staff);
select public.pull_item((select id from ids where k = 'bike'), (select code from ids where k = 'shelf'), 'PKR88888');
select is(public.handover_check('PKR88888') ->> 'for_name', 'Fay Buyer', 'the check names the buyer');
select is((public.handover_check('PKR88888') ->> 'amount_due')::int, 5500, 'and what they still owe');
select is((select status::text from public.items where id = (select id from ids where k = 'bike')), 'sold', 'checking hands nothing over');

select volatility_is('public', 'handover_check', array['text'], 'volatile', 'the API must not run the check read-only');

-- Look up -------------------------------------------------------------------------------------
select is(public.lookup_label('PKR88888') ->> 'owner_name', 'Maya Customer', 'look up says whose it is');
select is(public.lookup_label('PKR88888') -> 'path',
  '[{"kind":"shelf","name":"A2 collection"},{"kind":"locker","name":"Locker A"},{"kind":"site","name":"Nelson unit"}]'::jsonb,
  'and where it is');
select is(public.lookup_label((select code from ids where k = 'shelf')) -> 'path',
  '[{"kind":"locker","name":"Locker A"},{"kind":"site","name":"Nelson unit"}]'::jsonb, 'and what a shelf is in');
select tests.act_as(:maya);
select ok(not public.lookup_label('PKR88888') ? 'path', 'customers are not shown the place');
select throws_ok($$ select public.handover_check('PKR88888') $$, '42501', null, 'or the handover check');
select tests.act_as(:staff);
select lives_ok($$ select public.hand_over('PKR88888') $$, 'then staff hand it over');
select throws_ok($$ select public.handover_check('PKR88888') $$, null, null, 'and it cannot be checked again');

-- Returned after collection.
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
update public.locations set address = '601 Front St, Nelson' where kind = 'site';
select is(public.buyer_order((select buyer_token from public.orders where item_id = (select id from ids where k = 'bike') and status = 'handed_over')) #>> '{site,address}',
  '601 Front St, Nelson', 'after collection the buyer still sees where to bring it back');
select public.cancel_order((select id from public.orders where item_id = (select id from ids where k = 'bike') and status = 'handed_over'), 're_ui2', 'Too small');
select is(public.buyer_order((select buyer_token from public.orders where item_id = (select id from ids where k = 'bike') and returned_at is not null)) ->> 'why',
  'returned', 'a return says so');
select set_config('request.jwt.claims', '', true);

-- Changing a collection time --------------------------------------------------------------------
select tests.act_as(:maya);
select public.book_collection(:b1, :w1, array[(select id from ids where k = 'tires'), (select id from ids where k = 'kayak')]);
select tests.act_as(:jordan);
select throws_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :w2), '42501', null, 'nobody else moves her booking');
select throws_ok(format($$ select public.keep_stored(%L) $$, (select id from ids where k = 'tires')), '42501', null, 'or keeps her things');
select tests.act_as(:maya);
select lives_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :w2), 'Maya moves it to another day');
select is((select window_id from public.collection_bookings where id = :b1), :w2::uuid, 'the new time is saved');
select lives_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :w2), 'the same time again is harmless, even when full');
select throws_ok(format($$ select public.move_collection(%L, gen_random_uuid()) $$, :b1), '22023', null, 'only offered times');
select tests.reset_role();
insert into public.collection_bookings (id, window_id, customer_id) values (gen_random_uuid(), :w1, :jordan);
update public.collection_windows set capacity = 1 where id = :w1;
select tests.act_as(:maya);
select throws_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :w1), '23514', null, 'a full time is refused');
select is((select window_id from public.collection_bookings where id = :b1), :w2::uuid, 'and the old time is kept');

-- Keeping things ----------------------------------------------------------------------------------
select lives_ok(format($$ select public.keep_stored(%L) $$, (select id from ids where k = 'tires')), 'Maya keeps the tires');
select is((select status::text from public.items where id = (select id from ids where k = 'tires')), 'stored', 'they are stored');
select is((select status::text || ' ' || (select count(*) from public.collection_booking_items where booking_id = :b1)
  from public.collection_bookings where id = :b1), 'booked 1', 'the kayak keeps its time');
select tests.act_as(:staff);
select public.pull_item((select id from ids where k = 'kayak'), (select code from ids where k = 'shelf'), 'PKR99999');
select is((public.handover_check('PKR99999') ->> 'amount_due')::int, 0, 'an owner owes nothing at the handover');
select tests.act_as(:maya);
select throws_ok(format($$ select public.keep_stored(%L) $$, (select id from ids where k = 'kayak')), '22023', null,
  'once pulled, it is too late');
select public.book_collection('50000000-0000-4000-a000-0000000000a2', (select id from public.collection_slots((select id from ids where k = 'tires')) where spots_left > 0 limit 1),
  array[(select id from ids where k = 'tires')]);
select public.keep_stored((select id from ids where k = 'tires'));
select is((select status::text from public.collection_bookings where id = '50000000-0000-4000-a000-0000000000a2'), 'cancelled',
  'keeping the only thing gives the time up');

select * from finish();
rollback;
