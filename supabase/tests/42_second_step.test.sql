-- The team's second sign-in step, and the access log.
begin;
select plan(46);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

create function pg_temp.act_as_aal2(p_user uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true);
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
$$;
create function pg_temp.give_authenticator(p_user uuid, p_status text) returns void language sql security definer as $$
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, secret, created_at, updated_at)
  values (gen_random_uuid(), p_user, p_status, 'totp', p_status::auth.factor_status, 'x', now(), now());
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- Off to begin with -----------------------------------------------------------------------------
select ok(not (select second_step_required from public.settings), 'not required until an admin says so');
select tests.act_as_anon();
select throws_ok($$ select public.my_second_step() $$, '42501', null, 'visitors have no second step');
select tests.act_as(:maya);
select is(public.my_second_step(), 'none', 'customers are not asked');
select tests.act_as(:staff);
select is(public.my_second_step(), 'offered', 'the team is offered it');
select ok((select count(*) from public.items) > 0, 'and works as before without it');

-- Someone who has an authenticator must use it --------------------------------------------------
select tests.reset_role();
select pg_temp.give_authenticator(:staff, 'unverified');
select tests.act_as(:staff);
select is(public.my_second_step(), 'offered', 'one that was never confirmed does not count');
select tests.reset_role();
select pg_temp.give_authenticator(:staff, 'verified');
select tests.act_as(:staff);
select is(public.my_second_step(), 'enter', 'the emailed code is not enough any more');
select is((select count(*)::int from public.items), 0, 'no things');
select is((select count(*)::int from public.profiles where id <> :staff), 0, 'no customers');
select is((select count(*)::int from public.locations), 0, 'no places');
select is((select count(*)::int from public.pickups), 0, 'no pickups');
select is((select count(*)::int from public.labels), 0, 'no labels');
select is((select count(*)::int from public.staff_members), 0, 'not their own staff record, with a home address');
select is((select count(*)::int from public.profiles where id = :staff), 1, 'only who they are, so the app can ask for the code');
select throws_ok($$ select public.create_label_batch(1) $$, 'PT401', null, 'staff functions ask for the code');
select throws_ok(format($$ select public.sign_off_pickup(%L, 'M', 1) $$, (select gen_random_uuid())), '42501', null,
  'a pickup that is not there is not theirs');
select throws_ok(format($$ select public.staff_pay_period(%L, null) $$, :staff), 'PT401', null, 'nor their pay');
select tests.reset_role();
insert into public.pickups (id, site_id, customer_id, pickup_date, address, status)
values ('c1000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000002', :maya, current_date + 7, '1 Hall St, Nelson', 'cancelled');
select tests.act_as(:staff);
select throws_ok($$ select public.sign_off_pickup('c1000000-0000-4000-a000-000000000001', 'M', 1) $$, 'PT401', null,
  'pickup functions ask for the code too');
select pg_temp.act_as_aal2(:staff);
select is(public.my_second_step(), 'done', 'with the code');
select ok((select count(*) from public.items) > 0, 'everything opens');
select lives_ok($$ select public.create_label_batch(1) $$, 'and works');
select tests.act_as(:driver);
select is(public.my_second_step(), 'offered', 'a colleague is not affected');

-- Making it required ----------------------------------------------------------------------------
select tests.act_as(:admin);
select throws_ok($$ update public.settings set second_step_required = true $$, '22023',
  'Set up your own second sign-in step first', 'an admin cannot shut themselves out');
select pg_temp.act_as_aal2(:admin);
select throws_ok($$ update public.settings set second_step_required = true $$, '22023', null, 'nor without an authenticator');
select tests.reset_role();
select pg_temp.give_authenticator(:admin, 'verified');
select tests.act_as(:staff);
update public.settings set second_step_required = true;
select ok(not (select second_step_required from public.settings), 'staff cannot switch it on');
select pg_temp.act_as_aal2(:admin);
select lives_ok($$ update public.settings set second_step_required = true $$, 'an admin who passed can');
select tests.act_as(:driver);
select is(public.my_second_step(), 'set_up', 'now the driver has to set one up');
select is((select count(*)::int from public.pickups), 0, 'and sees no pickups before that');
select tests.act_as(:maya);
select is(public.my_second_step(), 'none', 'customers are still not asked');
select ok((select count(*) from public.items) > 0, 'and see their things');

-- A lost phone ----------------------------------------------------------------------------------
select pg_temp.act_as_aal2(:staff);
select throws_ok(format($$ select public.reset_second_step(%L) $$, :driver), '42501', null, 'staff cannot take someone''s step away');
select throws_ok($$ select * from public.team_second_steps() $$, '42501', null, 'nor see who has one');
select tests.act_as(:admin);
select throws_ok(format($$ select public.reset_second_step(%L) $$, :staff), 'PT401', null, 'an admin needs their own code');
select pg_temp.act_as_aal2(:admin);
select throws_ok(format($$ select public.reset_second_step(%L) $$, :admin), '22023', null, 'and cannot drop their own here');
select throws_ok(format($$ select public.reset_second_step(%L) $$, :maya), 'P0002', null, 'customers have none');
select ok((select has_one from public.team_second_steps() where profile_id = :staff), 'an admin sees that staff has one');
select lives_ok(format($$ select public.reset_second_step(%L) $$, :staff), 'and takes it away');
select pg_temp.act_as_aal2(:staff);
select is(public.my_second_step(), 'set_up', 'they start over, also where they were signed in');

-- The access log --------------------------------------------------------------------------------
select throws_ok(format($$ select public.log_customer_opened(%L) $$, :maya), 'PT401', null, 'opening a customer needs the step');
select is((select count(*)::int from public.access_log), 0, 'staff do not read the log');
select pg_temp.act_as_aal2(:admin);
select public.log_customer_opened(:maya);
select public.log_customer_opened(:maya);
select public.log_customer_opened(:jordan);
select results_eq($$ select action::text, count(*)::int from public.access_log group by 1 order by 1 $$,
  $$ values ('customer_opened', 2), ('second_step_reset', 1) $$, 'each visit is one line');
select throws_ok($$ insert into public.access_log (actor_id, subject_id, action) values (auth.uid(), auth.uid(), 'customer_opened') $$,
  '42501', null, 'nobody writes a line by hand');
select throws_ok($$ delete from public.access_log $$, '42501', null, 'or removes one');
select tests.reset_role();
select throws_ok($$ delete from public.access_log $$, null, null, 'not even our own jobs');
select tests.act_as(:maya);
select throws_ok(format($$ select public.log_customer_opened(%L) $$, :jordan), '42501', null, 'customers have no part in it');
select throws_ok(format($$ select public.caller_access(%L, 'aal2') $$, :admin), '42501', null, 'the edge functions'' check is theirs alone');

select * from finish();
rollback;
