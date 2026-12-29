-- What a thing costs to buy again: from its photo, or typed by its owner. And prices for things at home.
begin;
select plan(26);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set home   '''10000000-0000-4000-a000-0000000000f1'''
\set tent   '''20000000-0000-4000-a000-0000000000f1'''
\set cam    '''20000000-0000-4000-a000-0000000000f2'''
\set p1     '''30000000-0000-4000-a000-0000000000f1'''
\set l1     '''40000000-0000-4000-a000-0000000000f1'''

update public.settings set minimum_price_cents = 4500;
update public.profiles set own_places = true where id = :maya;
create temporary table t on commit drop as
  select id, title from public.items
  where owner_id = :maya and title in ('Stand mixer', 'Snowboard and bindings');
grant select on t to authenticated, anon;
create function pg_temp.mixer() returns uuid language sql as $$ select id from t where title = 'Stand mixer' $$;
create function pg_temp.board() returns uuid language sql as $$ select id from t where title like 'Snow%' $$;
create function pg_temp.cost(p uuid) returns integer language sql as $$ select replacement_cost from public.items where id = p $$;
grant execute on function pg_temp.mixer(), pg_temp.board(), pg_temp.cost(uuid) to authenticated, anon;

-- With the scan
select tests.act_as(:staff);
select lives_ok($$ select public.set_thing_replacement(pg_temp.mixer(), -5) $$, 'a wrong number is let go');
select is(pg_temp.cost(pg_temp.mixer()), null, 'and changes nothing');
select lives_ok($$ select public.set_thing_replacement(pg_temp.mixer(), 59900) $$, 'staff send what the photo gave');
select is(pg_temp.cost(pg_temp.mixer()), 59900, 'which is saved');
select throws_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), 1) $$, '42501', null, 'staff do not use the owner''s form');
select tests.act_as(:driver);
select throws_ok($$ select public.set_thing_replacement(pg_temp.mixer(), 1) $$, '42501', null, 'nor can a driver without the pickup');

-- By its owner
select tests.act_as(:maya);
select throws_ok($$ select public.set_thing_replacement(pg_temp.mixer(), 1) $$, '42501', null, 'an owner does not use the staff one');
select lives_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), 65000) $$, 'an owner changes it');
select is(pg_temp.cost(pg_temp.mixer()), 65000, 'which is saved');
select throws_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), 10000001) $$, '22023', null, 'within reason');
select lives_ok($$ select public.set_my_replacement_cost(pg_temp.board(), 80000) $$, 'also when it is in the shop');
select tests.act_as(:staff);
select public.set_thing_replacement(pg_temp.mixer(), 100);
select is(pg_temp.cost(pg_temp.mixer()), 65000, 'a photo never changes what is there');
select tests.act_as(:maya);
select lives_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), null) $$, 'it can be emptied');
select is(pg_temp.cost(pg_temp.mixer()), null, 'and is');
select tests.act_as(:jordan);
select throws_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), 1) $$, '42501', null, 'nobody else can');
select tests.act_as_anon();
select throws_ok($$ select public.set_my_replacement_cost(pg_temp.mixer(), 1) $$, '42501', null, 'nor a visitor');
select ok(not (public.search_shop('snowboard') -> 'items' -> 0 ? 'replacement_cost'), 'buyers do not see it');

-- At home
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'Home', null);
select lives_ok(format($$ select public.add_own_things(%L, '[{"id":"%s","title":"Tent","size":"medium","estimate":2000,"replacement":12000}]') $$,
  :home, :tent), 'a thing is added at home');
select is(pg_temp.cost(:tent), 12000, 'with what it costs to buy again');
select lives_ok(format($$ select public.set_my_sale_details(%L, null, '', '', 2000, 1500) $$, :tent),
  'at home a price can be below what we sell for');
select is((select list_price || '/' || floor_price from public.items where id = :tent), '2000/1500', 'and both are saved');
select lives_ok(format($$ select public.set_my_sale_details(%L, null, '', '', 2000, 0) $$, :tent), 'the lowest price is emptied');
select is((select floor_price from public.items where id = :tent), null, 'and is');
select throws_ok($$ select public.set_my_sale_details(pg_temp.mixer(), null, '', '', 2000) $$, '22023', null, 'with us it cannot be that low');

-- At the door
reset role;
select d as day from public.pickup_dates(:site, 1) d \gset
insert into public.labels (code) values ('PQF22222');
select tests.act_as(:maya);
select public.book_pickup(:p1, :site, :'day'::date, '12 Baker St, Nelson', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'title', 'Gear')));
select tests.act_as(:staff);
select public.assign_pickup(:p1, :driver);
select tests.act_as(:driver);
select lives_ok(format($$ select public.load_bin(%L, %L, 'PQF22222', '[{"id":"%s","title":"Cam","replacement":9900}]') $$, :l1, :p1, :cam),
  'a bin is packed at the door');
select is(pg_temp.cost(:cam), 9900, 'with what it costs to buy again');

select * from finish();
rollback;
