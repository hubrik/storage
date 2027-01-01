-- Storage and selling are hidden until they open: not for who has early access, or uses them already.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set nia    '''b8400000-0000-4000-a000-000000000001'''

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values (:nia, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nia@storage.test', '{"full_name":"Nia New"}');
update public.settings set storage_open = true, selling_open = true, hosts_open = false;
update public.profiles set early_access = false;

select tests.act_as(:nia);
select is(public.my_openings(), '{"storage": true, "selling": true, "money": true}'::jsonb, 'open to everyone');
select throws_ok($$ select public.set_early_access(auth.uid(), true) $$, '42501', 'Only admins can do this');
select throws_ok($$ update public.profiles set early_access = true where id = auth.uid() $$, '42501');

select tests.act_as(:admin);
update public.settings set storage_open = false, selling_open = false;
select tests.act_as(:nia);
select is(public.my_openings(), '{"storage": false, "selling": false, "money": false}'::jsonb, 'nothing for someone new');
select is(public.my_hosting() ->> 'can_apply', 'false', 'nor hosting');

-- Each on its own. Bills go with either.
select tests.act_as(:admin);
update public.settings set selling_open = true;
select tests.act_as(:nia);
select is(public.my_openings(), '{"storage": false, "selling": true, "money": true}'::jsonb, 'selling only');
select tests.act_as(:admin);
update public.settings set selling_open = false;

-- Early access.
select throws_ok($$ select public.set_early_access('00000000-0000-4000-a000-000000000002', true) $$, 'P0002', 'No such customer', 'not the team');
select public.set_early_access(:nia, true);
select tests.act_as(:nia);
select is(public.my_openings(), '{"storage": true, "selling": true, "money": true}'::jsonb, 'early access sees all');
select is(public.my_hosting() ->> 'can_apply', 'true', 'and hosting');
select tests.act_as(:admin);
select public.set_early_access(:nia, false);

-- Maya stores with us already.
select tests.act_as(:maya);
select is(public.my_openings() ->> 'storage', 'true', 'who stores with us keeps seeing it');
select is(public.my_openings() ->> 'money', 'true', 'and their bills');

-- What is at home is not storage with us.
select tests.act_as(:nia);
select public.add_own_place('b8400000-0000-4000-a000-000000000002', 'site', 'Home');
select public.add_own_things('b8400000-0000-4000-a000-000000000002', '[{"id":"b8400000-0000-4000-a000-000000000003","title":"Tent","size":"small"}]');
select is(public.my_openings() ->> 'storage', 'false', 'things at home change nothing');

-- Someone on Maya's team sees what goes on there.
reset role;
insert into public.team_members (owner_id, email, member_id, role, everything, joined_at)
values (:maya, 'nia@storage.test', :nia, 'manage', true, now());
select tests.act_as(:nia);
select is(public.my_openings() ->> 'storage', 'true', 'on the team of someone who stores with us');

select * from finish();
rollback;
