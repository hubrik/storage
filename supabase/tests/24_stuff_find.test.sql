-- Stuff step 1: owners set the kind, brand and main photo of their own things and nobody else's; every
-- photo gets a small copy; the words that mean the same can be read by customers only.
begin;
select plan(29);

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'tent', id from public.items where title = '4-person tent'
union all select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'stove', id from public.items where title = 'Camping stove'
union all select x, gen_random_uuid() from unnest(array['p1', 'p2', 'theirs']) x;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.item(p text) returns public.items language sql security definer as $$
  select i.* from public.items i join ids on ids.id = i.id where ids.k = p $$;
create function pg_temp.main(p text) returns uuid[] language sql security definer as $$
  select array_agg(id) from public.item_photos where item_id = pg_temp.id(p) and is_main $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
insert into public.item_photos (id, item_id, storage_path, kind, created_at) values
  (pg_temp.id('p1'), pg_temp.id('tent'), pg_temp.id('tent') || '/1.jpg', 'door_verification', now() + interval '1 day'),
  (pg_temp.id('p2'), pg_temp.id('tent'), pg_temp.id('tent') || '/2.jpg', 'intake', now() + interval '2 days'),
  (pg_temp.id('theirs'), pg_temp.id('stove'), pg_temp.id('stove') || '/1.jpg', 'intake', now() + interval '3 days');

-- Kind and brand ---------------------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok($$ select public.set_my_item_kind(pg_temp.id('tent'), 'outdoors', '  MEC ') $$, 'Maya says what the tent is');
select is((pg_temp.item('tent')).category, 'outdoors', 'the kind is kept');
select is((pg_temp.item('tent')).brand, 'MEC', 'and the brand, tidied');
select is((pg_temp.item('tent')).status::text, 'stored', 'it stays stored');
select lives_ok($$ select public.set_my_item_kind(pg_temp.id('tent'), 'outdoors', '') $$, 'an empty brand');
select is((pg_temp.item('tent')).brand, null, 'is emptied');
select lives_ok($$ select public.set_my_item_kind(pg_temp.id('tent'), null, null) $$, 'nothing at all');
select is((pg_temp.item('tent')).category, null, 'takes the kind off');
select throws_ok($$ select public.set_my_item_kind(pg_temp.id('tent'), 'spaceships', null) $$, '23503', null, 'only kinds we have');
select throws_ok($$ select public.set_my_item_kind(pg_temp.id('board'), 'home', null) $$, '22023', null, 'not once staff have checked it');
select throws_ok($$ select public.set_my_item_kind(pg_temp.id('stove'), 'home', null) $$, '42501', null, 'never someone else''s');

-- Main photo -------------------------------------------------------------------------------------
select is(pg_temp.main('tent'), null, 'no main photo to start with');
select lives_ok($$ select public.set_my_main_photo(pg_temp.id('tent'), pg_temp.id('p1')) $$, 'she picks one');
select is(pg_temp.main('tent'), array[pg_temp.id('p1')], 'it is the main one');
select lives_ok($$ select public.set_my_main_photo(pg_temp.id('tent'), pg_temp.id('p2')) $$, 'then another');
select is(pg_temp.main('tent'), array[pg_temp.id('p2')], 'which takes its place');
select throws_ok($$ select public.set_my_main_photo(pg_temp.id('tent'), pg_temp.id('theirs')) $$, '22023', null, 'not a photo of another thing');
select throws_ok($$ select public.set_my_main_photo(pg_temp.id('stove'), pg_temp.id('theirs')) $$, '42501', null, 'nor of someone else''s');
select throws_ok($$ update public.item_photos set is_main = true where id = pg_temp.id('p1') $$, '42501', null, 'nor past the rules');

-- Words that mean the same -------------------------------------------------------------------------
select is((select means from public.same_words() where word = 'couch'), 'sofa', 'a couch is a sofa');
select throws_ok($$ select * from public.photo_thumb_work() $$, '42501', null, 'the photo job is not for customers');
reset role;
set local role anon;
select throws_ok($$ select * from public.same_words() $$, '42501', null, 'the words are for people who are signed in');
select throws_ok($$ select public.set_my_item_kind(pg_temp.id('tent'), null, null) $$, '42501', null, 'and so is changing a thing');
reset role;

-- Small copies -----------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is((select array_agg(storage_path) from public.photo_thumb_work(2)), array[pg_temp.id('stove') || '/1.jpg', pg_temp.id('tent') || '/2.jpg'], 'the newest photos first');
select public.mark_photo_thumb(pg_temp.id('theirs'), pg_temp.id('stove') || '/1.jpg.small.jpg');
select is((select storage_path from public.photo_thumb_work(1)), pg_temp.id('tent') || '/2.jpg', 'a finished one is done');
select ok(exists (select 1 from public.photo_thumb_work(1000) where storage_path = pg_temp.id('tent') || '/1.jpg'), 'photos at the door too');
select tests.act_as(:jordan);
select is((select thumb_path from public.item_photos where id = pg_temp.id('theirs')), pg_temp.id('stove') || '/1.jpg.small.jpg', 'the owner sees where it is');
select tests.act_as(:maya);
select is_empty($$ select 1 from public.item_photos where id = pg_temp.id('theirs') $$, 'nobody else does');
reset role;
select is((select small_path from public.item_photos where id = pg_temp.id('theirs')), null, 'the shop''s small copy is its own');

select * from finish();
rollback;
