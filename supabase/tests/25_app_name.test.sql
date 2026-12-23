-- Everything the database writes to people uses the name STOR.iST.
begin;
select plan(5);

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosrc like '%Storage.ai%'), 0, 'no function says the old name');
select ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosrc like '%STOR.iST%') > 0, 'the ones that sign emails say the new one');
select is((select count(*)::int from public.legal_documents d
  where d.version = (select max(version) from public.legal_documents where kind = d.kind)
    and d.body like '%Storage.ai%'), 0, 'no legal document in force says the old name');
select is((select count(*)::int from public.legal_documents where version = 1 and body like '%Storage.ai%'), 3,
  'what people agreed to before is kept as it was');
select ok((select bool_and(draft) from public.legal_documents where version = 2), 'the new versions are still drafts');

select * from finish();
rollback;
