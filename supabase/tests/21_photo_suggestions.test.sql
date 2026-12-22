-- Suggestions from photos: off to start with, and only an admin turns them on.
begin;
select plan(5);

\set admin '''00000000-0000-4000-a000-000000000001'''
\set maya  '''00000000-0000-4000-a000-000000000011'''

select is((select photo_suggestions from public.settings), false, 'off to start with');
select tests.act_as(:maya);
select is((select photo_suggestions from public.settings), false, 'a customer can see that it is off');
update public.settings set photo_suggestions = true;
select tests.act_as(:admin);
select is((select photo_suggestions from public.settings), false, 'a customer cannot turn it on');
update public.settings set photo_suggestions = true;
select is((select photo_suggestions from public.settings), true, 'an admin can');
select tests.act_as_anon();
select ok((select body like '%send the photos of that thing to Anthropic%' from public.legal_documents
  where kind = 'privacy' and version = 1), 'the draft privacy policy says where the photos go');

select * from finish();
rollback;
