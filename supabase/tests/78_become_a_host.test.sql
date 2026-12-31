-- A customer applies to be a host, is checked, approved or refused, and stops when something runs out.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''b9000000-0000-4000-a000-000000000001'''
\set crawl  '''b9000000-0000-4000-a000-000000000002'''
\set bin    '''b9000000-0000-4000-a000-000000000003'''
\set yard   '''b9000000-0000-4000-a000-000000000004'''
\set theirs '''b9000000-0000-4000-a000-000000000005'''

update public.profiles set own_places = true, home_unlimited = true, payouts_ready = false where id in (:maya, :jordan);
update public.settings set hosts_open = false, host_max_bins = 10;
delete from public.emails;

create function pg_temp.app() returns public.host_applications language sql security definer as $$
  select * from public.host_applications where host_id = '00000000-0000-4000-a000-000000000011' and status <> 'withdrawn' $$;
create function pg_temp.id() returns uuid language sql security definer as $$ select (pg_temp.app()).id $$;
create function pg_temp.state() returns text language sql security definer as $$ select private.host_state(pg_temp.app()) $$;
create function pg_temp.missing() returns text language sql security definer as $$
  select array_to_string(private.host_missing(pg_temp.app()), ' ') $$;
create function pg_temp.last_event() returns text language sql security definer as $$
  select concat_ws(' ', what, note) from public.host_events where application_id = pg_temp.id() order by id desc limit 1 $$;
create function pg_temp.mails() returns text language sql security definer as $$
  select string_agg(subject, ', ' order by created_at, subject) from public.emails where to_email = 'maya@storage.test' $$;
-- Maya's application, with one thing in it changed.
create function pg_temp.apply(p_place uuid, p_address text default '1 Baker Street, Nelson', p_keys text default null,
  p_bins integer default 6, p_price integer default 1800) returns void language sql as $$
  select public.save_host_application(p_place, p_address, 'A dry crawlspace with a lock.', 'Saturdays 9 to 12', 'own',
    p_keys, p_bins, 2, p_price, 3000, 1000, 300) $$;
create function pg_temp.check_all(p_ends date default current_date + 365) returns void language sql as $$
  select public.record_host_check(pg_temp.id(), k, true, current_date,
    case when k in ('criminal_record', 'zoning', 'insurance') then p_ends end)
  from unnest(enum_range(null::public.host_check_kind)) k where k <> 'key_holders' $$;
grant execute on all functions in schema pg_temp to authenticated;

select tests.act_as(:jordan);
select public.add_own_place(:theirs, 'site', 'Jordan''s');
select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:crawl, 'locker', 'Crawlspace', :home);
select public.add_own_place(:yard, 'locker', 'Garage', :home);
select public.add_own_place(:bin, 'bin', 'Loose', :home);

-- While it is off, only who is invited.
select is(public.my_hosting() ->> 'can_apply', 'false', 'not open to everyone');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000002') $$, '42501', 'Becoming a host is not open yet');
select throws_ok($$ select public.set_host_invited(auth.uid(), true) $$, '42501', 'Only admins can do this', 'nobody invites themselves');
select throws_ok($$ update public.profiles set host_invited = true where id = auth.uid() $$, '42501');
select tests.act_as(:admin);
select throws_ok($$ select public.set_host_invited('00000000-0000-4000-a000-000000000002', true) $$, 'P0002', 'No such customer', 'not the team');
select public.set_host_invited(:maya, true);
select tests.act_as(:maya);
select is(public.my_hosting() ->> 'can_apply', 'true', 'invited');
select is(public.my_hosting() #>> '{suggested,bin_price_cents}', '1500', 'our price as a suggestion');
select is(public.my_hosting() -> 'application', 'null'::jsonb, 'nothing yet');

-- What can be offered.
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000001') $$, '22023', 'Offer an area or a locker, not all of your home');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000003') $$, '22023', null, 'not a bin');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000005') $$, '42501', 'That is not one of your places', 'not of someone else');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000002', p_bins => 11) $$, '22023', 'A host can take 1 to 10 bins');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000002', p_address => ' ') $$, '22023', 'Give the address of the space');
select lives_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000002') $$, 'applied');
select is(pg_temp.state(), 'waiting');
select is(pg_temp.last_event(), 'applied');
select is(pg_temp.missing(), 'identity criminal_record right_to_use zoning insurance visit training bank', 'all that is needed');
select is(public.my_hosting() #>> '{application,bin_price_cents}', '1800', 'their own price');
select is((public.my_hosting() -> 'application') ?| array['decided_by', 'host_id'], false, 'not who decided');

-- Who sees it.
select throws_ok($$ select * from public.host_applications $$, '42501', null, 'not from the table');
select throws_ok($$ select * from public.host_checks $$, '42501');
select throws_ok($$ select * from public.host_events $$, '42501');
select throws_ok($$ select public.get_host(pg_temp.id()) $$, '42501', 'Only admins can do this');
select throws_ok($$ select public.approve_host(pg_temp.id()) $$, '42501', 'Only admins can do this', 'nobody approves themselves');
select throws_ok($$ select public.record_host_check(pg_temp.id(), 'identity', true, current_date) $$, '42501');
select tests.act_as(:jordan);
select is(public.my_hosting() -> 'application', 'null'::jsonb, 'not another customer');
select throws_ok($$ select public.withdraw_host_application() $$, 'P0002');
select tests.act_as(:staff);
select throws_ok($$ select * from public.list_hosts() $$, '42501', 'Only admins can do this', 'not staff');
select throws_ok($$ select public.get_host(pg_temp.id()) $$, '42501');
select throws_ok($$ select public.refuse_host(pg_temp.id(), 'Because') $$, '42501');
select throws_ok($$ select public.pause_host(pg_temp.id(), true, 'Because') $$, '42501');
select is(public.count_waiting_hosts(), 0, 'staff are not told');
select tests.act_as(:driver);
select throws_ok($$ select * from public.list_hosts() $$, '42501');
select tests.act_as_anon();
select throws_ok($$ select public.my_hosting() $$, '42501');

-- An admin reads it, which is logged, but not the place itself.
select tests.act_as(:admin);
select is((select count(*)::integer from public.list_hosts()), 1);
select is(public.count_waiting_hosts(), 1);
select is(public.get_host(pg_temp.id()) ->> 'host_email', 'maya@storage.test');
select is(public.get_host(pg_temp.id()) ->> 'address', '1 Baker Street, Nelson');
select is((select note from public.access_log where subject_id = :maya order by id desc limit 1), 'Host application', 'logged');
select is((select count(*)::integer from public.locations where id = :crawl), 0, 'the place stays private');
select is(public.get_host(gen_random_uuid()), null);
select throws_ok($$ select public.save_host_application('b9000000-0000-4000-a000-000000000002', '1 Baker Street', 'Mine to store in', 'Always', 'own', null, 1, 0, 1500, 3000, 0, 0) $$,
  '42501', null, 'the team cannot apply');

-- Checks.
select throws_ok($$ select public.approve_host(pg_temp.id()) $$, '55000', 'Not everything is there yet');
select throws_ok($$ select public.record_host_check(pg_temp.id(), 'insurance', true, current_date) $$, '22023', 'Give the last day this is good for');
select throws_ok($$ select public.record_host_check(pg_temp.id(), 'identity', false, current_date) $$, '22023', 'Say why it did not pass. The host reads it');
select throws_ok($$ select public.record_host_check(pg_temp.id(), 'identity', true, current_date + 9) $$, '22023');
select throws_ok($$ select public.record_host_check(pg_temp.id(), 'key_holders', true, current_date) $$, '22023', 'Nobody else has a key');
select pg_temp.check_all();
select is(pg_temp.missing(), 'bank', 'only the bank account');
select tests.reset_role();
update public.profiles set payouts_ready = true where id = :maya;
select tests.act_as(:admin);
select is(pg_temp.missing(), '');
select public.record_host_check(pg_temp.id(), 'visit', false, current_date, null, 'The door does not lock');
select is(pg_temp.missing(), 'visit', 'the last one counts');
select is(pg_temp.last_event(), 'check_failed visit: The door does not lock');

-- Refused, with a reason, and looked at again.
select throws_ok($$ select public.refuse_host(pg_temp.id(), ' ') $$, '22023', 'Say why. The host reads it');
select public.refuse_host(pg_temp.id(), 'The door does not lock');
select is(pg_temp.state(), 'refused');
select is(pg_temp.mails(), 'About your application to be a host', 'they get an email');
select tests.act_as(:maya);
select is(public.my_hosting() #>> '{application,reason}', 'The door does not lock', 'they read why');
select throws_ok($$ select public.pause_hosting(true) $$, '55000', 'You are not a host yet');
select public.ask_second_look('There is a new lock');
select is(pg_temp.state(), 'waiting');
select throws_ok($$ select public.ask_second_look('Again') $$, '55000');

-- Another address or a new key holder has to be checked anew. A price does not.
select tests.act_as(:admin);
select public.record_host_check(pg_temp.id(), 'visit', true, current_date);
select is(pg_temp.missing(), '');
select tests.act_as(:maya);
select pg_temp.apply(:crawl, p_price => 2000);
select is(pg_temp.missing(), '', 'a price changes no checks');
select pg_temp.apply(:yard, '2 Baker Street, Nelson', 'My brother');
select is(pg_temp.missing(), 'right_to_use zoning insurance visit key_holders', 'who they are stays checked');
select tests.act_as(:admin);
select pg_temp.check_all();
select public.record_host_check(pg_temp.id(), 'key_holders', true, current_date);
select tests.reset_role();
delete from public.emails;
select tests.act_as(:admin);
select public.approve_host(pg_temp.id(), 'All good');
select is(pg_temp.state(), 'ready', 'approved');
select is(pg_temp.last_event(), 'approved All good');
select public.approve_host(pg_temp.id());
select is(pg_temp.mails(), 'You are approved as a host', 'told once');

-- Approved: prices are theirs to change, what was checked is not.
select tests.act_as(:maya);
select lives_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000004', '2 Baker Street, Nelson', 'My brother', 4, 2500) $$);
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000004', '3 Baker Street, Nelson', 'My brother') $$, '55000');
select throws_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000004', '2 Baker Street, Nelson') $$, '55000');

-- Pauses. Theirs does not lift ours.
select public.pause_hosting(true);
select is(pg_temp.state(), 'paused');
select tests.act_as(:admin);
select throws_ok($$ select public.pause_host(pg_temp.id(), true) $$, '22023', 'Say why. The host reads it');
select public.pause_host(pg_temp.id(), true, 'A complaint');
select tests.act_as(:maya);
select public.pause_hosting(false);
select is(pg_temp.state(), 'paused_by_us');
select is(public.my_hosting() #>> '{application,team_pause_reason}', 'A complaint');
select tests.act_as(:admin);
select public.pause_host(pg_temp.id(), false);
select is(pg_temp.state(), 'ready');

-- Something runs out: told a month ahead, and stopped the day after.
select tests.reset_role();
delete from public.emails;
select private.remind_hosts();
select is(pg_temp.mails(), null, 'nothing runs out soon');
update public.host_checks set expires_on = private.host_day() + 30 where kind = 'insurance' and application_id = pg_temp.id();
select private.remind_hosts();
select private.remind_hosts();
select is(pg_temp.mails(), 'Something for your hosting runs out soon', 'reminded once');
update public.host_checks set checked_on = private.host_day() - 9, expires_on = private.host_day()
where kind = 'insurance' and application_id = pg_temp.id();
select is(pg_temp.state(), 'ready', 'good through its last day');
update public.host_checks set expires_on = private.host_day() - 1 where kind = 'insurance' and application_id = pg_temp.id();
select is(pg_temp.state(), 'stopped', 'expired');
select is(pg_temp.missing(), 'insurance');
delete from public.emails;
select private.remind_hosts();
select private.remind_hosts();
select is(pg_temp.mails(), 'Your hosting is stopped', 'told once');
select tests.act_as(:admin);
select public.record_host_check(pg_temp.id(), 'insurance', true, current_date, current_date + 300);
select is(pg_temp.state(), 'ready', 'a new one, and on again');
select tests.reset_role();
delete from public.emails;
select tests.act_as(:admin);
select public.record_host_check(pg_temp.id(), 'criminal_record', false, current_date, null, 'See our email');
select is(pg_temp.state(), 'stopped', 'a failed check stops a host');
select is(pg_temp.mails(), 'Your hosting is stopped');
select public.record_host_check(pg_temp.id(), 'criminal_record', true, current_date, current_date + 300);

-- The place has to be there.
select tests.act_as(:maya);
select public.remove_own_place(:yard);
select is(pg_temp.state(), 'stopped');
select is(pg_temp.missing(), 'place');

-- Ended by us, withdrawn by them, and an earlier refusal stays known.
select tests.act_as(:admin);
select public.refuse_host(pg_temp.id(), 'The space is gone');
create temporary table old as select pg_temp.id() as id;
grant select on old to authenticated;
select tests.act_as(:maya);
select public.withdraw_host_application();
select is(public.my_hosting() -> 'application', 'null'::jsonb);
select tests.act_as(:admin);
select is(public.get_host((select id from old)) ->> 'address', null, 'the address is gone');
select throws_ok($$ select public.approve_host((select id from old)) $$, 'P0002');
select tests.reset_role();
update public.settings set hosts_open = true;
update public.profiles set host_invited = false where id = :maya;
select tests.act_as(:maya);
select lives_ok($$ select pg_temp.apply('b9000000-0000-4000-a000-000000000002') $$, 'open to everyone now');
select tests.act_as(:admin);
select is(public.get_host(pg_temp.id()) #>> '{earlier,0,reason}', 'The space is gone');

-- A deleted account leaves nothing.
select tests.reset_role();
update public.profiles set deleted_at = now() where id = :maya;
select is((select count(*)::integer from public.host_applications where host_id = :maya), 0);

select * from finish();
rollback;
