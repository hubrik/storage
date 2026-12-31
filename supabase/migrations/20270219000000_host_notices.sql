-- One kind of message for everything about a visit at a host. On its own, as a new kind can only be
-- used once it is saved.
alter type public.notification_kind add value if not exists 'host_visit';
