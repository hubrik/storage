-- Trust between a host and someone who stores: surprise checks, what went wrong, reviews, and everything out.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''bc000000-0000-4000-a000-000000000001'''
\set garage '''bc000000-0000-4000-a000-000000000002'''
\set bin1   '''bc000000-0000-4000-a000-000000000011'''
\set bin2   '''bc000000-0000-4000-a000-000000000012'''
\set lamp   '''bc000000-0000-4000-a000-000000000021'''
\set sofa   '''bc000000-0000-4000-a000-000000000022'''
\set book   '''bc000000-0000-4000-a000-000000000023'''
\set v1     '''bc000000-0000-4000-a000-000000000031'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set claim  '''bc000000-0000-4000-a000-000000000041'''
\set v2     '''bc000000-0000-4000-a000-000000000032'''

update public.profiles set full_name = 'Maya Hostname', own_places = true, home_unlimited = true, payouts_ready = true,
  stripe_connect_account_id = 'acct_maya', host_invited = true where id = :maya;
update public.profiles set full_name = 'Jordan Secretname', host_renter_invited = true, stripe_customer_id = 'cus_jordan' where id = :jordan;
insert into public.labels (code) values ('HSVAAAA2'), ('HSVAAAA3'), ('HSVAAAA4');

create function pg_temp.app() returns uuid language sql security definer as $$
  select id from public.host_applications where host_id = '00000000-0000-4000-a000-000000000011' $$;
create function pg_temp.host() returns public.host_applications language sql security definer as $$
  select * from public.host_applications where id = pg_temp.app() $$;
create function pg_temp.stay() returns uuid language sql security definer as $$
  select id from public.host_stays where application_id = pg_temp.app() and ended_at is null $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'America/Vancouver')::date $$;
create function pg_temp.slot(p_n integer) returns timestamptz language sql as $$
  select (public.host_free_times(pg_temp.app()) ->> p_n)::timestamptz $$;
-- The newest check, and the move-out that is going on.
create function pg_temp.chk() returns public.host_spot_checks language sql security definer as $$
  select * from public.host_spot_checks order by asked_at desc, (looked_at is null) desc limit 1 $$;
create function pg_temp.mo() returns public.host_move_outs language sql security definer as $$
  select * from public.host_move_outs where ended_at is null $$;
create function pg_temp.pic(p_who text, p_n integer) returns text language sql as $$
  select p_who || '/bd000000-0000-4000-a000-0000000000' || lpad(p_n::text, 2, '0') || '.jpg' $$;
create function pg_temp.exec(p text) returns void language plpgsql security definer as $$ begin execute p; end $$;
create function pg_temp.mails(p_like text) returns integer language sql security definer as $$
  select count(*)::integer from public.emails where subject like p_like $$;
create function pg_temp.go(p_id uuid) returns boolean language plpgsql security definer as $$
begin
  update public.host_visits set starts_at = now() + interval '1 hour' where id = p_id;
  return public.open_host_visit(p_id, (select code from public.host_visits where id = p_id));
end $$;
create function pg_temp.photo(p_id uuid) returns void language sql security definer as $$
  insert into public.item_photos (item_id, storage_path, kind) values (p_id, p_id || '/a.jpg', 'intake') $$;
create function pg_temp.service() returns void language sql as $$
  select tests.reset_role(); select set_config('request.jwt.claims', '{"role":"service_role"}', true); $$;
create function pg_temp.shelf() returns uuid language sql security definer as $$
  select id from public.locations where kind = 'shelf' and owner_id is null and removed_at is null order by id limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:garage, 'locker', 'Garage', :home);
select public.save_host_application(:garage, '1 Baker Street, Nelson', 'At the back, blue door.', 'Every day', 'own', null, 4, 2, 1800, 3000, 1000, 300);
select public.save_host_times((select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '12:00')) from generate_series(0, 6) d));
select public.save_host_listing('Uphill, Nelson', 'A dry garage with a lock.');
select tests.reset_role();
update public.host_applications set trained_at = now() where id = pg_temp.app();
select tests.act_as(:admin);
select public.record_host_check(pg_temp.app(), k, true, current_date,
  case when k in ('criminal_record', 'zoning', 'insurance') then current_date + 300 end)
from unnest(enum_range(null::public.host_check_kind)) k where k <> 'key_holders';
select public.approve_host(pg_temp.app());

select pg_temp.service();
select public.save_card('cus_jordan', 'pm_1', 'visa', '4242');
select tests.act_as(:jordan);
select public.ask_host(:v1, pg_temp.app(), 'A lamp and a sofa', 1, 1, pg_temp.slot(0), '{}', 2);
select tests.act_as(:maya);
select public.answer_host_visit(:v1, true);
select pg_temp.go(:v1);
select public.host_add_bin(pg_temp.stay(), :bin1, 'HSVAAAA2');
select public.host_take_in(pg_temp.stay(), :lamp, 'Lamp', :bin1);
select public.host_take_in(pg_temp.stay(), :sofa, 'Sofa', null, 'HSVAAAA3');
select pg_temp.photo(:lamp), pg_temp.photo(:sofa);
select public.seal_host_bin(:v1, :bin1, 'B100');
select public.finish_host_visit(:v1);


select tests.act_as(:jordan);
select throws_ok(format($$ select public.review_host_stay(%L, 5) $$, pg_temp.stay()), '55000', null, 'no review before a visit is done');
select public.confirm_host_visit(:v1, true);

-- Nobody reads the tables.
select throws_ok(format('select * from public.%I', t), '42501', null, t || ' is closed')
from unnest(array['host_check_plans', 'host_spot_checks', 'host_spot_check_bins', 'host_claims', 'host_claim_items', 'host_claim_notes',
  'host_reviews', 'host_reports', 'host_blocks', 'host_move_outs', 'host_move_out_stays', 'host_move_out_pieces']) t;
select throws_ok($$ select public.host_trust() $$, '42501', 'Only admins can do this');
select throws_ok(format($$ select public.ask_host_check(%L, false) $$, pg_temp.app()), '42501', 'Only admins can do this');
select throws_ok(format($$ select public.start_host_move_out(%L, false, 'Flood', current_date) $$, pg_temp.app()), '42501', 'Only admins can do this');
select is(public.count_host_trouble(), 0);
select throws_ok($$ select private.run_host_checks() $$, '42501');
select throws_ok(format($$ select public.host_photos_to_keep(%L) $$, :jordan), '42501');

-- ------------------------------------------------------------------ Surprise checks
-- The day is drawn, and the host cannot see it.
select tests.reset_role();
select private.run_host_checks();
select ok((select next_at between now() + interval '15 days' and now() + interval '45 days' from public.host_check_plans), 'the first one is drawn');
select is((select count(*)::integer from public.host_spot_checks), 0);
select tests.act_as(:maya);
select ok(public.host_work()::text !~ 'next_at' and public.my_hosting()::text !~ 'next_at', 'the host never reads when');

-- Its time came: between 9 and 6 there.
select tests.reset_role();
update public.host_check_plans set next_at = now() - interval '1 minute';
update public.host_applications set timezone = (select name from pg_timezone_names
  where extract(hour from now() at time zone name) = 3 and name like 'Etc/%' limit 1);
select private.run_host_checks();
select is((select count(*)::integer from public.host_spot_checks), 0, 'not at night');
update public.host_applications set timezone = (select name from pg_timezone_names
  where extract(hour from now() at time zone name) = 12 and name like 'Etc/%' limit 1);
select private.run_host_checks();
select private.run_host_checks();
select is((select count(*)::integer from public.host_spot_checks), 1, 'one, and not two');
update public.host_applications set timezone = 'America/Vancouver';
select is(pg_temp.mails('A surprise check%'), 1);
select tests.act_as(:jordan);
select throws_ok(format($$ select public.answer_host_check(%L, %L, 'B100', %L) $$, (pg_temp.chk()).id, :bin1, pg_temp.pic(:jordan, 1)), '42501');
select tests.act_as(:maya);
select is(public.host_work() #>> '{0,checks,0,bins,0,done}', 'false');
select is(length(public.host_work() #>> '{0,checks,0,code}'), 4);
select ok(public.host_work() #>> '{0,checks}' !~ 'B100', 'the seal we have is not given away');
select throws_ok(format($$ select public.answer_host_check(%L, %L, 'B100', %L) $$, (pg_temp.chk()).id, :bin1, pg_temp.pic(:jordan, 1)), '42501', 'Those are not your photos');
select throws_ok(format($$ select public.answer_host_check(%L, %L, '', %L) $$, (pg_temp.chk()).id, :bin1, pg_temp.pic(:maya, 1)), '22023', 'Type the number that is on the seal');
select throws_ok(format($$ select public.answer_host_check(%L, %L, 'B100', %L) $$, (pg_temp.chk()).id, :bin2, pg_temp.pic(:maya, 1)), '42501', 'That bin is not in this check');

-- Missed: nothing new comes in, and it can still be done.
select tests.reset_role();
update public.host_spot_checks set due_at = now() - interval '1 minute';
select private.run_host_checks();
select private.run_host_checks();
select is(pg_temp.mails('You missed a surprise check'), 1, 'told once');
select ok((select team_paused_at is not null from public.host_applications), 'paused');
select tests.act_as(:admin);
select is(public.count_host_trouble(), 1);
select throws_ok(format($$ select public.close_host_check(%L, true) $$, (pg_temp.chk()).id), '55000', 'They have not sent every photo yet');
select tests.act_as(:maya);
select public.answer_host_check((pg_temp.chk()).id, :bin1, ' b100', pg_temp.pic(:maya, 1));
select lives_ok(format($$ select public.answer_host_check(%L, %L, 'b100', %L) $$, (pg_temp.chk()).id, :bin1, pg_temp.pic(:maya, 1)), 'sent twice');
select is((pg_temp.chk()).status, 'answered');
select tests.act_as(:jordan);
select is(public.my_host_storage() #> '{stays,0,checked_at}', 'null'::jsonb);
select tests.act_as(:admin);
select is(public.host_trust() #>> '{checks,0,bins,0,seal_read}', 'B100');
select is(public.host_trust() #>> '{checks,0,bins,0,seal}', 'B100');
select throws_ok(format($$ select public.close_host_check(%L, false) $$, (pg_temp.chk()).id), '22023', 'Say what is not right. The host reads it');
select public.close_host_check((pg_temp.chk()).id, true);
select public.pause_host(pg_temp.app(), false);
select is(public.count_host_trouble(), 0);
select tests.act_as(:jordan);
select ok(public.my_host_storage() #>> '{stays,0,checked_at}' is not null, 'the renter sees that it was checked');

-- An admin asks for one, and it is wrong.
select tests.act_as(:admin);
select public.ask_host_check(pg_temp.app(), false);
select throws_ok(format($$ select public.ask_host_check(%L, false) $$, pg_temp.app()), '55000', 'They still have a check to do');
select throws_ok(format($$ select public.ask_host_check(%L, true) $$, pg_temp.app()), '55000', 'There is no closed bin to check');
select tests.act_as(:maya);
select public.answer_host_check((pg_temp.chk()).id, :bin1, 'B999', pg_temp.pic(:maya, 2));
select tests.act_as(:admin);
select public.close_host_check((pg_temp.chk()).id, false, 'The seal is another one');
select is((pg_temp.host()).team_pause_reason, 'The seal is another one');
select public.pause_host(pg_temp.app(), false);

-- ------------------------------------------------------------------ What went wrong
select tests.act_as(:driver);
select throws_ok(format($$ select public.open_host_claim(%L, %L, 'damaged', array[%L]::uuid[], 'Broken', '{}') $$, :claim, pg_temp.stay(), :lamp), '42501');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.open_host_claim(%L, %L, 'damaged', '{}', 'Broken', '{}') $$, :claim, pg_temp.stay()), '22023', 'Pick the things it is about');
select throws_ok(format($$ select public.open_host_claim(%L, %L, 'space', '{}', 'Broken', '{}') $$, :claim, pg_temp.stay()), '22023', 'Say what is wrong');
select throws_ok(format($$ select public.open_host_claim(%L, %L, 'damaged', array[%L]::uuid[], 'Broken', '{}') $$, :claim, pg_temp.stay(), :book), '42501', 'Not all of that was there');
select throws_ok(format($$ select public.open_host_claim(%L, %L, 'damaged', array[%L]::uuid[], 'Broken', array[%L]) $$, :claim, pg_temp.stay(), :lamp, pg_temp.pic(:maya, 1)), '42501', 'Those are not your photos');
select public.open_host_claim(:claim, pg_temp.stay(), 'damaged', array[:lamp]::uuid[], 'The lamp is broken', array[pg_temp.pic(:jordan, 1)], 12300);
select lives_ok(format($$ select public.open_host_claim(%L, %L, 'damaged', array[%L]::uuid[], 'The lamp is broken', '{}', 12300) $$, :claim, pg_temp.stay(), :lamp), 'sent twice');
select throws_ok(format($$ select public.open_host_claim(gen_random_uuid(), %L, 'missing', array[%L]::uuid[], 'Gone', '{}') $$, pg_temp.stay(), :sofa), '55000', null, 'one at a time');
select is(pg_temp.mails('Jordan told us that something is wrong'), 1);
select is(public.my_host_trust() #>> '{claims,0,asks_cents}', '12300');

-- The host reads it, but not the amount or the last name.
select pg_temp.exec(format($$ insert into storage.objects (bucket_id, name) values ('host-photos', %L), ('host-photos', %L) $$, pg_temp.pic(:jordan, 1), pg_temp.pic(:jordan, 2)));
select tests.act_as(:maya);
select is(public.my_host_trust() #>> '{claims,0,notes,0,words}', 'The lamp is broken');
select is(public.my_host_trust() #> '{claims,0,asks_cents}', 'null'::jsonb);
select ok(public.my_host_trust()::text !~ '12300|Secretname');
select is((select string_agg(name, ',') from storage.objects where bucket_id = 'host-photos'), pg_temp.pic(:jordan, 1), 'only the photo that is in it');
select public.add_to_host_claim('bc000000-0000-4000-a000-000000000051', :claim, 'It was broken when it came', '{}');
select public.add_to_host_claim('bc000000-0000-4000-a000-000000000051', :claim, 'It was broken when it came', '{}');
select is(jsonb_array_length(public.my_host_trust() #> '{claims,0,notes}'), 2);
select throws_ok(format($$ select public.withdraw_host_claim(%L) $$, :claim), '42501', 'Only who told us can take it back');
select throws_ok(format($$ select public.close_host_claim(%L, 'none', 'No') $$, :claim), '42501', 'Only admins can do this');
select tests.act_as(:driver);
select throws_ok(format($$ select public.add_to_host_claim(gen_random_uuid(), %L, 'Hello', '{}') $$, :claim), '42501');
select is(public.my_host_trust() -> 'claims', '[]'::jsonb);
select is((select count(*)::integer from storage.objects where bucket_id = 'host-photos'), 0);

-- Nobody leaves while it is open. An admin closes it, and no money moves.
select tests.reset_role();
select ok((select bool_or(b like 'Something that went wrong%') from unnest(private.deletion_blockers(:jordan)) b));
select ok((select bool_or(b like 'Something that went wrong%') from unnest(private.deletion_blockers(:maya)) b));
create temp table money as select (select count(*) from public.host_charges) c, (select count(*) from public.host_refunds) r;
grant select on money to authenticated;
select tests.act_as(:admin);
select is(public.host_trust() #>> '{claims,0,asks_cents}', '12300');
select is(public.host_trust() #>> '{claims,0,visits,0,seals,0,seal_new}', 'B100', 'what both confirmed');
select public.add_to_host_claim(gen_random_uuid(), :claim, 'We look at it', '{}');
select is(public.host_trust() #>> '{claims,0,notes,2,side}', 'team');
select throws_ok(format($$ select public.close_host_claim(%L, 'none', '') $$, :claim), '22023', 'Say why. Both of them read it');
select public.close_host_claim(:claim, 'none', 'The photo from the visit shows the crack');
select throws_ok(format($$ select public.close_host_claim(%L, 'host', 'Again') $$, :claim), '55000', 'This is closed');
select is(pg_temp.mails('We looked at what went wrong'), 2);
select tests.reset_role();
select ok((select m.c = (select count(*) from public.host_charges) and m.r = (select count(*) from public.host_refunds) from money m), 'no money moved');
select tests.act_as(:jordan);
select is(public.my_host_trust() #>> '{claims,0,closing_words}', 'The photo from the visit shows the crack');
select throws_ok(format($$ select public.add_to_host_claim(gen_random_uuid(), %L, 'But', '{}') $$, :claim), '55000', 'This is closed');

-- ------------------------------------------------------------------ Reviews
select throws_ok(format($$ select public.review_host_stay(%L, 6) $$, pg_temp.stay()), '22023', 'Give 1 to 5 stars');
select public.review_host_stay(pg_temp.stay(), 2, 'So so');
select public.review_host_stay(pg_temp.stay(), 4, 'Good and dry');
select tests.act_as(:maya);
select is(public.my_host_trust() #> '{stays,0,their_review}', 'null'::jsonb, 'not before both wrote');
select tests.reset_role();
select is(private.host_rating(:maya, 'host') ->> 'count', '0');
select tests.act_as(:maya);
select public.review_host_stay(pg_temp.stay(), 5);
select is(public.my_host_trust() #>> '{stays,0,their_review,words}', 'Good and dry');
select tests.act_as(:jordan);
select throws_ok(format($$ select public.review_host_stay(%L, 1) $$, pg_temp.stay()), '55000', 'People can read it already, so it stays as it is');
select is(public.find_hosts(1, 0) #>> '{0,rating,stars}', '4.0');
select is(public.find_hosts(1, 0) #>> '{0,said,0,by}', 'Jordan');
select tests.act_as(:admin);
select public.hide_host_review(pg_temp.stay(), 'renter', 'Names a neighbour');
select tests.act_as(:jordan);
select is(public.find_hosts(1, 0) #>> '{0,rating,count}', '0', 'hidden');
select throws_ok(format($$ select public.review_host_stay(%L, 1) $$, pg_temp.stay()), '55000');

-- ------------------------------------------------------------------ Report and block
select public.report_host_person('bc000000-0000-4000-a000-000000000061', pg_temp.stay(), 'They asked for cash');
select public.report_host_person('bc000000-0000-4000-a000-000000000061', pg_temp.stay(), 'They asked for cash');
select public.block_host_person(pg_temp.stay(), true);
select is(public.find_hosts(1, 0), '[]'::jsonb, 'not in the list any more');
select throws_ok($$ select public.ask_host(gen_random_uuid(), pg_temp.app(), 'More', 1, 0, pg_temp.slot(1), '{}', 2) $$, '55000');
select lives_ok($$ select public.book_host_collection('bc000000-0000-4000-a000-000000000039', pg_temp.stay(), array['bc000000-0000-4000-a000-000000000021']::uuid[], pg_temp.slot(1)) $$, 'they can still collect');
select public.cancel_host_visit('bc000000-0000-4000-a000-000000000039');
select tests.act_as(:maya);
select is(public.my_host_trust() #>> '{stays,0,blocked}', 'false', 'the other one is not told');
select ok(public.my_host_trust()::text !~ 'cash');
select tests.act_as(:admin);
select is(jsonb_array_length(public.host_trust() -> 'reports'), 1, 'sent twice is one');
select public.close_host_report('bc000000-0000-4000-a000-000000000061', 'Called them');
select is(public.count_host_trouble(), 0);
select tests.act_as(:jordan);
select public.block_host_person(pg_temp.stay(), false);
select isnt(public.find_hosts(1, 0), '[]'::jsonb);

-- ------------------------------------------------------------------ Everything out
select public.ask_host(:v2, pg_temp.app(), 'A book', 1, 0, pg_temp.slot(2), '{}', 2);
select throws_ok(format($$ select public.ask_us_to_collect(%L) $$, pg_temp.stay()), '55000', 'You can collect it yourself');
select tests.act_as(:maya);
select public.ask_host_stop('The roof leaks');
select tests.act_as(:admin);
select is(public.host_trust() #>> '{stops,0,words}', 'The roof leaks');
select throws_ok(format($$ select public.start_host_move_out(%L, false, 'The roof leaks', current_date - 2) $$, pg_temp.app()), '22023', 'Give a last day in the next 90 days');
select public.start_host_move_out(pg_temp.app(), false, 'The roof leaks', pg_temp.today() + 7);
select throws_ok(format($$ select public.start_host_move_out(%L, false, 'The roof leaks', %L) $$, pg_temp.app(), pg_temp.today()), '55000', 'That is going on already');
select is(jsonb_array_length(public.host_trust() -> 'stops'), 0);
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,ends_on}', (pg_temp.today() + 7)::text);
select is(public.my_host_storage() #>> '{stays,0,leaving,reason}', 'The roof leaks');
select is(pg_temp.mails('Collect your things from your host soon'), 1);
select public.ask_us_to_collect(pg_temp.stay());
select is(public.my_host_storage() #>> '{stays,0,leaving,asked_us}', 'true');
select tests.reset_role();
select is((select status::text from public.host_visits where id = :v2), 'cancelled', 'nothing new comes in');
select tests.act_as(:maya);
select throws_ok(format($$ select public.give_host_notice(%L, false) $$, pg_temp.stay()), '55000', null, 'the host cannot take it back');

-- Called off, it is as it was.
select tests.act_as(:admin);
select public.end_host_move_out((pg_temp.mo()).id, true);
select tests.act_as(:jordan);
select is(public.my_host_storage() #> '{stays,0,ends_on}', 'null'::jsonb);
select tests.act_as(:admin);
select public.start_host_move_out(pg_temp.app(), false, 'The roof leaks again', pg_temp.today() + 7);
select is(jsonb_array_length(public.host_trust() #> '{move_outs,0,people,0,left}'), 2, 'a bin and a sofa');
select throws_ok(format($$ select public.end_host_move_out(%L) $$, (pg_temp.mo()).id), '55000', 'Not everything is out yet');
select throws_ok(format($$ select public.fetch_from_host(%L, %L, true, %L) $$, (pg_temp.mo()).id, :bin1, :home), '22023', 'Choose where it goes', 'not to somebody''s home');
select throws_ok(format($$ select public.fetch_from_host(%L, %L, null, null) $$, (pg_temp.mo()).id, :bin1), '22023', 'Look at the seal first');
select public.fetch_from_host((pg_temp.mo()).id, :bin1, true, pg_temp.shelf());
select public.fetch_from_host((pg_temp.mo()).id, :bin1, true, pg_temp.shelf());
select public.fetch_from_host((pg_temp.mo()).id, :sofa, null, pg_temp.shelf(), 'A scratch on one leg');
select tests.reset_role();
select is((select parent_id from public.locations where id = :bin1), pg_temp.shelf());
select ok((select not hosted and owner_id is null from public.locations where id = :bin1), 'a bin of ours now');
select is((select location_id from public.items where id = :lamp), :bin1::uuid);
select is((select location_id from public.items where id = :sofa), pg_temp.shelf());
select is((select count(*)::integer from public.host_bins where location_id = :bin1), 0);
select is((select count(*)::integer from public.rentals where customer_id = :jordan and (location_id = :bin1 or item_id = :sofa)), 0, 'nothing is charged for it');
select is((select count(*)::integer from public.scan_events where item_id = :lamp and action = 'moved_with_bin'), 1);
select is((select count(*)::integer from public.host_stays where ended_at is null), 0, 'nothing is there any more');
select is(pg_temp.mails('We have your things'), 1);
select tests.act_as(:admin);
select public.end_host_move_out((pg_temp.mo()).id);
select ok(jsonb_path_exists(public.host_trust(pg_temp.app()), '$.move_outs[*].people[*].fetched[*] ? (@.words == "A scratch on one leg")'));
select is(public.count_host_trouble(), 0);

-- It can still be said that something is wrong, for two weeks.
select tests.act_as(:jordan);
select public.open_host_claim('bc000000-0000-4000-a000-000000000042', (public.my_host_trust() #>> '{stays,0,id}')::uuid, 'damaged', array[:sofa]::uuid[], 'A scratch', '{}');
select public.withdraw_host_claim('bc000000-0000-4000-a000-000000000042');
select is(public.my_host_trust() #>> '{claims,0,status}', 'withdrawn');
select tests.reset_role();
update public.host_stays set ended_at = now() - interval '15 days';
select tests.act_as(:jordan);
select is(public.my_host_trust() -> 'stays', '[]'::jsonb);
select is(jsonb_array_length(public.my_host_trust() -> 'claims'), 2, 'what was said stays');

-- ------------------------------------------------------------------ A practice of all of it
select tests.act_as(:admin);
select public.pause_host(pg_temp.app(), false);
select public.add_host_stay(pg_temp.app(), 'jordan@storage.test', true);
select tests.act_as(:maya);
select public.host_add_bin(pg_temp.stay(), :bin2, 'HSVAAAA4');
select public.host_take_in(pg_temp.stay(), :book, 'Book', :bin2);
select tests.act_as(:admin);
select public.ask_host_check(pg_temp.app(), true);
select tests.reset_role();
update public.host_spot_checks set due_at = now() - interval '1 minute' where status = 'open';
select private.run_host_checks();
select is((pg_temp.host()).team_paused_at, null, 'a practice never pauses');
select tests.act_as(:maya);
select public.answer_host_check((pg_temp.chk()).id, :bin2, 'P1000', pg_temp.pic(:maya, 3));
select tests.act_as(:admin);
select public.close_host_check((pg_temp.chk()).id, false, 'Hold the paper closer');
select is((pg_temp.host()).team_paused_at, null);
select tests.act_as(:jordan);
select throws_ok(format($$ select public.review_host_stay(%L, 5) $$, pg_temp.stay()), '55000', null, 'a practice is not reviewed');
select public.open_host_claim('bc000000-0000-4000-a000-000000000043', pg_temp.stay(), 'damaged', array[:book]::uuid[], 'Practice: a torn page', '{}', 500);
select tests.act_as(:admin);
select throws_ok(format($$ select public.end_host_stay(%L) $$, pg_temp.stay()), '55000', 'Close what went wrong first');
select public.close_host_claim('bc000000-0000-4000-a000-000000000043', 'agreed', 'Practice done');
select public.start_host_move_out(pg_temp.app(), true, 'A practice', pg_temp.today());
select is((pg_temp.host()).team_paused_at, null);
select throws_ok(format($$ select public.end_host_stay(%L) $$, pg_temp.stay()), '55000', 'Finish the practice move-out first');
select throws_ok(format($$ select public.end_host_move_out(%L) $$, (pg_temp.mo()).id), '55000', 'Not everything is out yet');
select public.fetch_from_host((pg_temp.mo()).id, :bin2, true, null);
select tests.reset_role();
select is((select hosted from public.locations where id = :bin2), true, 'nothing really moves');
select tests.act_as(:admin);
select public.end_host_move_out((pg_temp.mo()).id);
select public.end_host_stay(pg_temp.stay());
select is(public.count_host_trouble(), 0, 'a practice claim and a practice move-out are finished');

-- Who leaves takes their photos along, but not what a claim was decided on.
select pg_temp.service();
select is((select string_agg(x, ',') from public.host_photos_to_keep(:jordan) x), pg_temp.pic(:jordan, 1));

select * from finish();
rollback;
