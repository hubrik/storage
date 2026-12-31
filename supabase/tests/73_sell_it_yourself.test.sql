-- A thing at home that its owner sells on their own account on another site.
begin;
select no_plan();

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''a1000000-0000-4000-a000-000000000001'''
\set garage '''a1000000-0000-4000-a000-000000000002'''
\set lamp   '''a2000000-0000-4000-a000-000000000001'''
\set rope   '''a2000000-0000-4000-a000-000000000002'''

update public.profiles set own_places = true, home_unlimited = false where id = :maya;
create function pg_temp.mixer() returns uuid language sql security definer as $$
  select id from public.items where title = 'Stand mixer' $$;
create function pg_temp.at_home() returns integer language sql security definer as $$
  select private.things_at_home_of('00000000-0000-4000-a000-000000000011') $$;
create function pg_temp.lamp() returns text language sql security definer as $$
  select concat_ws(' ', i.status, i.in_own_place, l.name) from public.items i
  left join public.locations l on l.id = i.location_id where i.id = 'a2000000-0000-4000-a000-000000000001' $$;
create function pg_temp.posts() returns text language sql as $$
  select string_agg(coalesce(site_name, marketplace), ' ' order by coalesce(site_name, marketplace)) from public.own_posts $$;
create function pg_temp.free(p integer) returns void language sql security definer as $$
  update public.settings set free_things = p $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home');
select public.add_own_things(:home, '[{"id":"a2000000-0000-4000-a000-000000000001","title":"Lamp"},{"id":"a2000000-0000-4000-a000-000000000002","title":"Rope"}]');

-- Where it is posted -------------------------------------------------------------------------------
select ok((select count(*) from public.marketplaces where slug in ('facebook', 'poshmark', 'ebay', 'kijiji', 'depop', 'other')) = 6, 'the sites are there to choose from');
select throws_ok($$ insert into public.marketplaces (slug, name) values ('mine', 'Mine') $$, '42501', null, 'and are not theirs to change');
select lives_ok(format($$ select public.post_own_thing(%L, 'facebook') $$, :lamp), 'she posted it on Facebook');
select lives_ok(format($$ select public.post_own_thing(%L, 'facebook') $$, :lamp), 'said twice');
select lives_ok(format($$ select public.post_own_thing(%L, 'other', ' VarageSale ') $$, :lamp), 'and on a site of her own choice');
select lives_ok(format($$ select public.post_own_thing(%L, 'kijiji', 'ignored') $$, :lamp), 'and on Kijiji');
select is(pg_temp.posts(), 'facebook kijiji VarageSale', 'each once');
select throws_ok(format($$ select public.post_own_thing(%L, 'other', ' ') $$, :lamp), '22023', 'Type the name of the site', 'another site needs a name');
select throws_ok(format($$ select public.post_own_thing(%L, 'moon') $$, :lamp), '22023', 'Choose where it is', 'a site we do not know');
select throws_ok($$ select public.post_own_thing(pg_temp.mixer(), 'facebook') $$, '22023', null, 'not for what we store');
select throws_ok(format($$ insert into public.own_posts (item_id, marketplace) values (%L, 'ebay') $$, :lamp), '42501', null, 'only through the function');
select tests.act_as(:jordan);
select is(pg_temp.posts(), null, 'nobody else sees where');
select throws_ok(format($$ select public.post_own_thing(%L, 'ebay') $$, :lamp), '42501', null, 'or says so');
select throws_ok(format($$ select public.sell_own_thing(%L) $$, :lamp), '42501', null, 'or sells it');
select tests.act_as(:staff);
select is(pg_temp.posts(), null, 'our team does not see it');
select tests.act_as(:admin);
select is(pg_temp.posts(), null, 'admins neither');
select throws_ok(format($$ select public.sell_own_thing(%L) $$, :lamp), '42501', null, 'and cannot sell it');

-- It sold ------------------------------------------------------------------------------------------
select tests.act_as(:maya);
select is(pg_temp.at_home(), 2, 'two things at home');
select throws_ok(format($$ select public.sell_own_thing(%L, -1) $$, :lamp), '22023', null, 'a price that cannot be');
select lives_ok(format($$ select public.sell_own_thing(%L, 2500, 'facebook') $$, :lamp), 'the lamp sold on Facebook');
select is(pg_temp.lamp(), 'handed_over t', 'it left its place, and is still not ours');
select is((select price_cents || ' ' || marketplace from public.own_sales), '2500 facebook', 'with its price');
select is(pg_temp.posts(), 'kijiji VarageSale', 'the other posts are still up');
select is(pg_temp.at_home(), 1, 'it no longer counts for the plan');
select is((select count(*)::int from public.orders o where o.item_id = :lamp), 0, 'it is no order of ours');
select throws_ok(format($$ select public.move_own_thing(%L, %L) $$, :lamp, :home), '22023', null, 'it cannot be put somewhere');
select throws_ok(format($$ select public.sell_own_thing(%L) $$, :lamp), '22023', null, 'or sold again');
select throws_ok(format($$ select public.post_own_thing(%L, 'ebay') $$, :lamp), '22023', null, 'or posted again');
select lives_ok(format($$ select public.unpost_own_thing(id) from public.own_posts $$), 'the posts are taken down');
select is(pg_temp.posts(), null, 'and gone');
select throws_ok($$ select public.sell_own_thing(pg_temp.mixer()) $$, '22023', null, 'what we store is sold by us');

-- It fell through ----------------------------------------------------------------------------------
select pg_temp.free(1);
select throws_ok(format($$ select public.undo_own_sale(%L) $$, :lamp), 'P0001', null, 'coming back counts for the free plan');
select pg_temp.free(50);
select lives_ok(format($$ select public.undo_own_sale(%L) $$, :lamp), 'the buyer never came');
select is(pg_temp.lamp(), 'stored t Home', 'it is back in its place');
select is((select count(*)::int from public.own_sales), 0, 'and not sold');
select lives_ok(format($$ select public.undo_own_sale(%L) $$, :lamp), 'said twice');
select public.add_own_place(:garage, 'locker', 'Garage', :home);
select public.move_own_thing(:rope, :garage);
select lives_ok(format($$ select public.sell_own_thing(%L) $$, :rope), 'a price and a site may be left out');
select public.remove_own_place(:garage);
select lives_ok(format($$ select public.undo_own_sale(%L) $$, :rope), 'its place is gone');
select is((select location_id from public.items where id = :rope), null, 'so it is in no place');

-- Nothing is left of a deleted account --------------------------------------------------------------
select public.post_own_thing(:lamp, 'ebay');
select tests.reset_role();
update public.profiles set deleted_at = now() where id = :maya;
select is((select count(*)::int from public.own_posts), 0, 'gone with the account');

select * from finish();
rollback;
