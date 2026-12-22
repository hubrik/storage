-- Phase 8 review: a buyer returns a collected thing inside the return window. The buyer is
-- refunded, the owner's credit and the commission are reversed, the thing is stored again for its
-- owner (without a label, ready for a new one), and the owner is told. After the window, no return.
begin;
select plan(21);

\set staff '''00000000-0000-4000-a000-000000000002'''
\set maya  '''00000000-0000-4000-a000-000000000011'''
\set win   '''40000000-0000-4000-a000-0000000000f2'''

create temporary table ids (k text primary key, id uuid, code text) on commit drop;
grant all on ids to authenticated, anon;
insert into ids
select 'bike', id, null from public.items where title = 'Kids'' bike'
union all select 'buyer', gen_random_uuid(), null;
insert into ids
select 'collect_shelf', l.id, lb.code from public.locations l
join public.labels lb on lb.target_id = l.id and lb.retired_at is null
where l.name = 'A2 collection';
insert into public.labels (code) values ('PKR77777');

select ok(exists (select 1 from private.item_transitions where from_status = 'handed_over' and to_status = 'stored'),
  'a collected thing can go back into storage');

-- The bike is bought, collected and handed over.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select public.record_storefront_payment('cs_r', 'pi_r', (select id from ids where k = 'bike'), 6000,
  (select id from ids where k = 'buyer'), 'Ray Buyer', 'ray@buyer.test', null);
insert into public.collection_windows (id, site_id, starts_at, ends_at, capacity)
values (:win, '10000000-0000-4000-a000-000000000002', now() + interval '2 days', now() + interval '2 days 2 hours', 1);
select public.book_buyer_collection((select id from ids where k = 'buyer'), :win);
select set_config('request.jwt.claims', '', true);
select tests.act_as(:staff);
select public.pull_item((select id from ids where k = 'bike'), (select code from ids where k = 'collect_shelf'), 'PKR77777');
select lives_ok($$ select public.hand_over('PKR77777') $$, 'the buyer collects the bike');
select tests.reset_role();

-- Staff cannot take it back themselves: only the order service (which refunds first) can.
select tests.act_as(:staff);
select throws_ok(format($$ select public.cancel_order(%L, 're_r', 'x') $$,
  (select id from public.orders where item_id = (select id from ids where k = 'bike') and status = 'handed_over')),
  '42501', null, 'staff cannot reverse a sale without a refund');
select tests.reset_role();

-- Inside the window the buyer brings it back.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
create temporary table returned on commit drop as
select * from public.cancel_order(
  (select id from public.orders where item_id = (select id from ids where k = 'bike') and status = 'handed_over'),
  're_r', 'Too small');
select is((select status::text from returned), 'refunded', 'the order is refunded');
select ok((select returned_at is not null from returned), 'and marked as returned');
select is((select status::text from public.items where id = (select id from ids where k = 'bike')), 'stored',
  'the bike is stored again for Maya');
select is((select label_id from public.items where id = (select id from ids where k = 'bike')), null,
  'without a label: staff give it a new one');
select is((select coalesce(sum(amount), 0)::int from public.ledger_entries where ref_id = (select id from returned)), 0,
  'Maya''s credit and the commission are reversed');
select is((select count(distinct available_at)::int from public.ledger_entries where ref_id = (select id from returned)), 1,
  'from the same day as the sale, so a refunded sale is not money on its way');
select is((select pending_credit from private.payout_position(:maya)), (select greatest(-coalesce(sum(amount), 0), 0)::int
  from public.ledger_entries where customer_id = :maya and available_at > now()
  and ref_id is distinct from (select id from returned)), 'Maya''s pending credit leaves the bike out');
select is((select next_available_at from private.payout_position(:maya)), (select min(available_at)
  from public.ledger_entries where customer_id = :maya and available_at > now() and amount < 0
  and ref_id is distinct from (select id from returned)), 'nor is its date the next one to wait for');
select ok(exists (select 1 from public.scan_events where item_id = (select id from ids where k = 'bike')
  and from_status = 'handed_over' and to_status = 'stored'), 'the return is in the bike''s history');
select ok(exists (select 1 from public.emails where order_id = (select id from returned) and subject like '%was returned'),
  'Maya is told');
select lives_ok(format($$ select public.cancel_order(%L, 're_r', 'Too small') $$, (select id from returned)),
  'running it twice is harmless');
select is((select coalesce(sum(amount), 0)::int from public.ledger_entries where ref_id = (select id from returned)), 0,
  'and reverses nothing twice');

-- Staff put it away in a bin; it is Maya's to sell again.
select set_config('request.jwt.claims', '', true);
create temporary table bin on commit drop as
select lb.code, l.id from public.labels lb join public.locations l on l.id = lb.target_id
where lb.target_type = 'bin' and lb.retired_at is null
  -- Not one another customer rents.
  and not exists (select 1 from public.rentals r where r.location_id = lb.target_id and r.ended_at is null)
limit 1;
grant select on bin to authenticated;
select tests.act_as(:maya);
select throws_ok(format($$ select public.put_back_item(%L, %L) $$, (select id from ids where k = 'bike'), (select code from bin)),
  '42501', null, 'customers cannot put things away');
select tests.reset_role();
select tests.act_as(:staff);
select throws_ok(format($$ select public.put_back_item(%L, 'PKR77777') $$, (select id from ids where k = 'bike')),
  '22023', null, 'it goes in a bin or a spot');
select lives_ok(format($$ select public.put_back_item(%L, %L) $$, (select id from ids where k = 'bike'), lower((select code from bin))),
  'staff scan the bin it goes into');
select is((select location_id from public.items where id = (select id from ids where k = 'bike')), (select id from bin),
  'it is in the bin');
select throws_ok(format($$ select public.put_back_item(%L, %L) $$, (select id from ids where k = 'bike'), (select code from bin)),
  '22023', null, 'and is not put back twice');
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- After the window, a collected order cannot be returned.
update public.orders set status = 'handed_over', refunded_at = null, returned_at = null,
  return_window_ends_at = now() - interval '1 minute'
where id = (select id from returned);
select throws_ok(format($$ select public.cancel_order(%L, 're_late', 'Late') $$, (select id from returned)),
  '22023', null, 'no return after the window ends');

select * from finish();
rollback;
