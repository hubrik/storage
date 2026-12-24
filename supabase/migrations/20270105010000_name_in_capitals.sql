-- The app's name is typed STOR.IST, as in the logo. Emails, messages and the legal documents say so
-- from now on.

-- ---------------------------------------------------------------------------
-- 1. Functions that write emails and messages
-- ---------------------------------------------------------------------------
-- Only the name changes, so each function is taken as it is now and saved again with the new name.
-- That keeps its owner and who may run it, and cannot bring back an older version of its code.
do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f' and p.prosrc like '%STOR.iST%'
  loop
    execute replace(pg_catalog.pg_get_functiondef(v_function), 'STOR.iST', 'STOR.IST');
  end loop;
end;
$$;

comment on column public.orders.channel_fees is 'Cents. Fees the channel kept (eBay, card). STOR.IST absorbs them (open decision default).';

-- ---------------------------------------------------------------------------
-- 2. The legal documents
-- ---------------------------------------------------------------------------
-- A published version never changes, so the new name is a new version of each. Customers are asked
-- to accept the storage agreement again before their next pickup.
insert into public.legal_documents (kind, version, title, body, draft)
select d.kind, d.version + 1, replace(d.title, 'STOR.iST', 'STOR.IST'),
       replace(d.body, 'STOR.iST', 'STOR.IST'), d.draft
from public.legal_documents d
where d.version = (select max(l.version) from public.legal_documents l where l.kind = d.kind)
  and (d.title like '%STOR.iST%' or d.body like '%STOR.iST%');
