-- Asking first: nothing of a customer's goes to an AI service before they say yes, or after a no.
begin;
select plan(33);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

update public.settings set pickup_photo_lists = true;
create function pg_temp.choices(p_id uuid) returns text language sql security definer as
  $$ select concat_ws(',', coalesce(ai_allowed::text, '?'), coalesce(ai_auto::text, '?'), coalesce(ai_team::text, '?')) from public.profiles where id = p_id $$;
create function pg_temp.answer(p_id uuid) returns boolean language sql security definer as
  $$ select ai_allowed from public.profiles where id = p_id $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;
update public.profiles set ai_allowed = null, ai_auto = null, ai_team = null, ai_answered_at = null where id = :maya;
delete from private.estimate_queue;
delete from private.sort_queue;
insert into private.estimate_queue (item_id, not_before)
  select id, now() - interval '1 hour' from public.items where owner_id in (:maya, :jordan) and title in ('Stand mixer', 'Kayak paddles');
insert into private.sort_queue (item_id, not_before)
  select id, now() - interval '1 hour' from public.items where owner_id = :maya and title = 'Stand mixer';

select tests.act_as_anon();
select throws_ok($$ select public.set_ai_allowed(true) $$, '42501', null, 'a visitor has nothing to answer');

-- Not asked yet
reset role; select tests.act_as(:maya);
select is(public.my_sorting(:maya)->>'ask', 'true', 'she is asked');
select is(public.my_sorting(:maya)->>'on', 'false', 'and until then nothing is sorted');
select is(public.my_sorting(:maya)->>'waiting', '0', 'or said to be waiting');
select throws_like(format('select public.sort_my_things(%L)', :maya), 'AI is off.%', 'nor can she ask for it');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select results_eq($$ select title from public.take_estimates(100) $$, array['Kayak paddles'], 'only things of someone who said yes are priced');
select is(public.take_sorting(40, 8), null, 'and sorted');

-- No
reset role; select tests.act_as(:maya);
select throws_ok($$ select public.set_ai_allowed(null) $$, '22023', null, 'it is yes or no');
select lives_ok($$ select public.set_ai_allowed(false) $$, 'she says no');
select is(pg_temp.answer(:maya), false, 'which is kept');
select is(pg_temp.answer(:jordan), true, 'for her alone');
select is(public.my_sorting(:maya)->>'ask', 'false', 'so she is not asked again');
select throws_ok($$ update public.profiles set ai_allowed = true where id = auth.uid() $$, '42501', null, 'it is only set by answering');
reset role; select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select is((select count(*)::int from public.take_estimates(100)), 0, 'nothing is priced');
select is(public.take_sorting(40, 8), null, 'or sorted');

-- An AI of hers cannot say yes for her.
reset role;
select tests.act_as(:maya);
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x","session_id":"00000000-0000-4000-a000-0000000000ff"}')::text, true);
select throws_like($$ select public.set_ai_allowed(true) $$, 'Only you can change this%', 'an AI does not answer for her');

-- Yes
reset role; select tests.act_as(:maya);
select lives_ok($$ select public.set_ai_allowed(true) $$, 'she changes her mind');
select is(public.my_sorting(:maya)->>'waiting', '1', 'what waited is still in line');
reset role;
select ok((select ai_answered_at is not null from public.profiles where id = :maya), 'when she answered is kept');
select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select results_eq($$ select title from public.take_estimates(100) $$, array['Stand mixer'], 'and is priced');
select is(public.take_sorting(40, 8)->'things'->0->>'title', 'Stand mixer', 'and sorted');

-- Three choices, each on its own
reset role; select tests.act_as(:maya);
select is(pg_temp.choices(:maya), 'true,true,false', 'the old question is about suggestions and sorting, and a no was a no to our team too');
select throws_ok($$ select public.set_ai_choices() $$, '22023', null, 'something has to be chosen');
select lives_ok($$ select public.set_ai_choices(p_auto => false) $$, 'she stops what happens by itself');
select is(pg_temp.choices(:maya), 'true,false,false', 'and only that');
select is(public.my_sorting(:maya)->>'on', 'false', 'so nothing is sorted');
select is(public.my_sorting(:maya)->>'ask', 'false', 'and she is not asked again');
select lives_ok($$ select public.set_ai_choices(p_team => true) $$, 'our team may');
select is(pg_temp.choices(:maya), 'true,false,true', 'and nothing else changed');
reset role; update private.estimate_queue set not_before = now() - interval '1 hour', tries = 0;
select set_config('request.jwt.claims', '{"role":"service_role"}', true); set local role service_role;
select ok(not exists (select 1 from public.take_estimates(100) where title = 'Stand mixer'), 'her things are not priced');
reset role; select tests.act_as_anon();
select throws_ok($$ select public.set_ai_choices(true) $$, '42501', null, 'a visitor has nothing to choose');
reset role; select tests.act_as(:maya);
select set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"client_id":"x","session_id":"00000000-0000-4000-a000-0000000000ff"}')::text, true);
select throws_like($$ select public.set_ai_choices(p_team => true) $$, 'Only you can change this%', 'and an AI does not choose for her');

-- Someone else's list
reset role; select tests.act_as(:staff);
select is(public.my_sorting(:maya)->>'ask', 'false', 'nobody is asked for another');

select * from finish();
rollback;
