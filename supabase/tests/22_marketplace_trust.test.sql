-- Marketplace step 1: nothing is listed without a photo, a category and a condition; buyers ask and
-- staff answer; the return period and the owner's payout wait for the buyer to collect.
begin;
select plan(67);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'bike', id from public.items where title = 'Kids'' bike'
union all select 'tent', id from public.items where title = '4-person tent'
union all select 'mixer', id from public.items where title = 'Stand mixer'
union all select 'q1', gen_random_uuid()
union all select 'q2', gen_random_uuid()
union all select 'buyer', gen_random_uuid();
create function pg_temp.id(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.item(p text) returns public.items language sql security definer as $$
  select i.* from public.items i join ids on ids.id = i.id where ids.k = p $$;
create function pg_temp.in_shop(p text) returns boolean language sql as $$
  select exists (select 1 from public.storefront_items where id = pg_temp.id(p)) $$;
create function pg_temp.o() returns public.orders language sql security definer as $$
  select * from public.orders where stripe_payment_intent_id = 'pi_t1' $$;
create function pg_temp.pay(p uuid) returns record language sql security definer as $$
  select p from private.payout_position(p) p $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
update public.settings set facebook_enabled = true;

-- The owner puts it up for sale -----------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok($$ select public.sell_item(pg_temp.id('tent'), 12000, 9000) $$, 'Maya wants to sell the tent');
select is((pg_temp.item('tent')).status::text, 'for_sale', 'it is for sale');
select is((pg_temp.item('tent')).listed_at, null, 'but not listed');
select is(pg_temp.in_shop('tent'), false, 'so the shop does not show it');
select lives_ok($$ select public.describe_my_item(pg_temp.id('tent'), 'outdoors', '  MEC ', 'very_good') $$, 'she says what it is');
select is((pg_temp.item('tent')).brand, 'MEC', 'tidied');
select lives_ok($$ select public.describe_my_item(pg_temp.id('tent'), null, null, null) $$, 'saying nothing');
select is((pg_temp.item('tent')).condition::text, 'very_good', 'changes nothing');
select throws_ok($$ select public.describe_my_item(pg_temp.id('board'), null, 'Fake', null) $$, '22023', null,
  'she cannot change what staff have checked');
select throws_ok($$ select public.list_item(pg_temp.id('tent')) $$, '42501', null, 'owners cannot put things in the shop');
select throws_ok($$ select public.save_listing_details(pg_temp.id('tent'), 'x', null, 'outdoors', null, 'good', null, null, null, null) $$,
  '42501', null, 'or fill in the listing');
select throws_ok($$ update public.items set listed_at = now() where id = pg_temp.id('tent') $$, '42501', null, 'or go around it');
select tests.act_as(:jordan);
select throws_ok($$ select public.describe_my_item(pg_temp.id('tent'), 'home', null, null) $$, '42501', null,
  'nobody else describes her things');
select tests.reset_role();
select is((select count(*)::int from public.listings where item_id = pg_temp.id('tent')), 0, 'it is on no other channel either');

-- Staff check it ----------------------------------------------------------------------------------
select tests.act_as(:staff);
select throws_ok($$ update public.items set listed_at = now() where id = pg_temp.id('tent') $$, '42501', null,
  'staff cannot skip the checks');
select throws_ok($$ select public.list_item(pg_temp.id('mixer')) $$, '22023', 'Its owner is not selling it', 'only what its owner sells');
select lives_ok($$ select public.save_listing_details(pg_temp.id('tent'), '4-person tent', 'Blue.', null, 'MEC', null, null, null, null, null) $$,
  'staff can save half the details');
select throws_ok($$ select public.list_item(pg_temp.id('tent')) $$, '22023', 'Pick a category first', 'a category is needed');
select public.save_listing_details(pg_temp.id('tent'), '4-person tent', 'Blue.', 'outdoors', 'MEC', null, null, null, null, null);
select throws_ok($$ select public.list_item(pg_temp.id('tent')) $$, '22023', 'Pick its condition first', 'and a condition');
select public.save_listing_details(pg_temp.id('tent'), '4-person tent', 'Blue.', 'outdoors', 'MEC', 'good', ' Small patch. ', 60, 20.5, null);
select throws_ok($$ select public.list_item(pg_temp.id('tent')) $$, '22023', 'Add a shop photo first', 'and a photo');
select tests.reset_role();
insert into public.item_photos (item_id, storage_path, kind) values (pg_temp.id('tent'), pg_temp.id('tent') || '/own.jpg', 'customer_pre');
select tests.act_as(:staff);
select throws_ok($$ select public.list_item(pg_temp.id('tent')) $$, '22023', 'Add a shop photo first', 'not the owner''s private one');
insert into public.item_photos (item_id, storage_path, kind) values (pg_temp.id('tent'), pg_temp.id('tent') || '/shop.jpg', 'listing');
select lives_ok($$ select public.list_item(pg_temp.id('tent')) $$, 'with all three it goes in the shop');
select lives_ok($$ select public.list_item(pg_temp.id('tent')) $$, 'twice is harmless');
select tests.reset_role();
select is((select count(*)::int from public.notifications where user_id = :maya and kind = 'item_listed'
  and title = '4-person tent is in the shop' and body like '%$120.00%'), 1, 'Maya hears once');
select is((select count(*)::int from public.listings where item_id = pg_temp.id('tent') and goal = 'listed'), 1, 'and it goes to Facebook');

set local role anon;
select is((select row(category_name, brand, condition::text, condition_note, width_cm, depth_cm, height_cm)::text
  from public.storefront_items where id = pg_temp.id('tent')),
  row('Camping, water and sports', 'MEC', 'good', 'Small patch.', 60.0, 20.5, null::numeric)::text, 'the shop shows what staff found');
select ok((select count(*) from public.categories) > 5, 'visitors read the categories');
select throws_ok($$ insert into public.categories values ('x', 'x', 1) $$, '42501', null, 'but do not add any');
reset role;

-- Changing it while it is in the shop.
select tests.act_as(:staff);
select throws_ok($$ select public.save_listing_details(pg_temp.id('tent'), 'Tent', null, 'outdoors', null, null, null, null, null, null) $$,
  '22023', null, 'the condition cannot be taken off a listed thing');
select lives_ok($$ select public.save_listing_details(pg_temp.id('tent'), 'Tent', null, 'outdoors', null, 'worn', null, null, null, null) $$,
  'but can be corrected');
select tests.reset_role();
select throws_ok($$ update public.items set category = null where id = pg_temp.id('tent') $$, '23514', null,
  'no listed thing is ever without a category');

-- Off sale and on again: checked again.
select tests.act_as(:maya);
select public.withdraw_item(pg_temp.id('tent'));
select is((pg_temp.item('tent')).listed_at, null, 'taken off sale, it is no longer listed');
select is((pg_temp.item('tent')).condition::text, 'worn', 'what staff found is kept');
select public.sell_item(pg_temp.id('tent'), 12000, 9000);
select is(pg_temp.in_shop('tent'), false, 'up for sale again, it waits for staff');
select tests.reset_role();

-- Money for something not listed is sent back.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((public.record_storefront_payment('cs_t0', 'pi_t0', pg_temp.id('tent'), 12000, gen_random_uuid(), 'Al', 'al@t.test', null)).outcome,
  'refund', 'a payment for a thing staff have not checked is refunded');

-- Questions ---------------------------------------------------------------------------------------
select lives_ok($$ select public.ask_question(pg_temp.id('q1'), pg_temp.id('board'), ' Is it stiff? Call 250 555 0199 ', 'ann@t.test') $$, 'a buyer asks');
select lives_ok($$ select public.ask_question(pg_temp.id('q1'), pg_temp.id('board'), 'Is it stiff?', 'ann@t.test') $$, 'sending twice');
select is((select count(*)::int from public.item_questions), 1, 'asks once');
select is((select count(*)::int from public.notifications where kind = 'buyer_question'),
  (select count(*)::int from public.profiles where role in ('staff', 'admin')), 'staff hear');
select throws_ok($$ select public.ask_question(gen_random_uuid(), pg_temp.id('tent'), 'Still there?', null) $$, '22023', null,
  'only about things in the shop');
select throws_ok($$ select public.ask_question(gen_random_uuid(), pg_temp.id('board'), 'Hello?', 'not an email') $$, '23514', null,
  'with a real email or none');
select public.ask_question(pg_temp.id('q2'), pg_temp.id('board'), 'Buy my watches', 'spam@t.test');
select public.ask_question(gen_random_uuid(), pg_temp.id('board'), 'Question ' || n, null) from generate_series(1, 18) n;
select throws_ok($$ select public.ask_question(gen_random_uuid(), pg_temp.id('board'), 'One more?', null) $$, '22023', null,
  'a flood of questions stops');
select set_config('request.jwt.claims', '', true);

set local role anon;
select is((select count(*)::int from public.storefront_questions), 0, 'nothing shows before staff answer');
select throws_ok($$ select * from public.item_questions $$, '42501', null, 'and visitors never see who asked');
select throws_ok($$ select public.ask_question(gen_random_uuid(), pg_temp.id('board'), 'Direct?', null) $$, '42501', null,
  'or skip the limit on asking');
reset role;
select tests.act_as(:maya);
select is((select count(*)::int from public.item_questions), 0, 'nor does the owner');
select throws_ok($$ select public.answer_question(pg_temp.id('q1'), 'x?', 'y') $$, '42501', null, 'or answer');
select tests.act_as(:staff);
select throws_ok($$ select public.answer_question(pg_temp.id('q1'), 'Is it stiff?', '  ') $$, '22023', null, 'an answer needs words');
select lives_ok($$ select public.answer_question(pg_temp.id('q1'), 'Is it stiff?', 'Medium flex.') $$, 'staff answer, and take the phone number out');
select lives_ok($$ select public.hide_question(pg_temp.id('q2')) $$, 'and remove the spam');
select tests.reset_role();
set local role anon;
select is((select array_agg(question || ' ' || answer) from public.storefront_questions), array['Is it stiff? Medium flex.'],
  'the shop shows the answer');
reset role;
select is((select count(*)::int from public.emails where to_email = 'ann@t.test' and body like '%Medium flex.%{{site}}/items/' || pg_temp.id('board') || '%'),
  1, 'the buyer is emailed');
select is((select count(*)::int from public.item_questions where asker_email is not null), 0, 'and no email is kept');
select tests.act_as(:staff);
select public.answer_question(pg_temp.id('q1'), 'Is it stiff?', 'Medium flex, size 156.');
select tests.reset_role();
select is((select count(*)::int from public.emails where to_email = 'ann@t.test'), 1, 'correcting an answer sends nothing more');

-- A late collector gets the full return period ------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
-- Start from nothing owed either way.
insert into public.ledger_entries (customer_id, type, amount, description)
select :maya, 'adjustment', -sum(amount), 'Test' from public.ledger_entries where customer_id = :maya having sum(amount) <> 0;
create temporary table start as select (p).* from (select private.payout_position(:maya) p) x;
select public.record_storefront_payment('cs_t1', 'pi_t1', pg_temp.id('board'), 22000, pg_temp.id('buyer'), 'Ann', 'ann@t.test', null);
select is((pg_temp.o()).return_window_ends_at, null, 'paid: the return period has not started');
select is((public.buyer_order(pg_temp.id('buyer')))->>'return_window_days', '14', 'the buyer sees how long it will be');
select is((select payable from private.payout_position(:maya, now() + interval '60 days')), (select payable from start),
  'nothing is paid out while the buyer has not collected it, however long that takes');
select is((select next_available_at from private.payout_position(:maya)), null, 'and no date is promised');
set local role anon;
select is((select title from public.storefront_sold where id = pg_temp.id('board')), 'Snowboard and bindings', 'an old link can say it is sold');
select is((select count(*)::int from public.storefront_questions), 0, 'its questions are gone from the shop');
reset role;

-- The settings change and 20 days go by before it is collected.
update public.settings set return_window_days = 3;
alter table public.ledger_entries disable trigger user;
update public.ledger_entries set available_at = available_at - interval '20 days' where ref_id = (pg_temp.o()).id;
alter table public.ledger_entries enable trigger user;
select set_config('storage.transition', 'on', true);
select private.transition_item(pg_temp.id('board'), 'handed_over');
select is((pg_temp.o()).return_window_ends_at, now() + interval '14 days', 'collected late, the buyer still has the 14 days they were promised');
select is((select next_available_at from private.payout_position(:maya)), now() + interval '14 days', 'the owner sees that date');
select is((select payable from private.payout_position(:maya, now() + interval '13 days')), (select payable from start), 'no payout inside it');
select is((select payable from private.payout_position(:maya, now() + interval '15 days')) - (select payable from start), 15400, 'and their share after it');
select lives_ok($$ select public.cancel_order((pg_temp.o()).id, 're_t1', 'Too long') $$, 'the buyer returns it');
select is((select (balance, payable)::text from private.payout_position(:maya, now() + interval '15 days')), (select (balance, payable)::text from start),
  'and the money is as it was');
select is((pg_temp.item('board')).listed_at, null, 'staff check it again before it is sold again');

select * from finish();
rollback;
