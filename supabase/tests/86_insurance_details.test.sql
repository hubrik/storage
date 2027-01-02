-- Serial numbers, purchase dates and receipts: for the owner and who they share with, never for the team.
begin;
select no_plan();

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set r1     '''a2000000-0000-4000-a000-000000000001'''
\set r2     '''a2000000-0000-4000-a000-000000000002'''

create temporary table t on commit drop as
  select id, title from public.items where owner_id = :maya and title in ('Stand mixer', 'Snowboard and bindings');
grant select on t to authenticated, anon;
create function pg_temp.mixer() returns uuid language sql as $$ select id from t where title = 'Stand mixer' $$;
create function pg_temp.details() returns text language sql as $$
  select concat_ws('|', coalesce(serial_number, '-'), coalesce(bought_on, '-')) from public.item_insurance where item_id = pg_temp.mixer() $$;
create function pg_temp.files() returns integer language sql as $$
  select count(*)::integer from storage.objects where bucket_id = 'receipts' $$;
create function pg_temp.receipts() returns integer language sql as $$ select count(*)::integer from public.item_receipts $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- The details
select tests.act_as(:maya);
select lives_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), ' W123 ', '2021-06') $$, 'an owner notes both');
select is(pg_temp.details(), 'W123|2021-06', 'and reads them');
select lives_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), '', '2021') $$, 'a year is enough');
select is(pg_temp.details(), '-|2021', 'and the number is emptied');
select lives_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), 'W123', '2020-02-29') $$, 'a full date too');
select throws_ok(format($$ select public.set_my_insurance_details(pg_temp.mixer(), null, %L) $$, d), '22023',
  'Type when you bought it as a year, or a date that is not in the future', 'not ' || d)
from unnest(array['2021-02-30', '2021-13', 'June 2021', '1899', '2999', '2021-6', '0000']) d;
select throws_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), repeat('x', 81), null) $$, '22023', null, 'nor an endless number');
select throws_ok($$ insert into public.item_insurance (item_id, serial_number) values (pg_temp.mixer(), 'x') $$, '42501', null, 'only through the function');

-- Receipts
select throws_ok(format($$ select public.add_receipt(%L, pg_temp.mixer(), pg_temp.mixer() || '/a.jpg') $$, :r1), '22023', null, 'the file comes first');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('receipts', pg_temp.mixer() || '/a.jpg') $$, 'she uploads one');
select lives_ok(format($$ select public.add_receipt(%L, pg_temp.mixer(), pg_temp.mixer() || '/a.jpg') $$, :r1), 'and puts it with the thing');
select lives_ok(format($$ select public.add_receipt(%L, pg_temp.mixer(), pg_temp.mixer() || '/a.jpg') $$, :r1), 'twice is fine');
select is(pg_temp.receipts(), 1, 'and is one');
select throws_ok(format($$ select public.add_receipt(%L, (select id from t where title like 'Snow%%'), pg_temp.mixer() || '/a.jpg') $$, :r2), '22023', null, 'not with another thing');

-- Nobody else
select tests.act_as(:jordan);
select is(pg_temp.details(), null, 'another customer sees no details');
select is(pg_temp.receipts() + pg_temp.files(), 0, 'nor receipts');
select throws_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), 'x', null) $$, '42501', null, 'nor changes them');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('receipts', pg_temp.mixer() || '/b.jpg') $$, '42501', null, 'nor adds a file');
select throws_ok(format($$ select public.remove_receipt(%L) $$, :r1), '42501', null, 'nor removes one');
select tests.act_as(:staff);
select is(pg_temp.details(), null, 'staff who store it see no details');
select is(pg_temp.receipts() + pg_temp.files(), 0, 'nor receipts');
select throws_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), 'x', null) $$, '42501', null, 'nor change them');
select tests.act_as(:admin);
select is(pg_temp.details(), null, 'admins neither');
select is(pg_temp.receipts() + pg_temp.files(), 0, 'nor receipts');
select tests.act_as_anon();
select throws_ok($$ select count(*) from public.item_insurance $$, '42501', null, 'nor a visitor');

-- Someone on her team who may only look
reset role;
insert into public.team_members (owner_id, member_id, email, role, everything, joined_at)
select :maya, :jordan, 'jordan@storage.test', 'view', true, now();
select tests.act_as(:jordan);
select is(pg_temp.details(), 'W123|2020-02-29', 'who she shares with sees the details');
select is(pg_temp.receipts() + pg_temp.files(), 2, 'and the receipt');
select throws_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), 'x', null) $$, '42501', null, 'but does not change them');
select throws_ok(format($$ select public.remove_receipt(%L) $$, :r1), '42501', null, 'nor remove one');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('receipts', pg_temp.mixer() || '/b.jpg') $$, '42501', null, 'nor add one');

-- Away again
select tests.act_as(:maya);
select lives_ok(format($$ select public.remove_receipt(%L) $$, :r1), 'she removes it');
select lives_ok(format($$ select public.remove_receipt(%L) $$, :r1), 'twice is fine');
select is(pg_temp.receipts(), 0, 'it is gone');
select lives_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), null, null) $$, 'and empties the rest');
select is(pg_temp.details(), null, 'which leaves nothing');
reset role;
set local storage.transition = 'on';
update public.items set status = 'returned' where id = pg_temp.mixer();
select tests.act_as(:maya);
select throws_ok($$ select public.set_my_insurance_details(pg_temp.mixer(), 'x', null) $$, '22023', null, 'not for what is no longer theirs to change');

select ok(body like '%serial numbers, when you bought things, and receipts%', 'the privacy text says so')
from public.legal_documents where kind = 'privacy' and draft;
select * from finish();
rollback;
