-- Phase 7: cross-listing. One listing row per item per channel, kept in step with the item.
--
-- The item is the source of truth. A trigger on items says what each listing should be (listed
-- or ended) and marks it for syncing; the sync-listings job does the work at the channel and
-- reports back. eBay is automated. Facebook Marketplace is staff-assisted: staff post by hand
-- from a queue and take listings down when told to.
-- A sale on any channel runs one sale path (private.record_sale). Selling the item pulls every
-- other listing.

alter type public.notification_kind add value if not exists 'take_down';

alter table public.settings
  add column ebay_enabled boolean not null default false,
  add column facebook_enabled boolean not null default true;
comment on column public.settings.ebay_enabled is 'List things for sale on eBay. Off until the eBay seller account is connected.';
comment on column public.settings.facebook_enabled is 'Queue things for sale for staff to post on Facebook Marketplace.';
grant update (ebay_enabled, facebook_enabled) on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------
create type public.listing_status as enum ('pending', 'active', 'ended', 'failed');
create type public.listing_goal as enum ('listed', 'ended');

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete cascade,
  channel public.sales_channel not null check (channel <> 'storefront'),
  goal public.listing_goal not null default 'listed',
  status public.listing_status not null default 'pending',
  external_id text,
  offer_id text,
  url text,
  version integer not null default 1,
  synced_version integer,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (item_id, channel)
);
comment on table public.listings is
  'One row per item per channel. goal is what the item says it should be; status is what the channel has. The storefront reads items directly and has no rows here.';
comment on column public.listings.version is 'Raised on every change the channel must hear about; a sync applies only if no newer change arrived meanwhile.';
create index listings_work_idx on public.listings (channel, status, next_attempt_at);

create trigger listings_set_updated_at before update on public.listings
for each row execute function private.set_updated_at();

alter table public.listings enable row level security;
create policy "Staff read listings" on public.listings for select to authenticated using ((select private.is_staff()));
revoke all on public.listings from anon, authenticated;
grant select on public.listings to authenticated;

-- Each channel order is handled once: it became an order, or it arrived for a thing already sold.
create table public.channel_orders (
  channel public.sales_channel not null,
  external_order_id text not null,
  item_id uuid references public.items (id) on delete set null,
  outcome text not null check (outcome in ('order', 'conflict')),
  order_id uuid references public.orders (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (channel, external_order_id)
);
alter table public.channel_orders enable row level security;
create policy "Staff read channel orders" on public.channel_orders for select to authenticated using ((select private.is_staff()));
revoke all on public.channel_orders from anon, authenticated;
grant select on public.channel_orders to authenticated;

alter table public.orders add column external_order_id text;
create unique index orders_external_idx on public.orders (channel, external_order_id) where external_order_id is not null;

-- Where the eBay order poll got to.
create table public.channel_cursors (
  channel public.sales_channel primary key,
  polled_until timestamptz not null
);
alter table public.channel_cursors enable row level security;
revoke all on public.channel_cursors from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Keeping listings in step with the item
-- ---------------------------------------------------------------------------
create or replace function private.sync_listings_for_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.settings;
  v_channel public.sales_channel;
  v_kick boolean := false;
  v_listing public.listings;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status
     and new.list_price is not distinct from old.list_price
     and new.title is not distinct from old.title
     and new.description is not distinct from old.description then
    return new;
  end if;
  select * into v_settings from public.settings;

  if new.status = 'for_sale' then
    foreach v_channel in array array['ebay', 'facebook']::public.sales_channel[] loop
      continue when v_channel = 'ebay' and not v_settings.ebay_enabled;
      continue when v_channel = 'facebook' and not v_settings.facebook_enabled;
      insert into public.listings (item_id, channel) values (new.id, v_channel)
      on conflict (item_id, channel) do update set
        goal = 'listed',
        version = public.listings.version + 1,
        -- Facebook posts are not edited automatically: staff see the new price in the queue.
        status = case when public.listings.channel = 'facebook' and public.listings.status = 'active'
                        and public.listings.goal = 'listed' then 'active'::public.listing_status
                      else 'pending'::public.listing_status end,
        attempts = 0, next_attempt_at = null;
      v_kick := v_kick or v_channel = 'ebay';
    end loop;
  else
    -- Not for sale any more (sold anywhere, withdrawn, coming home): pull every listing.
    for v_listing in
      select * from public.listings l where l.item_id = new.id and l.goal = 'listed' for update
    loop
      if v_listing.external_id is null and v_listing.url is null and v_listing.offer_id is null then
        -- Never reached the channel: nothing to take down.
        update public.listings set goal = 'ended', status = 'ended', version = version + 1,
          attempts = 0, next_attempt_at = null, last_error = null
        where id = v_listing.id;
      else
        update public.listings set goal = 'ended', status = 'pending', version = version + 1,
          attempts = 0, next_attempt_at = null
        where id = v_listing.id;
        if v_listing.channel = 'facebook' then
          -- Tell staff to take the post down.
          insert into public.notifications (user_id, kind, item_id, title, body)
          select p.id, 'take_down', new.id, 'Take down on Facebook',
            coalesce(new.title, 'A thing') || ' is no longer for sale. Remove the Facebook post.'
          from public.profiles p where p.role in ('staff', 'admin');
        else
          v_kick := true;
        end if;
      end if;
    end loop;
  end if;

  if v_kick then
    -- Sync now rather than at the next minute. Skipped quietly when the job's secrets are not set.
    begin
      perform private.call_function('sync-listings');
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;
revoke execute on function private.sync_listings_for_item() from public, anon, authenticated;

create trigger items_sync_listings
after insert or update of status, list_price, title, description on public.items
for each row execute function private.sync_listings_for_item();

-- ---------------------------------------------------------------------------
-- The sync job (service only)
-- ---------------------------------------------------------------------------
-- Claim eBay listings to sync: each is leased for five minutes so two runs never work on one.
create or replace function public.claim_listing_work(p_channel public.sales_channel, p_limit integer default 25)
returns table (
  listing_id uuid,
  item_id uuid,
  goal public.listing_goal,
  version integer,
  external_id text,
  offer_id text,
  title text,
  description text,
  price integer,
  size_category public.size_category,
  photos text[]
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  if not private.is_service() then
    raise exception 'Only the sync job claims listing work' using errcode = '42501';
  end if;
  for v_listing in
    select l.* from public.listings l
    where l.channel = p_channel and l.status = 'pending'
      and (l.next_attempt_at is null or l.next_attempt_at <= now())
    order by l.updated_at
    limit greatest(p_limit, 0)
    for update skip locked
  loop
    update public.listings set next_attempt_at = now() + interval '5 minutes' where id = v_listing.id;
    return query
    select v_listing.id, i.id, v_listing.goal, v_listing.version, v_listing.external_id, v_listing.offer_id,
      i.title, i.description, i.list_price, i.size_category,
      coalesce((select array_agg(p.storage_path order by p.kind desc, p.created_at) from public.item_photos p
        where p.item_id = i.id and p.published_at is not null), '{}')
    from public.items i where i.id = v_listing.item_id;
  end loop;
end;
$$;
revoke execute on function public.claim_listing_work(public.sales_channel, integer) from public, anon, authenticated;
grant execute on function public.claim_listing_work(public.sales_channel, integer) to service_role;

-- The channel did what was asked. If the item changed meanwhile, the listing stays pending.
create or replace function public.listing_synced(
  p_listing_id uuid,
  p_version integer,
  p_external_id text,
  p_offer_id text,
  p_url text
)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  if not private.is_service() then
    raise exception 'Only the sync job records listings' using errcode = '42501';
  end if;
  update public.listings l set
    external_id = coalesce(p_external_id, l.external_id),
    offer_id = coalesce(p_offer_id, l.offer_id),
    url = coalesce(p_url, l.url),
    synced_version = p_version,
    last_synced_at = now(),
    last_error = null,
    attempts = 0,
    next_attempt_at = null,
    status = case when l.version <> p_version then 'pending'::public.listing_status
                  when l.goal = 'listed' then 'active'::public.listing_status else 'ended'::public.listing_status end
  where l.id = p_listing_id
  returning * into v_listing;
  return v_listing;
end;
$$;
revoke execute on function public.listing_synced(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.listing_synced(uuid, integer, text, text, text) to service_role;

-- The channel refused or did not answer: tried again at 1, 4 and 9 minutes, then left failed for
-- staff to see and retry. Ids the channel gave before failing are kept.
create or replace function public.listing_failed(
  p_listing_id uuid,
  p_version integer,
  p_error text,
  p_offer_id text default null
)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  if not private.is_service() then
    raise exception 'Only the sync job records listings' using errcode = '42501';
  end if;
  update public.listings l set
    offer_id = coalesce(p_offer_id, l.offer_id),
    attempts = l.attempts + 1,
    last_error = left(p_error, 500),
    status = case when l.version <> p_version then 'pending'::public.listing_status
                  when l.attempts + 1 >= 4 then 'failed'::public.listing_status else 'pending'::public.listing_status end,
    next_attempt_at = case when l.version <> p_version then null
                           else now() + make_interval(mins => (l.attempts + 1) * (l.attempts + 1)) end
  where l.id = p_listing_id
  returning * into v_listing;
  return v_listing;
end;
$$;
revoke execute on function public.listing_failed(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.listing_failed(uuid, integer, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Staff actions
-- ---------------------------------------------------------------------------
create or replace function public.retry_listing(p_listing_id uuid)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  perform private.require_staff();
  update public.listings set status = 'pending', attempts = 0, next_attempt_at = null
  where id = p_listing_id and status in ('failed', 'pending')
  returning * into v_listing;
  if not found then
    raise exception 'That listing has nothing to retry' using errcode = '22023';
  end if;
  begin
    perform private.call_function('sync-listings');
  exception when others then
    null;
  end;
  return v_listing;
end;
$$;
revoke execute on function public.retry_listing(uuid) from public, anon;
grant execute on function public.retry_listing(uuid) to authenticated;

-- Staff posted a thing on Facebook by hand and paste the post's address back.
create or replace function public.facebook_posted(p_listing_id uuid, p_url text)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  perform private.require_staff();
  if p_url !~* '^https://([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)/' then
    raise exception 'Paste the Facebook post''s address (https://www.facebook.com/…)' using errcode = '22023';
  end if;
  select * into v_listing from public.listings where id = p_listing_id and channel = 'facebook' for update;
  if not found then
    raise exception 'No such Facebook listing' using errcode = 'P0002';
  end if;
  if v_listing.goal <> 'listed' then
    raise exception 'That thing is no longer for sale. Do not post it.' using errcode = '22023';
  end if;
  update public.listings set url = p_url, status = 'active', synced_version = version, last_synced_at = now(),
    last_error = null
  where id = p_listing_id
  returning * into v_listing;
  return v_listing;
end;
$$;
revoke execute on function public.facebook_posted(uuid, text) from public, anon;
grant execute on function public.facebook_posted(uuid, text) to authenticated;

-- Staff took a Facebook post down (or updated its price after a change).
create or replace function public.facebook_done(p_listing_id uuid)
returns public.listings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.listings;
begin
  perform private.require_staff();
  update public.listings set
    status = case when goal = 'listed' then 'active'::public.listing_status else 'ended'::public.listing_status end,
    synced_version = version, last_synced_at = now(), last_error = null
  where id = p_listing_id and channel = 'facebook' and status = 'pending' and (url is not null or goal = 'ended')
  returning * into v_listing;
  if not found then
    raise exception 'Nothing to do for that listing' using errcode = '22023';
  end if;
  return v_listing;
end;
$$;
revoke execute on function public.facebook_done(uuid) from public, anon;
grant execute on function public.facebook_done(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- One sale path for channel orders (eBay now; Facebook recorded by staff)
-- ---------------------------------------------------------------------------
create or replace function private.record_sale(
  p_channel public.sales_channel,
  p_external_order_id text,
  p_item_id uuid,
  p_price integer,
  p_fees integer,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text
)
returns public.channel_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seen public.channel_orders;
  v_item public.items;
  v_order public.orders;
  v_settings public.settings;
  v_owner public.profiles;
  v_title text;
  v_where text := case p_channel when 'ebay' then 'eBay' when 'facebook' then 'Facebook Marketplace' else 'the shop' end;
begin
  select * into v_seen from public.channel_orders where channel = p_channel and external_order_id = p_external_order_id;
  if found then
    return v_seen;
  end if;
  -- One sale at a time per item: a sale elsewhere at the same moment waits here, then finds it sold.
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  select * into v_seen from public.channel_orders where channel = p_channel and external_order_id = p_external_order_id;
  if found then
    return v_seen;
  end if;

  if v_item.status <> 'for_sale' then
    insert into public.channel_orders (channel, external_order_id, item_id, outcome)
    values (p_channel, p_external_order_id, v_item.id, 'conflict')
    returning * into v_seen;
    -- Staff must cancel and refund it on the channel; it shows as a sync problem.
    update public.listings set status = 'failed', last_error = left(v_where || ' order ' || p_external_order_id
      || ' came in after this thing sold elsewhere. Cancel the order and refund the buyer on ' || v_where || '.', 500)
    where item_id = v_item.id and channel = p_channel;
    return v_seen;
  end if;

  select * into v_settings from public.settings;
  insert into public.orders (item_id, channel, sale_price, channel_fees, buyer_name, buyer_email, buyer_phone,
    external_order_id, return_window_ends_at)
  values (v_item.id, p_channel, p_price, greatest(coalesce(p_fees, 0), 0), nullif(trim(p_buyer_name), ''),
    nullif(trim(p_buyer_email), ''), nullif(trim(p_buyer_phone), ''), p_external_order_id,
    now() + make_interval(days => v_settings.return_window_days))
  returning * into v_order;

  -- Selling the item pulls every other listing (the listings trigger) and the storefront (its view).
  perform private.change_status(v_item, 'sold', 'Sold on ' || v_where);
  perform private.post_sale(v_item.id, p_price, 'orders', v_order.id);
  -- This channel's own listing ended with the sale.
  update public.listings set status = 'ended', goal = 'ended', last_error = null, attempts = 0, next_attempt_at = null
  where item_id = v_item.id and channel = p_channel;

  insert into public.channel_orders (channel, external_order_id, item_id, outcome, order_id)
  values (p_channel, p_external_order_id, v_item.id, 'order', v_order.id)
  returning * into v_seen;

  v_title := coalesce(nullif(trim(v_item.title), ''), 'your item');
  select * into v_owner from public.profiles where id = v_item.owner_id;
  if v_owner.email is not null then
    insert into public.emails (to_email, to_name, subject, body, order_id)
    values (v_owner.email, v_owner.full_name, v_title || ' sold for ' || private.money(p_price),
      'Good news: ' || v_title || ' sold on ' || v_where || ' for ' || private.money(p_price) || '.' || E'\n\n'
      || 'Your share, ' || private.money(p_price - round(p_price::numeric * v_settings.commission_rate_bps / 10000)::integer)
      || ', comes off your bill now. Once the buyer''s ' || v_settings.return_window_days
      || '-day return window ends you can also have it paid to your bank. Open the app to see it.' || E'\n\n' || 'Storage.ai',
      v_order.id);
  end if;
  return v_seen;
end;
$$;
revoke execute on function private.record_sale(public.sales_channel, text, uuid, integer, integer, text, text, text)
  from public, anon, authenticated;

-- An eBay order, from the sync job's poll.
create or replace function public.record_ebay_order(
  p_order_id text,
  p_item_id uuid,
  p_price integer,
  p_fees integer,
  p_buyer_name text,
  p_buyer_email text
)
returns public.channel_orders
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the sync job records eBay orders' using errcode = '42501';
  end if;
  return private.record_sale('ebay', p_order_id, p_item_id, p_price, p_fees, p_buyer_name, p_buyer_email, null);
end;
$$;
revoke execute on function public.record_ebay_order(text, uuid, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.record_ebay_order(text, uuid, integer, integer, text, text) to service_role;

-- A Facebook sale, recorded by staff. The buyer pays at handover; p_sale_id makes a double submit harmless.
create or replace function public.record_facebook_sale(
  p_sale_id uuid,
  p_item_id uuid,
  p_price integer,
  p_buyer_name text,
  p_buyer_phone text
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seen public.channel_orders;
  v_order public.orders;
begin
  perform private.require_staff();
  if coalesce(p_price, 0) <= 0 then
    raise exception 'Enter the price the buyer agreed' using errcode = '22023';
  end if;
  v_seen := private.record_sale('facebook', p_sale_id::text, p_item_id, p_price, 0, p_buyer_name, null, p_buyer_phone);
  if v_seen.outcome = 'conflict' then
    raise exception 'That thing is no longer for sale' using errcode = '22023';
  end if;
  select * into v_order from public.orders where id = v_seen.order_id;
  return v_order;
end;
$$;
revoke execute on function public.record_facebook_sale(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.record_facebook_sale(uuid, uuid, integer, text, text) to authenticated;

-- The eBay poll's cursor.
create or replace function public.channel_cursor(p_channel public.sales_channel)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select polled_until from public.channel_cursors where channel = p_channel and private.is_service()
$$;
revoke execute on function public.channel_cursor(public.sales_channel) from public, anon, authenticated;
grant execute on function public.channel_cursor(public.sales_channel) to service_role;

create or replace function public.set_channel_cursor(p_channel public.sales_channel, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the sync job moves the cursor' using errcode = '42501';
  end if;
  insert into public.channel_cursors (channel, polled_until) values (p_channel, p_until)
  on conflict (channel) do update set polled_until = greatest(public.channel_cursors.polled_until, excluded.polled_until);
end;
$$;
revoke execute on function public.set_channel_cursor(public.sales_channel, timestamptz) from public, anon, authenticated;
grant execute on function public.set_channel_cursor(public.sales_channel, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Schedule: sync listings and poll eBay orders every minute.
-- ---------------------------------------------------------------------------
select cron.schedule('sync-listings', '* * * * *', $$ select private.call_function('sync-listings') $$);
