-- Phase 7: listings follow the item; a sale anywhere pulls every listing; channel orders run
-- the one sale path once; failures wait for staff with their reason.
begin;
select plan(26);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'bike', id from public.items where title = 'Kids'' bike'
union all select 'tent', id from public.items where title = '4-person tent';

update public.settings set ebay_enabled = true;
-- The bike was already listed on eBay before this test.
insert into public.listings (item_id, channel, status, external_id, offer_id, url)
values ((select id from ids where k = 'bike'), 'ebay', 'active', '110000', 'offer-0', 'https://sandbox.ebay.com/itm/110000');

-- Putting a checked thing up for sale queues it on each channel ----------------------------------
select set_config('storage.item_write', 'on', true);
select set_config('storage.transition', 'on', true);
update public.items set list_price = 9000, floor_price = 8000, status = 'for_sale',
  category = 'outdoors', condition = 'good', listed_at = now() where id = (select id from ids where k = 'tent');
select set_config('storage.item_write', 'off', true);
select set_config('storage.transition', 'off', true);
select is((select array_agg(channel::text || ' ' || goal || ' ' || status order by channel) from public.listings
  where item_id = (select id from ids where k = 'tent')), array['ebay listed pending', 'facebook listed pending'],
  'a thing put up for sale is queued for eBay and for staff to post on Facebook');

-- The sync job (service only) ---------------------------------------------------------------------
select tests.act_as(:jordan);
select throws_ok($$ select * from public.claim_listing_work('ebay') $$, '42501', null, 'customers cannot run the sync');
select is((select count(*)::int from public.listings), 0, 'or see listings');
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create temporary table work on commit drop as select * from public.claim_listing_work('ebay', 100);
select ok(exists (select 1 from work where item_id = (select id from ids where k = 'tent')), 'the job claims it');
select is((select count(*)::int from public.claim_listing_work('ebay', 100) w where w.item_id = (select id from ids where k = 'tent')), 0,
  'and a second run at the same time does not');
select is((select photos from work where item_id = (select id from ids where k = 'tent')), '{}'::text[], 'with its public photos (none yet)');

-- The owner changes the price while eBay is being updated: the listing stays pending.
select set_config('request.jwt.claims', '', true);
select set_config('storage.item_write', 'on', true);
update public.items set list_price = 8500 where id = (select id from ids where k = 'tent');
select set_config('storage.item_write', 'off', true);
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((public.listing_synced((select listing_id from work where item_id = (select id from ids where k = 'tent')),
  (select version from work where item_id = (select id from ids where k = 'tent')), '110001', 'offer-1', 'https://sandbox.ebay.com/itm/110001')).status::text,
  'pending', 'a sync that missed a newer change leaves the listing to sync again');
select is((select external_id from public.listings where item_id = (select id from ids where k = 'tent') and channel = 'ebay'), '110001',
  'but keeps the listing id');
select is((public.listing_synced((select id from public.listings where item_id = (select id from ids where k = 'tent') and channel = 'ebay'),
  (select version from public.listings where item_id = (select id from ids where k = 'tent') and channel = 'ebay'), null, null, null)).status::text,
  'active', 'the up-to-date sync makes it active');

-- Failures: retried three times, then left for staff with the reason.
select public.listing_failed(id, version, 'eBay: Brand is missing') from public.listings
where item_id = (select id from ids where k = 'board') and channel = 'facebook';
select is((select status::text from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook'),
  'pending', 'a first failure is tried again');
select ok((select next_attempt_at > now() from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook'),
  'a little later');
update public.listings set attempts = 3 where item_id = (select id from ids where k = 'board') and channel = 'facebook';
select is((public.listing_failed((select id from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook'),
  (select version from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook'), 'still broken')).status::text,
  'failed', 'the fourth failure waits for staff');
select set_config('request.jwt.claims', '', true);
select tests.act_as(:jordan);
select throws_ok(format($$ select public.retry_listing(%L) $$, (select id from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook')),
  '42501', null, 'customers cannot retry');
select tests.act_as(:staff);
select is((public.retry_listing((select id from public.listings where item_id = (select id from ids where k = 'board') and channel = 'facebook'))).status::text,
  'pending', 'staff retry it');

-- Facebook, by hand -------------------------------------------------------------------------------
select throws_ok(format($$ select public.facebook_posted(%L, 'https://example.com/x') $$,
  (select id from public.listings where item_id = (select id from ids where k = 'bike') and channel = 'facebook')),
  '22023', null, 'only a Facebook address is accepted');
select is((public.facebook_posted((select id from public.listings where item_id = (select id from ids where k = 'bike') and channel = 'facebook'),
  'https://www.facebook.com/marketplace/item/42')).status::text, 'active', 'staff paste the post''s address');

-- A sale on eBay: one sale path, every other listing pulled ----------------------------------------
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((public.record_ebay_order('27-0001', (select id from ids where k = 'bike'), 6000, 780, 'Robin', 'robin@ebay.test')).outcome,
  'order', 'an eBay order for a thing for sale becomes an order');
select is((public.record_ebay_order('27-0001', (select id from ids where k = 'bike'), 6000, 780, 'Robin', 'robin@ebay.test')).outcome,
  'order', 'seeing it again changes nothing');
select is((select count(*)::int from public.orders where item_id = (select id from ids where k = 'bike')), 1, 'one order');
select is((select status::text from public.items where id = (select id from ids where k = 'bike')), 'sold', 'the bike is sold');
select is((select array_agg(type::text || ' ' || amount order by type) from public.ledger_entries
  where ref_id = (select id from public.orders where item_id = (select id from ids where k = 'bike'))),
  array['sale_credit -6000', 'commission 1800'], 'Maya''s credit is $60 less 30%; eBay''s fee is Storage.ai''s');
select is((select channel_fees from public.orders where item_id = (select id from ids where k = 'bike')), 780, 'the fee is on the order');
select is((select goal::text || ' ' || status from public.listings where item_id = (select id from ids where k = 'bike') and channel = 'facebook'),
  'ended pending', 'the Facebook post must come down');
select ok(exists (select 1 from public.notifications where item_id = (select id from ids where k = 'bike') and kind = 'take_down'
  and user_id = :staff), 'and staff are told');

-- An eBay order arriving after a sale elsewhere.
select is((public.record_ebay_order('27-0002', (select id from ids where k = 'bike'), 6000, 780, 'Late', null)).outcome,
  'conflict', 'an order for a thing already sold is not a second sale');
select ok((select last_error like '%27-0002%' from public.listings where item_id = (select id from ids where k = 'bike') and channel = 'ebay'),
  'it shows as a problem for staff, naming the order');

select * from finish();
rollback;
