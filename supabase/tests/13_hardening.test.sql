-- Phase 8: rate limits, feedback, onboarding.
begin;
select plan(18);

\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set fb     '''70000000-0000-4000-a000-000000000001'''

select ok(not has_table_privilege('authenticated', 'private.rate_limits', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'private.rate_limits', 'select'), 'nobody outside the database reads or resets the counters');
select ok(not has_function_privilege('authenticated', 'private.lookup_label(text)', 'execute'),
  'the unlimited lookup cannot be called directly');

-- Label lookups: 60 a minute per person.
select tests.act_as(:jordan);
select lives_ok($$ select count(public.lookup_label('QQQQQQQQ')) from generate_series(1, 60) $$, '60 lookups in a minute are fine');
select throws_ok($$ select public.lookup_label('QQQQQQQQ') $$, 'P0001', 'Too many label lookups. Wait a minute and try again.',
  'the 61st is refused');
select tests.act_as(:maya);
select lives_ok($$ select public.lookup_label('QQQQQQQQ') $$, 'other people are not affected');
select throws_ok($$ select public.hit_rate_limit('x', 1, 60) $$, '42501', null, 'only the service uses the public rate limiter');
select tests.reset_role();
update private.rate_limits set window_start = now() - interval '2 minutes' where key = 'label:' || :jordan;
select tests.act_as(:jordan);
select lives_ok($$ select public.lookup_label('QQQQQQQQ') $$, 'a minute later Jordan can look up again');
select tests.act_as(:staff);
select lives_ok($$ select count(public.lookup_label('QQQQQQQQ')) from generate_series(1, 120) $$, 'staff scanning all day are not limited');

-- Feedback.
select tests.act_as(:maya);
select is((public.send_feedback(:fb, '  The photo upload was slow  ', 'Account', '1.0.0')).message, 'The photo upload was slow',
  'a customer sends feedback');
select is((public.send_feedback(:fb, 'The photo upload was slow', 'Account', '1.0.0')).id, :fb::uuid, 'sending twice keeps one');
select throws_ok($$ select public.send_feedback(gen_random_uuid(), '   ', null, null) $$, '22023', null, 'empty feedback is refused');
select tests.act_as(:jordan);
select is((select count(*)::int from public.feedback), 0, 'customers see only their own feedback');
select throws_ok(format($$ select public.handle_feedback(%L) $$, :fb), '42501', null, 'customers cannot mark it handled');
select tests.act_as(:staff);
select is((select count(*)::int from public.feedback where id = :fb), 1, 'staff see it');
select ok((public.handle_feedback(:fb)).handled_at is not null, 'and mark it handled');
select tests.act_as(:maya);
select lives_ok($$ select count(public.send_feedback(gen_random_uuid(), 'more', null, null)) from generate_series(1, 9) $$,
  'ten messages in an hour are fine');
select throws_ok($$ select public.send_feedback(gen_random_uuid(), 'more', null, null) $$, 'P0001', null, 'the eleventh waits');

-- Onboarding.
select tests.reset_role();
update public.profiles set onboarded_at = null where id = :jordan;
select tests.act_as(:jordan);
select ok(public.finish_onboarding() is not null, 'finishing the welcome is recorded');

select * from finish();
rollback;
