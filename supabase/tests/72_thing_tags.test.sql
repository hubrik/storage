-- What an owner means to do with their things: on one or several, by whoever may change them.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''

update public.profiles set own_places = true where id = :maya;
create temporary table t on commit drop as
  select id, title from public.items
  where owner_id = :maya and title in ('Stand mixer', 'Snowboard and bindings');
grant select on t to authenticated, anon;
create function pg_temp.mixer() returns uuid language sql as $$ select id from t where title = 'Stand mixer' $$;
create function pg_temp.board() returns uuid language sql as $$ select id from t where title like 'Snow%' $$;
create function pg_temp.tags(p uuid) returns text language sql security definer as $$
  select array_to_string(tags, ' ') from public.items where id = p $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"}]');
select is(pg_temp.tags(:lamp), '', 'a new thing has no tags');

select lives_ok(format($$ select public.tag_things(array[%L]::uuid[], '{sell,repair}') $$, :lamp), 'an owner tags a thing at home');
select is(pg_temp.tags(:lamp), 'sell repair', 'with more than one');
select lives_ok(format($$ select public.tag_things(array[%L, pg_temp.mixer(), %L]::uuid[], '{donate,sell}', '{repair}') $$, :lamp, :lamp),
  'several at once, stored ones too');
select is(pg_temp.tags(:lamp), 'sell donate', 'one goes on and one comes off, none twice');
select is(pg_temp.tags(pg_temp.mixer()), 'sell donate', 'on each of them');
select is((select status::text || coalesce(listed_at::text, '') from public.items where id = pg_temp.mixer()), 'stored',
  'Sell does not put it up for sale');
select lives_ok(format($$ select public.tag_things(array[%L]::uuid[], null, '{sell,donate}') $$, :lamp), 'they come off');
select is(pg_temp.tags(:lamp), '', 'and are gone');
select throws_ok($$ select public.tag_things('{}', '{sell}') $$, '22023', 'Choose between 1 and 1000 things', 'something has to be chosen');
select throws_ok(format($$ select public.tag_things(array[%L]::uuid[], '{burn}') $$, :lamp), '22P02', null, 'only the tags there are');

select tests.act_as(:jordan);
select throws_ok(format($$ select public.tag_things(array[%L]::uuid[], '{garbage}') $$, :lamp), '42501', null, 'not the things of someone else');
select tests.act_as(:staff);
select throws_ok($$ select public.tag_things(array[pg_temp.mixer()], '{garbage}') $$, '42501', null, 'nor by staff');

-- All or none
select tests.reset_role();
update public.items set removed_at = now() where id = :lamp;
select tests.act_as(:maya);
select throws_ok(format($$ select public.tag_things(array[pg_temp.board(), %L]::uuid[], '{store}') $$, :lamp), '22023', null,
  'one that is gone');
select is(pg_temp.tags(pg_temp.board()), '', 'keeps the others as they were');

select tests.act_as_anon();
select throws_ok($$ select public.tag_things(array[pg_temp.board()], '{store}') $$, '42501', null, 'not without signing in');

select * from finish();
rollback;
