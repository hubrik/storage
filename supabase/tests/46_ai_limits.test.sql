-- The daily limit on asking the AI, and who has none: only an admin changes either.
begin;
select plan(9);

\set admin '''00000000-0000-4000-a000-000000000001'''
\set staff '''00000000-0000-4000-a000-000000000002'''
\set maya  '''00000000-0000-4000-a000-000000000011'''

select is((select ai_suggestions_per_day from public.settings), 100, 'a hundred a day to start with');
select tests.act_as(:maya);
select throws_ok(format($$ select public.set_ai_unlimited(%L, true) $$, :maya), '42501', null, 'a customer cannot lift their own limit');
select throws_ok($$ update public.profiles set ai_unlimited = true $$, '42501', null, 'in any way');
update public.settings set ai_suggestions_per_day = 5000;
select tests.act_as(:staff);
select throws_ok(format($$ select public.set_ai_unlimited(%L, true) $$, :maya), '42501', null, 'staff cannot either');
select tests.act_as(:admin);
select is((select ai_suggestions_per_day from public.settings), 100, 'nor did a customer raise it for everyone');
select lives_ok(format($$ select public.set_ai_unlimited(%L, true) $$, :maya), 'an admin lifts it');
select ok((select ai_unlimited from public.profiles where id = :maya), 'for that customer');
select throws_ok(format($$ select public.set_ai_unlimited(%L, true) $$, :staff), 'P0002', null, 'for customers only');
update public.settings set ai_suggestions_per_day = 200;
select is((select ai_suggestions_per_day from public.settings), 200, 'and changes it for everyone');

select * from finish();
rollback;
