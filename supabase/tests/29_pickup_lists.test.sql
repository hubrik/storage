-- A pickup listed from one photo: many things into one bin at the door, stored by one shelf scan.
begin;
select plan(37);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set p1     '''30000000-0000-4000-a000-000000000091'''
\set bunch  '''20000000-0000-4000-a000-000000000091'''
\set couch  '''20000000-0000-4000-a000-000000000092'''
\set rope   '''20000000-0000-4000-a000-000000000093'''
\set cam    '''20000000-0000-4000-a000-000000000094'''
\set nuts   '''20000000-0000-4000-a000-000000000095'''
\set l1     '''40000000-0000-4000-a000-000000000091'''
\set l2     '''40000000-0000-4000-a000-000000000092'''

select (private.site_today(:site) + 2)::text as day \gset
update public.locations set pickup_weekday = extract(dow from :'day'::date), pickup_notice_days = 1 where id = :site;
insert into public.labels (code) values ('PMA22222'), ('PMA33333'), ('PMA44444');
insert into public.labels (code) values ('PMA55555');
create temporary table n on commit drop as
  select coalesce(max(substring(name from '^B-(\d+)$')::int), 0) + 1 as next from public.locations where kind = 'bin';
grant select on n to authenticated;
create temporary table codes on commit drop as
  select 'shelf' as k, lb.code from public.locations l join public.labels lb on lb.target_id = l.id and lb.retired_at is null
  where l.kind = 'shelf' and private.location_site_id(l.id) = :site order by l.name limit 1;
insert into codes
  select 'taken', lb.code from public.rentals r join public.labels lb on lb.target_id = r.location_id and lb.retired_at is null
  where r.ended_at is null and r.kind = 'bin' and r.customer_id <> :maya limit 1;
grant select on codes to authenticated;
select id as tires from public.items where title = 'Winter tires (4)' \gset
create temporary table fees on commit drop as select count(*)::int as c from public.ledger_entries where customer_id = :maya and type = 'intake';
grant select on fees to authenticated;

-- The switch
select is((select pickup_photo_lists from public.settings), false, 'lists from photos are off to start with');
select tests.act_as(:maya);
update public.settings set pickup_photo_lists = true;
select is((select pickup_photo_lists from public.settings), false, 'a customer cannot turn them on');
select tests.act_as(:admin);
update public.settings set pickup_photo_lists = true;
select is((select pickup_photo_lists from public.settings), true, 'an admin can');
select ok((select bool_and(body like '%Anthropic (pickups)%') from public.legal_documents where kind = 'privacy' and draft),
  'the draft privacy policy says the pickup photo is sent');

-- Maya books, a driver gets it.
select tests.act_as(:maya);
select lives_ok(format($$ select public.book_pickup(%L, %L, %L::date, '12 Baker St, Nelson', jsonb_build_array(
    jsonb_build_object('id', %L, 'title', 'A bunch of things'),
    jsonb_build_object('id', %L, 'title', 'Couch', 'size', 'oversized'))) $$,
  :p1, :site, :'day', :bunch, :couch), 'Maya books a bunch of things and a couch');

select tests.act_as(:driver);
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Rope"}]') $$, :l1, :p1, :rope),
  '42501', null, 'a driver who was not given the pickup cannot load it');
select tests.act_as(:staff);
select lives_ok(format($$ select public.assign_pickup(%L, %L) $$, :p1, :driver), 'it is given to the driver');
select tests.act_as(:maya);
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Rope"}]') $$, :l1, :p1, :rope),
  '42501', null, 'the customer cannot load it');

select tests.act_as(:driver);
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[]') $$, :l1, :p1), '22023', null, 'an empty list is refused');
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":" "}]') $$, :l1, :p1, :rope),
  '22023', null, 'a thing without a name is refused');
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Couch","size":"oversized"}]') $$, :l1, :p1, :couch),
  '22023', null, 'an oversized thing does not go in a bin');
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Tires"}]') $$, :l1, :p1,
  :'tires'), '22023', null, 'someone else''s thing is refused');
select throws_ok(format($$ select public.load_bin(%L, %L, %L, '[{"id":"%s","title":"Rope"}]') $$, :l1, :p1,
  (select code from codes where k = 'taken'), :rope), '23514', null, 'another customer''s bin is refused');
select throws_ok(format($$ select public.load_bin(%L, %L, %L, '[{"id":"%s","title":"Rope"}]') $$, :l1, :p1,
  (select code from codes where k = 'shelf'), :rope), '22023', null, 'a shelf is not a bin');

-- A blank label starts the next bin.
select is((public.load_bin(:l1, :p1, 'PMA22222', jsonb_build_array(
    jsonb_build_object('id', :bunch, 'title', 'Pink rope', 'size', 'medium'),
    jsonb_build_object('id', :rope, 'title', 'Olive rope', 'size', 'medium')))).bin_name,
  (select 'B-' || lpad(next::text, 3, '0') from n), 'a blank label becomes the next bin');
select is((select count(*)::int from public.items where id in (:bunch, :rope) and status = 'in_transit' and label_id is null), 2,
  'both things are on their way, without labels of their own');
select is((select title from public.items where id = :bunch), 'Pink rope', 'the booked line became the first thing on the list');
select is((public.load_bin(:l1, :p1, 'PMA22222', jsonb_build_array(jsonb_build_object('id', :cam, 'title', 'Cam')))).id, :l1,
  'sending the same load again returns it');
select is((select count(*)::int from public.items where id = :cam), 0, 'and adds nothing');
select throws_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Rope"}]') $$, :l2, :p1, :rope),
  '22023', null, 'a thing already loaded is not loaded twice');
select lives_ok(format($$ select public.load_bin(%L, %L, 'PMA22222', '[{"id":"%s","title":"Large cam"},{"id":"%s","title":"Set of nuts"}]') $$,
  :l2, :p1, :cam, :nuts), 'a second photo goes into the same bin');
select lives_ok(format($$ select public.door_scan(%L, %L, 'PMA33333') $$, :p1, :couch), 'the couch gets its own label');
select throws_ok(format($$ select public.receive_bin('PMA22222', %L) $$, (select code from codes where k = 'shelf')),
  '42501', null, 'a driver cannot store the bin');
select throws_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 2) $$, :p1), '22023', null, 'the count must match');
select lives_ok(format($$ select public.sign_off_pickup(%L, 'Maya', 5) $$, :p1), 'Maya signs for five things');

select tests.act_as(:maya);
select is((select count(*)::int from public.pickup_loads where pickup_id = :p1), 2, 'Maya can see her loads');
select tests.act_as(:jordan);
select is((select count(*)::int from public.pickup_loads where pickup_id = :p1), 0, 'Jordan cannot');

-- At the unit
select tests.act_as(:staff);
select is((public.lookup_label('PMA22222')->>'arriving')::int, 4, 'the bin says four things are arriving in it');
select is(public.receive_bin('PMA22222', (select code from codes where k = 'shelf')), 4, 'one shelf scan stores all four');
select is((select count(*)::int from public.items i join public.locations l on l.id = i.location_id
  join public.locations s on s.id = l.parent_id
  where i.id in (:bunch, :rope, :cam, :nuts) and i.status = 'stored' and l.kind = 'bin' and s.kind = 'shelf'), 4,
  'they are in the bin, on the shelf');
select is(public.receive_bin('PMA22222', (select code from codes where k = 'shelf')), 0, 'sending it again changes nothing');
select is((public.lookup_label('PMA22222')->>'arriving')::int, 0, 'nothing is arriving any more');
select is((select status::text from public.items where id = :couch), 'in_transit', 'the couch still needs its own scan');
select is((select count(*)::int from public.rentals r join public.labels lb on lb.target_id = r.location_id
  where lb.code = 'PMA22222' and r.customer_id = :maya and r.ended_at is null), 1, 'Maya rents the bin once');
select tests.reset_role();
select is((select count(*)::int from public.ledger_entries where customer_id = :maya and type = 'intake') - (select c from fees), 1,
  'and pays one intake fee for it');
select is((select amount from public.ledger_entries where customer_id = :maya and idempotency_key like 'intake:' || :p1 || ':%'),
  1000, 'which is the fee for a packed bin');
select tests.act_as(:staff);
update public.settings set bin_intake_fee_cents = 1;
select tests.reset_role();
select is((select bin_intake_fee_cents from public.settings), 1000, 'staff who are not admins cannot change it');

select * from finish();
rollback;
