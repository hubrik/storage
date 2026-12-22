-- Phase 6: storefront. Public listings, orders, the one sale path, buyer collection, emails.
--
-- The storefront reads a view of for-sale items (no owner, no location). A buyer pays through
-- Stripe Checkout; the webhook calls record_storefront_payment, which locks the item: the first
-- paid buyer gets an order, the item becomes sold and the owner's credit is posted; anyone who
-- paid for it a moment later is refunded automatically. Every order and refund is recorded once.

-- ---------------------------------------------------------------------------
-- Listing photos: copies of for-sale photos in the public listing-photos bucket
-- ---------------------------------------------------------------------------
alter table public.item_photos add column published_at timestamptz;
comment on column public.item_photos.published_at is
  'Set while a copy is in the public listing-photos bucket (same path). Only for-sale items'' intake and listing photos are published.';

-- What the photo job should do: publish photos of for-sale items, unpublish the rest.
create or replace function public.listing_photo_work(p_limit integer default 100)
returns table (photo_id uuid, storage_path text, action text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job publishes photos' using errcode = '42501';
  end if;
  return query
  select p.id, p.storage_path, case when p.published_at is null then 'publish' else 'unpublish' end
  from public.item_photos p join public.items i on i.id = p.item_id
  where (p.published_at is null and i.status = 'for_sale' and p.kind in ('intake', 'listing'))
     or (p.published_at is not null and (i.status <> 'for_sale' or p.kind not in ('intake', 'listing')))
  order by p.created_at
  limit greatest(p_limit, 0);
end;
$$;
revoke execute on function public.listing_photo_work(integer) from public, anon, authenticated;
grant execute on function public.listing_photo_work(integer) to service_role;

create or replace function public.mark_listing_photo(p_photo_id uuid, p_published boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job publishes photos' using errcode = '42501';
  end if;
  update public.item_photos set published_at = case when p_published then now() end where id = p_photo_id;
end;
$$;
revoke execute on function public.mark_listing_photo(uuid, boolean) from public, anon, authenticated;
grant execute on function public.mark_listing_photo(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- The public storefront: for-sale items with a price. Never the owner or the location.
-- A plain (owner's rights) view on purpose: it is the only way anon reads items.
-- ---------------------------------------------------------------------------
create view public.storefront_items as
select
  i.id,
  i.title,
  i.description,
  i.list_price as price,
  i.size_category,
  i.updated_at,
  coalesce(
    (select array_agg(p.storage_path order by p.kind desc, p.created_at)
     from public.item_photos p
     where p.item_id = i.id and p.published_at is not null and p.kind in ('intake', 'listing')),
    '{}'
  ) as photos
from public.items i
where i.status = 'for_sale' and i.list_price is not null and nullif(trim(i.title), '') is not null;
comment on view public.storefront_items is 'Public: what the shop shows. Photo paths are in the listing-photos bucket.';
revoke all on public.storefront_items from anon, authenticated;
grant select on public.storefront_items to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
create type public.sales_channel as enum ('storefront', 'ebay', 'facebook');
create type public.order_status as enum ('paid', 'handed_over', 'refunded');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete restrict,
  channel public.sales_channel not null,
  sale_price integer not null check (sale_price > 0),
  channel_fees integer not null default 0 check (channel_fees >= 0),
  buyer_name text,
  buyer_email text,
  buyer_phone text,
  status public.order_status not null default 'paid',
  buyer_token uuid not null unique default gen_random_uuid(),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  return_window_ends_at timestamptz not null,
  refunded_at timestamptz,
  refund_reason text,
  stripe_refund_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.orders.buyer_token is 'Secret in the buyer''s order link: lets them see the order and book a collection time.';
comment on column public.orders.channel_fees is 'Cents. Fees the channel kept (eBay, card). Storage.ai absorbs them (open decision default).';
create unique index orders_one_live_per_item on public.orders (item_id) where status <> 'refunded';
create index orders_created_idx on public.orders (created_at desc);

create trigger orders_set_updated_at before update on public.orders
for each row execute function private.set_updated_at();

alter table public.orders enable row level security;
create policy "Staff read orders" on public.orders for select to authenticated using ((select private.is_staff()));
revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;

alter table public.collection_bookings
  add constraint collection_bookings_order_fk foreign key (order_id) references public.orders (id) on delete restrict;
create unique index collection_bookings_one_per_order on public.collection_bookings (order_id) where status = 'booked';

-- A buyer's thing handed over: the order is done.
create or replace function private.order_handed_over()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'handed_over' and old.status = 'sold' then
    update public.orders set status = 'handed_over' where item_id = new.id and status = 'paid';
  end if;
  return new;
end;
$$;
revoke execute on function private.order_handed_over() from public, anon, authenticated;
create trigger items_order_handed_over after update of status on public.items
for each row execute function private.order_handed_over();

-- Every storefront payment Stripe reports, once: it became an order, or it is refunded.
create table public.storefront_payments (
  stripe_checkout_session_id text primary key,
  stripe_payment_intent_id text,
  item_id uuid not null references public.items (id) on delete restrict,
  amount integer not null,
  buyer_token uuid not null unique,
  outcome text not null check (outcome in ('order', 'refund')),
  order_id uuid references public.orders (id) on delete restrict,
  stripe_refund_id text,
  created_at timestamptz not null default now()
);
alter table public.storefront_payments enable row level security;
create policy "Admins read storefront payments" on public.storefront_payments for select to authenticated
using ((select private.is_admin()));
revoke all on public.storefront_payments from anon, authenticated;
grant select on public.storefront_payments to authenticated;

-- ---------------------------------------------------------------------------
-- Emails: an outbox, sent by the send-emails edge function
-- ---------------------------------------------------------------------------
create table public.emails (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,
  to_name text,
  subject text not null,
  body text not null,
  order_id uuid references public.orders (id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);
create index emails_unsent_idx on public.emails (created_at) where sent_at is null;
alter table public.emails enable row level security;
revoke all on public.emails from anon, authenticated;

create or replace function public.claim_emails(p_limit integer default 50)
returns setof public.emails
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the mail job sends email' using errcode = '42501';
  end if;
  return query
  with picked as (
    select id from public.emails where sent_at is null order by created_at
    limit greatest(p_limit, 0) for update skip locked
  )
  update public.emails e set sent_at = now() from picked where e.id = picked.id
  returning e.*;
end;
$$;
revoke execute on function public.claim_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_emails(integer) to service_role;

create or replace function public.email_failed(p_email_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the mail job sends email' using errcode = '42501';
  end if;
  -- Back in the queue for the next run.
  update public.emails set sent_at = null, error = left(p_error, 500) where id = p_email_id;
end;
$$;
revoke execute on function public.email_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.email_failed(uuid, text) to service_role;

create or replace function private.money(p_cents integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select '$' || to_char(p_cents / 100.0, 'FM999,990.00')
$$;
revoke execute on function private.money(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The sale path for a paid storefront checkout
-- ---------------------------------------------------------------------------
create or replace function public.record_storefront_payment(
  p_session_id text,
  p_payment_intent_id text,
  p_item_id uuid,
  p_amount integer,
  p_buyer_token uuid,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text
)
returns public.storefront_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.storefront_payments;
  v_item public.items;
  v_order public.orders;
  v_settings public.settings;
  v_owner public.profiles;
  v_site text := 'Storage.ai';
  v_title text;
begin
  if not private.is_service() then
    raise exception 'Only the payment webhook records sales' using errcode = '42501';
  end if;
  select * into v_payment from public.storefront_payments where stripe_checkout_session_id = p_session_id;
  if found then
    return v_payment;
  end if;

  -- One sale at a time per item: the second buyer waits here and then finds it sold.
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  select * into v_payment from public.storefront_payments where stripe_checkout_session_id = p_session_id;
  if found then
    return v_payment;
  end if;

  if v_item.status <> 'for_sale' or p_amount < coalesce(v_item.floor_price, 1) then
    insert into public.storefront_payments (stripe_checkout_session_id, stripe_payment_intent_id, item_id, amount,
      buyer_token, outcome)
    values (p_session_id, p_payment_intent_id, p_item_id, p_amount, p_buyer_token, 'refund')
    returning * into v_payment;
    if nullif(trim(p_buyer_email), '') is not null then
      insert into public.emails (to_email, to_name, subject, body)
      values (p_buyer_email, p_buyer_name, 'Sorry, ' || coalesce(nullif(trim(v_item.title), ''), 'that item') || ' just sold',
        'Someone bought it a moment before you. We have refunded your payment of ' || private.money(p_amount)
        || ' in full; it reaches your card in 5 to 10 days.' || E'\n\n' || 'Storage.ai, Nelson BC');
    end if;
    return v_payment;
  end if;

  select * into v_settings from public.settings;
  insert into public.orders (item_id, channel, sale_price, buyer_name, buyer_email, buyer_phone, buyer_token,
    stripe_checkout_session_id, stripe_payment_intent_id, return_window_ends_at)
  values (v_item.id, 'storefront', p_amount, nullif(trim(p_buyer_name), ''), nullif(trim(p_buyer_email), ''),
    nullif(trim(p_buyer_phone), ''), p_buyer_token, p_session_id, p_payment_intent_id,
    now() + make_interval(days => v_settings.return_window_days))
  returning * into v_order;

  perform private.change_status(v_item, 'sold', 'Sold on the storefront');
  perform private.post_sale(v_item.id, p_amount, 'orders', v_order.id);

  insert into public.storefront_payments (stripe_checkout_session_id, stripe_payment_intent_id, item_id, amount,
    buyer_token, outcome, order_id)
  values (p_session_id, p_payment_intent_id, p_item_id, p_amount, p_buyer_token, 'order', v_order.id)
  returning * into v_payment;

  v_title := coalesce(nullif(trim(v_item.title), ''), 'your item');
  if v_order.buyer_email is not null then
    insert into public.emails (to_email, to_name, subject, body, order_id)
    values (v_order.buyer_email, v_order.buyer_name, 'You bought ' || v_title,
      'Thanks for your order. You paid ' || private.money(p_amount) || ' for ' || v_title || '.' || E'\n\n'
      || 'Pick it up at the Storage.ai unit in Nelson. Book a collection time here:' || E'\n'
      || '{{site}}/orders/' || v_order.buyer_token::text || E'\n\n'
      || 'You can return it within ' || v_settings.return_window_days || ' days for a full refund.' || E'\n\n' || v_site,
      v_order.id);
  end if;
  select * into v_owner from public.profiles where id = v_item.owner_id;
  if v_owner.email is not null then
    insert into public.emails (to_email, to_name, subject, body, order_id)
    values (v_owner.email, v_owner.full_name, v_title || ' sold for ' || private.money(p_amount),
      'Good news: ' || v_title || ' sold on the Storage.ai shop for ' || private.money(p_amount) || '.' || E'\n\n'
      || 'Your share, ' || private.money(p_amount - round(p_amount::numeric * v_settings.commission_rate_bps / 10000)::integer)
      || ', comes off your bill now. Once the buyer''s ' || v_settings.return_window_days
      || '-day return window ends you can also have it paid to your bank. Open the app to see it.' || E'\n\n' || v_site,
      v_order.id);
  end if;
  return v_payment;
end;
$$;
revoke execute on function public.record_storefront_payment(text, text, uuid, integer, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_storefront_payment(text, text, uuid, integer, uuid, text, text, text) to service_role;

create or replace function public.record_storefront_refund(p_session_id text, p_refund_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the payment webhook records refunds' using errcode = '42501';
  end if;
  update public.storefront_payments set stripe_refund_id = p_refund_id
  where stripe_checkout_session_id = p_session_id and outcome = 'refund' and stripe_refund_id is null;
end;
$$;
revoke execute on function public.record_storefront_refund(text, text) from public, anon, authenticated;
grant execute on function public.record_storefront_refund(text, text) to service_role;

-- A paid order cancelled before handover (admin, cancel-order edge function, after the refund):
-- the sale is reversed in the ledger, the item goes back on sale, the buyer's booking is cancelled.
create or replace function public.cancel_order(p_order_id uuid, p_refund_id text, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item public.items;
  v_booking uuid;
begin
  if not private.is_service() then
    raise exception 'Only the order service cancels orders' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'No such order' using errcode = '22023';
  end if;
  if v_order.status = 'refunded' then
    return v_order;
  end if;
  if v_order.status <> 'paid' then
    raise exception 'Only an order not yet handed over can be cancelled here' using errcode = '22023';
  end if;
  select * into v_item from public.items where id = v_order.item_id for update;
  -- Reverse the owner's credit and the commission.
  perform private.post_ledger(v_item.owner_id, 'sale_credit', v_order.sale_price, 'Sale cancelled: ' || coalesce(v_item.title, 'item'),
    'orders', v_order.id, 'sale-cancel:' || v_order.id::text);
  perform private.post_ledger(v_item.owner_id, 'commission',
    -(select amount from public.ledger_entries where idempotency_key = 'commission:' || v_order.id::text),
    'Commission returned: ' || coalesce(v_item.title, 'item'), 'orders', v_order.id, 'commission-cancel:' || v_order.id::text);
  select b.id into v_booking from public.collection_bookings b where b.order_id = v_order.id and b.status = 'booked';
  if v_booking is not null then
    update public.collection_bookings set status = 'cancelled' where id = v_booking;
  end if;
  if v_item.status = 'sold' then
    perform private.change_status(v_item, 'for_sale', 'Order cancelled and refunded');
  end if;
  update public.orders set status = 'refunded', refunded_at = now(), refund_reason = left(p_reason, 300),
    stripe_refund_id = p_refund_id
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;
revoke execute on function public.cancel_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Buyer's order page (storefront-order edge function, with the token from the order link)
-- ---------------------------------------------------------------------------
create or replace function public.buyer_order(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_payment public.storefront_payments;
  v_order public.orders;
  v_item public.items;
  v_booking record;
begin
  if not private.is_service() then
    raise exception 'Only the shop reads orders' using errcode = '42501';
  end if;
  select * into v_order from public.orders where buyer_token = p_token;
  if not found then
    select * into v_payment from public.storefront_payments where buyer_token = p_token;
    if found then
      return jsonb_build_object('state', 'refunded', 'amount', v_payment.amount);
    end if;
    return jsonb_build_object('state', 'pending');
  end if;
  select * into v_item from public.items where id = v_order.item_id;
  select b.id, b.window_id, w.starts_at, w.ends_at into v_booking
  from public.collection_bookings b join public.collection_windows w on w.id = b.window_id
  where b.order_id = v_order.id and b.status = 'booked';
  return jsonb_build_object(
    'state', v_order.status,
    'order_id', v_order.id,
    'title', v_item.title,
    'amount', v_order.sale_price,
    'buyer_name', v_order.buyer_name,
    'return_window_ends_at', v_order.return_window_ends_at,
    'booking', case when v_booking.id is null then null
      else jsonb_build_object('id', v_booking.id, 'window_id', v_booking.window_id, 'starts_at', v_booking.starts_at, 'ends_at', v_booking.ends_at) end
  );
end;
$$;
revoke execute on function public.buyer_order(uuid) from public, anon, authenticated;
grant execute on function public.buyer_order(uuid) to service_role;

-- Collection times a buyer can book (same windows as customers, same capacity).
create or replace function public.buyer_collection_slots()
returns table (window_id uuid, starts_at timestamptz, ends_at timestamptz, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.starts_at, w.ends_at,
    (w.capacity - (select count(*) from public.collection_bookings b where b.window_id = w.id and b.status <> 'cancelled'))::integer
  from public.collection_windows w
  where w.starts_at > now() and private.is_service()
    and w.capacity > (select count(*) from public.collection_bookings b where b.window_id = w.id and b.status <> 'cancelled')
  order by w.starts_at
$$;
revoke execute on function public.buyer_collection_slots() from public, anon, authenticated;
grant execute on function public.buyer_collection_slots() to service_role;

create or replace function public.book_buyer_collection(p_token uuid, p_window_id uuid)
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_window public.collection_windows;
  v_booking public.collection_bookings;
begin
  if not private.is_service() then
    raise exception 'Only the shop books collection times' using errcode = '42501';
  end if;
  select * into v_order from public.orders where buyer_token = p_token for update;
  if not found or v_order.status <> 'paid' then
    raise exception 'No order to collect' using errcode = '22023';
  end if;
  select * into v_window from public.collection_windows where id = p_window_id for update;
  if not found or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  select * into v_booking from public.collection_bookings where order_id = v_order.id and status = 'booked';
  if found then
    if v_booking.window_id = p_window_id then
      return v_booking;
    end if;
    -- Moving to another time.
    update public.collection_bookings set status = 'cancelled' where id = v_booking.id;
  end if;
  if (select count(*) from public.collection_bookings b where b.window_id = v_window.id and b.status <> 'cancelled')
     >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;
  insert into public.collection_bookings (window_id, order_id) values (v_window.id, v_order.id)
  returning * into v_booking;
  insert into public.collection_booking_items (booking_id, item_id) values (v_booking.id, v_order.item_id);
  return v_booking;
end;
$$;
revoke execute on function public.book_buyer_collection(uuid, uuid) from public, anon, authenticated;
grant execute on function public.book_buyer_collection(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Pulling a buyer's thing: it moves to the collection shelf and stays sold.
-- ---------------------------------------------------------------------------
create or replace function public.pull_item(p_item_id uuid, p_shelf_code text, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_shelf public.labels;
  v_booking public.collection_bookings;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  v_shelf := private.label_by_code(p_shelf_code);
  if v_shelf.target_type <> 'shelf' then
    raise exception 'Scan the collection shelf' using errcode = '22023';
  end if;
  if v_item.status in ('ready', 'sold') and v_item.location_id = v_shelf.target_id then
    return v_item;
  end if;
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is null
     or not ((v_item.status = 'return_requested' and v_booking.customer_id = v_item.owner_id)
             or (v_item.status = 'sold' and v_booking.order_id is not null)) then
    raise exception 'That thing is not booked for collection' using errcode = '22023';
  end if;
  perform public.move_item(v_item.id, v_shelf.target_id, p_new_label_code);
  if v_item.status = 'return_requested' then
    select * into v_item from public.items where id = p_item_id for update;
    perform private.change_status(v_item, 'ready', 'Pulled for collection');
  end if;
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- ---------------------------------------------------------------------------
-- Schedule: send queued email and keep listing photos in step, every minute.
-- ---------------------------------------------------------------------------
select cron.schedule('send-emails', '* * * * *', $$ select private.call_function('send-emails') $$);
select cron.schedule('publish-listing-photos', '* * * * *', $$ select private.call_function('publish-listing-photos') $$);
