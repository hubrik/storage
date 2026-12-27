-- On their own, because a new value can only be used in a later migration.
alter type public.notification_kind add value 'delivery_loaded';
alter type public.notification_kind add value 'delivery_cancelled';
