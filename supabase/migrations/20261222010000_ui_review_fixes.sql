-- Fixes from the UI review: where to collect belongs to each site, buyers see why they were
-- refunded, staff check a thing before it goes out and see where things are, and customers can
-- change a collection time or keep a thing they asked to bring home.

-- ---------------------------------------------------------------------------
-- 1. Each site has its own address and contact. There will be several sites, in several cities.
-- ---------------------------------------------------------------------------
alter table public.locations
  add column address text check (length(address) <= 300),
  add column city text check (length(city) <= 80),
  add column phone text check (length(phone) <= 40),
  add column email text check (length(email) <= 200),
  add constraint locations_contact_on_sites
    check (kind = 'site' or num_nonnulls(address, city, phone, email) = 0);
comment on column public.locations.address is 'Sites only. Where buyers collect; shown on their order page and receipt.';
comment on column public.locations.city is 'Sites only. Shown in the shop before someone buys.';
grant update (address, city, phone, email) on public.locations to authenticated;

-- A place and everything above it up to the site, nearest first: [{kind, name}, ...].
create or replace function private.location_path(p_location_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up as (
    select l.id, l.parent_id, l.kind, l.name, 0 as depth from public.locations l where l.id = p_location_id
    union all
    select l.id, l.parent_id, l.kind, l.name, up.depth + 1
    from up join public.locations l on l.id = up.parent_id
    where up.depth < 6
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'name', name) order by depth), '[]'::jsonb)
  from up where kind <> 'region';
$$;
revoke execute on function private.location_path(uuid) from public, anon, authenticated;

-- The site a thing is at, or was last at once it has been handed over. Null when it never had a place.
create or replace function private.item_site(p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with recursive place as (
    select coalesce(
      (select i.location_id from public.items i where i.id = p_item_id),
      (select e.from_location_id from public.scan_events e
       where e.item_id = p_item_id and e.from_location_id is not null
       order by e.occurred_at desc limit 1)
    ) as id
  ),
  up as (
    select l.* from public.locations l join place on place.id = l.id
    union all
    select l.* from up join public.locations l on l.id = up.parent_id
  )
  select jsonb_build_object(
    'address', nullif(trim(address), ''), 'city', nullif(trim(city), ''),
    'phone', nullif(trim(phone), ''), 'email', nullif(trim(email), ''))
  from up where kind = 'site';
$$;
revoke execute on function private.item_site(uuid) from public, anon, authenticated;

-- The shop shows the city, so people know before they pay. Still never the owner or the exact
-- place. Written out here because visitors may execute no functions. Bins sit at most three below
-- their site (site > locker > shelf > bin).
create or replace view public.storefront_items as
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
  ) as photos,
  (select nullif(trim(coalesce(a.city, b.city, c.city, d.city)), '')
   from public.locations a
   left join public.locations b on b.id = a.parent_id
   left join public.locations c on c.id = b.parent_id
   left join public.locations d on d.id = c.parent_id
   where a.id = i.location_id) as pickup_city
from public.items i
where i.status = 'for_sale' and i.list_price is not null and nullif(trim(i.title), '') is not null;

-- ---------------------------------------------------------------------------
-- 2. The buyer's order page: where to collect, and the real reason for a refund.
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
      -- Paid, but no order was made: someone else had just bought it.
      return jsonb_build_object('state', 'refunded', 'amount', v_payment.amount, 'why', 'already_sold',
        'title', (select i.title from public.items i where i.id = v_payment.item_id),
        'site', private.item_site(v_payment.item_id));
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
    'why', case when v_order.status <> 'refunded' then null
      when v_order.returned_at is not null then 'returned' else 'cancelled' end,
    'site', private.item_site(v_order.item_id),
    'booking', case when v_booking.id is null then null
      else jsonb_build_object('id', v_booking.id, 'window_id', v_booking.window_id, 'starts_at', v_booking.starts_at, 'ends_at', v_booking.ends_at) end
  );
end;
$$;

-- Unchanged except for where to pick it up, who to ask, and the refund email's last line.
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
  v_place jsonb;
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
        || ' in full; it reaches your card in 5 to 10 days.' || E'\n\n' || 'Storage.ai');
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
  v_place := private.item_site(v_item.id);
  if v_order.buyer_email is not null then
    insert into public.emails (to_email, to_name, subject, body, order_id)
    values (v_order.buyer_email, v_order.buyer_name, 'You bought ' || v_title,
      'Thanks for your order. You paid ' || private.money(p_amount) || ' for ' || v_title || '.' || E'\n\n'
      || 'Pick it up at the Storage.ai unit' || coalesce(' in ' || (v_place ->> 'city'), '')
      || coalesce(':' || E'\n' || (v_place ->> 'address') || E'\n\n', '. ')
      || 'Book a collection time here:' || E'\n'
      || '{{site}}/orders/' || v_order.buyer_token::text || E'\n\n'
      || case when v_settings.return_window_days > 0
           then 'You can return it within ' || private.days_text(v_settings.return_window_days) || ' for a full refund.' || E'\n\n'
           else '' end
      || case when v_place ->> 'phone' is not null or v_place ->> 'email' is not null
           then 'Questions? ' || concat_ws(' or ', v_place ->> 'phone', v_place ->> 'email') || E'\n\n' else '' end
      || v_site,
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

-- ---------------------------------------------------------------------------
-- 3. Staff: where a thing is and whose it is, and a check before it is handed over.
-- ---------------------------------------------------------------------------
create or replace function private.lookup_label(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_label public.labels;
  v_item public.items;
  v_loc public.locations;
begin
  select * into v_label from public.labels where code = private.normalize_label_code(p_code);
  if not found then
    return jsonb_build_object('found', false);
  end if;

  if v_label.target_type = 'item' then
    select * into v_item from public.items where id = v_label.target_id;
  end if;

  if not private.is_staff() then
    -- Owners see their own item; everyone else only learns it is a Storage.ai label.
    if v_label.retired_at is null and v_item.id is not null and v_item.owner_id = auth.uid() then
      return jsonb_build_object('found', true, 'code', v_label.code, 'target_type', 'item',
        'item_id', v_item.id, 'title', v_item.title, 'status', v_item.status);
    end if;
    return jsonb_build_object('found', true, 'code', v_label.code,
      'bound', v_label.target_id is not null and v_label.retired_at is null);
  end if;

  if v_label.target_type in ('bin', 'shelf', 'spot') then
    select * into v_loc from public.locations where id = v_label.target_id;
  end if;
  return jsonb_build_object(
    'found', true,
    'code', v_label.code,
    'bound', v_label.target_id is not null,
    'retired', v_label.retired_at is not null,
    'target_type', v_label.target_type,
    'target_id', v_label.target_id,
    'location_name', v_loc.name,
    'item_count', case when v_loc.id is not null then
      (select count(*) from public.items i where i.location_id = v_loc.id) end,
    'item_id', v_item.id,
    'title', v_item.title,
    'status', v_item.status,
    -- For a thing, its owner and where it is. For a bin or spot, who rents it and what holds it.
    'owner_name', coalesce(
      (select p.full_name from public.profiles p where p.id = v_item.owner_id),
      (select p.full_name from public.rentals r join public.profiles p on p.id = r.customer_id
       where r.location_id = v_loc.id and r.ended_at is null limit 1)),
    'path', private.location_path(coalesce(v_item.location_id, v_loc.parent_id))
  );
end;
$$;

-- What staff see before they hand a thing over. The refusals match hand_over, which checks again.
-- Not marked stable: the API runs those read-only, and finding the thing by its label locks its row.
create or replace function public.handover_check(p_item_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_booking public.collection_bookings;
  v_order public.orders;
  v_window public.collection_windows;
begin
  perform private.require_staff();
  v_item := private.item_by_label(p_item_code);
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is null then
    raise exception 'This thing has no collection booked' using errcode = '42501', hint = 'not_booked';
  end if;
  if not ((v_item.status = 'ready' and v_booking.customer_id = v_item.owner_id)
          or (v_item.status = 'sold' and v_booking.order_id is not null)) then
    raise exception 'That thing is % and cannot be handed over', v_item.status using errcode = '22023';
  end if;
  select * into v_window from public.collection_windows where id = v_booking.window_id;
  select * into v_order from public.orders where id = v_booking.order_id;
  return jsonb_build_object(
    'item_id', v_item.id,
    'title', v_item.title,
    'for_name', case when v_order.id is not null then v_order.buyer_name
      else (select p.full_name from public.profiles p where p.id = v_item.owner_id) end,
    'buyer', v_order.id is not null,
    -- Shop and eBay buyers paid online; Facebook buyers pay here.
    'amount_due', case when v_order.channel = 'facebook' then v_order.sale_price else 0 end,
    'starts_at', v_window.starts_at,
    'ends_at', v_window.ends_at,
    'photo_path', (select ph.storage_path from public.item_photos ph where ph.item_id = v_item.id
      order by ph.kind = 'customer_pre', ph.created_at desc limit 1)
  );
end;
$$;
revoke execute on function public.handover_check(text) from public, anon;
grant execute on function public.handover_check(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Customers: change a collection time, or keep a thing after all.
-- ---------------------------------------------------------------------------
insert into private.item_transitions (from_status, to_status) values ('return_requested', 'stored');

-- Move a booking to another time in one step, so a full window never loses the old one.
create or replace function public.move_collection(p_booking_id uuid, p_window_id uuid)
returns public.collection_bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.collection_bookings;
  v_window public.collection_windows;
begin
  -- Window first, then booking: the same order as book_collection.
  select * into v_window from public.collection_windows where id = p_window_id for update;
  select * into v_booking from public.collection_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.customer_id is distinct from auth.uid() then
    raise exception 'That is not your booking' using errcode = '42501';
  end if;
  if v_booking.status <> 'booked' then
    raise exception 'That booking is no longer open' using errcode = '22023';
  end if;
  if v_booking.window_id = p_window_id then
    return v_booking;
  end if;
  if v_window.id is null or v_window.starts_at <= now() then
    raise exception 'Pick one of the offered times' using errcode = '22023';
  end if;
  if (select count(*) from public.collection_bookings b where b.window_id = v_window.id and b.status <> 'cancelled')
     >= v_window.capacity then
    raise exception 'That time is full. Pick another.' using errcode = '23514';
  end if;
  update public.collection_bookings set window_id = v_window.id where id = v_booking.id returning * into v_booking;
  return v_booking;
end;
$$;
revoke execute on function public.move_collection(uuid, uuid) from public, anon;
grant execute on function public.move_collection(uuid, uuid) to authenticated;

-- Changed their mind before staff pulled it: it stays stored, and its collection time is given up.
create or replace function public.keep_stored(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
  v_booking public.collection_bookings;
begin
  if v_item.status = 'ready' then
    raise exception 'It is already waiting on the collection shelf. You can still change the time.' using errcode = '22023';
  end if;
  if v_item.status <> 'return_requested' then
    raise exception 'Only things coming home can be kept stored' using errcode = '22023';
  end if;
  v_booking := private.active_booking(v_item.id);
  if v_booking.id is not null then
    if exists (select 1 from public.collection_booking_items bi
               where bi.booking_id = v_booking.id and bi.item_id <> v_item.id) then
      delete from public.collection_booking_items where booking_id = v_booking.id and item_id = v_item.id;
    else
      update public.collection_bookings set status = 'cancelled' where id = v_booking.id;
    end if;
  end if;
  perform private.change_status(v_item, 'stored', 'Kept in storage after all');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;
revoke execute on function public.keep_stored(uuid) from public, anon;
grant execute on function public.keep_stored(uuid) to authenticated;
