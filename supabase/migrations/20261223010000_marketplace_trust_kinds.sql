-- New values first, in their own file: Postgres cannot use one in the transaction that adds it.
alter type public.legal_kind add value if not exists 'buyer_terms';
alter type public.notification_kind add value if not exists 'item_listed';
alter type public.notification_kind add value if not exists 'buyer_question';
