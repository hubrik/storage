-- Staff and drivers work at the sites they are given. Olga works at another site than all the seeded
-- things: she reads nothing there, and every function refuses her.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set olga   '''00000000-0000-4000-a000-0000000000f1'''
\set otto   '''00000000-0000-4000-a000-0000000000f2'''
\set cara   '''00000000-0000-4000-a000-0000000000f3'''
\set nelson '''10000000-0000-4000-a000-000000000002'''
\set other  '''12000000-0000-4000-a000-000000000002'''
\set oshelf '''12000000-0000-4000-a000-000000000004'''
\set obin   '''12000000-0000-4000-a000-000000000005'''
\set pickup '''30000000-0000-4000-a000-0000000000aa'''

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email,
  jsonb_build_object('role', u.role), jsonb_build_object('full_name', u.name), now(), now()
from (values (:olga, 'olga@storage.test', 'staff', 'Olga Other'), (:otto, 'otto@storage.test', 'driver', 'Otto Other'),
  (:cara, 'cara@storage.test', 'customer', 'Cara Other')) u (id, email, role, name);

insert into public.locations (id, parent_id, kind, name) values
  ('12000000-0000-4000-a000-000000000001', null, 'region', 'Elsewhere'),
  (:other, '12000000-0000-4000-a000-000000000001', 'site', 'Other unit'),
  ('12000000-0000-4000-a000-000000000003', :other, 'locker', 'Locker X'),
  (:oshelf, '12000000-0000-4000-a000-000000000003', 'shelf', 'X1'),
  (:obin, :oshelf, 'bin', 'X-01'),
  ('12000000-0000-4000-a000-000000000007', :oshelf, 'bin', 'X-03'),
  ('12000000-0000-4000-a000-000000000006', :other, 'floor', 'Ground');
update public.locations set timezone = 'America/Vancouver', pickup_weekdays = '{6}', pickup_notice_days = 0 where id = :other;

-- Labels: NEB on Nelson's bin and shelf, NET on a thing there, XB and XS at the other site, FREE on nothing.
insert into public.labels (code) values ('PKNEB222'), ('PKNES222'), ('PKNET222'), ('PKXBB222'), ('PKXSS222'), ('PKXBE222'), ('PKNBE222'), ('PKFREE22'), ('PKFREE23');
create temporary table ids (k text primary key, id uuid) on commit drop;
grant all on ids to authenticated;
insert into ids
select 'tent', id from public.items where title = '4-person tent'
union all select 'bike', id from public.items where title = 'Kids'' bike'
union all select 'board', id from public.items where title = 'Snowboard and bindings'
union all select 'paddles', id from public.items where title = 'Kayak paddles'
union all select 'games', id from public.items where title = 'Board games'
union all select 'nbin', location_id from public.items where title = '4-person tent'
union all select 'mixer', id from public.items where title = 'Stand mixer'
union all select 'books', id from public.items where title = 'Box of books'
union all select 'nempty', id from public.locations where name = 'B-01'
union all select 'nshelf', '10000000-0000-4000-a000-0000000000b1'::uuid
union all select 'nlocker', '10000000-0000-4000-a000-0000000000b0'::uuid
union all select 'window', (select id from public.collection_windows where site_id = :nelson order by starts_at limit 1);
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select id from ids where k = p_k $$;
grant execute on function pg_temp.id(text) to authenticated;

-- Something of every kind at Nelson.
select tests.act_as(:staff);
select public.bind_label('PKNEB222', 'bin', pg_temp.id('nbin'));
select public.bind_label('PKNES222', 'shelf', pg_temp.id('nshelf'));
select public.bind_label('PKNBE222', 'bin', pg_temp.id('nempty'));
select public.bind_label('PKNET222', 'item', pg_temp.id('tent'));
insert into public.item_photos (item_id, storage_path, kind)
values (pg_temp.id('tent'), pg_temp.id('tent')::text || '/a.jpg', 'intake');
select tests.reset_role();
insert into storage.objects (bucket_id, name) values ('item-photos', pg_temp.id('tent')::text || '/a.jpg');
insert into public.profile_emails (profile_id, email) values (:maya, 'maya.two@storage.test');
insert into public.feedback (id, customer_id, message, screen) values ('fb000000-0000-4000-a000-000000000001', :maya, 'Hello there', 'home');
insert into public.item_questions (id, item_id, question, asker_email)
values ('9a000000-0000-4000-a000-000000000001', pg_temp.id('bike'), 'Does it have gears?', 'b@x.test');
insert into public.listings (id, item_id, channel, goal, status)
values ('1f000000-0000-4000-a000-000000000001', pg_temp.id('bike'), 'facebook', 'listed', 'pending')
on conflict (item_id, channel) do update set id = excluded.id, goal = 'listed', status = 'pending', url = null;
insert into public.orders (item_id, channel, sale_price, buyer_name, return_window_days) values (pg_temp.id('games'), 'facebook', 500, 'Bo Buyer', 3);
insert into public.collection_bookings (id, window_id, customer_id) values ('cb000000-0000-4000-a000-000000000001', pg_temp.id('window'), :maya);
insert into public.collection_booking_items (booking_id, item_id) values ('cb000000-0000-4000-a000-000000000001', pg_temp.id('tent')),
  ('cb000000-0000-4000-a000-000000000001', pg_temp.id('mixer'));
select private.transition_item(pg_temp.id('mixer'), 'return_requested');
insert into public.deliveries (id, site_id, customer_id, delivery_date, address, price_cents)
values ('33000000-0000-4000-a000-000000000001', :nelson, :maya, current_date, '1 Baker St', 2000);
insert into public.delivery_bins (delivery_id, location_id, name) values ('33000000-0000-4000-a000-000000000001', pg_temp.id('nbin'), 'B');
insert into public.delivery_items (delivery_id, item_id, location_id)
select '33000000-0000-4000-a000-000000000001', pg_temp.id('tent'), pg_temp.id('nbin');

-- Giving people their sites ---------------------------------------------------------------------
select tests.act_as(:olga);
select is((select count(*)::int from public.locations where kind <> 'region'), 0, 'someone new on the team sees no site');
select throws_ok($$ select public.set_staff_sites(auth.uid(), array['10000000-0000-4000-a000-000000000002'::uuid]) $$, '42501', null,
  'and does not give themselves one');
select throws_ok($$ insert into public.site_members (site_id, profile_id) values ('10000000-0000-4000-a000-000000000002', auth.uid()) $$,
  '42501', null, 'in any way');
select tests.act_as(:admin);
select throws_ok(format($$ select public.set_staff_sites(%L, array[%L::uuid]) $$, :olga, :oshelf), '22023', null, 'only a site');
select throws_ok(format($$ select public.set_staff_sites(%L, array[%L::uuid]) $$, :maya, :other), 'P0002', null, 'only the team');
select lives_ok(format($$ select public.set_staff_sites(%L, array[%L::uuid]) $$, :olga, :other), 'an admin gives a site');
select lives_ok(format($$ select public.set_staff_job(%L, 'driver', %L, current_date) $$, :otto, :other), 'or sets a usual site');
select is((select array_agg(site_id) from public.site_members where profile_id = :otto), array[:other::uuid], 'which is one of theirs');
select is((select note from public.access_log where subject_id = :olga), 'Now works at Other unit', 'the log keeps it');

select tests.act_as(:olga);
select is(public.bind_label('PKXBB222', 'bin', :obin)::text is not null, true, 'Olga labels a bin at her site');
select public.bind_label('PKXSS222', 'shelf', :oshelf);
select public.bind_label('PKXBE222', 'bin', '12000000-0000-4000-a000-000000000007');
select is((public.intake_item('17000000-0000-4000-a000-000000000001', 'PKXBB222', :cara, 'small', 'Lamp')).status::text, 'stored',
  'takes a thing in from a customer who is new to the site');
select is((select array_agg(title) from public.items), array['Lamp'], 'and sees that thing only');

-- Reading: every table --------------------------------------------------------------------------
-- What Olga sees anywhere, as rows of each table, without a list of tables to keep up to date.
create function pg_temp.visible() returns table (t text, n bigint) language plpgsql as $$
declare v_t text;
begin
  for v_t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    and c.relname not like 'storefront\_%' and has_table_privilege('authenticated', c.oid, 'select') loop
    return query execute format('select %L::text, count(*) from public.%I', v_t, v_t);
  end loop;
end $$;
grant execute on function pg_temp.visible() to authenticated;
select results_eq($$ select t, n::int from pg_temp.visible()
  where n > 0 and t not in ('categories', 'category_kinds', 'legal_documents', 'settings', 'marketplaces', 'collection_windows', 'label_batches', 'labels') order by t $$,
  $$ values ('inventory', 1), ('items', 1), ('locations', 8), ('profiles', 4), ('rentals', 1),
    ('scan_events', 5), ('site_members', 1), ('staff_members', 1) $$,
  'at her site: one thing, its bin, its owner and her colleagues');
select set_eq($$ select full_name from public.profiles $$, array['Olga Other', 'Otto Other', 'Cara Other', 'Avery Admin'],
  'not Nelson''s customers or staff');
select set_eq($$ select name from public.locations $$, array['Kootenays', 'Elsewhere', 'Other unit', 'Locker X', 'X1', 'X-01', 'X-03', 'Ground'],
  'nor its places');
select set_eq($$ select code from public.labels where target_id is not null $$, array['PKXBB222', 'PKXSS222', 'PKXBE222'], 'or its labels');
select ok(exists (select 1 from public.labels where code = 'PKFREE22'), 'labels on nothing are for everyone');
select is((select count(*)::int from storage.objects where bucket_id = 'item-photos'), 0, 'no photos of Nelson''s things');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('item-photos', %L) $$, pg_temp.id('tent')::text || '/b.jpg'),
  '42501', null, 'and she adds none');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('listing-photos', %L) $$, pg_temp.id('bike')::text || '/b.jpg'),
  '42501', null, 'in the shop either');
select throws_ok(format($$ insert into public.item_photos (item_id, storage_path, kind) values (%1$L, %1$L || '/b.jpg', 'intake') $$, pg_temp.id('tent')),
  '42501', null, 'not on a thing');
select is(public.site_map(:nelson), '[]'::jsonb, 'Nelson''s map is empty');
select is(jsonb_array_length(public.site_map(:other)), 6, 'her own is not');
select is(public.lookup_label('PKNET222') - 'code', '{"found": true, "bound": true}'::jsonb, 'a label of Nelson''s says only that it is in use');
select is(public.lookup_label('PKNEB222') - 'code', '{"found": true, "bound": true}'::jsonb, 'a bin''s too');
select is(public.lookup_label('PKXBB222') ->> 'location_name', 'X-01', 'her own say what they are on');
select ok(public.item_site(pg_temp.id('tent')) is null, 'she cannot ask where a thing is');
select is(public.delivery_stops(current_date), '[]'::jsonb, 'or whom we deliver to');
select is((select count(*)::int from public.collection_slots(pg_temp.id('tent'))), 0, 'or when it can be collected');

-- Changing: directly ----------------------------------------------------------------------------
select results_eq(format($$ with u as (update public.items set title = 'X' where id = %L returning 1) select count(*)::int from u $$, pg_temp.id('tent')),
  array[0], 'she cannot rename a thing');
select results_eq(format($$ with u as (update public.locations set name = 'X' where id = %L returning 1) select count(*)::int from u $$, :nelson),
  array[0], 'or the site');
select throws_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'bin', 'X') $$, pg_temp.id('nshelf')), '42501', null, 'or add a bin there');
select throws_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, pg_temp.id('nshelf')), '42501', null, 'or measure one');
select throws_ok(format($$ select public.set_place_photo(%L) $$, pg_temp.id('nshelf')), '42501', null, 'or take its picture off');
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('place-photos', %L || '/a.jpg') $$, pg_temp.id('nshelf')), '42501', null, 'or send one');
select lives_ok(format($$ select public.set_place_size(%L, 24, 18, 12) $$, :obin), 'but she measures one of hers');
select throws_ok(format($$ update public.locations set parent_id = %L where id = %L $$, pg_temp.id('nshelf'), :obin), '42501', null, 'or push one of hers in');
select throws_ok($$ insert into public.locations (parent_id, kind, name) values ('12000000-0000-4000-a000-000000000001', 'site', 'Mine') $$, '42501', null, 'or open a site');
select lives_ok(format($$ insert into public.locations (parent_id, kind, name) values (%L, 'bin', 'X-02') $$, :oshelf), 'she adds one at her own');

-- Changing: every function a staff member can call ----------------------------------------------
select tests.reset_role();
create function pg_temp.refused(p_sql text, p_what text) returns text language plpgsql as $$
declare v_state text; v_message text;
begin
  execute p_sql;
  return fail(p_what || ': nothing was refused');
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
  return ok(v_message in ('That belongs to a site you do not work at', 'This pickup is not yours', 'No such feedback',
    'Only staff at their site can see another customer''s bill', 'This delivery is not yours', 'That is not your delivery'), p_what || ' (' || v_message || ')');
end $$;
create function pg_temp.fingerprint() returns text language sql security definer as $$
  select md5(concat(
    (select string_agg(i::text, '' order by id) from public.items i),
    (select string_agg(l::text, '' order by id) from public.locations l),
    (select string_agg(l::text, '' order by id) from public.labels l),
    (select string_agg(p::text, '' order by id) from public.pickups p),
    (select string_agg(b::text, '' order by id) from public.collection_bookings b),
    (select string_agg(d::text, '' order by id) from public.deliveries d),
    (select string_agg(l::text, '' order by id) from public.listings l),
    (select string_agg(q::text, '' order by id) from public.item_questions q),
    (select string_agg(o::text, '' order by id) from public.orders o),
    (select string_agg(f::text, '' order by id) from public.feedback f),
    (select count(*) from public.scan_events), (select count(*) from public.rentals),
    (select count(*) from public.ledger_entries), (select count(*) from public.emails)));
$$;
grant execute on function pg_temp.fingerprint(), pg_temp.refused(text, text) to authenticated;
create temporary table prints on commit drop as select pg_temp.fingerprint() as f;
grant select on prints to authenticated;

create temporary table calls (what text, q text) on commit drop;
grant select on calls to authenticated;
select tests.reset_role();
insert into calls
select what, replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(q,
  '{mixer}', quote_literal(pg_temp.id('mixer'))), '{books}', quote_literal(pg_temp.id('books'))), '{nempty}', quote_literal(pg_temp.id('nempty'))),
  '{tent}', quote_literal(pg_temp.id('tent'))), '{bike}', quote_literal(pg_temp.id('bike'))), '{board}', quote_literal(pg_temp.id('board'))),
  '{paddles}', quote_literal(pg_temp.id('paddles'))), '{nbin}', quote_literal(pg_temp.id('nbin'))),
  '{nshelf}', quote_literal(pg_temp.id('nshelf'))), '{nlocker}', quote_literal(pg_temp.id('nlocker')))
from (values
  ('bind_label to a bin', $q$ select public.bind_label('PKFREE22', 'bin', {nbin}) $q$),
  ('bind_label to a thing', $q$ select public.bind_label('PKFREE22', 'item', {tent}) $q$),
  ('bind_label that is already there', $q$ select public.bind_label('PKNEB222', 'bin', {nbin}) $q$),
  ('scan_item_into_bin, theirs into hers', $q$ select public.scan_item_into_bin('PKXBE222', {tent}) $q$),
  ('scan_item_into_bin, hers into theirs', $q$ select public.scan_item_into_bin('PKNBE222', '17000000-0000-4000-a000-000000000001') $q$),
  ('move_bin_to_shelf, theirs to hers', $q$ select public.move_bin_to_shelf('PKNEB222', 'PKXSS222') $q$),
  ('move_bin_to_shelf, hers to theirs', $q$ select public.move_bin_to_shelf('PKXBB222', 'PKNES222') $q$),
  ('receive_bin', $q$ select public.receive_bin('PKNEB222', 'PKXSS222') $q$),
  ('receive_item', $q$ select public.receive_item('PKXBB222', 'PKNET222') $q$),
  ('move_item, theirs to hers', $q$ select public.move_item({tent}, '12000000-0000-4000-a000-000000000007', null) $q$),
  ('move_item, hers to theirs', $q$ select public.move_item('17000000-0000-4000-a000-000000000001', {nempty}, null) $q$),
  ('intake_item into their bin', $q$ select public.intake_item(gen_random_uuid(), 'PKNEB222', '00000000-0000-4000-a000-000000000011', 'small', 'X') $q$),
  ('intake_item with an id that is there', $q$ select public.intake_item({tent}, 'PKXBB222', '00000000-0000-4000-a000-000000000011', 'small', 'X') $q$),
  ('pull_item', $q$ select public.pull_item({mixer}, 'PKXSS222', 'PKFREE22') $q$),
  ('handover_check', $q$ select public.handover_check('PKNET222') $q$),
  ('handover_unpaid', $q$ select public.handover_unpaid('PKNET222') $q$),
  ('hand_over', $q$ select public.hand_over('PKNET222') $q$),
  ('item_owner_unpaid', $q$ select public.item_owner_unpaid({tent}) $q$),
  ('bill_preview', $q$ select public.bill_preview('00000000-0000-4000-a000-000000000011') $q$),
  ('take_out_of_storage', $q$ select public.take_out_of_storage({books}, true) $q$),
  ('set_intake_make', $q$ select public.set_intake_make({tent}, 'A', 'B') $q$),
  ('set_thing_estimate', $q$ select public.set_thing_estimate({tent}, 100) $q$),
  ('set_thing_replacement', $q$ select public.set_thing_replacement({tent}, 100) $q$),
  ('set_thing_sorted', $q$ select public.set_thing_sorted({tent}, 'outdoors', 'camping') $q$),
  ('set_item_category', $q$ select public.set_item_category({tent}, 'outdoors', 'camping') $q$),
  ('list_item', $q$ select public.list_item({board}) $q$),
  ('save_listing_details', $q$ select public.save_listing_details({bike}, 'X', null, 'sports', null, 'good', null, null, null, null) $q$),
  ('answer_question', $q$ select public.answer_question('9a000000-0000-4000-a000-000000000001', 'Gears?', 'Yes') $q$),
  ('hide_question', $q$ select public.hide_question('9a000000-0000-4000-a000-000000000001') $q$),
  ('retry_listing', $q$ select public.retry_listing('1f000000-0000-4000-a000-000000000001') $q$),
  ('facebook_posted', $q$ select public.facebook_posted('1f000000-0000-4000-a000-000000000001', 'https://www.facebook.com/x') $q$),
  ('record_facebook_sale', $q$ select public.record_facebook_sale(gen_random_uuid(), {bike}, 500, 'B', null) $q$),
  ('handle_feedback', $q$ select public.handle_feedback('fb000000-0000-4000-a000-000000000001') $q$),
  ('assign_pickup', $q$ select public.assign_pickup('30000000-0000-4000-a000-0000000000aa', null) $q$),
  ('cancel_pickup', $q$ select public.cancel_pickup('30000000-0000-4000-a000-0000000000aa') $q$),
  ('cancel_collection', $q$ select public.cancel_collection('cb000000-0000-4000-a000-000000000001') $q$),
  ('door_scan', $q$ select public.door_scan('30000000-0000-4000-a000-0000000000aa', {paddles}, 'PKFREE22') $q$),
  ('load_bin', $q$ select public.load_bin(gen_random_uuid(), '30000000-0000-4000-a000-0000000000aa', 'PKFREE22', '[{"id":"17000000-0000-4000-a000-0000000000ff","title":"X"}]') $q$),
  ('sign_off_pickup', $q$ select public.sign_off_pickup('30000000-0000-4000-a000-0000000000aa', 'M', 1) $q$),
  ('reopen_pickup', $q$ select public.reopen_pickup('30000000-0000-4000-a000-0000000000aa') $q$),
  ('rename_pickup_thing', $q$ select public.rename_pickup_thing('30000000-0000-4000-a000-0000000000aa', {paddles}, 'X') $q$),
  ('remove_pickup_thing', $q$ select public.remove_pickup_thing('30000000-0000-4000-a000-0000000000aa', {paddles}) $q$),
  ('take_out_thing', $q$ select public.take_out_thing('30000000-0000-4000-a000-0000000000aa', {paddles}) $q$),
  ('set_pickup_thing_make', $q$ select public.set_pickup_thing_make('30000000-0000-4000-a000-0000000000aa', {paddles}, 'A', 'B') $q$),
  ('pick_list', $q$ select * from public.pick_list('10000000-0000-4000-a000-000000000002', current_date) $q$),
  ('save_map', $q$ select public.save_map('10000000-0000-4000-a000-000000000002', 100, 100, null, '[]') $q$),
  ('save_shelf', $q$ select public.save_shelf({nshelf}, 2, 2, '[]') $q$),
  ('set_floor', $q$ select public.set_floor({nlocker}, '10000000-0000-4000-a000-000000000002') $q$),
  ('assign_delivery', $q$ select public.assign_delivery('33000000-0000-4000-a000-000000000001', null) $q$),
  ('load_delivery_bin', $q$ select public.load_delivery_bin('33000000-0000-4000-a000-000000000001', 'PKNEB222') $q$),
  ('complete_delivery', $q$ select public.complete_delivery('33000000-0000-4000-a000-000000000001', 'M') $q$),
  ('cancel_delivery', $q$ select public.cancel_delivery('33000000-0000-4000-a000-000000000001') $q$),
  ('customer_team', $q$ select * from public.customer_team('00000000-0000-4000-a000-000000000011') $q$),
  ('log_customer_opened', $q$ select public.log_customer_opened('00000000-0000-4000-a000-000000000011') $q$)
) as c (what, q);
select tests.act_as(:olga);
select pg_temp.refused(q, what) from calls;
select is(pg_temp.fingerprint(), (select f from prints), 'and nothing changed');

-- Every function that asks for staff is in the list above, or here because it is about no site.
select tests.reset_role();
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
  where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
    and p.prosrc ~ 'is_staff|require_staff|require_plan_editor|works_pickup|thing_at_the_door|put_item'
    and not exists (select 1 from calls where q like '%public.' || p.proname || '(%')),
  array['collection_slots', 'create_label_batch', 'delivery_stops', 'facebook_done', 'item_site', 'lookup_label', 'put_back_item'],
  'no staff function is left out');
update public.listings set url = 'https://www.facebook.com/x' where id = '1f000000-0000-4000-a000-000000000001';
select tests.act_as(:olga);
select pg_temp.refused($$ select public.facebook_done('1f000000-0000-4000-a000-000000000001') $$, 'facebook_done');
select throws_ok(format($$ select public.put_back_item(%L, 'PKXBB222') $$, pg_temp.id('tent')), '22023', null, 'put_back_item, which says no before that');

-- Drivers ---------------------------------------------------------------------------------------
select tests.act_as(:admin);
select throws_ok(format($$ select public.assign_pickup(%L, %L) $$, :pickup, :otto), '22023',
  'That person does not work at the site of this pickup', 'a pickup goes to a driver of its site');
select lives_ok(format($$ select public.assign_pickup(%L, %L) $$, :pickup, :driver), 'such as Dee');
select tests.act_as(:otto);
select is((select count(*)::int from public.pickups), 0, 'Otto sees no pickup of Nelson''s');
select tests.act_as(:driver);
select is((select count(*)::int from public.pickups), 1, 'Dee sees it');
select is((select count(*)::int from public.items), 2, 'with its things');
select tests.act_as(:admin);
select lives_ok(format($$ select public.set_staff_sites(%L, array[%L::uuid]) $$, :driver, :other), 'when Dee moves to another site');
select ok((select driver_id is null from public.pickups where id = :pickup), 'the pickup needs a driver again');
select tests.reset_role();
update public.pickups set driver_id = :driver where id = :pickup;
select tests.act_as(:driver);
select is((select count(*)::int from public.pickups), 0, 'and even one left on their name is closed to them');
select is((select count(*)::int from public.items), 0, 'things too');
select pg_temp.refused(q, 'a driver of another site: ' || what) from calls
where what in ('door_scan', 'load_bin', 'sign_off_pickup', 'remove_pickup_thing', 'rename_pickup_thing');

-- The list of things a person sees says the same as the check made on each one --------------------
create function pg_temp.disagree(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.items i
  where (i.id in (select private.my_items()))
    is distinct from coalesce(private.item_work_site(i.id) in (select private.my_sites()), false);
  return v_count;
end;
$$;
select tests.reset_role();
select is(pg_temp.disagree(:staff), 0::bigint, 'for Sam');
select is(pg_temp.disagree(:olga), 0::bigint, 'and for Olga');

-- The people who do work there, and admins, go on as before -------------------------------------
select tests.act_as(:staff);
select is((select count(*)::int from public.items), 12, 'Sam sees Nelson''s things, and not the lamp');
select lives_ok(format($$ select public.move_item(%L, %L, null) $$, pg_temp.id('tent'), pg_temp.id('nbin')), 'and moves them');
select tests.act_as(:admin);
select is((select count(*)::int from public.items), 13, 'an admin sees both sites');
select lives_ok(format($$ select public.set_staff_sites(%L, array[%L, %L]::uuid[]) $$, :olga, :other, :nelson), 'Olga gets Nelson too');
select tests.act_as(:olga);
select is((select count(*)::int from public.items), 13, 'and sees both');

-- Leaving ---------------------------------------------------------------------------------------
select tests.act_as(:admin);
select lives_ok(format($$ select public.remove_staff(%L) $$, :olga), 'Olga leaves');
select is((select count(*)::int from public.site_members where profile_id = :olga), 0, 'and works at no site');
select tests.act_as(:olga);
select is((select count(*)::int from public.items), 0, 'so she sees nothing');

-- Customers -------------------------------------------------------------------------------------
select tests.act_as(:maya);
select is((select count(*)::int from public.items), 8, 'customers still see their own things, and only those');
select is((select count(*)::int from public.site_members), 0, 'and not who works where');

select * from finish();
rollback;
