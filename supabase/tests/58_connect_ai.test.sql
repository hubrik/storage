-- A customer's own AI: only with the plan, only while it is connected, and never for the team.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set at_ai  '''c5000000-0000-4000-a000-000000000001'''
\set at_boss '''c5000000-0000-4000-a000-000000000002'''

insert into auth.sessions (id, user_id, created_at, updated_at)
values (:at_ai, :maya, now(), now()), (:at_boss, :admin, now(), now());

create function pg_temp.act_as_ai(p_user uuid, p_session uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true);
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'client_id', 'c6000000-0000-4000-a000-000000000001', 'session_id', p_session)::text, true);
$$;

-- Every request passes this ----------------------------------------------------------------------
select ok('pgrst.db_pre_request=private.check_request' = any (rolconfig), 'the API checks each request')
  from pg_roles where rolname = 'authenticator';
select tests.act_as_anon();
select lives_ok($$ select private.check_request() $$, 'visitors pass');
select tests.act_as(:maya);
select lives_ok($$ select private.check_request() $$, 'so does a customer without the plan');
select tests.act_as(:admin);
select lives_ok($$ select private.check_request() $$, 'and the team');
select tests.reset_role();
select set_config('role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok($$ select private.check_request() $$, 'and our own functions');

-- An AI --------------------------------------------------------------------------------------------
reset role;
select pg_temp.act_as_ai(:maya, :at_ai);
select throws_ok($$ select private.check_request() $$, 'PT403', 'Using your own AI is part of the Unlimited plan.', 'an AI needs the plan');
select is((select count(*)::int from storage.objects), 0, 'also for files');
select tests.reset_role();
insert into public.home_plans (customer_id, external_id, status, price_cents, period_end)
values (:maya, 'sub_ai', 'active', 1500, now() + interval '1 month');
insert into storage.objects (bucket_id, name) select 'item-photos', id || '/x.jpg' from public.items where owner_id = :maya limit 1;
insert into public.item_photos (item_id, storage_path, kind)
select id, id || '/x.jpg', 'customer_pre' from public.items i where exists (select 1 from storage.objects o where o.name = i.id || '/x.jpg');
select tests.reset_role();
select pg_temp.act_as_ai(:maya, :at_ai);
select lives_ok($$ select private.check_request() $$, 'with the plan it comes in');
select is((select count(*)::int from storage.objects where name like '%/x.jpg'), 1, 'and sees her photos');
select is((select count(distinct owner_id)::int from public.items), 1, 'it sees her things and nobody else''s');

select tests.reset_role();
update public.home_plans set status = 'canceled' where customer_id = :maya;
select tests.reset_role();
select pg_temp.act_as_ai(:maya, :at_ai);
select throws_ok($$ select private.check_request() $$, 'PT403', null, 'when the plan ends, so does this');
select is((select count(*)::int from storage.objects), 0, 'and it sees no photos any more');
select tests.reset_role();
update public.profiles set home_unlimited = true where id = :maya;
select tests.reset_role();
select pg_temp.act_as_ai(:maya, :at_ai);
select lives_ok($$ select private.check_request() $$, 'Unlimited for free counts too');

-- Disconnected -------------------------------------------------------------------------------------
select tests.reset_role();
select pg_temp.act_as_ai(:jordan, :at_ai);
select throws_ok($$ select private.check_request() $$, 'PT401', null, 'a session of somebody else does not count');
select tests.reset_role();
select pg_temp.act_as_ai(:maya, null);
select throws_ok($$ select private.check_request() $$, 'PT401', null, 'nor does none');
select tests.reset_role();
delete from auth.sessions where id = :at_ai;
select tests.reset_role();
select pg_temp.act_as_ai(:maya, :at_ai);
select throws_ok($$ select private.check_request() $$, 'PT401', null, 'disconnected, its token stops at once');
select is((select count(*)::int from storage.objects), 0, 'for files too');

-- The team -----------------------------------------------------------------------------------------
select tests.reset_role();
select pg_temp.act_as_ai(:admin, :at_boss);
select throws_ok($$ select private.check_request() $$, 'PT403', null, 'nobody on the team connects an AI');

-- Who may ask --------------------------------------------------------------------------------------
select throws_ok(format($$ select public.ai_access(%L, null) $$, :maya), '42501', null, 'only our functions ask about others');
select throws_ok(format($$ select private.ai_access(%L, null) $$, :maya), '42501', null, 'in any way');
select tests.reset_role();
select set_config('role', 'service_role', true);
select is(public.ai_access(:admin, :at_boss), 'needs_plan', 'they get an answer');

select * from finish();
rollback;
