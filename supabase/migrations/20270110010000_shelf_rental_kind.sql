-- A thing that stands straight on a shelf, paid for on its own. In its own file because Postgres
-- cannot use a new value of a type in the transaction that adds it.
alter type public.rental_kind add value 'shelf';
