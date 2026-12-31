-- A thing as big as a bin stands straight on a shelf, and is paid for on its own.
begin;
select plan(37);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into public.locations (parent_id, kind, name, zone)
select '10000000-0000-4000-a000-0000000000a0', 'shelf', n, z::public.location_zone
from (values ('T-1', null), ('T-2', null), ('T-front', 'front'), ('T-out', null)) v (n, z);
insert into public.locations (parent_id, kind, name) values
  ('10000000-0000-4000-a000-0000000000a0', 'bin', 'T-bin'), ('10000000-0000-4000-a000-0000000000a0', 'spot', 'T-spot');
insert into ids select name, id from public.locations where name like 'T-%';
insert into public.labels (code) values ('SHAAAAAA'), ('SHBBBBBB'), ('SHCCCCCC'), ('SHDDDDDD'), ('BNAAAAAA'), ('SPAAAAAA'),
  ('TMAAAAAA'), ('TMBBBBBB'), ('TMCCCCCC'), ('TMDDDDDD');
insert into ids select 'trunk', gen_random_uuid() union all select 'amp', gen_random_uuid()
  union all select 'crate', gen_random_uuid();

create function pg_temp.id(p text) returns uuid language sql as $$ select id from ids where k = p $$;
-- Open and all rentals of a thing, and the shelf the open one is for.
create function pg_temp.rents(p text) returns text language sql security definer as $$
  select format('%s of %s on %s', count(*) filter (where r.ended_at is null), count(*),
    coalesce(max(l.name) filter (where r.ended_at is null), '-'))
  from public.rentals r join public.locations l on l.id = r.location_id where r.item_id = (select id from ids where k = p) $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:staff);
select public.bind_label('SHAAAAAA', 'shelf', pg_temp.id('T-1')), public.bind_label('SHBBBBBB', 'shelf', pg_temp.id('T-2')),
  public.bind_label('SHCCCCCC', 'shelf', pg_temp.id('T-front')), public.bind_label('SHDDDDDD', 'shelf', pg_temp.id('T-out')),
  public.bind_label('BNAAAAAA', 'bin', pg_temp.id('T-bin')), public.bind_label('SPAAAAAA', 'spot', pg_temp.id('T-spot'));

-- Taking things in -------------------------------------------------------------------------------
select throws_ok(format($$ select public.intake_item(%L, 'SHAAAAAA', %L, 'oversized', 'Trunk') $$, pg_temp.id('trunk'), :maya),
  'P0001', 'In a locker it needs its own label. Scan a new label for it.', 'a thing on a shelf needs its own label');
select throws_ok(format($$ select public.intake_item(%L, 'TMAAAAAA', %L, 'large', 'Trunk') $$, pg_temp.id('trunk'), :maya),
  '22023', null, 'a blank label is not a place');
select lives_ok(format($$ select public.intake_item(%L, 'SHAAAAAA', %L, 'oversized', 'Trunk', 'TMAAAAAA') $$, pg_temp.id('trunk'), :maya),
  'a thing too big for a bin goes straight onto a shelf');
select is((select (status::text, location_id, (select code from public.labels where id = label_id))::text from public.items
  where id = pg_temp.id('trunk')), ('stored', pg_temp.id('T-1'), 'TMAAAAAA')::text, 'it is stored there under its own label');
select lives_ok(format($$ select public.intake_item(%L, 'SHAAAAAA', %L, 'oversized', 'Trunk', 'TMAAAAAA') $$, pg_temp.id('trunk'), :maya),
  'sending it twice');
select is(pg_temp.rents('trunk'), '1 of 1 on T-1', 'is one rental');
select lives_ok(format($$ select public.intake_item(%L, 'SHAAAAAA', %L, 'large', 'Amp', 'TMBBBBBB') $$, pg_temp.id('amp'), :jordan),
  'another customer''s thing can share the shelf');
select is(pg_temp.rents('amp'), '1 of 1 on T-1', 'with a rental of its own');
select is(public.lookup_label('SHAAAAAA') ->> 'owner_name', null, 'nobody rents the shelf');
select is((public.lookup_label('SHAAAAAA') ->> 'item_count')::int, 2, 'which holds both');

-- What it costs ------------------------------------------------------------------------------------
select tests.reset_role();
update public.rentals set started_at = now() - interval '3 months' where item_id = pg_temp.id('trunk');
select tests.act_as(:maya);
select is((public.bill_preview() ->> 'shelf_things')::int, 1, 'the bill counts it');
select is((public.bill_preview() ->> 'shelf_price')::int, 1500, 'at $15');
create temporary table before on commit drop as select (public.bill_preview() ->> 'storage')::int as storage;
select tests.act_as(:admin);
select lives_ok($$ update public.settings set shelf_price_cents = 2000 $$, 'an admin changes the price');
select tests.act_as(:maya);
select is((public.bill_preview() ->> 'storage')::int - (select storage from before), 500, 'and only the thing on the shelf costs more');
select is((select count(*)::int from public.rentals where item_id is not null), 1, 'she sees her own rental only');
select tests.reset_role();
select private.build_statement(:maya, (date_trunc('month', now() at time zone 'America/Vancouver') - interval '1 month')::date);
select is((select array_agg(amount) from public.ledger_entries where customer_id = :maya and type = 'storage'
  and description like 'Storage: Trunk on shelf T-1, %'), array[2000], 'the statement names the thing and its shelf');

-- Moving -------------------------------------------------------------------------------------------
select tests.act_as(:staff);
select lives_ok(format($$ select public.move_item(%L, %L) $$, pg_temp.id('trunk'), pg_temp.id('T-2')), 'to another shelf');
select is(pg_temp.rents('trunk'), '1 of 1 on T-2', 'the same rental goes along');
select throws_ok(format($$ select public.move_item(%L, %L) $$, pg_temp.id('trunk'), pg_temp.id('T-bin')), '22023',
  'Oversized items go in a locker or in a spot, not in a bin', 'it still does not fit in a bin');
select public.move_item(pg_temp.id('trunk'), pg_temp.id('T-front'));
select is(pg_temp.rents('trunk'), '0 of 1 on -', 'the front pick shelf costs nothing');
select public.move_item(pg_temp.id('trunk'), pg_temp.id('T-1'));
select is(pg_temp.rents('trunk'), '1 of 1 on T-1', 'back the same day, the same rental carries on');
select public.move_item(pg_temp.id('trunk'), pg_temp.id('T-spot'));
select is(pg_temp.rents('trunk'), '0 of 1 on -', 'on a floor spot it stops');
select is((select kind::text from public.rentals where location_id = pg_temp.id('T-spot') and ended_at is null), 'oversized',
  'and the spot is paid for instead');
select is(pg_temp.rents('amp'), '1 of 1 on T-1', 'the other thing on the shelf is left alone');

-- From a pickup ----------------------------------------------------------------------------------
select tests.reset_role();
select private.create_item(:maya, 'in_transit', null, 'large', 'Crate', pg_temp.id('crate'));
select tests.act_as(:staff);
select public.bind_label('TMCCCCCC', 'item', pg_temp.id('crate'));
select lives_ok($$ select public.receive_item('SHBBBBBB', 'TMCCCCCC') $$, 'an arriving thing goes straight onto a shelf');
select is((select status::text from public.items where id = pg_temp.id('crate')), 'stored', 'and is stored');
select is(pg_temp.rents('crate'), '1 of 1 on T-2', 'and paid for');

-- Leaving --------------------------------------------------------------------------------------------
select tests.act_as(:maya);
select lives_ok(format($$ select public.bring_home(%L) $$, pg_temp.id('crate')), 'she asks for it back');
select lives_ok(format($$ select public.book_collection(gen_random_uuid(),
  (select id from public.collection_windows where site_id = '10000000-0000-4000-a000-000000000002' and starts_at > now() order by starts_at limit 1),
  array[%L]::uuid[]) $$, pg_temp.id('crate')), 'and books a time');
select tests.act_as(:staff);
create function pg_temp.pulled(p uuid) returns boolean language sql as $$
  select l.pulled from public.collection_windows w, lateral public.pick_list(w.site_id, (w.starts_at at time zone 'America/Vancouver')::date) l
  where l.item_id = p limit 1 $$;
select is(pg_temp.pulled(pg_temp.id('crate')), false, 'it is still to be pulled');
select is(pg_temp.rents('crate'), '1 of 1 on T-2', 'and paid for until it is');
select lives_ok(format($$ select public.pull_item(%L, 'SHDDDDDD') $$, pg_temp.id('crate')), 'staff put it on the collection shelf');
select is(pg_temp.rents('crate'), '0 of 1 on -', 'where it costs nothing');
select is(pg_temp.pulled(pg_temp.id('crate')), true, 'and the pick list says so');

-- Sold while it stands on a shelf.
select tests.reset_role();
select set_config('storage.transition', 'on', true);
update public.items set status = 'for_sale' where id = pg_temp.id('amp');
update public.items set status = 'sold' where id = pg_temp.id('amp');
select set_config('storage.transition', '', true);
insert into public.orders (id, item_id, channel, buyer_name, buyer_email, sale_price, return_window_days, status)
values ('00000000-0000-4000-a000-0000000000f1', pg_temp.id('amp'), 'storefront', 'Bo Buyer', 'bo@storage.test', 5000, 14, 'paid');
insert into public.collection_bookings (id, window_id, order_id) select '00000000-0000-4000-a000-0000000000f2', id, '00000000-0000-4000-a000-0000000000f1'
  from public.collection_windows where site_id = '10000000-0000-4000-a000-000000000002' and starts_at > now() order by starts_at limit 1;
insert into public.collection_booking_items (booking_id, item_id) values ('00000000-0000-4000-a000-0000000000f2', pg_temp.id('amp'));
select tests.act_as(:staff);
select is(pg_temp.pulled(pg_temp.id('amp')), false, 'a sold thing on its own shelf is not pulled yet');
select public.pull_item(pg_temp.id('amp'), 'SHAAAAAA');
select is(pg_temp.pulled(pg_temp.id('amp')) and pg_temp.rents('amp') = '0 of 1 on -', true, 'pulling it on that same shelf ends its rental');

-- A thing without a label of its own is asked for one, as on a spot.
select throws_ok(format($$ select public.move_item(%L, %L) $$,
  (select i.id from public.items i join public.locations l on l.id = i.location_id and l.kind = 'bin'
   where i.label_id is null and i.status = 'stored' limit 1), pg_temp.id('T-1')), 'P0001', null, 'out of a bin it needs its own label');

select * from finish();
rollback;
