-- Asking price, condition, marks and colour: filled in by the owner, checked by staff, in the shop.
begin;
select plan(23);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

update public.settings set minimum_price_cents = 4500;
create temporary table t on commit drop as
  select id, title from public.items
  where owner_id = :maya and title in ('Stand mixer', 'Snowboard and bindings');
grant select on t to authenticated, anon;
create function pg_temp.mixer() returns uuid language sql as $$ select id from t where title = 'Stand mixer' $$;
create function pg_temp.board() returns uuid language sql as $$ select id from t where title like 'Snow%' $$;
grant execute on function pg_temp.mixer(), pg_temp.board() to authenticated, anon;

select tests.act_as(:maya);
select lives_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'good', ' Chip on the base ', ' Red ', 12000, 9000) $$,
  'an owner fills them in');
select is((select condition::text || '/' || condition_note || '/' || color from public.items where id = pg_temp.mixer()),
  'good/Chip on the base/Red', 'and they are saved, trimmed');
select is((select list_price || '/' || floor_price from public.items where id = pg_temp.mixer()), '12000/9000', 'with the prices');
select is((select status::text from public.items where id = pg_temp.mixer()), 'stored', 'it is still only stored');
select is((select count(*)::int from public.storefront_items where id = pg_temp.mixer()), 0, 'and not in the shop');
select lives_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'good', '', 'Red', 8000) $$, 'a lower price, and no lowest one');
select is((select list_price || '/' || floor_price from public.items where id = pg_temp.mixer()), '8000/8000',
  'the lowest price is never above the asking price');
select is((select condition_note from public.items where id = pg_temp.mixer()), null, 'an empty one is emptied');
select throws_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'good', '', 'Red', 4400) $$, '22023',
  'Set a price of at least $45.00', 'not below what we sell for');
select lives_ok($$ select public.set_my_sale_details(pg_temp.mixer(), null, '', '', null) $$, 'all of it can be left empty');
select is((select list_price from public.items where id = pg_temp.mixer()), null, 'the price too');

select tests.act_as(:jordan);
select throws_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'good', '', 'Red', 8000) $$, null, null,
  'nobody else can');
select tests.act_as_anon();
select throws_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'good', '', 'Red', 8000) $$, '42501', null,
  'nor someone who is not signed in');

-- For sale, and waiting for staff
select tests.act_as(:maya);
select lives_ok($$ select public.sell_item(pg_temp.mixer(), 10000, 9000) $$, 'it goes up for sale');
select lives_ok($$ select public.set_my_sale_details(pg_temp.mixer(), 'worn', 'Loud', 'Red', 5000, 5000) $$, 'the rest can still be changed');
select is((select list_price || '/' || floor_price || '/' || condition::text from public.items where id = pg_temp.mixer()),
  '10000/9000/worn', 'but the price only by selling it at another one');

-- In the shop
select throws_ok($$ select public.set_my_sale_details(pg_temp.board(), 'like_new', '', 'Blue', 20000) $$, '22023', null,
  'what staff checked stands');
select tests.act_as(:staff);
select lives_ok($$ select public.save_listing_details(p_item_id => id, p_title => title, p_description => description,
  p_category => category, p_brand => brand, p_condition => condition, p_condition_note => condition_note,
  p_width_cm => width_cm, p_depth_cm => depth_cm, p_height_cm => height_cm, p_color => 'Turquoise')
  from public.items where id = pg_temp.board() $$, 'staff fill in the colour');
select is((select color from public.storefront_items where id = pg_temp.board()), 'Turquoise', 'the shop shows it');
select is((public.search_shop('turquoise')->>'total')::int, 1, 'and finds it');
select lives_ok($$ select public.save_listing_details(p_item_id => id, p_title => title, p_description => description,
  p_category => category, p_brand => brand, p_condition => condition, p_condition_note => condition_note,
  p_width_cm => width_cm, p_depth_cm => depth_cm, p_height_cm => height_cm)
  from public.items where id = pg_temp.board() $$, 'a form without a colour still saves');
select is((select color from public.storefront_items where id = pg_temp.board()), 'Turquoise', 'and leaves it alone');
select throws_ok($$ select public.set_my_sale_details(pg_temp.board(), 'good', '', repeat('x', 10), 20000) $$, null, null,
  'staff do not use the owner''s form');

select * from finish();
rollback;
