-- In its own file: Postgres cannot use a new value in the transaction that adds it.
alter type public.legal_kind add value if not exists 'app_terms';
