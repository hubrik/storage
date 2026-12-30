-- A thing at home sold on its owner's own eBay. On its own: a new value cannot be used in the
-- transaction that adds it.
alter type public.notification_kind add value if not exists 'own_ebay';
