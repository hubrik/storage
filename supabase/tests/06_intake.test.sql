-- Phase 2 checks: intake is idempotent (offline replays make no duplicates);
-- intake fees post to the ledger once per item.
begin;
select plan(17);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

-- Retire the seeded labels on the locations this test uses, then label them with known codes.
update public.labels set retired_at = now()
where target_id in (select id from public.locations where name in ('B-03', 'O-5', 'O-6'));
insert into public.labels (code, target_type, target_id, assigned_at)
select 'NBNAAAAA', 'bin', id, now() from public.locations where name = 'B-03';
insert into public.labels (code, target_type, target_id, assigned_at)
select 'NSPAAAAA', 'spot', id, now() from public.locations where name = 'O-5';
insert into public.labels (code, target_type, target_id, assigned_at)
select 'NSPBBBBB', 'spot', id, now() from public.locations where name = 'O-6';
insert into public.labels (code) values ('NTMAAAAA');

create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids values ('a', gen_random_uuid()), ('b', gen_random_uuid()), ('sofa', gen_random_uuid()), ('j', gen_random_uuid());

select tests.act_as(:staff);

select lives_ok($$ select public.intake_item((select id from ids where k = 'a'), 'NBNAAAAA',
  '00000000-0000-4000-a000-000000000011', 'small', 'Lamp') $$, 'staff take in an item');
select is((select status::text from public.items where id = (select id from ids where k = 'a')), 'stored',
  'the item is stored');
select is((select l.name from public.items i join public.locations l on l.id = i.location_id
  where i.id = (select id from ids where k = 'a')), 'B-03', 'in the scanned bin');

-- The offline queue replays the same call after the signal returns.
select lives_ok($$ select public.intake_item((select id from ids where k = 'a'), 'NBNAAAAA',
  '00000000-0000-4000-a000-000000000011', 'small', 'Lamp') $$, 'a replayed intake is accepted');
select is((select count(*)::int from public.items where id = (select id from ids where k = 'a')), 1,
  'and makes no duplicate item');
select is((select count(*)::int from public.scan_events where item_id = (select id from ids where k = 'a') and action = 'created'), 1,
  'nor a duplicate created event');
select throws_ok($$ select public.intake_item((select id from ids where k = 'a'), 'NBNAAAAA',
  '00000000-0000-4000-a000-000000000012', 'small', 'Lamp') $$, '23505', null,
  'an item id cannot be reused for another customer');

select tests.reset_role();
select is((select count(*)::int from public.ledger_entries
  where ref_id = (select id from ids where k = 'a') and type = 'intake'), 1, 'one intake fee for the item');
select is((select amount from public.ledger_entries where ref_id = (select id from ids where k = 'a')),
  (select intake_fee_cents from public.settings), 'at the price in settings');

-- A second item, with its own label
select tests.act_as(:staff);
select lives_ok($$ select public.intake_item((select id from ids where k = 'b'), 'NBNAAAAA',
  '00000000-0000-4000-a000-000000000011', 'medium', 'Drill', 'NTMAAAAA') $$, 'an item can get its own label at intake');
select is((select l.code from public.items i join public.labels l on l.id = i.label_id where i.id = (select id from ids where k = 'b')),
  'NTMAAAAA', 'and the label is bound to it');
select throws_ok($$ select public.intake_item((select id from ids where k = 'sofa'), 'NBNAAAAA',
  '00000000-0000-4000-a000-000000000011', 'oversized', 'Sofa') $$, '22023', null, 'oversized items are refused into a bin');
select lives_ok($$ select public.intake_item((select id from ids where k = 'sofa'), 'NSPAAAAA',
  '00000000-0000-4000-a000-000000000011', 'oversized', 'Sofa') $$, 'and accepted into a spot');
select tests.reset_role();
select is((select kind::text from public.rentals where location_id = (select id from public.locations where name = 'O-5') and ended_at is null),
  'oversized', 'the spot opens an oversized rental');

-- Selling and withdrawing does not charge intake again.
select private.transition_item((select id from ids where k = 'a'), 'for_sale');
select private.transition_item((select id from ids where k = 'a'), 'stored');
select is((select count(*)::int from public.ledger_entries where ref_id = (select id from ids where k = 'a') and type = 'intake'), 1,
  'returning to stored does not charge intake twice');

-- Waived households pay no intake.
update public.profiles set intake_fee_waived = true where id = :jordan;
select tests.act_as(:staff);
select public.intake_item((select id from ids where k = 'j'), 'NSPBBBBB', :jordan, 'oversized', 'Canoe');
select tests.reset_role();
select is((select count(*)::int from public.ledger_entries where ref_id = (select id from ids where k = 'j')), 0,
  'no intake fee for a waived household');

-- Customers cannot write to the ledger or change their waiver.
select tests.act_as(:maya);
select throws_ok($$ update public.profiles set intake_fee_waived = true where id = '00000000-0000-4000-a000-000000000011' $$,
  '42501', null, 'customers cannot waive their own intake fee');

select * from finish();
rollback;
