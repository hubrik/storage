-- Local and staging seed: one region, one site, lockers, shelves, 40 bins and test users.
-- Test users can sign in with an email code (read it in the local mail viewer at
-- http://127.0.0.1:55324) or, for scripts, the password "password123".

-- ---------------------------------------------------------------------------
-- Test users
-- ---------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('password123', extensions.gen_salt('bf')), now(),
  jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', u.role),
  jsonb_build_object('full_name', u.full_name), now(), now(), '', '', '', ''
from (values
  ('00000000-0000-4000-a000-000000000001'::uuid, 'admin@storage.test', 'Avery Admin', 'admin'),
  ('00000000-0000-4000-a000-000000000002'::uuid, 'staff@storage.test', 'Sam Staff', 'staff'),
  ('00000000-0000-4000-a000-000000000003'::uuid, 'driver@storage.test', 'Dee Driver', 'driver'),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'maya@storage.test', 'Maya Customer', 'customer'),
  ('00000000-0000-4000-a000-000000000012'::uuid, 'jordan@storage.test', 'Jordan Customer', 'customer')
) as u (id, email, full_name, role);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select
  gen_random_uuid(), u.id, u.id::text,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users u
where u.email like '%@storage.test';

-- ---------------------------------------------------------------------------
-- Location tree
-- ---------------------------------------------------------------------------
insert into public.locations (id, parent_id, kind, name) values
  ('10000000-0000-4000-a000-000000000001', null, 'region', 'Kootenays'),
  ('10000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000001', 'site', 'Nelson unit');

-- Locker A holds the front pick shelf and the collection shelf; B and C are back storage.
insert into public.locations (id, parent_id, kind, name) values
  ('10000000-0000-4000-a000-0000000000a0', '10000000-0000-4000-a000-000000000002', 'locker', 'Locker A'),
  ('10000000-0000-4000-a000-0000000000b0', '10000000-0000-4000-a000-000000000002', 'locker', 'Locker B'),
  ('10000000-0000-4000-a000-0000000000c0', '10000000-0000-4000-a000-000000000002', 'locker', 'Locker C');

insert into public.locations (id, parent_id, kind, name, zone) values
  ('10000000-0000-4000-a000-0000000000a1', '10000000-0000-4000-a000-0000000000a0', 'shelf', 'A1 front pick', 'front'),
  ('10000000-0000-4000-a000-0000000000a2', '10000000-0000-4000-a000-0000000000a0', 'shelf', 'A2 collection', 'front'),
  ('10000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b0', 'shelf', 'B1', 'back'),
  ('10000000-0000-4000-a000-0000000000b2', '10000000-0000-4000-a000-0000000000b0', 'shelf', 'B2', 'back'),
  ('10000000-0000-4000-a000-0000000000b3', '10000000-0000-4000-a000-0000000000b0', 'shelf', 'B3', 'back'),
  ('10000000-0000-4000-a000-0000000000c1', '10000000-0000-4000-a000-0000000000c0', 'shelf', 'C1', 'back'),
  ('10000000-0000-4000-a000-0000000000c2', '10000000-0000-4000-a000-0000000000c0', 'shelf', 'C2', 'back'),
  ('10000000-0000-4000-a000-0000000000c3', '10000000-0000-4000-a000-0000000000c0', 'shelf', 'C3', 'back');

-- 40 bins, B-01 to B-40, spread across the six back shelves.
insert into public.locations (parent_id, kind, name)
select
  (array[
    '10000000-0000-4000-a000-0000000000b1', '10000000-0000-4000-a000-0000000000b2',
    '10000000-0000-4000-a000-0000000000b3', '10000000-0000-4000-a000-0000000000c1',
    '10000000-0000-4000-a000-0000000000c2', '10000000-0000-4000-a000-0000000000c3'
  ]::uuid[])[((n - 1) % 6) + 1],
  'bin',
  'B-' || lpad(n::text, 2, '0')
from generate_series(1, 40) as n;

-- Oversized spots on the unit floor.
insert into public.locations (parent_id, kind, name)
select '10000000-0000-4000-a000-000000000002', 'spot', 'O-' || n
from generate_series(1, 6) as n;
