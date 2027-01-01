-- Booking a host: the address stays hidden until a yes, and a handover cannot finish with one side missing.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''bb000000-0000-4000-a000-000000000001'''
\set garage '''bb000000-0000-4000-a000-000000000002'''
\set bin1   '''bb000000-0000-4000-a000-000000000011'''
\set bin2   '''bb000000-0000-4000-a000-000000000012'''
\set lamp   '''bb000000-0000-4000-a000-000000000021'''
\set sofa   '''bb000000-0000-4000-a000-000000000022'''
\set book   '''bb000000-0000-4000-a000-000000000023'''
\set v1     '''bb000000-0000-4000-a000-000000000031'''
\set v2     '''bb000000-0000-4000-a000-000000000032'''
\set v3     '''bb000000-0000-4000-a000-000000000033'''
\set v4     '''bb000000-0000-4000-a000-000000000034'''
\set v5     '''bb000000-0000-4000-a000-000000000035'''

update public.profiles set full_name = 'Maya Hostname', own_places = true, home_unlimited = true, payouts_ready = true, host_invited = true where id = :maya;
update public.profiles set full_name = 'Jordan Secretname', stripe_customer_id = 'cus_jordan', stripe_payment_method_id = 'pm_1' where id = :jordan;
insert into public.labels (code) values ('HSVAAAA2'), ('HSVAAAA3'), ('HSVAAAA4');

create function pg_temp.app() returns uuid language sql security definer as $$
  select id from public.host_applications where host_id = '00000000-0000-4000-a000-000000000011' and status <> 'withdrawn' $$;
create function pg_temp.stay() returns uuid language sql security definer as $$
  select id from public.host_stays where application_id = pg_temp.app() and ended_at is null $$;
create function pg_temp.v(p_id uuid) returns public.host_visits language sql security definer as $$
  select * from public.host_visits where id = p_id $$;
create function pg_temp.slot(p_n integer) returns timestamptz language sql as $$
  select (public.host_free_times(pg_temp.app()) ->> p_n)::timestamptz $$;
create function pg_temp.soon(p_id uuid) returns void language sql security definer as $$
  update public.host_visits set starts_at = now() + interval '1 hour' where id = p_id $$;
create function pg_temp.mails(p_like text) returns integer language sql security definer as $$
  select count(*)::integer from public.emails where subject like p_like $$;
create function pg_temp.photo(p_id uuid) returns void language sql security definer as $$
  insert into public.item_photos (item_id, storage_path, kind) values (p_id, p_id || '/a.jpg', 'intake') $$;
create function pg_temp.status(p_id uuid) returns text language sql security definer as $$
  select status::text from public.items where id = p_id $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A host that is approved, with one place in the list.
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:garage, 'locker', 'Garage', :home);
select public.save_host_application(:garage, '1 Baker Street, Nelson', 'At the back of 1 Baker Street, blue door.', 'Every day', 'own', null, 2, 1, 1800, 3000, 1000, 300);
select public.save_host_times((select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '12:00')) from generate_series(0, 6) d));
select tests.reset_role();
update public.host_applications set trained_at = now() where id = pg_temp.app();
select tests.act_as(:admin);
select public.record_host_check(pg_temp.app(), k, true, current_date,
  case when k in ('criminal_record', 'zoning', 'insurance') then current_date + 300 end)
from unnest(enum_range(null::public.host_check_kind)) k where k <> 'key_holders';
select public.approve_host(pg_temp.app());

-- Off until we open it, or for who an admin invited.
select tests.act_as(:jordan);
select is(public.my_host_storage() ->> 'can_find', 'false');
select throws_ok($$ select public.find_hosts(1, 0) $$, '42501', 'Storing with a host is not open yet');
select throws_ok($$ select public.host_free_times(pg_temp.app()) $$, '42501', 'You cannot book there');
select throws_ok($$ select public.set_host_renter_invited('00000000-0000-4000-a000-000000000012', true) $$, '42501', 'Only admins can do this');
select throws_ok($$ select * from public.host_visits $$, '42501');
select tests.act_as(:admin);
select public.set_host_renter_invited(:jordan, true);
select tests.act_as(:jordan);
select is(public.find_hosts(1, 0), '[]'::jsonb, 'not before the host says where it is');

select tests.act_as(:maya);
select throws_ok($$ select public.save_host_listing('1 Baker Street', 'A dry garage with a lock.') $$, '22023', 'Leave numbers out of the part of town: people get the address after you say yes');
select throws_ok($$ select public.save_host_listing('Uphill, Nelson', 'Dry') $$, '22023', 'Say a little about the space, in at most 500 letters');
select public.save_host_listing('Uphill, Nelson', 'A dry garage with a lock.');
select is(public.my_hosting() #>> '{application,listed}', 'true');

-- What people find: a first name and a part of town.
select tests.act_as(:jordan);
select is(jsonb_array_length(public.find_hosts(2, 1)), 1);
select is(public.find_hosts(3, 0), '[]'::jsonb, 'only where it fits');
select is(public.find_hosts(1, 0) #>> '{0,host}', 'Maya');
select is(public.find_hosts(1, 0) #>> '{0,bins_left}', '2');
select ok(public.find_hosts(1, 0)::text !~* 'Baker|Hostname|maya@|blue door|Garage"', 'no address, surname, email, or what only we read');
select ok(jsonb_array_length(public.host_free_times(pg_temp.app())) > 100, 'half hours for three weeks');
select ok(pg_temp.slot(0) > now() + interval '1 day', 'a day ahead');

-- Asking.
select throws_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'Lamp', 1, 0, pg_temp.slot(0), '{}', null) $$, '22023', 'Say yes to the rules first');
select throws_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'Lamp', 0, 0, pg_temp.slot(0), '{}', 1) $$, '22023', 'Say how many bins or large things you bring');
select throws_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'Lamp', 3, 0, pg_temp.slot(0), '{}', 1) $$, '55000', 'That does not fit there any more');
select throws_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'Lamp', 1, 0, now() + interval '2 days 1 second', '{}', 1) $$, '55000', 'That time is taken or closed. Pick another one');
select throws_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'Lamp', 1, 0, pg_temp.slot(0), '{00000000-0000-4000-a000-000000000011/bb000000-0000-4000-a000-000000000099.jpg}', 1) $$, '42501', 'Those are not your photos');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('host-photos', '00000000-0000-4000-a000-000000000012/bb000000-0000-4000-a000-000000000099.jpg') $$);
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('host-photos', '00000000-0000-4000-a000-000000000011/bb000000-0000-4000-a000-000000000099.jpg') $$, '42501');
select tests.act_as(:maya);
select is((select count(*)::integer from storage.objects where bucket_id = 'host-photos'), 0, 'the host sees no photo before they ask');
select throws_ok($$ select public.ask_host(gen_random_uuid(), pg_temp.app(), 'Lamp', 1, 0, now(), '{}', 1) $$, '42501', 'Storing with a host is not open yet');
select tests.act_as(:jordan);
select public.ask_host(:v1, pg_temp.app(), 'A lamp, books and a sofa', 1, 1, pg_temp.slot(0), '{00000000-0000-4000-a000-000000000012/bb000000-0000-4000-a000-000000000099.jpg}', 1);
select lives_ok($$ select public.ask_host('bb000000-0000-4000-a000-000000000031', pg_temp.app(), 'A lamp', 1, 1, pg_temp.slot(0), '{}', 1) $$, 'sent twice asks once');
select throws_ok($$ select public.ask_host(gen_random_uuid(), pg_temp.app(), 'More', 1, 0, pg_temp.slot(3), '{}', 1) $$, '55000', 'You have a visit planned with this host already');
select is(pg_temp.mails('Jordan wants to store with you'), 1);
select is(public.my_host_storage() #>> '{stays,0,visit,status}', 'asked');
select is(public.my_host_storage() #> '{stays,0,address}', 'null'::jsonb, 'no address before a yes');
select is(public.my_host_storage() #> '{stays,0,visit,code}', 'null'::jsonb, 'and no code');
select ok(public.my_host_storage()::text !~* 'Baker');

-- The host sees what is coming, not who it is in full, and never the code.
select tests.act_as(:maya);
select is((select count(*)::integer from storage.objects where bucket_id = 'host-photos'), 1);
select is(public.host_work() #>> '{0,visits,0,renter}', 'Jordan');
select is(jsonb_array_length(public.host_work() #> '{0,stays}'), 0, 'not storing yet');
select ok(public.host_work()::text !~ 'Secretname|jordan@' and public.host_work()::text !~ (pg_temp.v(:v1)).code);
select throws_ok($$ select public.open_host_visit('bb000000-0000-4000-a000-000000000031', '1') $$, '55000', 'This visit is not booked');
select tests.act_as(:jordan);
select throws_ok($$ select public.answer_host_visit('bb000000-0000-4000-a000-000000000031', true) $$, '42501', 'You do not work at that space');
select tests.act_as(:maya);
select public.answer_host_visit(:v1, true);
select lives_ok($$ select public.answer_host_visit('bb000000-0000-4000-a000-000000000031', true) $$, 'twice is fine');
select is(pg_temp.mails('Maya said yes'), 1);
select throws_ok($$ select public.host_add_bin(pg_temp.stay(), 'bb000000-0000-4000-a000-000000000011', 'HSVAAAA2') $$, '55000', 'That is only possible at a booked visit, after their code');
select throws_ok($$ select public.withdraw_host_application() $$, '55000');
select throws_ok($$ select public.save_host_times('[]') $$, '55000', 'People who store with you have to be able to come. Keep at least one day');
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,address}', '1 Baker Street, Nelson', 'now the address');
select is(public.my_host_storage() #>> '{stays,0,visit,code}', (pg_temp.v(:v1)).code);
select matches((pg_temp.v(:v1)).code, '^\d{6}$');
select is(public.find_hosts(1, 1), '[]'::jsonb, 'what is booked is no longer free');
select public.move_host_visit(:v1, pg_temp.slot(4));
select is(pg_temp.mails('Jordan comes at another time'), 1);

-- The code.
select tests.act_as(:maya);
select throws_like($$ select public.open_host_visit('bb000000-0000-4000-a000-000000000031', '1') $$, 'It is too early. They come %');
select pg_temp.soon(:v1);
create temp table code as select (pg_temp.v(:v1)).code as code;
select is((select count(*)::integer from generate_series(1, 5) n where public.open_host_visit('bb000000-0000-4000-a000-000000000031', 'x' || n)), 0, 'wrong');
select isnt((pg_temp.v(:v1)).code, (select code from code), 'a new code after five wrong ones');
select is(public.open_host_visit(:v1, substr((pg_temp.v(:v1)).code, 1, 3) || ' ' || substr((pg_temp.v(:v1)).code, 4)), true);

-- Taking in, with a photo of everything and a seal on every bin.
select throws_ok($$ select public.finish_host_visit('bb000000-0000-4000-a000-000000000031') $$, '55000', 'Take something in first');
select public.host_add_bin(pg_temp.stay(), :bin1, 'HSVAAAA2');
select public.host_take_in(pg_temp.stay(), :lamp, 'Lamp', :bin1);
select public.host_take_in(pg_temp.stay(), :book, 'Book', :bin1);
select public.host_take_in(pg_temp.stay(), :sofa, 'Sofa', null, 'HSVAAAA3');
select pg_temp.photo(:lamp), pg_temp.photo(:sofa);
select throws_ok($$ select public.finish_host_visit('bb000000-0000-4000-a000-000000000031') $$, '55000', 'There is no photo of Book. Take it off and add it again');
select pg_temp.photo(:book);
select is(public.host_work() #>> '{0,visits,0,missing}', 'Put a new seal on Bin 1 first');
select throws_ok($$ select public.finish_host_visit('bb000000-0000-4000-a000-000000000031') $$, '55000', 'Put a new seal on Bin 1 first');
select throws_ok($$ select public.seal_host_bin('bb000000-0000-4000-a000-000000000031', 'bb000000-0000-4000-a000-000000000011', '?') $$, '22023', 'Type the number that is on the seal');
select throws_ok($$ select public.seal_host_bin('bb000000-0000-4000-a000-000000000031', gen_random_uuid(), 'A100') $$, '42501', 'That bin is not theirs');
select public.seal_host_bin(:v1, :bin1, ' a100 ');
select tests.act_as(:jordan);
select throws_ok($$ select public.confirm_host_visit('bb000000-0000-4000-a000-000000000031', true) $$, '55000', 'Your host is not done yet');
select throws_ok($$ select public.cancel_host_visit('bb000000-0000-4000-a000-000000000031') $$, '55000', 'You are there now. Ask your host to call it off');
select tests.act_as(:maya);
select public.finish_host_visit(:v1);
select throws_ok($$ select public.confirm_host_visit('bb000000-0000-4000-a000-000000000031', true) $$, '42501', 'That is not a visit of yours');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'More', 'bb000000-0000-4000-a000-000000000011') $$, '55000', null, 'nothing more while they look');

-- The renter says it is not right, the host fixes it, and the bin needs a new seal.
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,visit,seals,0,seal_new}', 'A100');
select is(jsonb_array_length(public.my_host_storage() #> '{stays,0,visit,items}'), 3);
select throws_ok($$ select public.confirm_host_visit('bb000000-0000-4000-a000-000000000031', false, '') $$, '22023', 'Say what is not right');
select public.confirm_host_visit(:v1, false, 'The book is not in it');
select tests.act_as(:maya);
select is(public.host_work() #>> '{0,visits,0,problem}', 'The book is not in it');
select public.host_take_back(:book);
select throws_ok($$ select public.finish_host_visit('bb000000-0000-4000-a000-000000000031') $$, '55000', 'Put a new seal on Bin 1 first', 'it was opened');
select public.seal_host_bin(:v1, :bin1, 'A101');
select public.finish_host_visit(:v1);
select tests.act_as(:jordan);
select public.confirm_host_visit(:v1, true);
select lives_ok($$ select public.confirm_host_visit('bb000000-0000-4000-a000-000000000031', true) $$, 'twice is fine');
select is((pg_temp.v(:v1)).status, 'done');
select is(pg_temp.mails('Your things are with your host'), 1);
select is(pg_temp.mails('You are looking after new things'), 1);
select is(public.my_host_storage() #>> '{stays,0,bins,0,seal}', 'A101');
select tests.act_as(:maya);
select throws_ok($$ select public.host_take_back('bb000000-0000-4000-a000-000000000021') $$, '55000', null, 'confirmed is confirmed');
select throws_ok($$ select public.host_rename_thing('bb000000-0000-4000-a000-000000000021', 'Old lamp') $$, '55000');

-- Notice, both ways.
select throws_ok($$ select public.give_host_notice(pg_temp.stay(), false) $$, '55000', 'You did not give notice');
select public.give_host_notice(pg_temp.stay(), true);
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,ends_on}', ((now() at time zone 'America/Vancouver')::date + 60)::text, 'the host gives 60 days');
select throws_ok($$ select public.ask_host(gen_random_uuid(), pg_temp.app(), 'More', 1, 0, pg_temp.slot(1), '{}', 1) $$, '55000', 'This storage ends soon. Collect your things, or take the notice back first');
select public.give_host_notice(pg_temp.stay(), true);
select is(public.my_host_storage() #>> '{stays,0,ends_on}', ((now() at time zone 'America/Vancouver')::date + 30)::text, 'the renter 30, which is sooner');
select tests.act_as(:maya);
select throws_like($$ select public.give_host_notice(pg_temp.stay(), true) $$, 'It ends on % already');
select throws_ok($$ select public.give_host_notice(pg_temp.stay(), false) $$, '55000', 'You did not give notice');
select tests.act_as(:jordan);
select public.give_host_notice(pg_temp.stay(), false);

-- A second time: called off at the door, and all of that visit goes back.
select public.ask_host(:v2, pg_temp.app(), 'One more book', 1, 0, pg_temp.slot(1), '{}', 1);
select tests.act_as(:maya);
select public.answer_host_visit(:v2, true);
select pg_temp.soon(:v2);
select public.open_host_visit(:v2, (pg_temp.v(:v2)).code);
select public.host_take_in(pg_temp.stay(), 'bb000000-0000-4000-a000-000000000024', 'Book', :bin1);
select throws_ok($$ select public.cancel_host_visit('bb000000-0000-4000-a000-000000000032', '') $$, '22023', 'Say why. They read it');
select throws_ok($$ select public.cancel_host_visit('bb000000-0000-4000-a000-000000000032', 'It is wet') $$, '55000', 'Put a new seal on Bin 1 first', 'the bin was opened, and the lamp is still in it');
select throws_ok($$ select public.seal_host_bin('bb000000-0000-4000-a000-000000000032', 'bb000000-0000-4000-a000-000000000011', 'A101') $$, '23505', 'That number was used before. Take a new seal');
select public.seal_host_bin(:v2, :bin1, 'A102');
select public.cancel_host_visit(:v2, 'It is wet');
select is(pg_temp.status('bb000000-0000-4000-a000-000000000024'), 'returned');
select is(pg_temp.status(:lamp), 'stored', 'what was there stays');

-- Collecting some of it.
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,visit,words}', 'It is wet');
select throws_ok($$ select public.book_host_collection('bb000000-0000-4000-a000-000000000033', pg_temp.stay(), '{}', pg_temp.slot(1)) $$, '22023', 'Pick what you want back');
select throws_ok($$ select public.book_host_collection('bb000000-0000-4000-a000-000000000033', pg_temp.stay(), array[gen_random_uuid()], pg_temp.slot(1)) $$, '42501', 'Not all of that is there');
select public.book_host_collection(:v3, pg_temp.stay(), array[:sofa]::uuid[], pg_temp.slot(1));
select public.cancel_host_visit(:v3);
select public.book_host_collection(:v4, pg_temp.stay(), array[:lamp]::uuid[], pg_temp.slot(1));
select tests.act_as(:maya);
select pg_temp.soon(:v4);
select public.open_host_visit(:v4, (pg_temp.v(:v4)).code);
select throws_ok($$ select public.finish_host_visit('bb000000-0000-4000-a000-000000000034') $$, '55000', 'Check the seal of Bin 1 first');
select throws_ok($$ select public.host_take_in(pg_temp.stay(), gen_random_uuid(), 'Swap', 'bb000000-0000-4000-a000-000000000011') $$, '55000', null, 'nothing comes in at a collection');
select public.check_host_seal(:v4, :bin1, false);
select public.finish_host_visit(:v4);
select is(pg_temp.status(:lamp), 'stored', 'not gone before they say so');
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,visit,seals,0,seal_was}', 'A102');
select is(public.my_host_storage() #>> '{stays,0,visit,seals,0,seal_whole}', 'false');
select public.confirm_host_visit(:v4, true);
select is(pg_temp.status(:lamp), 'returned');
select is(jsonb_array_length(public.my_host_storage() #> '{stays,0,bins}'), 0, 'the empty bin is free again');
select isnt(pg_temp.stay(), null, 'the sofa is still there');

-- And the last thing: that ends it.
select public.book_host_collection(:v5, pg_temp.stay(), array[:sofa]::uuid[], pg_temp.slot(1));
select tests.act_as(:maya);
select pg_temp.soon(:v5);
select public.open_host_visit(:v5, (pg_temp.v(:v5)).code);
select public.finish_host_visit(:v5);
select tests.act_as(:jordan);
select public.confirm_host_visit(:v5, true);
select is(pg_temp.stay(), null, 'over');
select is(public.my_host_storage() -> 'stays', '[]'::jsonb);
select is((select count(*)::integer from public.items where id in (:lamp, :sofa) and location_id is null and removed_at is null), 2, 'they keep what they know about their things');
select tests.act_as(:maya);
select is(public.host_work() #>> '{0,large_used}', '0');
select tests.act_as(:admin);
select is(public.get_host(pg_temp.app()) #>> '{stays,0,visits,0,kind}', 'out');
select is(jsonb_path_query_array(public.get_host(pg_temp.app()), '$.stays[*].visits[*].broken_seals ? (@ > 0)'), '[1]'::jsonb, 'an admin sees the broken seal');

-- Nobody answers, nobody comes, and a no.
select tests.act_as(:jordan);
select public.ask_host('bb000000-0000-4000-a000-000000000041', pg_temp.app(), 'A bin of clothes', 1, 0, pg_temp.slot(1), '{}', 1);
select tests.reset_role();
update public.host_visits set asked_at = now() - interval '4 days' where id = 'bb000000-0000-4000-a000-000000000041';
select private.tidy_host_visits();
select is((pg_temp.v('bb000000-0000-4000-a000-000000000041')).status, 'expired');
select is(pg_temp.stay(), null);
select tests.act_as(:jordan);
select public.ask_host('bb000000-0000-4000-a000-000000000042', pg_temp.app(), 'A bin of clothes', 1, 0, pg_temp.slot(1), '{}', 1);
select tests.act_as(:maya);
select public.answer_host_visit('bb000000-0000-4000-a000-000000000042', false, 'I am away');
select tests.act_as(:jordan);
select is(public.my_host_storage() #>> '{stays,0,visit,words}', 'I am away');
select is(public.my_host_storage() #> '{stays,0,address}', 'null'::jsonb);
select public.ask_host('bb000000-0000-4000-a000-000000000043', pg_temp.app(), 'A bin of clothes', 1, 0, pg_temp.slot(1), '{}', 1);
select tests.act_as(:maya);
select public.answer_host_visit('bb000000-0000-4000-a000-000000000043', true);
select tests.reset_role();
update public.host_visits set starts_at = now() - interval '2 days' where id = 'bb000000-0000-4000-a000-000000000043';
select private.tidy_host_visits();
select is((pg_temp.v('bb000000-0000-4000-a000-000000000043')).status, 'expired');
select is(pg_temp.mails('Your visit did not happen'), 1);

-- A host that leaves says no to who only asked.
select tests.act_as(:jordan);
select public.ask_host('bb000000-0000-4000-a000-000000000044', pg_temp.app(), 'A bin of clothes', 1, 0, pg_temp.slot(1), '{}', 1);
select tests.reset_role();
select ok(exists (select 1 from unnest(private.deletion_blockers(:jordan)) b where b like 'You have a visit planned with a host%'));
select tests.act_as(:maya);
select lives_ok($$ select public.withdraw_host_application() $$);
select is((pg_temp.v('bb000000-0000-4000-a000-000000000044')).status, 'declined');
select tests.act_as_anon();
select throws_ok($$ select public.my_host_storage() $$, '42501');

select * from finish();
rollback;
