-- A floor of a building, between a site and its lockers. On its own because Postgres cannot use a
-- new enum value in the transaction that adds it.
alter type public.location_kind add value 'floor' before 'locker';
