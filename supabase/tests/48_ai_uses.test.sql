-- What the AI is used for: written by the server only, read by admins only, totalled by month.
begin;
select plan(17);

\set admin '''00000000-0000-4000-a000-000000000001'''
\set staff '''00000000-0000-4000-a000-000000000002'''
\set maya  '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''

set local role service_role;
insert into public.ai_uses (kind, asked_by, owner_id, model, input_tokens, output_tokens, cost_usd_micros, created_at) values
  ('suggestion', :maya, :maya, 'claude-opus-5-6', 5000, 500, 30000, '2031-03-15 12:00-07'),
  ('photo_list', :staff, :maya, 'claude-opus-5-6', 9000, 3000, 96000, '2031-03-16 12:00-07'),
  ('price', null, null, 'claude-opus-5-6', 1000, 100, 6000, '2031-03-16 12:00-07'),
  ('suggestion', :maya, :maya, 'claude-next', 1000, 100, null, '2031-03-16 12:00-07'),
  -- The last evening of the month in Nelson is already the next one in UTC.
  ('sorting', null, :jordan, 'claude-opus-5-6', 1000, 50, 5000, '2031-04-01 05:00+00'),
  ('sorting', null, :jordan, 'claude-opus-5-6', 1000, 50, 5000, '2031-04-02 12:00-07');
reset role;

select throws_ok($$ update public.ai_uses set cost_usd_micros = 0 $$, null, null, 'nobody changes a line');
select throws_ok($$ delete from public.ai_uses $$, null, null, 'or removes one');

select tests.act_as(:maya);
select is((select count(*)::int from public.ai_uses), 0, 'a customer does not read it');
select throws_ok($$ select public.ai_use_totals('2031-03-01') $$, '42501', null, 'or the totals');
select throws_ok($$ insert into public.ai_uses (kind, model, input_tokens, output_tokens) values ('price', 'x', 1, 1) $$, '42501', null, 'or adds to it');
select throws_ok(format($$ select public.own_places_owner(%L) $$, :maya), '42501', null, 'or asks whose place it is');
select tests.act_as(:staff);
select is((select count(*)::int from public.ai_uses), 0, 'staff do not read it');
select throws_ok($$ select public.ai_use_totals('2031-03-01') $$, '42501', null, 'or the totals');

select tests.act_as(:admin);
select ok((select count(*) from public.ai_uses) >= 6, 'an admin does');
select is(public.ai_use_totals('2031-03-20') -> 'kinds', '[
  {"kind": "photo_list", "uses": 1, "cost": 96000}, {"kind": "suggestion", "uses": 2, "cost": 30000},
  {"kind": "price", "uses": 1, "cost": 6000}, {"kind": "sorting", "uses": 1, "cost": 5000}]'::jsonb,
  'by kind, for the whole month in our own time zone');
select is(public.ai_use_totals('2031-03-01') -> 'owners' -> 0, jsonb_build_object('owner_id', :maya, 'name', 'Maya Customer',
  'asked', 2, 'asked_cost', 30000, 'uses', 3, 'cost', 126000), 'by customer, with what they asked for themselves apart');
select is(public.ai_use_totals('2031-03-01') -> 'owners' -> 1 ->> 'owner_id', null, 'things of several people have a line of their own');
select is(public.ai_use_totals('2031-03-01') -> 'unpriced', '1'::jsonb, 'and it says how many have no known price');
select is(public.ai_use_totals('2031-05-01'), '{"kinds": [], "owners": [], "unpriced": 0}'::jsonb, 'an empty month is empty');

-- Whose place a photo is for ---------------------------------------------------------------------
select tests.reset_role();
update public.profiles set own_places = false where id in (:maya, :jordan);
insert into public.team_members (owner_id, member_id, joined_at, email, role) values (:maya, :jordan, now(), 'jordan@storage.test', 'manage');
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select is(public.own_places_owner(:jordan), null, 'nobody''s without places');
update public.profiles set own_places = true where id = :maya;
select is(public.own_places_owner(:jordan), :maya::uuid, 'the owner''s, for someone who manages their things');
update public.profiles set own_places = true where id = :jordan;
select is(public.own_places_owner(:jordan), :jordan::uuid, 'their own when they have places too');

select * from finish();
rollback;
