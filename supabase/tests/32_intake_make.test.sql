-- Brand and model for things added to a bin at the unit.
begin;
select plan(7);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set driver '''00000000-0000-4000-a000-000000000003'''
\set maya   '''00000000-0000-4000-a000-000000000011'''

create temporary table thing on commit drop as
  select id from public.items where owner_id = :maya and status = 'stored' order by id limit 1;
grant select on thing to authenticated, anon;

select tests.act_as(:staff);
select lives_ok($$ select public.set_intake_make(id, ' Petzl ', 'Volta') from thing $$, 'staff set both');
select is((select brand || '/' || model from public.items join thing using (id)), 'Petzl/Volta', 'which are saved');
select lives_ok($$ select public.set_intake_make(id, null, '') from thing $$, 'null leaves one, empty clears one');
select is((select brand || '/' || coalesce(model, '-') from public.items join thing using (id)), 'Petzl/-', 'which is saved');

select tests.act_as(:driver);
select throws_ok($$ select public.set_intake_make(id, 'x', null) from thing $$, '42501', null, 'a driver cannot');
select tests.act_as(:maya);
select throws_ok($$ select public.set_intake_make(id, 'x', null) from thing $$, '42501', null, 'nor the owner');
select ok(not has_function_privilege('anon', 'public.set_intake_make(uuid, text, text)', 'execute'), 'nor a visitor');

select * from finish();
rollback;
