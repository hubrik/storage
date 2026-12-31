-- Someone sells a thing at home straight through our shop. They describe it, set the price and what
-- shipping costs, and send it to the buyer themselves: it never comes to us. We take the payment, keep
-- a fee, and hold the rest until it has arrived.

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------
alter table public.settings
  add column home_sales_open boolean not null default true,
  add column home_sale_fee_bps integer not null default 1000 check (home_sale_fee_bps between 0 and 10000),
  add column home_minimum_price_cents integer not null default 1000 check (home_minimum_price_cents >= 100),
  add column home_ship_days integer not null default 5 check (home_ship_days between 1 and 30),
  add column home_arrive_days integer not null default 14 check (home_arrive_days between 1 and 60);
comment on column public.settings.home_sale_fee_bps is
  'What we keep of the price of a thing sold from home. Not of the shipping: the seller pays that to the post office.';
comment on column public.settings.home_ship_days is 'The seller sends it within this many days, or the buyer gets their money back.';
comment on column public.settings.home_arrive_days is
  'This long after it was sent, the seller is paid unless the buyer says that something is wrong.';
grant update (home_sales_open, home_sale_fee_bps, home_minimum_price_cents, home_ship_days, home_arrive_days)
  on public.settings to authenticated; -- the policy lets only admins

create or replace view public.storefront_settings as
select
  return_window_days,
  privacy_email,
  bin_price_cents,
  shelf_price_cents,
  oversized_price_cents,
  intake_fee_cents,
  bin_intake_fee_cents,
  commission_rate_bps,
  home_plan_price_cents,
  free_rooms,
  free_things,
  home_ship_days,
  home_arrive_days
from public.settings;

-- So that what sold here says "on the STOR.IST shop". Not one of the sites to post on.
insert into public.marketplaces (slug, name, sort_order, is_active) values ('storist', 'the STOR.IST shop', 0, false);

-- ---------------------------------------------------------------------------
-- What is in the shop, and what sold
-- ---------------------------------------------------------------------------
create table public.home_listings (
  item_id uuid primary key references public.items (id) on delete cascade,
  -- What buyers read. Apart from the thing's own description, where people keep private notes.
  title text not null check (length(title) between 1 and 120),
  description text check (length(description) <= 4000),
  price_cents integer not null check (price_cents between 100 and 10000000),
  shipping_cents integer not null check (shipping_cents between 0 and 100000),
  listed_by uuid references public.profiles (id) on delete set null,
  listed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Taken out of the shop by us. The seller sees why, and cannot put it back.
  blocked_at timestamptz,
  blocked_reason text check (length(blocked_reason) <= 300)
);
comment on table public.home_listings is 'Things at home that are in the shop. Gone once it sells or is taken out.';

create table public.home_sales (
  order_id uuid primary key references public.orders (id) on delete cascade,
  item_id uuid not null references public.items (id),
  owner_id uuid not null references public.profiles (id),
  title text not null,
  price_cents integer not null,
  shipping_cents integer not null,
  fee_cents integer not null,
  buyer_name text,
  -- {line1, line2, city, province, postal_code}. Forgotten some time after the sale is over.
  ship_to jsonb,
  sold_at timestamptz not null default now(),
  ship_by timestamptz not null,
  reminded_at timestamptz,
  shipped_at timestamptz,
  carrier text check (length(carrier) <= 60),
  tracking text check (length(tracking) <= 100),
  -- When it is taken to have arrived.
  settles_at timestamptz,
  problem text check (length(problem) <= 1000),
  problem_at timestamptz,
  -- Called off: the refund is on its way, or done once refunded_at is set.
  cancelled_at timestamptz,
  cancel_reason text check (length(cancel_reason) <= 300),
  refund_error text,
  refunded_at timestamptz,
  done_at timestamptz
);
comment on table public.home_sales is 'The part of an order that is about sending it, for a thing sold from home. The money is in orders and the ledger.';
create index home_sales_item_idx on public.home_sales (item_id);
create index home_sales_owner_idx on public.home_sales (owner_id);
create index home_sales_open_idx on public.home_sales (order_id) where done_at is null and refunded_at is null;

alter table public.home_listings enable row level security;
alter table public.home_sales enable row level security;
revoke all on public.home_listings, public.home_sales from anon, authenticated;
grant select on public.home_listings, public.home_sales to authenticated;
-- Whoever sees the thing. RLS on items leaves out our team, for a thing at home.
create policy "Whoever sees the thing reads its listing" on public.home_listings for select to authenticated
  using ((select private.user_role()) = 'customer' and item_id in (select id from public.items));
-- The buyer's address is only for who can send it, and for an admin who settles a problem.
create policy "Whoever sells it reads the sale" on public.home_sales for select to authenticated
  using ((select private.is_admin()) or ((select private.user_role()) = 'customer'
    and (owner_id = (select auth.uid()) or item_id in (select private.team_items(true)))));

-- It is sold and still has to be sent.
create function private.home_sale_to_send(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.home_sales where item_id = p_item_id
    and shipped_at is null and cancelled_at is null and refunded_at is null and done_at is null);
$$;

-- ---------------------------------------------------------------------------
-- The shop shows it
-- ---------------------------------------------------------------------------
create or replace view public.storefront_items as
select
  i.id,
  coalesce(h.title, i.title) as title,
  case when h.item_id is null then i.description else h.description end as description,
  coalesce(h.price_cents, i.list_price) as price,
  i.size_category,
  greatest(i.updated_at, h.updated_at) as updated_at,
  coalesce(p.photos, '{}') as photos,
  case when h.item_id is null then (select nullif(trim(coalesce(a.city, b.city, c.city, d.city)), '')
   from public.locations a
   left join public.locations b on b.id = a.parent_id
   left join public.locations c on c.id = b.parent_id
   left join public.locations d on d.id = c.parent_id
   where a.id = i.location_id) end as pickup_city,
  i.category,
  g.name as category_name,
  i.brand,
  i.condition,
  i.condition_note,
  i.width_cm,
  i.depth_cm,
  i.height_cm,
  coalesce(h.listed_at, i.listed_at) as listed_at,
  coalesce(p.small_photos, '{}') as small_photos,
  i.model,
  i.color,
  -- Null: collected from us. Otherwise its owner sends it, for this much.
  h.shipping_cents
from public.items i
join public.categories g on g.slug = i.category
left join public.home_listings h on h.item_id = i.id and h.blocked_at is null
left join lateral (
  select
    array_agg(x.storage_path order by (h.item_id is not null and x.is_main) desc, x.kind desc, x.created_at) as photos,
    array_agg(coalesce(x.small_path, x.storage_path)
      order by (h.item_id is not null and x.is_main) desc, x.kind desc, x.created_at) as small_photos
  from public.item_photos x
  where x.item_id = i.id and x.published_at is not null
    and (x.kind in ('intake', 'listing') or (h.item_id is not null and x.kind = 'customer_pre'))
) p on true
where (i.status = 'for_sale' and i.listed_at is not null
    and i.list_price is not null and nullif(trim(i.title), '') is not null)
  or (h.item_id is not null and i.status = 'stored' and i.in_own_place and i.removed_at is null);

create or replace view public.storefront_sold as
select i.id, i.title, i.category
from public.items i
where i.status in ('sold', 'handed_over') and i.listed_at is not null and nullif(trim(i.title), '') is not null
  and exists (
    select 1 from public.orders o
    where o.item_id = i.id and o.status <> 'refunded' and o.created_at > now() - interval '90 days'
  )
union all
select i.id, s.title, i.category
from public.home_sales s join public.items i on i.id = s.item_id
where s.cancelled_at is null and s.refunded_at is null and s.sold_at > now() - interval '90 days'
  and i.category is not null;

create or replace function private.index_for_shop(p_item public.items)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category text;
  v_home public.home_listings;
begin
  select * into v_home from public.home_listings where item_id = p_item.id and blocked_at is null;
  if v_home.item_id is null and (p_item.status <> 'for_sale' or p_item.listed_at is null) then
    delete from private.shop_search where item_id = p_item.id;
    return;
  end if;
  if v_home.item_id is not null then
    p_item.title := v_home.title;
    p_item.description := v_home.description;
  end if;
  select name into v_category from public.categories where slug = p_item.category;
  insert into private.shop_search (item_id, words, doc)
  values (
    p_item.id,
    private.plain_words(concat_ws(' ', p_item.title, p_item.brand, p_item.model, p_item.color, v_category)),
    setweight(to_tsvector('pg_catalog.english', private.plain_words(p_item.title)), 'A')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.brand, p_item.model))), 'B')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(v_category)), 'C')
      || setweight(to_tsvector('pg_catalog.english', private.plain_words(concat_ws(' ', p_item.color, p_item.description, p_item.condition_note))), 'D')
  )
  on conflict (item_id) do update set words = excluded.words, doc = excluded.doc;
end;
$$;

create function private.home_listings_index()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.index_for_shop(i) from public.items i where i.id = coalesce(new.item_id, old.item_id);
  return null;
end;
$$;
create trigger home_listings_index after insert or update or delete on public.home_listings
  for each row execute function private.home_listings_index();

-- Adds to functions that others changed since they were written, instead of copying them here.
do $$
declare
  v_change record;
  v_old text;
begin
  for v_change in select * from (values
    -- Its photos are public while it is in the shop.
    ('public.listing_photo_work(integer)',
     $a$when i.status = 'for_sale' and p.kind in ('intake', 'listing') then$a$,
     $a$when (i.status = 'for_sale' and p.kind in ('intake', 'listing'))
          or (p.kind <> 'door_verification' and exists (
            select 1 from public.home_listings h where h.item_id = i.id and h.blocked_at is null)) then$a$),
    -- An order that its seller sends is undone in its own way.
    ('public.cancel_order(uuid, text, text)',
     $a$  v_returning := v_order.status = 'handed_over';$a$,
     $a$  if exists (select 1 from public.home_sales where order_id = p_order_id) then
    return private.undo_home_sale(p_order_id, p_refund_id, p_reason);
  end if;
  v_returning := v_order.status = 'handed_over';$a$),
    ('private.undo_sale(uuid, text, text)',
     $a$  select * into v_item from public.items where id = v_order.item_id;$a$,
     $a$  if exists (select 1 from public.home_sales where order_id = p_order_id) then
    perform private.undo_home_sale(p_order_id, p_refund_id, p_reason);
    return;
  end if;
  select * into v_item from public.items where id = v_order.item_id;$a$),
    ('public.buyer_order(uuid)',
     $a$  select * into v_item from public.items where id = v_order.item_id;$a$,
     $a$  if exists (select 1 from public.home_sales where order_id = v_order.id) then
    return private.home_order_for_buyer(v_order.id);
  end if;
  select * into v_item from public.items where id = v_order.item_id;$a$),
    ('public.undo_own_sale(uuid)',
     $a$  if v_item.removed_at is not null then$a$,
     $a$  if exists (select 1 from public.home_sales where item_id = v_item.id and shipped_at is not null
      and refunded_at is null) then
    raise exception 'It sold in our shop and is sent. It can come back once the buyer has their money back.'
      using errcode = '22023';
  end if;
  if v_item.removed_at is not null then$a$)
  ) as t (name, find, put)
  loop
    v_old := pg_catalog.pg_get_functiondef(v_change.name::regprocedure);
    if (length(v_old) - length(replace(v_old, v_change.find, ''))) <> length(v_change.find) then
      raise exception 'Could not change %', v_change.name;
    end if;
    execute replace(v_old, v_change.find, v_change.put);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- In the shop, and out of it
-- ---------------------------------------------------------------------------
-- Also to change what is in the shop. The kind of thing and its condition are facts about the thing;
-- the rest is only for buyers.
create function public.list_own_thing(
  p_item_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_condition public.item_condition,
  p_price integer,
  p_shipping integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.own_item(p_item_id);
  v_settings public.settings;
  v_listing public.home_listings;
begin
  select * into v_settings from public.settings;
  select * into v_listing from public.home_listings where item_id = v_item.id;
  if not v_settings.home_sales_open and v_listing.item_id is null then
    raise exception 'Selling from home in our shop is closed right now' using errcode = '22023';
  end if;
  if private.home_sale_to_send(v_item.id) then
    raise exception 'It is sold already. Send it to the buyer.' using errcode = '22023';
  end if;
  if v_listing.blocked_at is not null then
    raise exception 'We took this one out of the shop. Write to us if you think that is a mistake.' using errcode = '22023';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'Say what it is' using errcode = '22023';
  end if;
  if length(trim(p_title)) > 120 or length(trim(p_description)) > 4000 then
    raise exception 'That is too long' using errcode = '22023';
  end if;
  if p_condition is null then
    raise exception 'Say what condition it is in' using errcode = '22023';
  end if;
  if not exists (select 1 from public.categories where slug = p_category) then
    raise exception 'Choose what kind of thing it is' using errcode = '22023';
  end if;
  if coalesce(p_price, 0) < v_settings.home_minimum_price_cents then
    raise exception 'Set a price of at least %', private.money(v_settings.home_minimum_price_cents) using errcode = '22023';
  end if;
  if p_price > 10000000 then
    raise exception 'Set a price of up to $100,000' using errcode = '22023';
  end if;
  if p_shipping is null or p_shipping not between 0 and 100000 then
    raise exception 'Say what shipping costs, up to $1,000. Type 0 if it is free.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.item_photos where item_id = v_item.id and kind <> 'door_verification') then
    raise exception 'Add a photo first. Buyers want to see it.' using errcode = '22023';
  end if;
  update public.items set category = p_category, condition = p_condition
  where id = v_item.id and (category, condition) is distinct from (p_category, p_condition);
  insert into public.home_listings (item_id, title, description, price_cents, shipping_cents, listed_by)
  values (v_item.id, trim(p_title), nullif(trim(p_description), ''), p_price, p_shipping, auth.uid())
  on conflict (item_id) do update set title = excluded.title, description = excluded.description,
    price_cents = excluded.price_cents, shipping_cents = excluded.shipping_cents, updated_at = now();
end;
$$;

create function public.unlist_own_thing(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  -- One that we took out stays noted, so that it does not come back.
  delete from public.home_listings where item_id = v_item.id and blocked_at is null;
end;
$$;

-- Moved into storage, given away, deleted or sold elsewhere: it is not in the shop any more. Sold here and
-- not sent yet: it has to stay until it is.
create function private.items_leave_shop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('storage.home_sale', true), '') <> 'on' and private.home_sale_to_send(new.id) then
    raise exception 'Someone bought it in our shop. Send it to them, or cancel the sale first.'
      using errcode = '22023', hint = 'to_send';
  end if;
  delete from public.home_listings where item_id = new.id;
  return null;
end;
$$;
create trigger items_leave_shop after update on public.items
  for each row when ((old.status, old.removed_at, old.owner_id, old.in_own_place)
    is distinct from (new.status, new.removed_at, new.owner_id, new.in_own_place))
  execute function private.items_leave_shop();

-- ---------------------------------------------------------------------------
-- Someone bought it
-- ---------------------------------------------------------------------------
create function private.home_day(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_at at time zone 'America/Vancouver', 'FMMonth FMDD');
$$;

-- The seller hears of it by email and on their phone.
create function private.tell_home_seller(p_sale public.home_sales, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, item_id, title, body)
  values (p_sale.owner_id, 'item_sold', p_sale.item_id, p_title, p_body);
  insert into public.emails (to_email, to_name, subject, body, order_id)
  select p.email, p.full_name, p_title,
    p_body || E'\n\n{{site}}/stuff/' || p_sale.item_id || E'\n\nSTOR.IST', p_sale.order_id
  from public.profiles p where p.id = p_sale.owner_id and p.email is not null;
end;
$$;

create function private.tell_home_buyer(p_sale public.home_sales, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.emails (to_email, to_name, subject, body, order_id)
  select o.buyer_email, o.buyer_name, p_title,
    p_body || E'\n\nYour order:\n{{site}}/orders/' || o.buyer_token || E'\n\nSTOR.IST', o.id
  from public.orders o where o.id = p_sale.order_id and o.buyer_email is not null;
end;
$$;

-- The payment webhook, for a thing that its owner sends. Like record_storefront_payment: the first who paid
-- gets it, and 'refund' means that the webhook sends the money back.
create function public.record_home_payment(
  p_session_id text,
  p_payment_intent_id text,
  p_item_id uuid,
  p_amount integer,
  p_shipping integer,
  p_buyer_token uuid,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text,
  p_ship_to jsonb
)
returns public.storefront_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.storefront_payments;
  v_item public.items;
  v_listing public.home_listings;
  v_settings public.settings;
  v_order public.orders;
  v_sale public.home_sales;
  v_price integer := p_amount - p_shipping;
  v_fee integer;
begin
  if not private.is_service() then
    raise exception 'Only the payment webhook records sales' using errcode = '42501';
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
  select * into v_listing from public.home_listings where item_id = v_item.id and blocked_at is null for update;
  -- Taken out, sold, or dearer than when the buyer opened the payment page.
  if v_listing.item_id is null or v_item.status <> 'stored' or not v_item.in_own_place or v_item.removed_at is not null
     or v_price < v_listing.price_cents or p_shipping < v_listing.shipping_cents or p_ship_to is null then
    insert into public.storefront_payments (stripe_checkout_session_id, stripe_payment_intent_id, item_id, amount,
      buyer_token, outcome)
    values (p_session_id, p_payment_intent_id, p_item_id, p_amount, p_buyer_token, 'refund')
    returning * into v_payment;
    if nullif(trim(p_buyer_email), '') is not null then
      insert into public.emails (to_email, to_name, subject, body)
      values (p_buyer_email, p_buyer_name, 'Sorry, your order did not go through',
        'It sold, or its seller changed it, a moment before you paid. We have refunded your payment of '
        || private.money(p_amount) || ' in full; it reaches your card in 5 to 10 days.' || E'\n\nSTOR.IST');
    end if;
    return v_payment;
  end if;

  select * into v_settings from public.settings;
  v_fee := round(v_price::numeric * v_settings.home_sale_fee_bps / 10000)::integer;
  -- The whole payment, shipping too: that is what a refund gives back.
  insert into public.orders (item_id, channel, sale_price, buyer_name, buyer_email, buyer_phone, buyer_token,
    stripe_checkout_session_id, stripe_payment_intent_id, return_window_days)
  values (v_item.id, 'storefront', p_amount, nullif(trim(p_buyer_name), ''), nullif(trim(p_buyer_email), ''),
    nullif(trim(p_buyer_phone), ''), p_buyer_token, p_session_id, p_payment_intent_id, 0)
  returning * into v_order;
  insert into public.home_sales (order_id, item_id, owner_id, title, price_cents, shipping_cents, fee_cents,
    buyer_name, ship_to, ship_by)
  values (v_order.id, v_item.id, v_item.owner_id, v_listing.title, v_price, p_shipping, v_fee,
    v_order.buyer_name, p_ship_to, now() + make_interval(days => v_settings.home_ship_days))
  returning * into v_sale;
  delete from public.home_listings where item_id = v_item.id;
  -- Held until it has arrived: private.payout_position waits for an order that is only paid.
  perform private.post_ledger(v_item.owner_id, 'sale_credit', -p_amount,
    'Sold: ' || v_sale.title || case when p_shipping > 0 then ', with shipping' else '' end,
    'orders', v_order.id, 'sale:' || v_order.id);
  perform private.post_ledger(v_item.owner_id, 'commission', v_fee, 'Selling fee: ' || v_sale.title,
    'orders', v_order.id, 'commission:' || v_order.id);
  insert into public.storefront_payments (stripe_checkout_session_id, stripe_payment_intent_id, item_id, amount,
    buyer_token, outcome, order_id)
  values (p_session_id, p_payment_intent_id, p_item_id, p_amount, p_buyer_token, 'order', v_order.id)
  returning * into v_payment;

  perform private.tell_home_buyer(v_sale, 'You bought ' || v_sale.title,
    'Thanks for your order. You paid ' || private.money(p_amount) || ' for ' || v_sale.title
    || '. Its owner packs it and sends it to you by ' || private.home_day(v_sale.ship_by)
    || '. If they do not, you get your money back.');
  perform private.tell_home_seller(v_sale, v_sale.title || ' sold for ' || private.money(v_price),
    'Pack it and send it by ' || private.home_day(v_sale.ship_by)
    || '. The buyer''s address is on its page. Once it is on its way, say so there. You get '
    || private.money(p_amount - v_fee) || ' once it has arrived.');
  return v_payment;
end;
$$;

-- ---------------------------------------------------------------------------
-- The seller sends it, or calls it off
-- ---------------------------------------------------------------------------
create function private.my_home_sale(p_order_id uuid)
returns public.home_sales
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales;
begin
  select * into v_sale from public.home_sales where order_id = p_order_id for update;
  if v_sale.order_id is null or coalesce(private.user_role() <> 'customer', true)
     or (v_sale.owner_id is distinct from auth.uid() and v_sale.item_id not in (select private.team_items(true))) then
    raise exception 'That is not one of your sales' using errcode = '42501';
  end if;
  return v_sale;
end;
$$;

-- Also to correct the tracking number.
create function public.send_own_thing(p_order_id uuid, p_carrier text default null, p_tracking text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales := private.my_home_sale(p_order_id);
  v_item public.items;
  v_first boolean := v_sale.shipped_at is null;
begin
  if v_sale.cancelled_at is not null or v_sale.refunded_at is not null then
    raise exception 'This sale is cancelled. Do not send it.' using errcode = '22023';
  end if;
  if v_sale.done_at is not null then
    raise exception 'It has arrived already' using errcode = '22023';
  end if;
  update public.home_sales set
    shipped_at = coalesce(shipped_at, now()),
    settles_at = coalesce(settles_at, now() + make_interval(days => (select home_arrive_days from public.settings))),
    carrier = nullif(left(trim(p_carrier), 60), ''),
    tracking = nullif(left(trim(p_tracking), 100), '')
  where order_id = v_sale.order_id returning * into v_sale;
  if not v_first then
    return;
  end if;
  select * into v_item from public.items where id = v_sale.item_id for update;
  insert into public.own_sales (item_id, marketplace, price_cents, from_location_id, sold_by)
  values (v_item.id, 'storist', v_sale.price_cents, v_item.location_id, auth.uid());
  perform set_config('storage.home_sale', 'on', true);
  perform private.set_item_custody(v_item.id, null, v_item.label_id);
  perform private.transition_item(v_item.id, 'handed_over');
  perform set_config('storage.home_sale', '', true);
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
  values (v_item.id, v_item.label_id, auth.uid(), 'status_changed', v_item.status, 'handed_over', v_item.location_id,
    'Sent to its buyer');
  perform private.tell_home_buyer(v_sale, v_sale.title || ' is on its way',
    'Its owner sent it' || coalesce(' with ' || v_sale.carrier, '')
    || coalesce('. Tracking number: ' || v_sale.tracking, '') || '.' || E'\n\n'
    || 'When it is there, tell us on your order page. If something is wrong, tell us there before '
    || private.home_day(v_sale.settles_at) || ': after that we pay the seller.');
end;
$$;

-- The buyer gets everything back. Before it is sent, or when the buyer says that something is wrong.
create function public.cancel_own_thing_sale(p_order_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales := private.my_home_sale(p_order_id);
begin
  if v_sale.cancelled_at is not null or v_sale.refunded_at is not null then
    return; -- sent twice
  end if;
  if v_sale.done_at is not null or (v_sale.shipped_at is not null and v_sale.problem_at is null) then
    raise exception 'It is sent, so it cannot be cancelled any more' using errcode = '22023';
  end if;
  update public.home_sales set cancelled_at = now(),
    cancel_reason = coalesce(nullif(left(trim(p_reason), 300), ''), 'The seller cancelled the sale.')
  where order_id = v_sale.order_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- The buyer's page
-- ---------------------------------------------------------------------------
create function private.home_order_for_buyer(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'state', case when s.cancelled_at is not null then 'refunded' else o.status::text end,
    'order_id', o.id,
    'title', s.title,
    'amount', o.sale_price,
    'buyer_name', o.buyer_name,
    'return_window_days', 0,
    'return_window_ends_at', null,
    'why', case when s.cancelled_at is not null or o.status = 'refunded' then 'cancelled' end,
    'site', null,
    'booking', null,
    'sending', jsonb_build_object(
      'ship_by', s.ship_by, 'shipped_at', s.shipped_at, 'carrier', s.carrier, 'tracking', s.tracking,
      'settles_at', s.settles_at, 'problem', s.problem, 'ship_to', s.ship_to,
      'reason', coalesce(s.cancel_reason, o.refund_reason)))
  from public.home_sales s join public.orders o on o.id = s.order_id where s.order_id = p_order_id;
$$;

-- It is over: the money can go to the seller.
create function private.finish_home_sale(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales;
begin
  update public.home_sales set done_at = now()
  where order_id = p_order_id and shipped_at is not null and done_at is null
    and cancelled_at is null and refunded_at is null
  returning * into v_sale;
  if v_sale.order_id is null then
    return;
  end if;
  update public.orders set status = 'handed_over', return_window_ends_at = now()
  where id = p_order_id and status = 'paid';
  perform private.tell_home_seller(v_sale, 'The money for ' || v_sale.title || ' is yours',
    'You get ' || private.money(v_sale.price_cents + v_sale.shipping_cents - v_sale.fee_cents)
    || '. It pays what you owe us first, if anything. The rest can go to your bank: ask for it under Money.');
end;
$$;

-- "It arrived", or what is wrong.
create function public.buyer_says(p_token uuid, p_arrived boolean, p_problem text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales;
  v_problem text := nullif(left(trim(p_problem), 1000), '');
begin
  if not private.is_service() then
    raise exception 'Only the shop does this' using errcode = '42501';
  end if;
  select s.* into v_sale from public.home_sales s join public.orders o on o.id = s.order_id
  where o.buyer_token = p_token for update of s;
  if v_sale.order_id is null then
    raise exception 'No such order' using errcode = '22023';
  end if;
  if v_sale.done_at is not null or v_sale.cancelled_at is not null or v_sale.refunded_at is not null then
    if p_arrived then
      return; -- sent twice
    end if;
    raise exception 'This order is closed. Write to us instead.' using errcode = '22023';
  end if;
  if p_arrived then
    if v_sale.shipped_at is null then
      raise exception 'Its owner has not sent it yet' using errcode = '22023';
    end if;
    perform private.finish_home_sale(v_sale.order_id);
    return;
  end if;
  if v_problem is null then
    raise exception 'Say what is wrong' using errcode = '22023';
  end if;
  update public.home_sales set problem = v_problem, problem_at = coalesce(problem_at, now())
  where order_id = v_sale.order_id;
  if v_sale.problem is not distinct from v_problem then
    return;
  end if;
  perform private.tell_home_seller(v_sale, 'The buyer says something is wrong: ' || v_sale.title,
    'They wrote: ' || v_problem || E'\n\n'
    || 'You are paid once this is settled. If they are right, you can give them their money back on its page. If not, write to us.');
  insert into public.emails (to_email, to_name, subject, body, order_id)
  select p.email, p.full_name, 'A problem with an order from home: ' || v_sale.title,
    coalesce(v_sale.buyer_name, 'The buyer') || ' wrote: ' || v_problem
    || E'\n\nSettle it under Orders:\n{{site}}/admin/orders\n\nSTOR.IST', v_sale.order_id
  from public.profiles p where p.role = 'admin' and p.email is not null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Money back
-- ---------------------------------------------------------------------------
-- What public.cancel_order and private.undo_sale do for a thing that never came to us.
create function private.undo_home_sale(p_order_id uuid, p_refund_id text, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_sale public.home_sales;
  v_reason text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.status = 'refunded' then
    return v_order;
  end if;
  update public.home_sales set refunded_at = now(), refund_error = null where order_id = p_order_id returning * into v_sale;
  v_reason := coalesce(v_sale.cancel_reason, nullif(left(trim(p_reason), 300), ''));
  -- Same keys as cancel_order: one reversal per order.
  perform private.post_ledger(v_sale.owner_id, 'sale_credit', v_order.sale_price, 'Buyer refunded: ' || v_sale.title,
    'orders', v_order.id, 'sale-cancel:' || v_order.id);
  perform private.post_ledger(v_sale.owner_id, 'commission', -v_sale.fee_cents, 'Selling fee returned: ' || v_sale.title,
    'orders', v_order.id, 'commission-cancel:' || v_order.id);
  update public.orders set status = 'refunded', refunded_at = now(), refund_reason = v_reason, stripe_refund_id = p_refund_id
  where id = p_order_id returning * into v_order;
  perform private.tell_home_buyer(v_sale, 'You have your money back for ' || v_sale.title,
    coalesce(v_reason || E'\n\n', '') || 'We refunded ' || private.money(v_order.sale_price)
    || ' in full. It reaches your card in 5 to 10 days.');
  perform private.tell_home_seller(v_sale, 'The sale of ' || v_sale.title || ' is cancelled',
    coalesce(v_reason || E'\n\n', '') || 'The buyer got their money back, so you are not paid for it, and we take no fee. '
    || case when v_sale.shipped_at is null then 'It is still on your list. To sell it, put it in the shop again.'
       else 'If it comes back to you, say so on its page.' end);
  return v_order;
end;
$$;

-- Called off, and the money still has to go back. The function home-refunds does that at Stripe.
create function public.home_refund_work(p_limit integer default 20)
returns table (order_id uuid, payment_intent_id text, reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the refund job does this' using errcode = '42501';
  end if;
  return query
  select s.order_id, o.stripe_payment_intent_id, s.cancel_reason
  from public.home_sales s join public.orders o on o.id = s.order_id
  where s.cancelled_at is not null and s.refunded_at is null and o.stripe_payment_intent_id is not null
  order by s.cancelled_at limit greatest(p_limit, 0);
end;
$$;

create function public.home_refund_failed(p_order_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the refund job does this' using errcode = '42501';
  end if;
  update public.home_sales set refund_error = left(p_error, 300) where order_id = p_order_id and refunded_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- By itself
-- ---------------------------------------------------------------------------
create function private.tidy_home_sales()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.home_sales;
begin
  -- Not sent in time: the buyer gets their money back.
  update public.home_sales set cancelled_at = now(), cancel_reason = 'It was not sent in time.'
  where shipped_at is null and cancelled_at is null and refunded_at is null and done_at is null and ship_by < now();
  for v_sale in
    update public.home_sales set reminded_at = now()
    where shipped_at is null and cancelled_at is null and refunded_at is null and done_at is null
      and reminded_at is null and ship_by < now() + interval '36 hours' and sold_at < now() - interval '12 hours'
    returning *
  loop
    perform private.tell_home_seller(v_sale, 'Send ' || v_sale.title || ' by ' || private.home_day(v_sale.ship_by),
      'Someone bought it and is waiting. If it is on its way, say so on its page. If not, the buyer gets their money back on '
      || private.home_day(v_sale.ship_by) || '.');
  end loop;
  -- Sent a while ago, and the buyer did not say that anything is wrong.
  perform private.finish_home_sale(s.order_id)
  from public.home_sales s join public.orders o on o.id = s.order_id
  where s.shipped_at is not null and s.done_at is null and s.cancelled_at is null and s.refunded_at is null
    and s.problem_at is null and s.settles_at < now() and o.dispute_status is distinct from 'open';
  update public.home_sales set ship_to = null
  where ship_to is not null and coalesce(done_at, refunded_at) < now() - interval '90 days';
end;
$$;
select cron.schedule('tidy-home-sales', '*/10 * * * *', $$ select private.tidy_home_sales() $$);
select cron.schedule('home-refunds', '* * * * *', $$
  select private.call_function('home-refunds')
  where exists (select 1 from public.home_sales where cancelled_at is not null and refunded_at is null)
$$);

-- ---------------------------------------------------------------------------
-- The back office
-- ---------------------------------------------------------------------------
-- We side with the seller: they are paid. For the buyer there is cancel_order.
create function public.settle_home_sale(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins settle orders' using errcode = '42501';
  end if;
  perform private.finish_home_sale(p_order_id);
end;
$$;

-- What people put in the shop themselves. It is public, so an admin may see it, though not where it is kept.
create function public.home_listings_to_check()
returns table (item_id uuid, title text, price_cents integer, shipping_cents integer, listed_at timestamptz,
  seller_id uuid, seller text, blocked_at timestamptz, blocked_reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins check the shop' using errcode = '42501';
  end if;
  return query
  select h.item_id, h.title, h.price_cents, h.shipping_cents, h.listed_at, p.id, coalesce(p.full_name, p.email),
    h.blocked_at, h.blocked_reason
  from public.home_listings h join public.items i on i.id = h.item_id join public.profiles p on p.id = i.owner_id
  order by h.updated_at desc limit 200;
end;
$$;

-- With a reason: out of the shop. Without: its seller may sell it after all.
create function public.block_home_listing(p_item_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(left(trim(p_reason), 300), '');
  v_listing public.home_listings;
begin
  if not private.is_admin() then
    raise exception 'Only admins do this' using errcode = '42501';
  end if;
  update public.home_listings set blocked_at = case when v_reason is null then null else now() end,
    blocked_reason = v_reason, updated_at = now()
  where item_id = p_item_id returning * into v_listing;
  if v_listing.item_id is null then
    raise exception 'It is not in the shop any more' using errcode = 'P0002';
  end if;
  insert into public.emails (to_email, to_name, subject, body)
  select p.email, p.full_name,
    case when v_reason is null then v_listing.title || ' is in the shop again'
      else 'We took ' || v_listing.title || ' out of the shop' end,
    coalesce(v_reason || E'\n\nIf you think that is a mistake, write to us.', 'We had a look, and you can sell it.')
      || E'\n\nSTOR.IST'
  from public.items i join public.profiles p on p.id = i.owner_id where i.id = p_item_id and p.email is not null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deleting an account
-- ---------------------------------------------------------------------------
create function private.home_sale_blockers(p_customer_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.home_sales
    where owner_id = p_customer_id and done_at is null and refunded_at is null)
    then array['Something you sold has not reached its buyer yet.'] else '{}'::text[] end;
$$;

create or replace function public.account_deletion_blockers()
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  return private.home_sale_blockers(auth.uid()) || private.deletion_blockers(auth.uid());
end;
$$;

create function private.forget_home_sales()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_blockers text[] := private.home_sale_blockers(new.id);
begin
  if cardinality(v_blockers) > 0 then
    raise exception '%', v_blockers[1] using errcode = 'P0001', hint = 'blocked';
  end if;
  delete from public.home_listings where item_id in (select id from public.items where owner_id = new.id);
  return null;
end;
$$;
create trigger profiles_forget_home_sales after update of deleted_at on public.profiles
for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.forget_home_sales();

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.home_sale_to_send(uuid), private.home_listings_index(), private.items_leave_shop(),
  private.home_day(timestamptz), private.tell_home_seller(public.home_sales, text, text),
  private.tell_home_buyer(public.home_sales, text, text), private.my_home_sale(uuid),
  private.home_order_for_buyer(uuid), private.finish_home_sale(uuid), private.undo_home_sale(uuid, text, text),
  private.tidy_home_sales(), private.home_sale_blockers(uuid), private.forget_home_sales(),
  public.record_home_payment(text, text, uuid, integer, integer, uuid, text, text, text, jsonb),
  public.buyer_says(uuid, boolean, text), public.home_refund_work(integer), public.home_refund_failed(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.record_home_payment(text, text, uuid, integer, integer, uuid, text, text, text, jsonb),
  public.buyer_says(uuid, boolean, text), public.home_refund_work(integer), public.home_refund_failed(uuid, text)
  to service_role;
revoke execute on function
  public.list_own_thing(uuid, text, text, text, public.item_condition, integer, integer),
  public.unlist_own_thing(uuid), public.send_own_thing(uuid, text, text), public.cancel_own_thing_sale(uuid, text),
  public.settle_home_sale(uuid), public.home_listings_to_check(), public.block_home_listing(uuid, text)
  from public, anon;
grant execute on function
  public.list_own_thing(uuid, text, text, text, public.item_condition, integer, integer),
  public.unlist_own_thing(uuid), public.send_own_thing(uuid, text, text), public.cancel_own_thing_sale(uuid, text),
  public.settle_home_sale(uuid), public.home_listings_to_check(), public.block_home_listing(uuid, text)
  to authenticated;
