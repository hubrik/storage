-- Taking a thing out of a bin for good: it went home, or it was listed by mistake.
begin;
select plan(25);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set site   '''10000000-0000-4000-a000-000000000002'''
\set bin    '''10000000-0000-4000-a000-0000000000f1'''
\set rope   '''20000000-0000-4000-a000-0000000000f1'''
\set cam    '''20000000-0000-4000-a000-0000000000f2'''
\set tent   '''20000000-0000-4000-a000-0000000000f3'''

insert into public.locations (id, parent_id, kind, name) values (:bin, :site, 'bin', 'B-TAP');
insert into public.labels (code, target_type, target_id, assigned_at) values ('TAP22222', 'bin', :bin, now());
update public.profiles set intake_fee_waived = false where id = :jordan;

select tests.act_as(:staff);
select lives_ok(format($$ select public.intake_item(%L, 'TAP22222', %L, 'small', 'Rope') $$, :rope, :jordan), 'a rope goes in');
select lives_ok(format($$ select public.intake_item(%L, 'TAP22222', %L, 'small', 'Cam') $$, :cam, :jordan), 'a cam goes in');
select lives_ok(format($$ select public.intake_item(%L, 'TAP22222', %L, 'small', 'Tent') $$, :tent, :jordan), 'a tent goes in');

select tests.act_as(:driver);
select throws_ok(format($$ select public.take_out_of_storage(%L, false) $$, :rope), '42501', null, 'a driver cannot take it out');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.take_out_of_storage(%L, false) $$, :rope), '42501', null, 'nor its owner');
select throws_ok(format($$ select public.item_owner_unpaid(%L) $$, :rope), '42501', null, 'or ask what is owed');
select ok(not has_function_privilege('anon', 'public.take_out_of_storage(uuid, boolean)', 'execute'), 'nor a visitor');

-- Home with its owner.
select tests.act_as(:staff);
select is(public.item_owner_unpaid(:rope), 0, 'there is no past bill');
select lives_ok(format($$ select public.take_out_of_storage(%L, false) $$, :rope), 'the rope goes home');
select lives_ok(format($$ select public.take_out_of_storage(%L, true) $$, :rope), 'sent twice changes nothing');
select is((select status::text || ' ' || coalesce(location_id::text, 'nowhere') from public.items where id = :rope),
  'returned nowhere', 'it is back with its owner');
select is((select from_location_id from public.scan_events where item_id = :rope and action = 'handed_over'), :bin::uuid, 'with where it came from');
select tests.act_as(:jordan);
select is((select count(*)::int from public.items where id = :rope), 1, 'its owner still sees it');
select is((select sum(amount)::int from public.ledger_entries where ref_id = :rope),
  (select intake_fee_cents from public.settings), 'and its intake fee stands');

-- Listed by mistake.
select tests.act_as(:staff);
select lives_ok(format($$ select public.take_out_of_storage(%L, true) $$, :cam), 'the cam was never here');
select is((select count(*)::int from public.items where id = :cam), 0, 'nobody sees it');
select tests.reset_role();
select is((select sum(amount)::int from public.ledger_entries where ref_id = :cam), 0, 'its fee is given back');
select is((select count(*)::int from public.rentals where location_id = :bin and ended_at is null), 1, 'the bin is still rented');

-- For sale, booked, or not stored: refused.
select tests.act_as(:jordan);
select lives_ok(format($$ select public.sell_item(%L, 9000, 9000) $$, :tent), 'the tent is for sale');
select tests.act_as(:staff);
select throws_ok(format($$ select public.take_out_of_storage(%L, false) $$, :tent), '22023', null, 'so it cannot go home');
select tests.act_as(:jordan);
select lives_ok(format($$ select public.withdraw_item(%L) $$, :tent), 'it is taken off sale');
select tests.act_as(:staff);
select lives_ok(format($$ select public.take_out_of_storage(%L, false) $$, :tent), 'and then it can');
select tests.reset_role();
select is((select count(*)::int from public.rentals where location_id = :bin and ended_at is null), 0, 'an empty bin is not rented');
select throws_ok($$ select public.take_out_of_storage('20000000-0000-4000-a000-0000000000ff', false) $$, '42501', null, 'nobody signed in');
select tests.act_as(:staff);
select throws_ok($$ select public.take_out_of_storage('20000000-0000-4000-a000-0000000000ff', false) $$, 'P0002', null, 'a thing that does not exist');

select * from finish();
rollback;
