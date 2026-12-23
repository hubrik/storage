-- Changing the list at the door: rename, take out, remove, several bins, and after the sign-off.
begin;
select plan(38);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set p1     '''30000000-0000-4000-a000-0000000000e1'''
\set p2     '''30000000-0000-4000-a000-0000000000e2'''
\set bunch  '''20000000-0000-4000-a000-0000000000e1'''
\set couch  '''20000000-0000-4000-a000-0000000000e2'''
\set rope   '''20000000-0000-4000-a000-0000000000e3'''
\set cam    '''20000000-0000-4000-a000-0000000000e4'''
\set l1     '''40000000-0000-4000-a000-0000000000e1'''
\set l2     '''40000000-0000-4000-a000-0000000000e2'''
\set l3     '''40000000-0000-4000-a000-0000000000e3'''

select d as day from public.pickup_dates(:site, 1) d \gset
insert into public.labels (code) values ('PNA22222'), ('PNA33333'), ('PNA44444'), ('PNA55555');
create temporary table codes on commit drop as
  select lb.code from public.locations l join public.labels lb on lb.target_id = l.id and lb.retired_at is null
  where l.kind = 'shelf' and private.location_site_id(l.id) = :site order by l.name limit 1;
grant select on codes to authenticated;

select tests.act_as(:maya);
select lives_ok(format($$ select public.book_pickup(%L, %L, %L::date, '12 Baker St, Nelson', jsonb_build_array(
    jsonb_build_object('id', %L, 'title', 'A bunch of things'),
    jsonb_build_object('id', %L, 'title', 'Couch', 'size', 'oversized'))) $$,
  :p1, :site, :'day', :bunch, :couch), 'Maya books');
select tests.act_as(:driver);
select throws_ok(format($$ select public.remove_pickup_thing(%L, %L) $$, :p1, :couch), '42501', null, 'not before it is given to the driver');
select tests.act_as(:staff);
select lives_ok(format($$ select public.assign_pickup(%L, %L) $$, :p1, :driver), 'it is given to the driver');

-- Two new bins at one pickup, and the couch on its own label.
select tests.act_as(:driver);
select lives_ok(format($$ select public.load_bin(%L, %L, 'PNA22222', '[{"id":"%s","title":"Rope"}]') $$, :l1, :p1, :rope), 'one bin');
select lives_ok(format($$ select public.load_bin(%L, %L, 'PNA33333', '[{"id":"%s","title":"Cam"}]') $$, :l2, :p1, :cam), 'and another');
select is((select count(distinct bin_id)::int from public.pickup_loads where pickup_id = :p1), 2, 'are two bins');
select lives_ok(format($$ select public.door_scan(%L, %L, 'PNA44444') $$, :p1, :couch), 'the couch has its own label');

select tests.act_as(:maya);
select throws_ok(format($$ select public.rename_pickup_thing(%L, %L, 'x') $$, :p1, :rope), '42501', null, 'the customer cannot rename at the door');
select throws_ok(format($$ select public.take_out_thing(%L, %L) $$, :p1, :rope), '42501', null, 'or take things out');
select throws_ok(format($$ select public.remove_pickup_thing(%L, %L) $$, :p1, :rope), '42501', null, 'or remove them');
select tests.act_as(:driver);
select lives_ok(format($$ select public.rename_pickup_thing(%L, %L, ' Pink rope ') $$, :p1, :rope), 'the driver renames one');
select is((select title from public.items where id = :rope), 'Pink rope', 'and it has the new name');
select throws_ok(format($$ select public.rename_pickup_thing(%L, %L, ' ') $$, :p1, :rope), '22023', null, 'not to nothing');

-- From one bin to the other.
select lives_ok(format($$ select public.take_out_thing(%L, %L) $$, :p1, :rope), 'the rope comes out');
select lives_ok(format($$ select public.take_out_thing(%L, %L) $$, :p1, :rope), 'twice is fine');
select is((select status::text from public.items where id = :rope), 'expected', 'it is not on its way');
select lives_ok(format($$ select public.load_bin(%L, %L, 'PNA33333', '[{"id":"%s","title":"Pink rope"}]') $$, :l3, :p1, :rope), 'and goes in the other bin');
select is((select l.bin_id = (select bin_id from public.pickup_loads where id = :l2) from public.pickup_items pi
  join public.pickup_loads l on l.id = pi.load_id where pi.item_id = :rope), true, 'which is where it is now');

-- After the signature
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 3) $$, :p1), 'Maya signs for three');
select throws_ok(format($$ select public.remove_pickup_thing(%L, %L) $$, :p1, :couch), '22023', null, 'a signed list does not change');
select tests.act_as(:maya);
select throws_ok(format($$ select public.reopen_pickup(%L) $$, :p1), '42501', null, 'the customer cannot open it again');
select tests.act_as(:driver);
select lives_ok(format($$ select public.reopen_pickup(%L) $$, :p1), 'the driver can');
select is((select status::text || coalesce(signed_off_name, '-') from public.pickups where id = :p1), 'booked-', 'and the signature no longer counts');
select results_eq(format($$ select signed_off_name, collected_count, array_length(things, 1) from public.pickup_past_sign_offs where pickup_id = %L $$, :p1),
  $$ values ('Maya', 3, 3) $$, 'but it is kept, with what it was for');
select lives_ok(format($$ select public.remove_pickup_thing(%L, %L) $$, :p1, :couch), 'the couch stays after all');
select is((select count(*)::int from public.pickup_items where pickup_id = :p1 and item_id = :couch), 0, 'it is off the list');
select tests.act_as(:maya);
select is((select count(*)::int from public.items where id = :couch), 0, 'and out of her things');
select tests.act_as(:jordan);
select is((select count(*)::int from public.pickup_past_sign_offs), 0, 'nobody else sees her signature');
select tests.reset_role();
select is((select count(*)::int from public.scan_events where item_id = :couch and note = 'Taken off the pickup list'), 1, 'its history is kept');
select isnt((select retired_at from public.labels where code = 'PNA44444'), null, 'and its label is not used again');
select tests.act_as(:driver);
select throws_ok(format($$ select public.door_scan(%L, %L, 'PNA55555') $$, :p1, :couch), '22023', null, 'a late scan does not bring it back');
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 2) $$, :p1), 'Maya signs for two');

-- In storage it is too late.
select tests.act_as(:staff);
select is(public.receive_bin('PNA33333', (select code from codes)), 2, 'both are stored from the second bin');
select is((public.lookup_label('PNA22222')->>'arriving')::int, 0, 'nothing is left in the first');
select throws_ok(format($$ select public.reopen_pickup(%L) $$, :p1), '22023', null, 'and the list is closed for good');
select tests.act_as(:maya);
select lives_ok(format($$ select public.book_pickup(%L, %L, %L::date, '12 Baker St, Nelson', jsonb_build_array(
    jsonb_build_object('id', %L, 'title', 'Couch'))) $$, :p2, :site, :'day', :couch), 'she books the couch again');
select is((select count(*)::int from public.items where id = :couch), 1, 'and it is back');
select tests.reset_role();
select is((select count(*)::int from public.ledger_entries where idempotency_key like 'intake:' || :p1 || ':%'), 1, 'one bin with things in it, one fee');

select * from finish();
rollback;
