-- A customer's own eBay account, and things at home for sale there.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set rope   '''a2000000-0000-4000-a000-000000000002'''
\set kite   '''a2000000-0000-4000-a000-000000000003'''

update public.profiles set own_places = true, home_unlimited = false where id in (:maya, :jordan);
update public.marketplaces set can_connect = false where slug = 'ebay';
create function pg_temp.states() returns text language sql security definer as $$
  select string_agg(i.title || ' ' || l.state, ', ' order by i.title) from public.own_ebay_listings l
  join public.items i on i.id = l.sku $$;
create function pg_temp.secrets() returns integer language sql security definer as $$
  select count(*)::int from vault.secrets where name like 'own_ebay:%' $$;
create function pg_temp.list(p_item uuid, p_user uuid default '00000000-0000-4000-a000-000000000011') returns void language sql security definer as $$
  select public.own_ebay_listed(p_user, p_item, 'offer', '110', 4500, 1500, true, 'V1L 4J5') $$;
create function pg_temp.state_of(p_item uuid) returns text language sql security definer as $$
  select state::text from public.own_ebay_listings where sku = p_item $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"},{"id":"a2000000-0000-4000-a000-000000000002","title":"Rope"},{"id":"a2000000-0000-4000-a000-000000000003","title":"Kite"}]');

-- Only our functions may do any of this -------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'own\_ebay\_%'
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')
      or not has_function_privilege('service_role', p.oid, 'execute'))), 0, 'no customer can call them');
select throws_ok($$ select ebay_user_id from public.own_ebay_accounts $$, '42501', null, 'eBay''s id for them is not shown');
select throws_ok($$ insert into public.own_ebay_accounts (profile_id, ebay_user_id, username) values (auth.uid(), 'x', 'x') $$, '42501', null, 'nor written by hand');

-- Connecting ----------------------------------------------------------------------------------------
reset role;
select throws_ok(format($$ select public.own_ebay_start(%L, 'h') $$, :maya), '22023', 'eBay cannot be connected yet', 'not before we are ready');
update public.marketplaces set can_connect = true where slug = 'ebay';
select throws_ok(format($$ select public.own_ebay_start(%L, 'h') $$, :maya), 'P0001', null, 'it is part of the plan');
select throws_ok(format($$ select public.own_ebay_start(%L, 'h') $$, :admin), '42501', null, 'our team has none');
update public.profiles set home_unlimited = true where id in (:maya, :jordan);
select lives_ok(format($$ select public.own_ebay_start(%L, 'h') $$, :maya), 'with the plan');
select ok(not public.own_ebay_returned(:jordan, 'h'), 'someone else coming back does not count');
select ok(not public.own_ebay_returned(:maya, 'other'), 'nor another sign-in');
select ok(public.own_ebay_returned(:maya, 'h'), 'she came back');
select ok(not public.own_ebay_returned(:maya, 'h'), 'once');
select public.own_ebay_start(:maya, 'late');
update private.own_ebay_starts set created_at = now() - interval '2 hours';
select ok(not public.own_ebay_returned(:maya, 'late'), 'too late');
select public.own_ebay_connected(:maya, 'E1', 'maya_sells', 'secret one');
select is(public.own_ebay_token(:maya), 'secret one', 'what lets us in');
select public.own_ebay_connected(:maya, 'E1', 'maya_sells', 'secret two');
select is(public.own_ebay_token(:maya), 'secret two', 'connected again');
select is(pg_temp.secrets(), 1, 'kept once');
select is(public.own_ebay_token(:jordan), null, 'nothing for others');

-- On eBay -------------------------------------------------------------------------------------------
select throws_ok(format($$ select public.own_ebay_item(%L, %L) $$, :jordan, :lamp), '42501', null, 'only who may sell it');
select throws_ok(format($$ select public.own_ebay_item(%L, (select id from public.items where title = 'Stand mixer')) $$, :maya), '22023', null, 'not what we store');
select is(public.own_ebay_item(:maya, :lamp) ->> 'title', 'Lamp', 'hers');
select pg_temp.list(:lamp);
select pg_temp.list(:rope);
select pg_temp.list(:kite);
select pg_temp.list(:lamp);
select is(pg_temp.states(), 'Kite live, Lamp live, Rope live', 'three on eBay');
select is((select count(*)::int from public.own_posts where marketplace = 'ebay'), 3, 'and noted as posted there');

select tests.act_as(:maya);
select is((select username || ' ' || postal_code from public.own_ebay_accounts), 'maya_sells V1L 4J5', 'she sees her account');
select is((select count(*)::int from public.own_ebay_listings where listing_id = '110'), 3, 'and what is there');
select tests.act_as(:jordan);
select is((select count(*)::int from public.own_ebay_accounts), 0, 'others do not');
select is((select count(*)::int from public.own_ebay_listings), 0, 'nor what is there');
select tests.act_as(:admin);
select is((select count(*)::int from public.own_ebay_accounts), 0, 'nor our team');
select is((select count(*)::int from public.own_ebay_listings), 0, 'at all');

-- It comes off by itself ----------------------------------------------------------------------------
select tests.act_as(:maya);
select public.sell_own_thing(:rope, 1000, 'kijiji');
select public.delete_things(array[:kite]::uuid[]);
select is(pg_temp.states(), 'Kite ending, Lamp live, Rope ending', 'sold elsewhere, and deleted');
reset role;
select is((select cardinality(to_end) from public.own_ebay_work()), 2, 'both are to be taken off');
select is((select count(*)::int from public.own_ebay_work()), 0, 'by one at a time');
select public.own_ebay_ended(:maya, :kite, 'eBay is not answering');
select is(pg_temp.states(), 'Kite ending, Lamp live, Rope ending', 'it did not work yet');
select public.own_ebay_ended(:maya, :kite);
select public.own_ebay_ended(:maya, :rope);
select is(pg_temp.states(), 'Kite ended, Lamp live, Rope ended', 'off');
select is((select count(*)::int from public.own_posts where marketplace = 'ebay'), 1, 'and no longer posted');
select throws_ok(format($$ select pg_temp.list(%L) $$, :rope), '22023', null, 'what is sold cannot be put on');

-- It sold on eBay -----------------------------------------------------------------------------------
select is(public.own_ebay_sold(:maya, gen_random_uuid(), 'O0', 100), 'not_ours', 'a listing of her own making');
select is(public.own_ebay_sold(:maya, :lamp, 'O1', 4000), 'sold', 'the lamp sold');
select is(public.own_ebay_sold(:maya, :lamp, 'O1', 4000), 'repeat', 'once');
select is((select status || ' ' || marketplace || ' ' || price_cents from public.items join public.own_sales on item_id = id where id = :lamp),
  'handed_over ebay 4000', 'it is under Sold');
select is(pg_temp.states(), 'Kite ended, Lamp sold, Rope ended', 'and not to be taken off');
select is((select body from public.notifications where kind = 'own_ebay'),
  'Lamp sold for $40.00. Open eBay to see the buyer and how they get it.', 'she is told');
select is(public.own_ebay_sold(:maya, :lamp, 'O2', null), 'known', 'she may have said so herself');
select is(public.own_ebay_sold(:maya, :rope, 'O3', null), 'too_late', 'sold twice');
select is((select marketplace from public.own_sales where item_id = :rope), 'kijiji', 'the first sale stays');

-- It sold in our shop, and is not sent yet ---------------------------------------------------------
select tests.act_as(:maya);
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000004","title":"Tent"}]');
reset role;
insert into public.item_photos (item_id, storage_path, kind) values ('a2000000-0000-4000-a000-000000000004', 'a2000000-0000-4000-a000-000000000004/tent.jpg', 'customer_pre');
select tests.act_as(:maya);
select public.list_own_thing('a2000000-0000-4000-a000-000000000004', 'Tent', null, 'outdoors', 'good', 4500, 0);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select pg_temp.list('a2000000-0000-4000-a000-000000000004');
select is(pg_temp.state_of('a2000000-0000-4000-a000-000000000004'), 'live', 'in our shop and on eBay at once');
select is((select outcome::text from public.record_home_payment('cs_tent', 'pi_tent', 'a2000000-0000-4000-a000-000000000004', 4500, 0,
  gen_random_uuid(), 'Pat', 'pat@buyer.test', null, '{"line1":"1 Vernon St"}')), 'order', 'someone buys it in our shop');
select is(pg_temp.state_of('a2000000-0000-4000-a000-000000000004'), 'ending', 'so it comes off eBay at once');
select throws_ok($$ select pg_temp.list('a2000000-0000-4000-a000-000000000004') $$, '22023', 'It is sold already. Send it to the buyer.', 'and cannot be put on again');
select is(public.own_ebay_sold(:maya, 'a2000000-0000-4000-a000-000000000004', 'O4', 4500), 'too_late', 'a buyer on eBay was too late');
select is((select status::text from public.items where id = 'a2000000-0000-4000-a000-000000000004'), 'stored', 'it is still hers to send');
update public.home_sales set refunded_at = now() where item_id = 'a2000000-0000-4000-a000-000000000004';

-- Gone ----------------------------------------------------------------------------------------------
select is(public.own_ebay_closed('E9', 'nobody'), 0, 'someone else''s account closed');
select is(public.own_ebay_closed('E1', null), 1, 'hers closed at eBay');
select is((select count(*)::int from public.own_ebay_accounts) + pg_temp.secrets()
  + (select count(*)::int from public.own_ebay_listings), 0, 'nothing is left');
select public.own_ebay_connected(:maya, 'E1', 'maya_sells', 'secret');
select public.own_ebay_connected(:maya, 'E2', 'maya_too', 'secret');
select is((select ebay_user_id from public.own_ebay_accounts), 'E2', 'another account takes its place');
update public.profiles set deleted_at = now() where id = :maya;
select is((select count(*)::int from public.own_ebay_accounts) + pg_temp.secrets(), 0, 'nor after deleting her account here');

select * from finish();
rollback;
