-- Gaps found in staging testing: the return period reaches the shop and the receipt, regions
-- cannot share a name, staff can keep door photos, and labels go on bins and shelves.
begin;
select plan(14);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''

insert into public.labels (code) values ('PKA88888'), ('PKA99999');
create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'shelf', id from public.locations where name = 'B1' and kind = 'shelf';

-- The return period ---------------------------------------------------------------------------
update public.settings set return_window_days = 1;
set local role anon;
select is((select return_window_days from public.storefront_settings), 1, 'a shop visitor can read the return period');
select throws_ok($$ update public.storefront_settings set return_window_days = 99 $$, '42501', null, 'but not change it');
select throws_ok($$ select * from public.settings $$, '42501', null, 'or read any other setting');
reset role;
select is(private.days_text(14), '14 days', 'several days');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.record_storefront_payment('cs_gap', 'pi_gap', (select id from ids where k = 'board'), 22000,
  gen_random_uuid(), 'Ann Buyer', 'ann@gap.test', null);
select is((select count(*)::int from public.emails where to_email = 'ann@gap.test'
  and body like '%You can return it within 1 day of collecting it for a full refund.%'), 1, 'the receipt says 1 day');
select set_config('request.jwt.claims', '', true);

-- Regions -------------------------------------------------------------------------------------
select tests.act_as('00000000-0000-4000-a000-000000000001');
select lives_ok($$ insert into public.locations (kind, name) values ('region', 'Gap region') $$,
  'an admin can add a region with nothing above it');
select throws_ok($$ insert into public.locations (kind, name) values ('region', 'Gap region') $$,
  '23505', null, 'but not two with one name');
select tests.act_as(:staff);

-- Labels on places ----------------------------------------------------------------------------
select lives_ok(format($$ select public.bind_label('PKA88888', 'shelf', %L) $$, (select id from ids where k = 'shelf')),
  'staff put a blank label on a shelf');
select is((select array_agg(code) from public.labels where target_id = (select id from ids where k = 'shelf')
  and retired_at is null), array['PKA88888'], 'it is now the shelf''s only live label');
select throws_ok(format($$ select public.bind_label('PKA88888', 'bin', %L) $$,
  (select id from public.locations where kind = 'bin' limit 1)), '23505', null, 'a used label is refused');

-- Photos --------------------------------------------------------------------------------------
select lives_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%1$L, %1$L || '/door.jpg', 'door_verification') $$,
  (select id from ids where k = 'board')), 'staff doing a pickup keep a door photo');
select lives_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%1$L, %1$L || '/in.jpg', 'intake') $$,
  (select id from ids where k = 'board')), 'and add a photo when it arrives');
select tests.act_as(:maya);
select throws_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%1$L, %1$L || '/no.jpg', 'door_verification') $$,
  (select id from ids where k = 'board')), '42501', null, 'a customer cannot add a door photo');
select throws_ok(format($$ select public.bind_label('PKA99999', 'shelf', %L) $$, (select id from ids where k = 'shelf')),
  '42501', null, 'or label a shelf');

select * from finish();
rollback;
