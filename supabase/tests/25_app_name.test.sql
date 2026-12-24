-- Everything the database writes to people uses the name STOR.IST.
begin;
select plan(6);

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and (p.prosrc like '%Storage.ai%' or p.prosrc like '%STOR.iST%')),
  0, 'no function says an old name');
select ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosrc like '%STOR.IST%') > 0, 'the ones that sign emails say the new one');
select is((select count(*)::int from public.legal_documents d
  where d.version = (select max(version) from public.legal_documents where kind = d.kind)
    and (d.body like '%Storage.ai%' or d.body like '%STOR.iST%')), 0, 'no legal document in force says an old name');
select is((select count(*)::int from public.legal_documents where version = 1 and body like '%Storage.ai%'), 3,
  'what people agreed to first is kept as it was');
select is((select count(*)::int from public.legal_documents where version = 2 and body like '%STOR.iST%'), 3,
  'and so is what they agreed to second');
select ok((select bool_and(draft) from public.legal_documents where version > 1), 'the new versions are still drafts');

select * from finish();
rollback;
