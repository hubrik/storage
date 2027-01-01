-- Marketplace step 2: searching 1,002 things gives the right ones, filters and counts agree, pages do
-- not repeat or skip, and only what is in the shop can be found; the photo job makes small copies.
begin;
select plan(55);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

-- A thousand things of Jordan's, a hundred of each kind, next to the two seeded ones (Maya's).
select set_config('storage.item_write', 'on', true), set_config('storage.transition', 'on', true);
create temporary table made on commit drop as
select gen_random_uuid() as id, n from generate_series(1, 1000) n;
insert into public.items (id, owner_id, status, location_id, size_category, title, description, brand, category, condition, list_price, floor_price)
select id, :jordan, 'stored', (select location_id from public.items where title = 'Snowboard and bindings'),
  (array['small', 'medium', 'large'])[1 + n % 3]::public.size_category,
  (array['Oak table', 'Red kayak', 'Mountain bike', 'Leather couch', 'Mattress', 'Café chairs', 'Android tablet',
    'Kids'' snowsuit', 'Trek helmet', 'Cordless drill'])[1 + n % 10] || ' ' || n,
  case when n = 500 then 'Comes with a zebra cover.' else 'Clean and working.' end,
  (array['IKEA', 'Acme', null])[1 + n % 3],
  (array['furniture', 'outdoors', 'bikes', 'furniture', 'home', 'kitchen', 'electronics', 'kids', 'bikes', 'tools'])[1 + n % 10],
  (array['like_new', 'very_good', 'good', 'worn'])[1 + n % 4]::public.item_condition,
  4500 + n * 10, 4500
from made;
update public.items set status = 'for_sale' where id in (select id from made);
select is((select count(*)::int from private.shop_search where item_id in (select id from made)), 0,
  'a thing staff have not checked is not in the search');
update public.items i set listed_at = now() - m.n * interval '1 minute' from made m where m.id = i.id;
select set_config('storage.item_write', '', true), set_config('storage.transition', '', true);
select is((select count(*)::int from private.shop_search), 1002, 'a listed one is');

create function pg_temp.total(q text) returns integer language sql as $$ select (public.search_shop(q) ->> 'total')::int $$;
create function pg_temp.close(q text) returns boolean language sql as $$ select (public.search_shop(q) ->> 'close')::boolean $$;
create function pg_temp.titles(r jsonb) returns text[] language sql as $$
  select coalesce(array_agg(x.item ->> 'title' order by x.n), '{}') from jsonb_array_elements(r -> 'items') with ordinality x (item, n) $$;
create function pg_temp.counts(r jsonb, what text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(coalesce(x ->> 'slug', x ->> 'key'), x -> 'count'), '{}') from jsonb_array_elements(r -> what) x $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Words ------------------------------------------------------------------------------------------
set local role anon;
select is(pg_temp.total(null), 1002, 'no words: everything');
select is(pg_temp.total('  !!! '), 1002, 'nothing but signs is no words');
select is(pg_temp.total('the'), 1002, 'nor is a word that says nothing');
select is(pg_temp.total('table'), 100, 'a word finds the things with it, and not tablets');
select is(pg_temp.total('TABLES'), 100, 'in any form');
select is(pg_temp.close('tables'), false, 'which is an exact match');
select is(pg_temp.total('red kayak'), 100, 'two words');
select is(pg_temp.total('kayak 501'), 1, 'both must match');
select is(pg_temp.titles(public.search_shop('kayak 501')), array['Red kayak 501'], 'the right one');
select is(pg_temp.total('ikea oak'), 33, 'the brand counts');
select is(pg_temp.total('zebra'), 1, 'and the notes');
select is(pg_temp.total('kids'), 101, 'and the category; apostrophes do not matter');
select is(pg_temp.total('cafe chair'), 100, 'nor do accents');
select is(pg_temp.total('CAFÉ'), 100, 'either way');
select is(pg_temp.total('sofa'), 100, 'a sofa is a couch');
select is(pg_temp.total('bicycle'), 201, 'a bicycle is a bike');
select is(pg_temp.total('matt'), 100, 'the start of a word finds it');
select is(pg_temp.close('matt'), false, 'without calling it a guess');
select is(pg_temp.total('kayack'), 100, 'a misspelling finds it');
select is(pg_temp.close('kayack'), true, 'and says so');
select is(pg_temp.total('blue kayak'), 100, 'when nothing has every word, the closest show');
select is(pg_temp.close('blue kayak'), true, 'and it says so');
select is(pg_temp.total('purple 501 harmonica'), 0, 'but not on one word of three');
select is(pg_temp.total('xylophone'), 0, 'nothing is nothing');
select is(pg_temp.close('xylophone'), false, 'and is not called close');
select is(pg_temp.total(repeat('kayak ', 500)), 100, 'a very long search is cut short');
select lives_ok($$ select public.search_shop('a:* & !b | (''; drop table items') $$, 'signs that mean something to Postgres are only text');

-- Filters and their counts -----------------------------------------------------------------------
select is((public.search_shop(p_category => 'furniture') ->> 'total')::int, 200, 'one category');
select is((public.search_shop(p_conditions => array['worn', 'good']::public.item_condition[]) ->> 'total')::int, 501, 'any of the conditions ticked');
select is((public.search_shop('kayak', p_sizes => array['small']::public.size_category[]) ->> 'total')::int, 33, 'a size');
select is((public.search_shop(p_min_price => 4600, p_max_price => 4700) ->> 'total')::int, 11, 'a price range, both ends included');
select is((public.search_shop(p_city => 'Nelson') ->> 'total')::int, 1002, 'a city');
select is((public.search_shop(p_city => 'Atlantis') ->> 'total')::int, 0, 'a city with nothing');
select is(pg_temp.counts(public.search_shop('kayak'), 'categories'), '{"outdoors": 100}', 'categories with nothing are left out');
select is(pg_temp.counts(public.search_shop('trek', 'furniture'), 'categories'), '{"bikes": 100, "furniture": 0}',
  'except the one chosen; the others say what choosing them would show');
select is(
  (select sum(value::int)::int from jsonb_each_text(pg_temp.counts(
    public.search_shop('kayak', p_conditions => array['good']::public.item_condition[]), 'conditions'))),
  100, 'choosing a condition does not change the counts of the others');
select is(
  (pg_temp.counts(public.search_shop(p_category => 'tools'), 'conditions') ->> 'worn')::int,
  (public.search_shop(p_category => 'tools', p_conditions => array['worn']::public.item_condition[]) ->> 'total')::int,
  'a count is what choosing it gives');
select is(pg_temp.counts(public.search_shop('xylophone'), 'cities'), '{"Nelson": 0}', 'cities always show');

-- Order and pages --------------------------------------------------------------------------------
select is(public.search_shop('kayak') ->> 'sort', 'best', 'a search puts the best match first');
select is(pg_temp.titles(public.search_shop('zebra table', p_page_size => 1)), array['Oak table 500'], 'the thing with both words');
select is(public.search_shop() ->> 'sort', 'newest', 'without words, the newest');
select is(public.search_shop(p_sort => 'nonsense') ->> 'sort', 'newest', 'an unknown order is ignored');
select is(pg_temp.titles(public.search_shop('kayak', p_sort => 'price_low', p_page_size => 2)), array['Red kayak 1', 'Red kayak 11'], 'cheapest first');
select is(pg_temp.titles(public.search_shop('kayak', p_sort => 'price_high', p_page_size => 2)), array['Red kayak 991', 'Red kayak 981'], 'dearest first');
select is(
  (select count(distinct t)::int from generate_series(1, 5) p, unnest(pg_temp.titles(public.search_shop('kayak', p_page => p))) t),
  100, 'five pages hold all hundred, each once');
select is(jsonb_array_length(public.search_shop(p_page => 99) -> 'items'), 0, 'past the end there is nothing');
select ok(not (public.search_shop('kayak') -> 'items' -> 0 ?| array['owner_id', 'location_id', 'floor_price']), 'never the owner, the place or the lowest price');
select throws_ok($$ select * from private.shop_search $$, '42501', null, 'the search table itself is closed');
reset role;

-- The app hides the customer's own things ---------------------------------------------------------
select tests.act_as(:maya);
select is((public.search_shop(p_hide_mine => true) ->> 'total')::int, 1000, 'Maya does not see her two');
reset role;

-- A thing that leaves the shop leaves the search ---------------------------------------------------
select id as zebra from made where n = 500 \gset
select tests.act_as(:jordan);
select public.withdraw_item(:'zebra');
reset role;
select is(pg_temp.total('zebra'), 0, 'taken off sale, it cannot be found');

-- Small photos -------------------------------------------------------------------------------------
insert into public.item_photos (item_id, storage_path, kind) select id, id || '/1.jpg', 'intake' from made where n = 1;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create function pg_temp.todo() returns text language sql as $$
  select max(action) from public.listing_photo_work(1000) where storage_path = (select id || '/1.jpg' from made where n = 1) $$;
create function pg_temp.small() returns text[] language sql as $$
  select small_photos from public.storefront_items where id = (select id from made where n = 1) $$;
select is(pg_temp.todo(), 'publish', 'a new photo is published first');
select public.mark_listing_photo((select id from public.item_photos where storage_path = (select id || '/1.jpg' from made where n = 1)), true);
select is(array[pg_temp.todo()] || pg_temp.small(), array['shrink', (select id || '/1.jpg' from made where n = 1)], 'then made small; until then lists show the full one');
select public.mark_small_photo((select id from public.item_photos where storage_path = (select id || '/1.jpg' from made where n = 1)), (select id || '/1.jpg.small.jpg' from made where n = 1));
select is(array[pg_temp.todo()] || pg_temp.small(), array[null, (select id || '/1.jpg.small.jpg' from made where n = 1)], 'then lists show the small one');

select * from finish();
rollback;
