-- Location tree rules.
begin;
select plan(4);

select throws_ok($$ insert into public.locations (parent_id, kind, name)
  select id, 'shelf', 'bad shelf' from public.locations where kind = 'site' limit 1 $$,
  '23514', null, 'a shelf cannot sit directly in a site');
select throws_ok($$ insert into public.locations (parent_id, kind, name) values (null, 'site', 'Orphan') $$,
  '23514', null, 'only a region can be a root');
select lives_ok($$ insert into public.locations (parent_id, kind, name)
  select id, 'bin', 'B-99' from public.locations where name = 'B1' $$,
  'a bin can sit on a shelf');
select throws_ok($$ update public.locations set parent_id = (select id from public.locations where name = 'B1')
  where name = 'Locker B' $$, '23514', null, 'a locker cannot move onto a shelf');

select * from finish();
rollback;
