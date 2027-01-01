-- The storage agreement, the privacy policy, and deleting an account.
begin;
select plan(39);

\set admin  '''00000000-0000-4000-a000-000000000001'''
\set staff  '''00000000-0000-4000-a000-000000000002'''
\set maya   '''00000000-0000-4000-a000-000000000011'''
\set jordan '''00000000-0000-4000-a000-000000000012'''
\set zoe    '''00000000-0000-4000-a000-0000000000e1'''

insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', :zoe, 'authenticated', 'authenticated', 'zoe@storage.test',
  '{}', '{"full_name":"Zoe New","phone":"250 555 0100"}', now(), now());
create function pg_temp.book() returns void language sql security definer as $$
  insert into public.pickups (site_id, customer_id, pickup_date, address)
  values ('10000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-0000000000e1', current_date + 7, '5 Hall St, Nelson') $$;
create function pg_temp.blockers(p uuid) returns text[] language sql security definer as $$
  select private.deletion_blockers(p) $$;
create function pg_temp.has(p uuid, p_text text) returns boolean language sql security definer as $$
  select exists (select 1 from unnest(private.deletion_blockers(p)) b where b like p_text) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Reading ---------------------------------------------------------------------------------------
select tests.act_as_anon();
select is((select count(*)::int from public.legal_documents where draft), 11, 'visitors can read every version of all three documents, and all are drafts');
select ok((select body like '%Sent by its owner.%' and body like '%Kept with a host.%' and body like '%Stored by us.%' and body not like '%**%'
  from public.legal_documents where kind = 'buyer_terms' order by version desc limit 1),
  'the buyer terms cover all three ways to get a thing, without marks that the pages would show');
select throws_ok($$ insert into public.legal_documents (kind, version, title, body) values ('privacy', 9, 'Mine', repeat('x', 30)) $$,
  '42501', null, 'visitors cannot write one');
select throws_ok($$ select public.accept_agreement(1) $$, '42501', null, 'visitors cannot accept');
select throws_ok($$ select public.account_deletion_blockers() $$, '42501', null, 'visitors have no account to delete');
select lives_ok($$ select privacy_email from public.storefront_settings $$, 'the privacy address is public');

-- Accepting -------------------------------------------------------------------------------------
select tests.reset_role();
select throws_ok($$ select pg_temp.book() $$, 'P0001', 'Read and accept the storage agreement first', 'no pickup without the agreement');
select tests.act_as(:zoe);
select throws_ok($$ select public.accept_agreement(5) $$, 'P0001', null, 'only the version in force can be accepted');
select throws_ok($$ insert into public.agreement_acceptances (customer_id, version) values ('00000000-0000-4000-a000-0000000000e1', 1) $$,
  '42501', null, 'acceptances are only written by accepting');
select ok(public.accept_agreement(4) is not null, 'a customer accepts the version they read');
select is(public.accept_agreement(4), (select accepted_at from public.agreement_acceptances), 'accepting twice keeps the first time');
select is((select count(*)::int from public.agreement_acceptances), 1, 'customers see only their own acceptance');
select tests.reset_role();
select lives_ok($$ select pg_temp.book() $$, 'then a pickup can be booked');
select tests.act_as(:staff);
select is((select count(*)::int from public.agreement_acceptances where customer_id = :zoe), 1, 'staff at the site can see who accepted');

-- Publishing ------------------------------------------------------------------------------------
select tests.act_as(:staff);
select throws_ok($$ select public.publish_legal_document('agreement', 'Storage agreement', repeat('New words. ', 5), false) $$,
  '42501', null, 'staff cannot publish');
select tests.act_as(:admin);
select is(public.publish_legal_document('agreement', 'Storage agreement', repeat('New words. ', 5), false), 5, 'an admin publishes version 5');
select throws_ok($$ update public.legal_documents set body = 'Changed words, quietly' where version = 1 $$,
  '42501', null, 'an earlier version cannot be changed');
select tests.act_as(:zoe);
select throws_ok($$ select public.accept_agreement(4) $$, 'P0001', null, 'the old version can no longer be accepted');
select tests.reset_role();
delete from public.pickups where customer_id = :zoe;
select throws_ok($$ select pg_temp.book() $$, 'P0001', 'Read and accept the storage agreement first', 'a new version has to be accepted again');
select tests.act_as(:zoe);
select ok(public.accept_agreement(5) is not null, 'the new version is accepted');

-- What stops an account from being deleted ---------------------------------------------------------
select is(public.account_deletion_blockers(), '{}'::text[], 'a new customer can delete their account');
select tests.reset_role();
select ok(pg_temp.has(:maya, '%still with us%'), 'things in storage stop it');
select ok(pg_temp.has(:jordan, 'You have a pickup booked%'), 'a booked pickup stops it');
insert into public.ledger_entries (customer_id, type, amount, description) values (:zoe, 'adjustment', 1250, 'Test');
select is(pg_temp.blockers(:zoe), array['You owe $12.50.'], 'money owed stops it');
insert into public.ledger_entries (customer_id, type, amount, description) values (:zoe, 'adjustment', -2000, 'Test');
select ok(pg_temp.has(:zoe, 'We owe you $7.50. Ask for a payout under Money%'), 'money we owe them stops it');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok(format($$ select public.erase_account(%L) $$, :zoe), 'P0001', null, 'the account service refuses too');
insert into public.ledger_entries (customer_id, type, amount, description) values (:zoe, 'adjustment', 750, 'Test');
insert into public.rentals (customer_id, location_id, kind, started_at, ended_at)
select :zoe, id, 'bin', now() - interval '1 second', now() from public.locations where kind = 'bin' limit 1;
select is(pg_temp.blockers(:zoe), array['Your last storage bill comes on the 1st of the month.'], 'storage not billed yet stops it');
delete from public.rentals where customer_id = :zoe;

-- Deleting --------------------------------------------------------------------------------------
select pg_temp.book();
update public.pickups set status = 'collected', signed_off_name = 'Zoe New', notes = 'Blue door' where customer_id = :zoe;
insert into public.feedback (id, customer_id, message) values (gen_random_uuid(), :zoe, 'Hello');
insert into public.emails (to_email, subject, body) values ('Zoe@storage.test', 'Hi', 'Hi');
select tests.act_as(:zoe);
select throws_ok(format($$ select public.erase_account(%L) $$, :zoe), '42501', null, 'customers go through the account service');
select tests.reset_role();
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok(format($$ select public.erase_account(%L) $$, :staff), '42501', null, 'team accounts are not deleted this way');
select lives_ok(format($$ select public.erase_account(%L) $$, :zoe), 'the account is erased');
select results_eq(
  $$ select full_name, email, phone, deleted_at is not null from public.profiles where id = '00000000-0000-4000-a000-0000000000e1' $$,
  $$ values ('Deleted customer'::text, null::text, null::text, true) $$, 'the person is gone from the profile');
select results_eq(
  $$ select address, notes, signed_off_name from public.pickups where customer_id = '00000000-0000-4000-a000-0000000000e1' $$,
  $$ values ('Removed'::text, null::text, null::text) $$, 'and from their pickups');
select is((select count(*)::int from public.feedback where customer_id = :zoe), 0, 'their messages are gone');
select is((select count(*)::int from public.emails where to_email ilike 'zoe@storage.test'), 0, 'and the emails to them');
select is((select count(*)::int from public.ledger_entries where customer_id = :zoe), 3, 'the money records stay');
select is((select count(*)::int from public.agreement_acceptances where customer_id = :zoe), 2, 'and what they agreed to');
select lives_ok(format($$ select public.erase_account(%L) $$, :zoe), 'running it again does nothing');
select throws_ok($$ select pg_temp.book() $$, '42501', 'This account was deleted', 'a deleted account cannot book');
select is((select count(*)::int from public.profiles where full_name = 'Maya Customer' and deleted_at is null), 1, 'nobody else is touched');

select * from finish();
rollback;
