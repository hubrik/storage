-- Sorting: from names, then photos, then a person. A person's choice stays.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-0000000000c1'''
\set room   '''a1000000-0000-4000-a000-0000000000c2'''
\set lamp   '''a2000000-0000-4000-a000-0000000000c1'''
\set cam    '''a2000000-0000-4000-a000-0000000000c2'''

create temporary table t on commit drop as
  select id, title, owner_id from public.items where owner_id = :maya and status = 'stored' and not in_own_place;
grant select on t to authenticated, anon, service_role;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where title = p $$;
create function pg_temp.item(p text) returns public.items language sql security definer as $$ select i from public.items i where i.id = pg_temp.id(p) $$;
create function pg_temp.asked(p text) returns uuid language sql security definer as $$ select asked from private.sort_queue where item_id = pg_temp.id(p) $$;
create function pg_temp.waits(p text) returns text language sql security definer as $$ select step from private.sort_queue where item_id = pg_temp.id(p) $$;
-- What the AI says about one thing.
create function pg_temp.says(p text, p_sure boolean, p_guesses jsonb) returns integer language sql as $$
  select public.save_sorting(jsonb_build_array(jsonb_build_object('item_id', pg_temp.id(p), 'asked', pg_temp.asked(p), 'sure', p_sure, 'guesses', p_guesses))) $$;
create function pg_temp.sort_of(p text) returns uuid language sql security definer as $$ select sorted_in from public.items where id = pg_temp.id(p) $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

-- Categories and kinds
reset role; select tests.act_as_anon();
select is((select name from public.categories where slug = 'papers'), 'Papers and keepsakes', 'the new category is there');
select is((select category from public.category_kinds where slug = 'climbing'), 'outdoors', 'and kinds');
select throws_ok($$ insert into public.category_kinds values ('x', 'other', 'X', 99) $$, '42501', null, 'which nobody adds');
select is((select count(*)::int from public.categories c where not exists (select 1 from public.category_kinds k where k.category = c.slug)), 0, 'every category has some');
reset role;
select is((select count(distinct position) from public.categories), (select count(*) from public.categories), 'categories have an order');

-- Taking ------------------------------------------------------------------------------------------
delete from private.sort_queue;
delete from public.item_photos where item_id in (select id from t);
select private.ask_sort(id, interval '-1 minute') from t;
select private.ask_sort(id, interval '-1 hour') from public.items where owner_id = :jordan and title is not null limit 1;

reset role; select tests.act_as(:maya);
select throws_ok($$ select public.take_sorting(40, 8) $$, '42501', null, 'the queue is for the job');
select throws_ok($$ select public.save_sorting('[]') $$, '42501', null, 'and so are its answers');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select is(jsonb_array_length(public.take_sorting(40, 8)->'things'), 1, 'one owner at a time, longest waiting first');
create temporary table took on commit drop as select public.take_sorting(40, 8) as r;
grant all on took to service_role;
select is((select r->>'step' from took), 'name', 'from their names');
select is((select jsonb_array_length(r->'things') from took), (select count(*)::int from t), 'then all of the next owner''s');
select is((select jsonb_array_length(r->'examples') from took), 2, 'with what people chose for her before');
select ok((select r::text not like '%Maya%' and r::text not like '%owner%' from took), 'and it does not say whose they are');
select is(public.take_sorting(40, 8), null, 'taken, so put off');

-- Answers -----------------------------------------------------------------------------------------
select is(pg_temp.says('4-person tent', true, '[{"category":"outdoors","kind":"camping"}]'), 1, 'a sure one is sorted');
select is((pg_temp.item('4-person tent')).category || ' ' || (pg_temp.item('4-person tent')).kind, 'outdoors camping', 'into a category and a kind');
select is((pg_temp.item('4-person tent')).category_by, 'ai', 'by the AI');
select is(pg_temp.waits('4-person tent'), null, 'and waits no more');
select is(pg_temp.says('Box of books', true, '[{"category":"media","kind":"climbing"}]'), 1, 'a kind from another category');
select is((pg_temp.item('Box of books')).kind, null, 'is left out');
select is(pg_temp.sort_of('Box of books'), pg_temp.sort_of('4-person tent'), 'they are one sorting');
select is(pg_temp.says('Winter tires (4)', true, '[{"category":"nonsense","kind":null}]'), 0, 'a category we do not have');
select is((pg_temp.item('Winter tires (4)')).category, null, 'is not used');
select is((pg_temp.item('Winter tires (4)')).sort_guesses, '[]'::jsonb, 'so a person checks it');
select is(pg_temp.says('Sea kayak', false, '[{"category":"outdoors","kind":"water"},{"category":"kids","kind":null},{"category":"other","kind":null}]'), 0, 'an unsure one is not sorted');
select is(jsonb_array_length((pg_temp.item('Sea kayak')).sort_guesses), 2, 'it keeps the two best guesses');
select is(public.save_sorting(jsonb_build_array(jsonb_build_object('item_id', pg_temp.id('Stand mixer'), 'asked', gen_random_uuid(), 'sure', true, 'guesses', '[{"category":"kitchen"}]'::jsonb))), 0,
  'an answer about an old name is let go');
select is((pg_temp.item('Stand mixer')).category, null, 'and changes nothing');

-- Photos ------------------------------------------------------------------------------------------
reset role;
insert into public.item_photos (item_id, storage_path, kind) values
  (pg_temp.id('Stand mixer'), pg_temp.id('Stand mixer') || '/door.jpg', 'door_verification');
select is(private.sort_photo(pg_temp.id('Stand mixer')), null, 'a photo from the door is never used');
insert into public.item_photos (item_id, storage_path, kind) values
  (pg_temp.id('Stand mixer'), pg_temp.id('Stand mixer') || '/a.jpg', 'intake');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select is(pg_temp.says('Stand mixer', false, '[{"category":"kitchen","kind":"cookware"}]'), 0, 'unsure, with a photo');
select is(pg_temp.waits('Stand mixer'), 'photo', 'waits for a look at it');
select is((pg_temp.item('Stand mixer')).sort_guesses, null, 'before a person is asked');
select is((select r->>'step' || (r->'things'->0->>'photo' like '%/a.jpg')::text from public.take_sorting(40, 8) r), 'phototrue', 'which comes with the photo');
select is(pg_temp.says('Stand mixer', false, '[]'), 0, 'still unsure');
select is((pg_temp.item('Stand mixer')).sort_guesses, '[{"kind": "cookware", "category": "kitchen"}]'::jsonb, 'then the guess from its name is offered');

-- A person ----------------------------------------------------------------------------------------
reset role; select tests.act_as(:jordan);
select throws_ok($$ select public.set_item_category(pg_temp.id('4-person tent'), 'home', null) $$, '42501', null, 'not somebody else''s thing');
select is(public.my_sorting(:maya)->>'waiting', '0', 'nor how it is going');
select throws_ok(format($$ select public.close_sort(%L, true) $$, pg_temp.sort_of('4-person tent')), '42501', null, 'nor taking it back');
select throws_ok(format($$ select public.sort_my_things(%L) $$, :maya), '42501', null, 'nor asking for more');
reset role; select tests.act_as(:driver);
select throws_ok($$ select public.set_item_category(pg_temp.id('4-person tent'), 'home', null) $$, '42501', null, 'nor a driver');
reset role; select tests.act_as(:maya);
select lives_ok($$ select public.set_item_category(pg_temp.id('Sea kayak'), 'outdoors', 'water') $$, 'Maya picks a guess');
select is((pg_temp.item('Sea kayak')).category_by, 'person', 'a person chose it');
select is((pg_temp.item('Sea kayak')).sort_guesses, null, 'and it is off the list');
select throws_ok($$ select public.set_item_category(pg_temp.id('Sea kayak'), 'outdoors', 'shoes') $$, '22023', null, 'a kind goes with its category');
select throws_ok($$ select public.set_item_category(pg_temp.id('Sea kayak'), 'nonsense', null) $$, '22023', null, 'which we have to know');
select lives_ok($$ select public.set_my_item_kind(pg_temp.id('Box of books'), 'kids', null) $$, 'the form on her thing');
select is((pg_temp.item('Box of books')).category_by, 'person', 'counts as her choice too');
select is(pg_temp.sort_of('Box of books'), null, 'and is no longer part of the sorting');
reset role; select tests.act_as(:staff);
select lives_ok($$ select public.set_item_category(pg_temp.id('Winter tires (4)'), 'outdoors', 'water') $$, 'staff can choose as well');

reset role;
select private.ask_sort(id, interval '-1 minute') from t where title in ('Sea kayak', 'Stand mixer');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
create temporary table again on commit drop as select public.take_sorting(40, 8) as r;
select is((select jsonb_array_length(r->'things') from again), 1, 'what she chose is not asked about');
select ok((select r->'examples' @> '[{"title":"Sea kayak","kind":"water"}]' from again), 'it is an example');
select is((select jsonb_array_length(r->'examples') from again), 5, 'like the others that people chose');
reset role;
select ok(not private.sort_item(pg_temp.id('Sea kayak'), 'home', null, null), 'the AI cannot change it');
select is((pg_temp.item('Sea kayak')).category, 'outdoors', 'in any way');

-- Renamed -----------------------------------------------------------------------------------------
delete from private.sort_queue;
reset role; select tests.act_as(:maya);
select public.update_my_item(pg_temp.id('Sea kayak'), 'Kayak', '');
select public.update_my_item(pg_temp.id('4-person tent'), '4-person tent, orange', '');
select is(pg_temp.waits('Sea kayak'), null, 'a new name does not reopen what she chose');
select is(pg_temp.waits('4-person tent'), 'name', 'but does what the AI chose');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select is(pg_temp.says('4-person tent', false, '[]'), 0, 'when that is unclear');
select is((pg_temp.item('4-person tent')).kind, 'camping', 'it stays where it was');

-- Taking it back ----------------------------------------------------------------------------------
reset role; select tests.act_as(:maya);
reset role; update public.settings set pickup_photo_lists = true; reset role; select tests.act_as(:maya);
select is(public.my_sorting(:maya)->>'sort_id', pg_temp.sort_of('4-person tent')::text, 'she sees the last sorting');
select is(public.close_sort(pg_temp.sort_of('4-person tent'), true), 1, 'and takes back what it did');
select is((pg_temp.item('4-person tent')).category, null, 'the tent has no category');
select is((pg_temp.item('4-person tent')).category_by, null, 'which nobody chose');
select is((pg_temp.item('Sea kayak')).category, 'outdoors', 'her own choices stay');
select is(public.my_sorting(:maya)->>'sort_id', null, 'that sorting is closed');
select ok(public.sort_my_things(:maya) >= 1, 'she can have it sorted again');
select is(pg_temp.waits('4-person tent'), 'name', 'and the tent waits');
select is(pg_temp.waits('Stand mixer'), null, 'but not what is on her list to check');
select count(public.sort_my_things(:maya)) from generate_series(1, 9);
select throws_ok(format($$ select public.sort_my_things(%L) $$, :maya), '54000', null, 'ten times a day');
reset role; update public.profiles set ai_unlimited = true where id = :maya; select tests.act_as(:maya);
select lives_ok(format($$ select public.sort_my_things(%L) $$, :maya), 'unless an admin lifted the limit');
reset role; update public.settings set pickup_photo_lists = false; reset role; select tests.act_as(:maya);
select throws_ok(format($$ select public.sort_my_things(%L) $$, :maya), '22023', null, 'not while it is switched off');

-- After too many tries, a person ------------------------------------------------------------------
reset role;
update private.sort_queue set tries = 6, not_before = now() - interval '1 hour' where item_id = pg_temp.id('4-person tent');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select public.take_sorting(40, 8);
select is((pg_temp.item('4-person tent')).sort_guesses, '[]'::jsonb, 'given up on, so it goes on the list');

-- With a photo ------------------------------------------------------------------------------------
reset role; select tests.act_as(:staff);
select lives_ok($$ select public.set_thing_sorted(pg_temp.id('4-person tent'), 'outdoors', 'camping') $$, 'staff send what the photo said');
select is((pg_temp.item('4-person tent')).category_by, 'ai', 'which is still the AI''s');
select lives_ok($$ select public.set_thing_sorted(pg_temp.id('Sea kayak'), 'home', null) $$, 'over a person''s choice');
select is((pg_temp.item('Sea kayak')).category, 'outdoors', 'it is let go');
reset role; select tests.act_as(:maya);
select throws_ok($$ select public.set_thing_sorted(pg_temp.id('Sea kayak'), 'home', null) $$, '42501', null, 'a customer cannot');

-- Own places --------------------------------------------------------------------------------------
reset role; select tests.act_as(:admin);
select public.set_own_places(:maya, true);
reset role; select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_place(:room, 'locker', 'Garage', :home);
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"%s","title":"Cam","category":"outdoors","kind":"climbing"},{"id":"%s","title":"Lamp"}]') $$, :room, :cam, :lamp), 'things at home, one sorted from its photo');
select is((select category || kind || category_by from public.items where id = :cam), 'outdoorsclimbingai', 'which is saved');
reset role;
select is((select count(*)::int from private.sort_queue where item_id in (:cam, :lamp)), 1, 'the other waits');
reset role; select tests.act_as(:admin);
select throws_ok(format($$ select public.set_item_category(%L, 'home', null) $$, :cam), '42501', null, 'nobody on the team changes it');
reset role; select tests.act_as(:maya);
select lives_ok(format($$ select public.set_item_category(%L, 'home', 'decor') $$, :cam), 'its owner does');

select * from finish();
rollback;
