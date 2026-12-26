-- What is free at home, and the monthly plan without a limit.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set home   '''b1000000-0000-4000-a000-000000000001'''
\set room   '''b1000000-0000-4000-a000-000000000002'''
\set shelf  '''b1000000-0000-4000-a000-000000000003'''

create function pg_temp.things(p_count int) returns jsonb language sql volatile as $$
  select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'title', 'Thing ' || n)) from generate_series(1, p_count) n $$;
create function pg_temp.stripe(p_id text, p_status text, p_cancels boolean default false) returns void language plpgsql as $$
begin
  perform tests.reset_role();
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.record_home_plan('cus_home_maya', p_id, p_status, 1500, now() + interval '1 month', p_cancels,
    case when p_status = 'canceled' then now() end);
end $$;
create function pg_temp.told(p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notifications where user_id = '00000000-0000-4000-a000-000000000011' and kind::text = p_kind $$;
create function pg_temp.seat() returns uuid language sql security definer as $$
  select id from public.team_members where removed_at is null order by invited_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated;
update public.profiles set stripe_customer_id = 'cus_home_maya' where id = :maya;
update public.settings set free_things = 3;
delete from public.notifications where user_id = :maya;

-- Free ---------------------------------------------------------------------------------------------
select tests.act_as(:maya);
select results_eq($$ select unlimited, rooms, things, free_rooms, free_things, price_cents, status, cancels from public.home_plan() $$,
  $$ values (false, 0, 0, 1, 3, 1500, null::text, false) $$, 'everyone starts on the free plan');
select lives_ok(format($$ select public.add_own_place(%L, 'site', 'Home') $$, :home), 'which needs no switch');
select throws_ok($$ select public.add_own_place(gen_random_uuid(), 'site', 'Cabin') $$, 'P0001', 'The free plan has 1 place', 'one place');
select lives_ok(format($$ select public.add_own_place(%L, 'locker', 'Garage', %L) $$, :room, :home), 'with one room');
select lives_ok(format($$ select public.add_own_place(%L, 'locker', 'Garage', %L) $$, :room, :home), 'sent twice it is still one');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'locker', 'Attic', %L) $$, :home), 'P0001', 'The free plan has 1 room', 'and not two');
select lives_ok(format($$ select public.add_own_place(gen_random_uuid(), 'shelf', 'Shelf ' || n, %L) from generate_series(1, 6) n $$, :room), 'as many shelves as they like');
select lives_ok(format($$ select public.add_own_things(%L, pg_temp.things(2)) $$, :room), 'two things');
select throws_ok(format($$ select public.add_own_things(%L, pg_temp.things(2)) $$, :room), 'P0001', 'The free plan has 3 things. The list has 2 already.', 'four are too many');
select is((select things from public.home_plan()), 2, 'and then none of them is added');
select lives_ok(format($$ select public.add_own_things(%L, pg_temp.things(1)) $$, :room), 'the third fits');
select is((select things from public.home_plan()), 3, 'what we store for her does not count');

-- Who can change that ------------------------------------------------------------------------------
select throws_ok(format($$ select public.set_home_unlimited(%L, true) $$, :maya), '42501', null, 'she cannot give it to herself');
select throws_ok($$ update public.profiles set home_unlimited = true $$, '42501', null, 'in any way');
select throws_ok(format($$ insert into public.home_plans (customer_id, external_id, status, price_cents, period_end) values (%L, 'sub_x', 'active', 0, now()) $$, :maya), '42501', null, 'or write a plan');
select throws_ok($$ select public.record_home_plan('cus_home_maya', 'sub_x', 'active', 0, now(), false) $$, '42501', null, 'or say she paid');
select throws_ok(format($$ select * from public.home_plan(%L) $$, :jordan), '42501', null, 'or see somebody else''s');
select tests.act_as(:staff);
select throws_ok(format($$ select public.set_home_unlimited(%L, true) $$, :maya), '42501', null, 'staff cannot give it');
select throws_ok(format($$ select * from public.home_plan(%L) $$, :maya), '42501', null, 'or see how much she has at home');

-- Paid ---------------------------------------------------------------------------------------------
select lives_ok($$ select pg_temp.stripe('sub_1', 'incomplete') $$, 'a payment that is not through');
select tests.act_as(:maya);
select is((select unlimited from public.home_plan()), false, 'gives nothing yet');
select pg_temp.stripe('sub_1', 'active');
select pg_temp.stripe('sub_1', 'active');
select tests.act_as(:maya);
select results_eq($$ select unlimited, price_cents, status, cancels, paid_until > now() from public.home_plan() $$, $$ values (true, 1500, 'active', false, true) $$, 'then it is on');
select is((select count(*)::int from public.home_plans), 1, 'once');
select lives_ok(format($$ select public.add_own_place(gen_random_uuid(), 'locker', 'Attic', %L) $$, :home), 'more rooms');
select lives_ok($$ select public.add_own_place(gen_random_uuid(), 'site', 'Cabin') $$, 'and places');
select lives_ok(format($$ select public.add_own_things(%L, pg_temp.things(60)) $$, :room), 'and things');
select tests.act_as(:jordan);
select is((select count(*)::int from public.home_plans), 0, 'Jordan does not see that she pays');
select tests.act_as(:staff);
select is((select count(*)::int from public.home_plans), 0, 'nor do staff');
select tests.act_as(:admin);
select is((select count(*)::int from public.home_plans), 1, 'an admin does');

-- Somebody on her team adds within her plan, and sees nothing about paying.
select tests.act_as(:maya);
select public.invite_to_team('jordan@storage.test', 'manage');
select tests.act_as(:jordan);
select public.answer_team_invitation(pg_temp.seat(), true);
select results_eq(format($$ select unlimited, things, status, paid_until from public.home_plan(%L) $$, :maya), $$ values (true, 63, null::text, null::timestamptz) $$, 'the team sees how much, not the payment');

-- The price goes up: she keeps hers.
select tests.reset_role();
update public.settings set home_plan_price_cents = 2000;
select tests.act_as(:maya);
select is((select price_cents from public.home_plan()), 1500, 'she keeps her price');
select tests.act_as(:jordan);
select is((select price_cents from public.home_plan()), 2000, 'Jordan would pay the new one');

-- A payment fails, then it ends --------------------------------------------------------------------
select pg_temp.stripe('sub_1', 'past_due');
select pg_temp.stripe('sub_1', 'past_due');
select is(pg_temp.told('payment_failed'), 1, 'she hears once that a payment failed');
select tests.act_as(:maya);
select is((select unlimited from public.home_plan()), true, 'and it goes on while Stripe tries again');
select pg_temp.stripe('sub_1', 'canceled');
select pg_temp.stripe('sub_1', 'canceled');
select is(pg_temp.told('plan_ended'), 1, 'she hears once that it ended');
select tests.act_as(:maya);
select results_eq($$ select unlimited, rooms, things, status from public.home_plan() $$, $$ values (false, 2, 63, null::text) $$, 'she keeps everything');
select throws_ok(format($$ select public.add_own_things(%L, pg_temp.things(1)) $$, :room), 'P0001', null, 'but adds nothing');
select throws_ok(format($$ select public.add_own_place(gen_random_uuid(), 'locker', 'Den', %L) $$, :home), 'P0001', null, 'and no room');
select lives_ok(format($$ select public.rename_own_place(%L, 'Big garage') $$, :room), 'she renames');
select lives_ok(format($$ select public.move_own_thing((select id from public.items where title = 'Thing 60'), %L) $$, :home), 'moves');
select lives_ok($$ select public.remove_own_thing((select id from public.items where title = 'Thing 60')) $$, 'and removes');

-- Given by an admin --------------------------------------------------------------------------------
select tests.act_as(:admin);
select lives_ok(format($$ select public.set_home_unlimited(%L, true) $$, :maya), 'an admin gives it for free');
select throws_ok(format($$ select public.set_home_unlimited(%L, true) $$, :staff), 'P0002', null, 'to customers only');
select tests.act_as(:maya);
select results_eq($$ select unlimited, status from public.home_plan() $$, $$ values (true, null::text) $$, 'without a payment');
select lives_ok(format($$ select public.add_own_things(%L, pg_temp.things(1)) $$, :room), 'and she adds again');
select pg_temp.stripe('sub_2', 'active');
select pg_temp.stripe('sub_2', 'canceled');
select is(pg_temp.told('plan_ended'), 1, 'a paid plan ending next to it changes nothing, so no message');

select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok($$ select public.record_home_plan('cus_nobody', 'sub_9', 'active', 1500, now(), false) $$, '22023', null, 'a Stripe customer that is not ours');

select * from finish();
rollback;
