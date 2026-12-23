-- The team: joining and leaving, the clock, pay, and who sees whose.
begin;
select plan(62);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set site   '''10000000-0000-4000-a000-000000000002'''

-- Noon in Vancouver on a day of the pay period before this one. The first is its first day.
create function pg_temp.before(p_day int, p_hour numeric default 12) returns timestamptz language sql security definer as $$
  select ((private.pay_period((private.pay_period(private.office_date(now()))).starts - 1)).starts + p_day - 1
    + make_interval(mins => (p_hour * 60)::int)) at time zone 'America/Vancouver' $$;
create function pg_temp.first_day() returns date language sql security definer as $$
  select private.office_date(pg_temp.before(1)) $$;
create function pg_temp.new_user(p_email text) returns uuid language sql security definer as $$
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', p_email, now(), '{}', '{}', now(), now())
  returning id $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Periods.
select tests.reset_role();
select is((select array[starts, ends] from private.pay_period('2028-02-15')), array['2028-02-01', '2028-02-15']::date[], 'the first half ends on the 15th');
select is((select array[starts, ends] from private.pay_period('2028-02-16')), array['2028-02-16', '2028-02-29']::date[], 'the second half ends with the month');
select is((select count(*)::int from public.staff_members), 3, 'everyone on the team has a record');

-- Who sees whose.
select tests.act_as_anon();
select throws_ok($$ select * from public.staff_members $$, '42501', null, 'visitors see nobody');
select throws_ok($$ select public.clock_in() $$, '42501', null, 'visitors cannot clock in');
select tests.act_as(:maya);
select is((select count(*)::int from public.staff_members), 0, 'customers see nobody');
select throws_ok($$ select public.clock_in() $$, '42501', 'Only the team can clock in', 'customers cannot clock in');
select throws_ok($$ select public.staff_pay_period('00000000-0000-4000-a000-000000000002') $$, '42501', null, 'nor see someone''s pay');
select tests.act_as(:staff);
select is((select array_agg(profile_id) from public.staff_members), array[:staff]::uuid[], 'staff see their own record');
select throws_ok($$ select public.staff_pay_period('00000000-0000-4000-a000-000000000003') $$, '42501', 'You can only see your own', 'not another''s pay');
select throws_ok($$ select public.staff_activity('00000000-0000-4000-a000-000000000003', current_date, current_date) $$, '42501', null, 'nor their work');
select lives_ok($$ update public.staff_members set address = '1 Baker St', emergency_name = 'Kim' where profile_id = '00000000-0000-4000-a000-000000000002' $$, 'they edit their own details');
select throws_ok($$ update public.staff_members set started_on = '2020-01-01' where profile_id = '00000000-0000-4000-a000-000000000002' $$, '42501', null, 'but not their job');
update public.staff_members set address = 'x' where profile_id = '00000000-0000-4000-a000-000000000003';
select throws_ok($$ select public.set_staff_job('00000000-0000-4000-a000-000000000002', 'admin', null, current_date) $$, '42501', null, 'nor their role');
select throws_ok($$ select public.set_staff_pay_rate('00000000-0000-4000-a000-000000000002', current_date, 9999, 0, 0) $$, '42501', null, 'nor their pay');
select throws_ok($$ select public.save_staff_shift(gen_random_uuid(), '00000000-0000-4000-a000-000000000002', now() - interval '2 hours', now(), 0) $$, '42501', null, 'nor their hours');
select throws_ok($$ select public.record_staff_pay('00000000-0000-4000-a000-000000000002', current_date, 0, 0, '') $$, '42501', null, 'nor record pay');
select throws_ok($$ select public.undo_staff_pay(gen_random_uuid()) $$, '42501', null, 'nor undo it');
select throws_ok($$ select public.delete_staff_shift(gen_random_uuid()) $$, '42501', null, 'nor delete a shift');
select throws_ok($$ select public.remove_staff('00000000-0000-4000-a000-000000000003') $$, '42501', null, 'nor remove anyone');
select throws_ok($$ insert into public.staff_shifts (profile_id) values ('00000000-0000-4000-a000-000000000002') $$, '42501', null, 'nor write hours directly');

-- The clock.
select is((public.clock_in()).id, (public.clock_in()).id, 'clocking in twice is one shift');
select throws_ok($$ select public.clock_out(30) $$, '22023', 'The break is longer than the shift', 'a break fits in the shift');
select isnt((public.clock_out()).ended_at, null, 'and out');
select throws_ok($$ select public.clock_out() $$, '22023', 'You are not clocked in', 'not out twice');

-- The job.
select tests.act_as(:admin);
select is((select address from public.staff_members where profile_id = :driver), null, 'one person cannot edit another');
select is((select address from public.staff_members where profile_id = :staff), '1 Baker St', 'admins see the details');
select lives_ok($$ select public.set_staff_job('00000000-0000-4000-a000-000000000002', 'staff', '10000000-0000-4000-a000-000000000002', '2026-01-05') $$, 'an admin sets the job');
select is((select site_id from public.staff_members where profile_id = :staff), :site::uuid, 'with a site');
select throws_ok($$ select public.set_staff_job('00000000-0000-4000-a000-000000000001', 'driver', null, current_date) $$, '22023', null, 'an admin cannot demote themselves');
select throws_ok($$ select public.set_staff_job('00000000-0000-4000-a000-000000000002', 'customer', null, current_date) $$, '22023', null, 'customer is not a job');
select throws_ok($$ select public.set_user_role('00000000-0000-4000-a000-000000000011', 'staff') $$, '22023',
  'This person is a customer with things or bills here. Use another email for work.', 'a customer with things stays one');

-- Hours, by an admin.
select throws_ok(format('select public.save_staff_shift(gen_random_uuid(), %L, %L, %L, 0)', :staff, pg_temp.before(2, 17), pg_temp.before(2, 9)), '22023', 'The end must be after the start', 'the right way round');
select throws_ok(format('select public.save_staff_shift(gen_random_uuid(), %L, now(), now() + interval ''1 hour'', 0)', :staff), '22023', 'A shift cannot end in the future', 'not in the future');
select lives_ok(format('select public.save_staff_shift(''40000000-0000-4000-a000-000000000001'', %L, %L, %L, 30)', :staff, pg_temp.before(2, 9), pg_temp.before(2, 17)), 'an admin adds 7.5 hours');
select throws_ok(format('select public.save_staff_shift(gen_random_uuid(), %L, %L, %L, 0)', :staff, pg_temp.before(2, 16), pg_temp.before(2, 18)), '22023', 'It overlaps another shift', 'no overlap');
select lives_ok(format('select public.save_staff_shift(''40000000-0000-4000-a000-000000000002'', %L, %L, %L, 0)', :staff, pg_temp.before(5, 8), pg_temp.before(5, 17.35)), 'and 9 h 21 min');
select throws_ok(format('select public.save_staff_shift(''40000000-0000-4000-a000-000000000001'', %L, %L, %L, 0)', :driver, pg_temp.before(2, 9), pg_temp.before(2, 17)), '22023', null, 'a shift does not change hands');

-- Pay: $20 an hour, then $24 from the fifth day, $5 a pickup and $100 a period.
select public.set_staff_pay_rate(:staff, pg_temp.first_day(), 2000, 0, 0);
select public.set_staff_pay_rate(:staff, pg_temp.first_day() + 4, 2400, 500, 10000);
select tests.reset_role();
insert into public.pickups (site_id, customer_id, pickup_date, address, driver_id)
values (:site, :maya, pg_temp.first_day() + 5, '5 Hall St, Nelson', :driver);
-- Someone other than the driver it was given to does it.
select set_config('request.jwt.claims', json_build_object('sub', :staff, 'role', 'authenticated')::text, true);
update public.pickups set status = 'collected', signed_off_at = pg_temp.before(6), signed_off_name = 'M', collected_count = 1 where customer_id = :maya;
select is((select collected_by from public.pickups where customer_id = :maya), :staff::uuid, 'the pickup counts for who did it');

select tests.act_as(:staff);
select is(public.staff_pay_period(:staff, pg_temp.first_day()) - array['period_start', 'period_end', 'long_days'],
  '{"minutes": 1011, "hours_amount": 37440, "pickups": 1, "pickups_amount": 500, "fixed_amount": 10000, "adjustment": 0, "adjustment_note": null, "total": 47940, "paid_at": null, "clocked_in": false}'::jsonb,
  'each day at its own rate: 7.5 h at $20, 9.35 h at $24, a pickup and the fixed amount');
select is(public.staff_pay_period(:staff, pg_temp.first_day()) -> 'long_days', to_jsonb(array[pg_temp.first_day() + 4]), 'the day over 8 hours is pointed out');
select is((public.staff_activity(:staff, pg_temp.first_day(), pg_temp.first_day() + 6) ->> 'pickups')::int, 1, 'they see the pickup');
select is((public.staff_activity(:staff, pg_temp.first_day(), pg_temp.first_day() + 1) ->> 'minutes')::int, 450, 'and the hours of the days asked for');

select tests.act_as(:admin);
select throws_ok(format('select public.record_staff_pay(%L, %L, 1, 0, '''')', :staff, pg_temp.first_day()), '22023', null, 'the total has to be what the admin saw');
select throws_ok(format('select public.record_staff_pay(%L, %L, 47940, 100, '' '')', :staff, pg_temp.first_day()), '22023', 'Say what the adjustment is for', 'an adjustment needs a reason');
select throws_ok(format('select public.record_staff_pay(%L, %L, 47940, -50000, ''x'')', :staff, pg_temp.first_day()), '22023', 'Pay cannot be less than zero', 'never below zero');
select throws_ok(format('select public.record_staff_pay(%L, %L, 0, 0, '''')', :staff, public.staff_pay_period(:staff) ->> 'period_start'), '22023', 'This pay period is not over yet', 'not before it is over');
select lives_ok(format('select public.record_staff_pay(%L, %L, 47940, 1250, ''Fuel'')', :staff, pg_temp.first_day()), 'recorded');
select is((select total from public.staff_pay), 49190, 'with the adjustment');
select throws_ok(format('select public.record_staff_pay(%L, %L, 47940, 0, '''')', :staff, pg_temp.first_day()), '22023', 'This pay is already recorded', 'once');
select throws_ok($$ select public.delete_staff_shift('40000000-0000-4000-a000-000000000001') $$, '22023', null, 'paid hours do not change');
select throws_ok(format('select public.set_staff_pay_rate(%L, %L, 1, 0, 0)', :staff, pg_temp.first_day() + 3), '22023', null, 'nor the rate behind them');
select tests.act_as(:driver);
select is((select count(*)::int from public.staff_pay), 0, 'a colleague does not see it');
select tests.act_as(:admin);
select public.undo_staff_pay((select id from public.staff_pay));
select lives_ok($$ select public.delete_staff_shift('40000000-0000-4000-a000-000000000001') $$, 'after undoing it, they can');

-- Leaving, and coming back.
select tests.act_as(:driver);
select public.clock_in();
select tests.act_as(:admin);
select throws_ok($$ select public.remove_staff('00000000-0000-4000-a000-000000000001') $$, '22023', 'You cannot remove yourself', 'an admin cannot remove themselves');
select lives_ok($$ select public.remove_staff('00000000-0000-4000-a000-000000000003') $$, 'someone leaves');
select is((select role::text from public.profiles where id = :driver), 'customer', 'without access');
select isnt((select ended_on from public.staff_members where profile_id = :driver), null, 'with an end date');
select is((select count(*)::int from public.staff_shifts where profile_id = :driver and ended_at is null), 0, 'and clocked out');
select is((select count(*)::int from public.pickups where driver_id = :driver and status = 'booked'), 0, 'with no pickups waiting for them');
select public.set_user_role(:driver, 'driver');
select is((select ended_on from public.staff_members where profile_id = :driver), null, 'and can come back');

select tests.reset_role();
select pg_temp.new_user('plain@storage.test');
select is((select count(*)::int from public.staff_members s join public.profiles p on p.id = s.profile_id where p.email = 'plain@storage.test'), 0, 'a new customer is not on the team');

select * from finish();
rollback;
