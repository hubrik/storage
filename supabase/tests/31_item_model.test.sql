-- Brand and model: set at the door, by the owner and by staff, and shown in the shop.
begin;
select plan(22);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set p1     '''30000000-0000-4000-a000-0000000000f1'''
\set chair  '''20000000-0000-4000-a000-0000000000f1'''
\set couch  '''20000000-0000-4000-a000-0000000000f2'''
\set cam    '''20000000-0000-4000-a000-0000000000f3'''
\set l1     '''40000000-0000-4000-a000-0000000000f1'''

select d as day from public.pickup_dates(:site, 1) d \gset
insert into public.labels (code) values ('PQA22222'), ('PQA33333');

select tests.act_as(:maya);
select lives_ok(format($$ select public.book_pickup(%L, %L, %L::date, '12 Baker St, Nelson', jsonb_build_array(
    jsonb_build_object('id', %L, 'title', 'Chair'),
    jsonb_build_object('id', %L, 'title', 'Couch', 'size', 'oversized'))) $$,
  :p1, :site, :'day', :chair, :couch), 'Maya books');
select lives_ok(format($$ select public.set_my_item_kind(%L, null, 'Helinox', 'Chair One') $$, :chair), 'and says what the chair is');
select is((select brand || ' ' || model from public.items where id = :chair), 'Helinox Chair One', 'which is saved');
select lives_ok(format($$ select public.set_my_item_kind(p_item_id => %L, p_category => null, p_brand => 'Helinox') $$, :chair), 'an app without models still works');
select is((select model from public.items where id = :chair), 'Chair One', 'and leaves the model alone');
select tests.act_as(:staff);
select lives_ok(format($$ select public.assign_pickup(%L, %L) $$, :p1, :driver), 'it is given to the driver');

select tests.act_as(:driver);
select lives_ok(format($$ select public.load_bin(%L, %L, 'PQA22222',
  '[{"id":"%s","title":"Chair"},{"id":"%s","title":"Cam","brand":" Black Diamond ","model":"Camalot C4"}]') $$,
  :l1, :p1, :chair, :cam), 'the bin is packed');
select is((select brand || '/' || model from public.items where id = :cam), 'Black Diamond/Camalot C4', 'a new thing gets what was read');
select is((select brand || '/' || model from public.items where id = :chair), 'Helinox/Chair One', 'nothing read leaves what the owner said');
select lives_ok(format($$ select public.door_scan(%L, %L, 'PQA33333') $$, :p1, :couch), 'the couch has its own label');
select lives_ok(format($$ select public.set_pickup_thing_make(%L, %L, 'IKEA', null) $$, :p1, :couch), 'and a brand');
select is((select brand from public.items where id = :couch), 'IKEA', 'which is saved');
select lives_ok(format($$ select public.set_pickup_thing_make(%L, %L, 'Petzl', '') $$, :p1, :cam), 'the driver corrects one');
select is((select brand || '/' || coalesce(model, '-') from public.items where id = :cam), 'Petzl/-', 'and empties its model');
select tests.act_as(:maya);
select throws_ok(format($$ select public.set_pickup_thing_make(%L, %L, 'x', null) $$, :p1, :cam), '42501', null, 'the customer cannot do that at the door');
select tests.act_as(:driver);
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 3) $$, :p1), 'Maya signs');
select throws_ok(format($$ select public.set_pickup_thing_make(%L, %L, 'x', null) $$, :p1, :cam), '22023', null, 'a signed list does not change');

-- In the shop
select tests.act_as(:staff);
create temporary table board on commit drop as
  select i.* from public.items i join public.storefront_items s on s.id = i.id
  where i.title = 'Snowboard and bindings';
select lives_ok($$ select public.save_listing_details(id, title, description, category, 'Burton', condition,
  condition_note, width_cm, depth_cm, height_cm, 'Ripcord') from board $$, 'staff fill in the model');
select is((select s.model from public.storefront_items s join board b on b.id = s.id), 'Ripcord', 'the shop shows it');
select is((public.search_shop('ripcord')->>'total')::int, 1, 'and finds it');
select lives_ok($$ select public.save_listing_details(p_item_id => id, p_title => title, p_description => description,
  p_category => category, p_brand => 'Burton', p_condition => condition, p_condition_note => condition_note,
  p_width_cm => width_cm, p_depth_cm => depth_cm, p_height_cm => height_cm) from board $$, 'a form without a model still saves');
select is((select s.model from public.storefront_items s join board b on b.id = s.id), 'Ripcord', 'and leaves it alone');

select * from finish();
rollback;
