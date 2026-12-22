-- Phase 1: who can see and change inventory.
begin;
select plan(13);

\set staff '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya  '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

select set_config('storage.item_write', 'on', true);
create temporary table t (k text primary key, id uuid) on commit drop;
grant all on t to authenticated;
insert into t values
  ('m1', private.create_item(:maya, 'stored', (select id from public.locations where name = 'B-05'), 'small', 'Tent')),
  ('j1', private.create_item(:jordan, 'stored', (select id from public.locations where name = 'B-06'), 'small', 'Books'));
select set_config('storage.item_write', '', true);
insert into public.labels (code) values ('QQQQQQQQ');

select tests.act_as(:maya);
select is((select count(*)::int from public.items where owner_id <> '00000000-0000-4000-a000-000000000011'), 0,
  'a customer sees only their own items');
select is((select count(*)::int from public.items where id in (select id from t)), 1, 'including the new one');
select is((select count(*)::int from public.scan_events e join public.items i on i.id = e.item_id
  where i.owner_id <> '00000000-0000-4000-a000-000000000011'), 0, 'and only their own items'' history');
select set_eq($$ select id from public.locations $$,
  $$ select distinct location_id from public.items $$, 'and only the locations that hold their items');
select is_empty($$ select * from public.labels $$, 'customers cannot list labels');
select throws_ok($$ select public.create_label_batch(5) $$, '42501', null, 'customers cannot make labels');
select throws_ok($$ select public.scan_item_into_bin('QQQQQQQQ', (select id from t where k = 'm1')) $$,
  '42501', null, 'customers cannot scan');
select results_eq(
  $$ with u as (update public.items set title = 'x' returning 1) select count(*)::int from u $$,
  array[0], 'customers cannot edit items directly');
select is((public.lookup_label('QQQQQQQQ') ->> 'bound')::boolean, false,
  'customers learn only whether a label is in use');
select is((select bin_price_cents from public.settings), 1500, 'customers can read prices');
update public.settings set bin_price_cents = 1;
select is((select bin_price_cents from public.settings), 1500, 'customers cannot change settings');

select tests.act_as(:staff);
select is((select count(*)::int from public.items where id in (select id from t)), 2, 'staff see every item');
select lives_ok($$ select public.create_label_batch(3) $$, 'staff can generate labels');

select * from finish();
rollback;
