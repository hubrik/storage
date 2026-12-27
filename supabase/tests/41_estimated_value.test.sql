-- What things are worth: sent with the scan, or priced from their names by a job.
begin;
select plan(25);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set p1     '''30000000-0000-4000-a000-0000000000e1'''
\set chair  '''20000000-0000-4000-a000-0000000000e1'''
\set cam    '''20000000-0000-4000-a000-0000000000e2'''
\set l1     '''40000000-0000-4000-a000-0000000000e1'''

create temporary table t on commit drop as
  select id, title from public.items where owner_id = :maya and title in ('Stand mixer', 'Box of books');
grant select on t to authenticated, anon, service_role;
create function pg_temp.mixer() returns uuid language sql as $$ select id from t where title = 'Stand mixer' $$;
create function pg_temp.books() returns uuid language sql as $$ select id from t where title = 'Box of books' $$;
grant execute on function pg_temp.mixer(), pg_temp.books() to authenticated, anon, service_role;

select ok((select count(*) from private.estimate_queue where item_id in (select id from t)) = 2, 'new things wait for a price');

select tests.act_as(:staff);
select lives_ok($$ select public.set_thing_estimate(pg_temp.mixer(), 12000) $$, 'staff send the estimate');
select is((select estimated_value from public.items where id = pg_temp.mixer()), 12000, 'which is saved');
select is((select list_price from public.items where id = pg_temp.mixer()), null, 'and is not an asking price');
select lives_ok($$ select public.set_thing_estimate(pg_temp.mixer(), -5) $$, 'a wrong number is let go');
select is((select estimated_value from public.items where id = pg_temp.mixer()), 12000, 'and changes nothing');
select tests.act_as(:maya);
select is((select estimated_value from public.items where id = pg_temp.mixer()), 12000, 'the owner sees it');
select throws_ok($$ select public.set_thing_estimate(pg_temp.mixer(), 99900) $$, '42501', null, 'and cannot set it');
select tests.act_as(:driver);
select throws_ok($$ select public.set_thing_estimate(pg_temp.mixer(), 1) $$, '42501', null, 'nor can a driver without the pickup');
select throws_ok($$ select * from public.take_estimates(5) $$, '42501', null, 'the queue is for the job only');
select tests.act_as_anon();
select throws_ok($$ select public.set_thing_estimate(pg_temp.mixer(), 1) $$, '42501', null, 'nor a visitor');

-- At the door
reset role;
select d as day from public.pickup_dates(:site, 1) d \gset
insert into public.labels (code) values ('PQE22222');
select tests.act_as(:maya);
select public.book_pickup(:p1, :site, :'day'::date, '12 Baker St, Nelson', jsonb_build_array(jsonb_build_object('id', :chair, 'title', 'Chair')));
select tests.act_as(:staff);
select public.assign_pickup(:p1, :driver);
select tests.act_as(:driver);
select lives_ok(format($$ select public.load_bin(%L, %L, 'PQE22222',
  '[{"id":"%s","title":"Chair"},{"id":"%s","title":"Cam","brand":"Petzl","estimate":4500}]') $$,
  :l1, :p1, :chair, :cam), 'a bin is packed with one estimate');
select is((select estimated_value from public.items where id = :cam), 4500, 'which is saved');
select is((select estimated_value from public.items where id = :chair), null, 'the other has none');
select lives_ok(format($$ select public.set_thing_estimate(%L, 2000) $$, :chair), 'the driver can send it for a thing on their pickup');

reset role;
select is((select count(*)::int from private.estimate_queue where item_id in (:cam, :chair)), 0, 'neither waits any more');

-- The job
update private.estimate_queue set not_before = now() - interval '1 hour';
update public.items set title = 'Box of old books' where id = pg_temp.books();
select ok((select not_before > now() from private.estimate_queue where item_id = pg_temp.books()), 'a renamed thing waits a little');
update private.estimate_queue set not_before = now() - interval '1 day' where item_id = pg_temp.books();
select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
create temporary table got on commit drop as select * from public.take_estimates(100);
select is((select title from got where item_id = pg_temp.books()), 'Box of old books', 'the job gets its new name');
select is((select count(*)::int from public.take_estimates(100)), 0, 'and does not get it twice');
select is((select public.save_estimates(jsonb_agg(jsonb_build_object('item_id', item_id, 'asked', asked, 'cents', 800)))
  from got where item_id = pg_temp.books()), 1, 'the answer is saved');
select is((select estimated_value from public.items where id = pg_temp.books()), 800, 'on the thing');

-- Renamed while Claude was thinking
reset role;
update public.items set title = 'Rare books' where id = pg_temp.books();
select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select is((select public.save_estimates(jsonb_agg(jsonb_build_object('item_id', item_id, 'asked', asked, 'cents', 100)))
  from got where item_id = pg_temp.books()), 0, 'an answer about the old name is dropped');
reset role;
select ok(exists (select 1 from private.estimate_queue where item_id = pg_temp.books()), 'and it still waits');
select ok(exists (select 1 from cron.job where jobname = 'estimate-values'), 'the job is scheduled');
select ok((select bool_and(body like '%estimate what they are worth%') from public.legal_documents
  where kind = 'privacy' and draft and body like '%Anthropic (pickups)%'), 'the draft privacy policy says so');

select * from finish();
rollback;
