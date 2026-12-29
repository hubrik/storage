-- Labels on whole places, floors and areas at home.
begin;
select no_plan();

\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set admin  '''00000000-0000-4000-a000-000000000001'''
\set home   '''aa000000-0000-4000-a000-000000000001'''
\set closet '''aa000000-0000-4000-a000-000000000002'''
\set bin    '''aa000000-0000-4000-a000-000000000003'''

update public.profiles set own_places = true, home_unlimited = true where id in (:maya, :jordan);
insert into public.labels (code) values ('RMKHM222'), ('RMKHM223'), ('RMKHM224'), ('RMKHM225');

select tests.act_as(:maya);
select public.add_own_place(:home, 'site', 'House');
select public.add_own_place(:closet, 'locker', 'Closet', :home);
select public.add_own_place(:bin, 'bin', 'Bin 1', :closet);

select lives_ok(format($$ select public.label_own('RMKHM222', 'room', %L) $$, :closet), 'an area gets a label');
select lives_ok(format($$ select public.label_own('RMKHM222', 'room', %L) $$, :closet), 'sending it twice is fine');
select is((select label from public.own_places() where id = :closet), 'RMKHM222', 'and the list has it');
select is(public.lookup_label('RMKHM222') ->> 'target_id', :closet, 'a scan leads to it');
select is(public.lookup_label('RMKHM222') ->> 'own_place', 'true', 'as a place of her own');
select throws_ok(format($$ select public.label_own('RMKHM222', 'room', %L) $$, :home), '23505', null, 'not on two places');
select throws_ok(format($$ select public.label_own('RMKHM223', 'room', %L) $$, :bin), '22023', null, 'a bin is not a room');
select throws_ok(format($$ select public.label_own('RMKHM223', 'bin', %L) $$, :closet), '22023', null, 'nor a room a bin');

select lives_ok(format($$ select public.label_own('RMKHM223', 'room', %L) $$, :closet), 'it gets another');
select is((select label from public.own_places() where id = :closet), 'RMKHM223', 'which replaces the first');
select is(public.lookup_label('RMKHM222') ->> 'target_id', null, 'and the first leads nowhere');

select public.change_own_place_kind(:closet, 'floor');
select is((select kind || ' ' || label from public.own_places() where id = :closet), 'floor RMKHM223', 'as a floor it keeps its label');
select lives_ok(format($$ select public.label_own('RMKHM224', 'room', %L) $$, :closet), 'a floor can get another');
select lives_ok(format($$ select public.label_own('RMKHM225', 'room', %L) $$, :home), 'and a whole place has one');

select tests.act_as(:jordan);
select is(public.lookup_label('RMKHM224'), '{"found": true, "code": "RMKHM224", "bound": true}'::jsonb, 'someone else learns nothing');
select throws_ok(format($$ select public.label_own('RMKHM222', 'room', %L) $$, :closet), '42501', null, 'and cannot label it');

select tests.act_as(:admin);
select is((select count(*)::int from public.labels where code = 'RMKHM224'), 0, 'our team does not see the label');
select throws_ok($$ select public.bind_label((select code from public.labels where target_id is null and retired_at is null limit 1),
  'room', (select id from public.locations where kind = 'locker' and owner_id is null limit 1)) $$, '22023', null, 'and our own lockers get none');

select tests.act_as(:maya);
select public.remove_own_place(:closet);
select is(public.lookup_label('RMKHM224') ->> 'target_id', null, 'the label of a removed place stops working');

select * from finish();
rollback;
