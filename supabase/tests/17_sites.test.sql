-- Several sites in several cities: each has its own time zone, pickup day, collection times and
-- eBay location, and things are only collected at the site they are kept at.
begin;
select plan(53);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set nelson '''10000000-0000-4000-a000-000000000002'''
\set halifax '''11000000-0000-4000-a000-000000000002'''
\set hshelf '''11000000-0000-4000-a000-000000000004'''
\set wn '''41000000-0000-4000-a000-0000000000a1'''
\set wh '''41000000-0000-4000-a000-0000000000a2'''
\set wn2 '''41000000-0000-4000-a000-0000000000a3'''
\set b1 '''51000000-0000-4000-a000-0000000000a1'''

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'bike', id, null from public.items where title = 'Kids'' bike'
union all select 'board', id, null from public.items where title = 'Snowboard and bindings'
union all select 'tires', id, null from public.items where title = 'Winter tires (4)'
union all select 'buyer', gen_random_uuid(), null;

-- A second site, in another city and time zone ------------------------------------------------
insert into public.locations (id, parent_id, kind, name) values
  ('11000000-0000-4000-a000-000000000001', null, 'region', 'Maritimes'),
  (:halifax, '11000000-0000-4000-a000-000000000001', 'site', 'Halifax unit'),
  ('11000000-0000-4000-a000-000000000003', :halifax, 'locker', 'Locker H'),
  (:hshelf, '11000000-0000-4000-a000-000000000003', 'shelf', 'H1');
insert into public.site_members (site_id, profile_id) values (:halifax, :staff);

select throws_ok(format($$ insert into public.collection_windows (site_id, starts_at, ends_at, capacity)
  values (%L, now() + interval '1 day', now() + interval '25 hours', 1) $$, :halifax), '22023', null,
  'a site takes no collection times before it has a time zone');
select tests.act_as(:maya);
select is((select count(*)::int from public.service_sites()), 1, 'and customers do not see it yet');
select results_eq(format($$ with u as (update public.locations set timezone = 'America/Toronto' where id = %L returning 1)
  select count(*)::int from u $$, :nelson), array[0], 'a customer cannot set a site''s time zone');
select tests.act_as(:staff);
select throws_ok(format($$ update public.locations set timezone = 'Mars/Olympus' where id = %L $$, :halifax), '22023', null,
  'a time zone has to exist');
select throws_ok(format($$ update public.locations set pickup_weekdays = '{2}', pickup_notice_days = 1 where id = %L $$, :halifax), '23514', null,
  'a pickup day needs a time zone');
select throws_ok(format($$ update public.locations set timezone = 'America/Halifax' where id = %L $$, :hshelf), '23514', null,
  'only a site has a time zone');
select lives_ok(format($$ update public.locations set city = 'Halifax', timezone = 'America/Halifax', pickup_weekdays = '{2}',
  pickup_notice_days = 3, ebay_location_key = 'halifax-unit' where id = %L $$, :halifax), 'staff set the site up');
select throws_ok(format($$ update public.locations set timezone = null, pickup_weekdays = '{}' where id = %L $$, :halifax), '22023', null,
  'and it keeps a time zone');

-- Each site has its own today and pickup day ---------------------------------------------------
select tests.reset_role();
select is(private.site_today(:halifax), (now() at time zone 'America/Halifax')::date, 'today is the site''s own date');
select tests.act_as(:maya);
select set_eq($$ select name from public.service_sites() $$, array['Nelson unit', 'Halifax unit'], 'customers now see both');
select is((select count(*)::int from public.pickup_dates(:halifax, 4) d where extract(dow from d) <> 2), 0, 'pickups are on the site''s day');
select is((select count(*)::int from public.pickup_dates(:halifax, 4)), 4, 'four of them');
select ok((select min(d) from public.pickup_dates(:halifax, 4) d) >= (now() at time zone 'America/Halifax')::date + 3,
  'with the site''s notice');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, %L::date, '12 Baker St', '[{"id":"%s","title":"Desk"}]') $$,
  :nelson, (select min(d) from public.pickup_dates(:halifax, 1) d), gen_random_uuid()), '22023', null,
  'one site''s day does not work at another');
select lives_ok(format($$ select public.book_pickup('31000000-0000-4000-a000-0000000000a1', %L, %L::date, '12 Barrington St', '[{"id":"%s","title":"Desk"}]') $$,
  :halifax, (select min(d) from public.pickup_dates(:halifax, 1) d), gen_random_uuid()), 'a pickup is booked with a site');
select is((select site_id from public.pickups where id = '31000000-0000-4000-a000-0000000000a1'), :halifax::uuid, 'and remembers it');
select is((select count(*)::int from public.pickup_dates('11000000-0000-4000-a000-000000000003', 4)), 0, 'a locker has no pickup days');

-- Several pickup days a week.
select tests.act_as(:staff);
select throws_ok(format($$ update public.locations set pickup_weekdays = '{2,7}' where id = %L $$, :halifax), '23514', null,
  'a pickup day is a day of the week');
select throws_ok(format($$ update public.locations set pickup_weekdays = '{2}' where id = %L $$, :hshelf), '23514', null,
  'only a site has pickup days');
select lives_ok(format($$ update public.locations set pickup_weekdays = '{2,6}' where id = %L $$, :halifax), 'a site can have two');
select tests.act_as(:jordan);
select results_eq(format($$ select extract(dow from d)::int, count(*)::int from public.pickup_dates(%L, 8) d group by 1 order by 1 $$, :halifax),
  $$ values (2, 4), (6, 4) $$, 'both are offered, week after week');
select is((select max(d) - min(d) from public.pickup_dates(:halifax, 8) d) < 28, true, 'soonest first, with none left out');
select tests.reset_role();
update public.pickups set status = 'cancelled' where customer_id = :jordan and status = 'booked';
select tests.act_as(:jordan);
select lives_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, %L::date, '12 Barrington St', '[{"id":"%s","title":"Desk"}]') $$,
  :halifax, (select max(d) from public.pickup_dates(:halifax, 2) d), gen_random_uuid()), 'the second day can be booked too');
select throws_ok(format($$ select public.book_pickup(gen_random_uuid(), %L, %L::date, '12 Barrington St', '[{"id":"%s","title":"Desk"}]') $$,
  :halifax, (select min(d) + 1 from public.pickup_dates(:halifax, 1) d), gen_random_uuid()), '22023', null, 'a day between them cannot');

-- Collection times -----------------------------------------------------------------------------
select tests.reset_role();
delete from public.collection_windows w where not exists (select 1 from public.collection_bookings b where b.window_id = w.id);
insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity) values
  (:wn, :nelson, now() + interval '2 days', now() + interval '2 days 1 hour', 5),
  (:wn2, :nelson, now() + interval '3 days', now() + interval '3 days 1 hour', 5),
  (:wh, :halifax, now() + interval '2 days', now() + interval '2 days 1 hour', 5);
select throws_ok(format($$ update public.collection_windows set site_id = %L where id = %L $$, :halifax, :wn), '22023', null,
  'a collection time stays at its site');

select tests.act_as(:maya);
select set_eq(format($$ select id from public.collection_slots(%L) $$, (select id from ids where k = 'tires')),
  array[:wn::uuid, :wn2::uuid], 'only times at the thing''s own site are offered');
select is(public.item_site((select id from ids where k = 'tires')) ->> 'timezone', 'America/Vancouver', 'with the site''s time zone');
select throws_ok(format($$ select public.book_collection(gen_random_uuid(), %L, array[%L::uuid]) $$, :wh,
  (select id from ids where k = 'tires')), '22023', null, 'a time at another site is refused');
select is((select status::text from public.items where id = (select id from ids where k = 'tires')), 'stored', 'and nothing changes');
select lives_ok(format($$ select public.book_collection(%L, %L, array[%L::uuid]) $$, :b1, :wn,
  (select id from ids where k = 'tires')), 'a time at its own site works');
select throws_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :wh), '22023', null, 'it cannot be moved to another site''s time');
select lives_ok(format($$ select public.move_collection(%L, %L) $$, :b1, :wn2), 'but can to another at the same site');
select tests.act_as(:jordan);
select is((select count(*)::int from public.collection_slots((select id from ids where k = 'tires'))), 0, 'someone else''s thing offers nothing');
select ok(public.item_site((select id from ids where k = 'tires')) is null, 'and its site is not shown');

-- The pick list is for one site.
select tests.act_as(:staff);
select is((select count(*)::int from public.pick_list(:nelson, ((now() + interval '3 days') at time zone 'America/Vancouver')::date)
  where item_id = (select id from ids where k = 'tires')), 1, 'the thing is on its site''s pick list');
select is((select count(*)::int from public.pick_list(:halifax, ((now() + interval '3 days') at time zone 'America/Halifax')::date)), 0,
  'and not on the other''s');

-- Moving between sites -------------------------------------------------------------------------
select tests.reset_role();
create function pg_temp.move_to(p_item uuid, p_to uuid) returns void language sql as $$
  select set_config('storage.custody', 'on', true);
  update public.items set location_id = p_to where id = p_item;
$$;
select throws_ok(format($$ select pg_temp.move_to(%L, %L) $$, (select id from ids where k = 'tires'), :hshelf), '22023',
  'Winter tires (4) is booked for collection at Nelson unit. It has to stay there.', 'a booked thing stays at its site');
select lives_ok(format($$ select pg_temp.move_to(%L, id) from public.locations where name = 'A2 collection' $$, (select id from ids where k = 'tires')),
  'but moves within it');
select throws_ok(format($$ update public.locations set parent_id = %L where name = 'Locker A' $$, :halifax), '22023', null,
  'nor can the locker it is in go to another site');

-- Something for sale: listed again, with the new city.
update public.listings set goal = 'listed', status = 'active', attempts = 0
where item_id = (select id from ids where k = 'board') and channel = 'ebay';
insert into public.listings (item_id, channel, goal, status)
select (select id from ids where k = 'board'), 'ebay', 'listed', 'active'
where not exists (select 1 from public.listings where item_id = (select id from ids where k = 'board') and channel = 'ebay');
create temporary table before_move on commit drop as
  select version from public.listings where item_id = (select id from ids where k = 'board') and channel = 'ebay';
select pg_temp.move_to((select id from ids where k = 'board'), :hshelf);
select is((select status::text from public.listings where item_id = (select id from ids where k = 'board') and channel = 'ebay'), 'pending',
  'its listing is sent again');
select is((select version from public.listings where item_id = (select id from ids where k = 'board') and channel = 'ebay'),
  (select version + 1 from before_move), 'as a new version');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create temporary table work on commit drop as select * from public.claim_listing_work('ebay', 100);
select is((select city || '/' || ebay_location_key from work where item_id = (select id from ids where k = 'board')), 'Halifax/halifax-unit',
  'with the new city and eBay location');
select is((select count(*)::int from work where ebay_location_key = 'nelson-unit' and city <> 'Nelson'), 0, 'others keep theirs');

-- The shop -------------------------------------------------------------------------------------
set local role anon;
select set_eq($$ select city from public.storefront_cities $$, array['Halifax', 'Nelson'], 'the shop knows its cities');
select is((select pickup_city from public.storefront_items where id = (select id from ids where k = 'board')), 'Halifax', 'and where each thing is');
select throws_ok($$ select * from public.service_sites() $$, '42501', null, 'visitors do not get the sites');
reset role;

select public.record_storefront_payment('cs_site1', 'pi_site1', (select id from ids where k = 'board'), 22000,
  (select id from ids where k = 'buyer'), 'Ann Buyer', 'ann@sites.test', null);
select set_eq(format($$ select window_id from public.buyer_collection_slots(%L) $$, (select id from ids where k = 'buyer')),
  array[:wh::uuid], 'a buyer is only offered times where the thing is');
select is(public.buyer_order((select id from ids where k = 'buyer')) #>> '{site,timezone}', 'America/Halifax', 'in that site''s time zone');
select throws_ok(format($$ select public.book_buyer_collection(%L, %L) $$, (select id from ids where k = 'buyer'), :wn), '22023', null,
  'a time at another site is refused');
select lives_ok(format($$ select public.book_buyer_collection(%L, %L) $$, (select id from ids where k = 'buyer'), :wh), 'their own works');
select is((select count(*)::int from public.buyer_collection_slots(gen_random_uuid())), 0, 'an unknown link is offered nothing');

-- Messages ------------------------------------------------------------------------------------
select public.cancel_order((select id from public.orders where buyer_token = (select id from ids where k = 'buyer')), 're_site1', 'Broken');
select is((select count(*)::int from public.emails where to_email = 'ann@sites.test' and body like '%Nelson%'), 0,
  'emails about a Halifax sale never say Nelson');
select is((select count(*)::int from public.emails where body like '%Nelson BC%'), 0, 'and none is signed from one city');

select * from finish();
rollback;
