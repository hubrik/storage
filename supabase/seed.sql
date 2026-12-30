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
  ('10000000-0000-4000-a000-000000000001', null, 'region', 'Kootenays');
insert into public.locations
  (id, parent_id, kind, name, city, timezone, pickup_weekdays, pickup_notice_days, ebay_location_key,
   pickup_price_cents, delivery_price_cents) values
  ('10000000-0000-4000-a000-000000000002', '10000000-0000-4000-a000-000000000001', 'site', 'Nelson unit',
   'Nelson', 'America/Vancouver', '{6}', 1, 'nelson-unit', 2000, 2000);

-- Sam and Dee work at the Nelson unit. Avery, an admin, works everywhere.
update public.staff_members set site_id = '10000000-0000-4000-a000-000000000002'
where profile_id in ('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000003');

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

-- ---------------------------------------------------------------------------
-- Phase 1: labels on every bin, shelf and spot, and sample items
-- ---------------------------------------------------------------------------
insert into public.labels (code, target_type, target_id, assigned_at)
select private.random_label_code(), l.kind::text::public.label_target, l.id, now()
from public.locations l
where l.kind in ('bin', 'shelf', 'spot');

-- 20 unbound labels, ready to put on items.
insert into public.labels (code) select private.random_label_code() from generate_series(1, 20);

-- Sample items, created the way the RPCs do (flags let seed data bypass the RPC guard).
select set_config('storage.item_write', 'on', false);
select set_config('storage.transition', 'on', false);

insert into public.items (owner_id, location_id, status, size_category, title, description, floor_price, list_price)
select p.owner, (select id from public.locations where name = p.loc), 'stored'::public.item_status,
  p.size::public.size_category, p.title, p.descr, p.floor, p.list
from (values
  ('00000000-0000-4000-a000-000000000011'::uuid, 'O-2',  'stored',   'oversized', 'Sea kayak', '17 ft touring kayak with paddle.', null::int, null::int),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-14', 'for_sale', 'large',     'Snowboard and bindings', '156 cm, bindings included.', 18000, 22000),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-09', 'stored',   'medium',    'Winter tires (4)', 'Studless, 205/55R16.', null, null),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-14', 'stored',   'medium',    '4-person tent', null, null, null),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-21', 'for_sale', 'large',     'Kids'' bike', '16 inch wheels.', 5000, 6000),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-09', 'stored',   'small',     'Holiday decorations', null, null, null),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-21', 'stored',   'medium',    'Stand mixer', null, null, null),
  ('00000000-0000-4000-a000-000000000011'::uuid, 'B-21', 'stored',   'small',     'Box of books', null, null, null),
  ('00000000-0000-4000-a000-000000000012'::uuid, 'B-30', 'stored',   'medium',    'Camping stove', null, null, null),
  ('00000000-0000-4000-a000-000000000012'::uuid, 'B-30', 'stored',   'small',     'Board games', null, null, null)
) as p (owner, loc, status, size, title, descr, floor, list);

update public.items set status = 'for_sale' where list_price is not null;
-- Staff have checked these two and put them in the shop.
update public.items set listed_at = now(), category = 'snow', condition = 'good', brand = 'Burton',
  condition_note = 'Scratches on the base, edges are fine.', width_cm = 30, height_cm = 156
where title = 'Snowboard and bindings';
update public.items set listed_at = now(), category = 'bikes', condition = 'very_good' where title = 'Kids'' bike';

select set_config('storage.item_write', '', false);
select set_config('storage.transition', '', false);

insert into public.scan_events (item_id, action, to_status, to_location_id, note)
select id, 'created', status, location_id, 'Seed data' from public.items;

insert into public.rentals (customer_id, location_id, kind, started_at)
select distinct on (i.location_id) i.owner_id, i.location_id,
  case l.kind when 'spot' then 'oversized' else 'bin' end::public.rental_kind,
  date_trunc('month', now()) - interval '2 months'
from public.items i join public.locations l on l.id = i.location_id;

-- Local tests sell cheap things, and nobody here can fill in Stripe's card page.
-- The rules themselves are tested in 19_protect_the_money.test.sql.
update public.settings set minimum_price_cents = 100, card_required = false;

-- Seeded customers have accepted the storage agreement (tested in 20_agreement_and_accounts.test.sql).
insert into public.agreement_acceptances (customer_id, version)
select id, private.current_agreement() from public.profiles where role = 'customer';

-- Phase 4: collection times over the next week, and a booked pickup for Jordan on the next pickup day.
insert into public.collection_windows (site_id, starts_at, ends_at, capacity)
select s.id, ((private.site_today(s.id) + d)::timestamp + interval '10 hours') at time zone s.timezone,
       ((private.site_today(s.id) + d)::timestamp + interval '12 hours') at time zone s.timezone, 6
from public.locations s, (values (1), (3), (6)) v(d)
where s.id = '10000000-0000-4000-a000-000000000002';

insert into public.pickups (id, site_id, customer_id, pickup_date, address, notes)
values ('30000000-0000-4000-a000-0000000000aa', '10000000-0000-4000-a000-000000000002',
  '00000000-0000-4000-a000-000000000012',
  (select min(d) from public.pickup_dates('10000000-0000-4000-a000-000000000002', 1) d), '401 Victoria St, Nelson', 'Side door, by the shed');
select private.create_item('00000000-0000-4000-a000-000000000012', 'expected', null, 'large', 'Kayak paddles',
  '20000000-0000-4000-a000-0000000000a1');
select private.create_item('00000000-0000-4000-a000-000000000012', 'expected', null, 'medium', 'Box of records',
  '20000000-0000-4000-a000-0000000000a2');
insert into public.pickup_items (pickup_id, item_id) values
  ('30000000-0000-4000-a000-0000000000aa', '20000000-0000-4000-a000-0000000000a1'),
  ('30000000-0000-4000-a000-0000000000aa', '20000000-0000-4000-a000-0000000000a2');

-- Phase 8: seeded people have already seen the customer app welcome.
-- They also said yes to AI, which is asked in the app and on the website.
update public.profiles set onboarded_at = now(), ai_allowed = true, ai_answered_at = now();

-- Locally a customer's own eBay goes to a stand-in (packages/api/integration/ebay-stand-in.ts).
update public.marketplaces set can_connect = true where slug = 'ebay';
