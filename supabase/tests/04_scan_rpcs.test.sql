-- Phase 1 check: scan RPCs; moving a bin moves its items; every change writes a scan event.
begin;
select plan(24);

\set staff '''00000000-0000-4000-a000-000000000002'''
\set maya  '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

-- Fixtures: labels with known codes, bound below through the RPCs.
insert into public.labels (code) values ('BNAAAAAA'), ('BNBBBBBB'), ('SHAAAAAA'), ('SHBBBBBB'),
  ('TMAAAAAA'), ('TMBBBBBB'), ('XXXXXXXX'), ('SPAAAAAA');

-- Two in-transit items for Maya, one for Jordan.
select set_config('storage.item_write', 'on', true);
create temporary table t (k text primary key, id uuid) on commit drop;
grant all on t to authenticated;
insert into t values
  ('m1', private.create_item(:maya, 'in_transit', null, 'small', 'Tent')),
  ('m2', private.create_item(:maya, 'in_transit', null, 'medium', 'Mixer')),
  ('j1', private.create_item(:jordan, 'in_transit', null, 'small', 'Books')),
  ('kayak', private.create_item(:maya, 'in_transit', null, 'oversized', 'Kayak'));
select set_config('storage.item_write', '', true);
insert into t select 'binA', id from public.locations where name = 'B-01';
insert into t select 'binB', id from public.locations where name = 'B-02';
insert into t select 'shelfB2', id from public.locations where name = 'B2';
insert into t select 'shelfC3', id from public.locations where name = 'C3';
insert into t select 'front', id from public.locations where name = 'A1 front pick';
insert into t select 'spot', id from public.locations where name = 'O-1';

select tests.act_as(:staff);

-- Binding labels
select lives_ok($$ select public.bind_label('bnaaaaaa', 'bin', (select id from t where k = 'binA')) $$,
  'staff bind a label to a bin (codes are case-insensitive)');
select lives_ok($$ select public.bind_label('https://storage.example/l/BNBBBBBB', 'bin', (select id from t where k = 'binB')) $$,
  'a scanned URL works as well as a bare code');
select lives_ok($$ select public.bind_label('SHAAAAAA', 'shelf', (select id from t where k = 'shelfB2')) $$, 'bind a shelf label');
select lives_ok($$ select public.bind_label('SHBBBBBB', 'shelf', (select id from t where k = 'shelfC3')) $$, 'bind another shelf label');
select throws_ok($$ select public.bind_label('BNAAAAAA', 'bin', (select id from t where k = 'binB')) $$,
  '23505', null, 'a used label cannot be bound to something else');
select throws_ok($$ select public.bind_label('XXXXXXXX', 'bin', (select id from t where k = 'shelfB2')) $$,
  '22023', null, 'a bin label cannot go on a shelf');
select is((select count(*)::int from public.scan_events e join public.labels l on l.id = e.label_id
  where e.action = 'label_bound' and l.code in ('BNAAAAAA', 'BNBBBBBB', 'SHAAAAAA', 'SHBBBBBB')), 4,
  'each bind wrote a scan event');

-- Scanning items into a bin
select lives_ok($$ select public.scan_item_into_bin('BNAAAAAA', (select id from t where k = 'm1')) $$,
  'scan an item into a bin');
select is((select status::text from public.items where id = (select id from t where k = 'm1')), 'stored',
  'an in-transit item becomes stored when scanned into a bin');
select is((select location_id from public.items where id = (select id from t where k = 'm1')),
  (select id from t where k = 'binA'), 'and its location is the bin');
select is((select count(*)::int from public.rentals where location_id = (select id from t where k = 'binA') and ended_at is null),
  1, 'the first item opens a rental on the bin');
select lives_ok($$ select public.scan_item_into_bin('BNAAAAAA', (select id from t where k = 'm2')) $$,
  'a second item of the same customer joins the bin');
select is((select count(*)::int from public.rentals where location_id = (select id from t where k = 'binA')),
  1, 'without a second rental');
select throws_ok($$ select public.scan_item_into_bin('BNAAAAAA', (select id from t where k = 'j1')) $$,
  '23514', null, 'another customer''s item cannot share the bin');
select throws_ok($$ select public.scan_item_into_bin('BNAAAAAA', (select id from t where k = 'kayak')) $$,
  '22023', null, 'an oversized item cannot go in a bin');
select throws_ok($$ select public.scan_item_into_bin('SHAAAAAA', (select id from t where k = 'm1')) $$,
  '22023', null, 'scanning a shelf label first is refused');

-- Moving a bin moves its items
select is(public.move_bin_to_shelf('BNAAAAAA', 'SHBBBBBB'), 2, 'moving a bin reports both items');
select is((select parent_id from public.locations where id = (select id from t where k = 'binA')),
  (select id from t where k = 'shelfC3'), 'the bin is on the new shelf');
select is(
  (select count(*)::int from public.items i join public.locations b on b.id = i.location_id
   where b.parent_id = (select id from t where k = 'shelfC3') and i.id in (select id from t)),
  2, 'and both items are now on that shelf, through the bin');
select is((select count(*)::int from public.scan_events where action = 'moved_with_bin' and item_id in (select id from t)), 2,
  'each item got a moved_with_bin scan event');

-- A small item leaving its bin alone needs its own label
select throws_ok($$ select public.move_item((select id from t where k = 'm1'), (select id from t where k = 'front')) $$,
  'P0001', 'This item shares its bin label. Scan a new label for it.', 'leaving the bin without a label is refused');
select lives_ok($$ select public.move_item((select id from t where k = 'm1'), (select id from t where k = 'front'), 'TMAAAAAA') $$,
  'with a new label the item moves to the front pick shelf');
select is((select l.code from public.items i join public.labels l on l.id = i.label_id where i.id = (select id from t where k = 'm1')),
  'TMAAAAAA', 'and the new label is bound to it');

-- Oversized items go to a spot through move_item
select lives_ok($$ select public.move_item((select id from t where k = 'kayak'), (select id from t where k = 'spot'), 'SPAAAAAA') $$,
  'an oversized item is stored in a spot');

select * from finish();
rollback;
