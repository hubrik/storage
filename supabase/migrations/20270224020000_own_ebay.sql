-- Someone connects their own eBay account, and puts things at home up for sale there from here. The
-- sale is theirs: eBay pays them, and they mail it or hand it over. We put it on eBay, take it off when
-- it is sold elsewhere, and notice when it sells. The work at eBay is done by the edge functions
-- own-ebay (when asked) and own-ebay-sync (every few minutes).

-- Whether an account there can be connected. Off until our keys for eBay are in place.
alter table public.marketplaces add column can_connect boolean not null default false;

create table public.own_ebay_accounts (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  -- eBay's own id for the person, which stays when they change their user name.
  ebay_user_id text not null check (length(ebay_user_id) between 1 and 200),
  username text not null check (length(username) between 1 and 200),
  -- Where their things are mailed from or picked up.
  postal_code text check (postal_code ~ '^[A-Z][0-9][A-Z] [0-9][A-Z][0-9]$'),
  connected_at timestamptz not null default now(),
  -- eBay no longer takes our word for them: they took back their permission, or it ran out.
  must_reconnect boolean not null default false,
  -- Sales are read up to here.
  orders_until timestamptz not null default now(),
  checked_at timestamptz
);
create index own_ebay_accounts_ebay_user on public.own_ebay_accounts (ebay_user_id);
comment on table public.own_ebay_accounts is
  'The eBay account someone connected. What lets us in is in Vault, named own_ebay:<profile id>.';

-- A sign-in at eBay that has begun. The person who comes back must be the one who left.
create table private.own_ebay_starts (
  state_hash text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.own_ebay_listings (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.own_ebay_accounts (profile_id) on delete cascade,
  item_id uuid references public.items (id) on delete set null,
  -- Our name for it at eBay: the id of the thing.
  sku uuid not null,
  offer_id text not null,
  listing_id text not null check (listing_id ~ '^[0-9A-Za-z-]{1,40}$'),
  price_cents integer not null check (price_cents > 0),
  -- What the buyer pays for mailing. Null: it is not mailed.
  mail_cents integer check (mail_cents between 0 and 1000000),
  pickup boolean not null,
  -- ending: to be taken off. ended: it is off. sold: eBay sold it.
  state text not null default 'live' check (state in ('live', 'ending', 'ended', 'sold')),
  error text,
  -- Orders that were counted already.
  order_ids text[] not null default '{}',
  listed_at timestamptz not null default now(),
  -- When it last went on, came off or sold.
  changed_at timestamptz not null default now(),
  constraint own_ebay_listings_some_way check (pickup or mail_cents is not null),
  unique (profile_id, sku)
);
-- For sale on one eBay account at a time.
create unique index own_ebay_listings_once on public.own_ebay_listings (sku) where state in ('live', 'ending');
create index own_ebay_listings_item on public.own_ebay_listings (item_id);

alter table public.own_ebay_accounts enable row level security;
alter table public.own_ebay_listings enable row level security;
alter table private.own_ebay_starts enable row level security;
revoke all on public.own_ebay_accounts, public.own_ebay_listings from anon, authenticated;
revoke all on private.own_ebay_starts from public, anon, authenticated;
grant select (profile_id, username, postal_code, connected_at, must_reconnect) on public.own_ebay_accounts to authenticated;
grant select (id, item_id, listing_id, price_cents, mail_cents, pickup, state, error, listed_at)
  on public.own_ebay_listings to authenticated;
create policy "Customers read their own eBay account" on public.own_ebay_accounts for select to authenticated
  using ((select private.user_role()) = 'customer' and profile_id = (select auth.uid()));
create policy "Whoever sees the thing reads its eBay listing" on public.own_ebay_listings for select to authenticated
  using ((select private.user_role()) = 'customer' and item_id in (select id from public.items));

-- ---------------------------------------------------------------------------
-- Connecting. Only our functions, which first check who asks.
-- ---------------------------------------------------------------------------

-- Refuses unless this person can put things on eBay now.
create function private.require_own_ebay(p_user uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.marketplaces where slug = 'ebay' and is_active and can_connect) then
    raise exception 'eBay cannot be connected yet' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and role = 'customer' and deleted_at is null) then
    raise exception 'Only customers can connect eBay' using errcode = '42501';
  end if;
  if not private.has_unlimited_home(p_user) then
    raise exception 'Selling on eBay from here is part of the Unlimited plan.'
      using errcode = 'P0001', hint = 'plan';
  end if;
end;
$$;

create function public.own_ebay_start(p_user uuid, p_state_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_own_ebay(p_user);
  delete from private.own_ebay_starts where profile_id = p_user or created_at < now() - interval '1 hour';
  insert into private.own_ebay_starts (state_hash, profile_id) values (p_state_hash, p_user);
end;
$$;

-- True once, for the person who began, within the hour.
create function public.own_ebay_returned(p_user uuid, p_state_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.own_ebay_starts
  where state_hash = p_state_hash and profile_id = p_user and created_at > now() - interval '1 hour';
  return found;
end;
$$;

create function private.forget_own_ebay(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where name = 'own_ebay:' || p_user;
  delete from private.own_ebay_starts where profile_id = p_user;
  delete from public.own_ebay_accounts where profile_id = p_user;
end;
$$;

create function public.own_ebay_connected(p_user uuid, p_ebay_user_id text, p_username text, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := 'own_ebay:' || p_user;
  v_secret uuid;
begin
  -- Another account than before: what was listed belongs to the old one.
  if exists (select 1 from public.own_ebay_accounts where profile_id = p_user and ebay_user_id <> p_ebay_user_id) then
    perform private.forget_own_ebay(p_user);
  end if;
  insert into public.own_ebay_accounts (profile_id, ebay_user_id, username)
  values (p_user, p_ebay_user_id, p_username)
  on conflict (profile_id) do update set username = excluded.username, must_reconnect = false, connected_at = now();
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then
    perform vault.create_secret(p_token, v_name, 'Lets us sell on this customer''s own eBay account');
  else
    perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;

create function public.own_ebay_forget(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$ select private.forget_own_ebay(p_user) $$;

-- eBay tells us that someone closed their eBay account. Everything about it goes. Returns how many had it.
create function public.own_ebay_closed(p_ebay_user_id text, p_username text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_n integer := 0;
begin
  for v_user in select profile_id from public.own_ebay_accounts
    where ebay_user_id = p_ebay_user_id or lower(username) = lower(p_username)
  loop
    perform private.forget_own_ebay(v_user);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- What lets us in, or null when nothing is connected.
create function public.own_ebay_token(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.decrypted_secret from vault.decrypted_secrets s
  join public.own_ebay_accounts a on a.profile_id = p_user
  where s.name = 'own_ebay:' || p_user;
$$;

create function public.own_ebay_must_reconnect(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$ update public.own_ebay_accounts set must_reconnect = true where profile_id = p_user $$;

-- ---------------------------------------------------------------------------
-- Putting a thing on eBay
-- ---------------------------------------------------------------------------

-- The thing as it goes on eBay, once it is clear that this person may sell it.
create function public.own_ebay_item(p_user uuid, p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_before text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  perform private.require_own_ebay(p_user);
  -- The rules for whose thing it is ask who is signed in.
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  v_item := private.own_item(p_item_id);
  perform set_config('request.jwt.claim.sub', v_before, true);
  if private.home_sale_to_send(p_item_id) then
    raise exception 'It is sold already. Send it to the buyer.' using errcode = '22023';
  end if;
  if exists (select 1 from public.own_ebay_listings
      where sku = p_item_id and state in ('live', 'ending') and profile_id <> p_user) then
    raise exception 'It is on someone else''s eBay already' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'title', v_item.title, 'description', v_item.description, 'brand', v_item.brand, 'model', v_item.model,
    'color', v_item.color, 'condition', v_item.condition, 'condition_note', v_item.condition_note,
    'photos', coalesce((select jsonb_agg(p.storage_path order by p.is_main desc, p.created_at, p.id)
      from public.item_photos p where p.item_id = v_item.id), '[]'),
    'offer_id', (select offer_id from public.own_ebay_listings where profile_id = p_user and sku = p_item_id));
end;
$$;

-- It is on eBay now. Refuses when it was sold or moved in the meantime: then it must come off again.
create function public.own_ebay_listed(
  p_user uuid, p_item_id uuid, p_offer_id text, p_listing_id text,
  p_price integer, p_mail integer, p_pickup boolean, p_postal_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.own_ebay_item(p_user, p_item_id);
  update public.own_ebay_accounts set postal_code = p_postal_code where profile_id = p_user;
  insert into public.own_ebay_listings
    (profile_id, item_id, sku, offer_id, listing_id, price_cents, mail_cents, pickup)
  values (p_user, p_item_id, p_item_id, p_offer_id, p_listing_id, p_price, p_mail, p_pickup)
  on conflict (profile_id, sku) do update set
    item_id = excluded.item_id, offer_id = excluded.offer_id, listing_id = excluded.listing_id,
    price_cents = excluded.price_cents, mail_cents = excluded.mail_cents, pickup = excluded.pickup,
    state = 'live', error = null, listed_at = now(), changed_at = now();
  insert into public.own_posts (item_id, marketplace, posted_by) values (p_item_id, 'ebay', p_user)
  on conflict (item_id, marketplace, lower(coalesce(site_name, ''))) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- Taking it off: when asked, and by itself once it cannot be sold any more
-- ---------------------------------------------------------------------------
create function private.end_own_ebay(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.own_ebay_listings set state = 'ending', error = null where sku = p_item_id and state = 'live';
  if found then
    perform private.call_function('own-ebay-sync');
  end if;
end;
$$;

create function private.own_ebay_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'items' then
    perform private.end_own_ebay(new.id);
  elsif tg_op = 'DELETE' then
    perform private.end_own_ebay(old.item_id);
  else
    perform private.end_own_ebay(new.item_id);
  end if;
  return null;
end;
$$;
-- Sold elsewhere, or by hand.
create trigger own_sales_end_ebay after insert on public.own_sales
for each row execute function private.own_ebay_follow();
-- Sold in our shop: before it is sent.
create trigger home_sales_end_ebay after insert on public.home_sales
for each row execute function private.own_ebay_follow();
-- "It is not on eBay any more."
create trigger own_posts_end_ebay after delete on public.own_posts
for each row when (old.marketplace = 'ebay') execute function private.own_ebay_follow();
-- Deleted, given away, or on its way to storage.
create trigger items_end_own_ebay after update of status, removed_at, owner_id, in_own_place on public.items
for each row when (old.in_own_place and (new.status <> 'stored' or not new.in_own_place
  or new.removed_at is not null or new.owner_id is distinct from old.owner_id))
execute function private.own_ebay_follow();

create function public.own_ebay_ended(p_user uuid, p_item_id uuid, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_error is not null then
    update public.own_ebay_listings set error = left(p_error, 300) where profile_id = p_user and sku = p_item_id;
    return;
  end if;
  update public.own_ebay_listings set state = 'ended', error = null, changed_at = now()
  where profile_id = p_user and sku = p_item_id and state in ('live', 'ending');
  if found then
    delete from public.own_posts where item_id = p_item_id and marketplace = 'ebay';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- It sold on eBay
-- ---------------------------------------------------------------------------

-- As sell_own_thing did it, for a thing that is known to be theirs to sell.
create function private.own_thing_sold(
  p_item public.items, p_price integer, p_marketplace text, p_site_name text, p_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.own_sales (item_id, marketplace, site_name, price_cents, from_location_id, sold_by)
  values (p_item.id, p_marketplace, p_site_name, p_price, p_item.location_id, p_by);
  delete from public.own_posts where item_id = p_item.id and marketplace = p_marketplace
    and lower(coalesce(site_name, '')) = lower(coalesce(p_site_name, ''));
  perform private.set_item_custody(p_item.id, null, p_item.label_id);
  perform private.transition_item(p_item.id, 'handed_over');
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
  values (p_item.id, p_item.label_id, p_by, 'status_changed', p_item.status, 'handed_over', p_item.location_id,
    'Sold by its owner');
end;
$$;

create or replace function public.sell_own_thing(
  p_item_id uuid,
  p_price integer default null,
  p_marketplace text default null,
  p_site_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.own_item(p_item_id);
  v_site text;
begin
  if p_price not between 0 and 10000000 then
    raise exception 'Type a price of up to $100,000' using errcode = '22023';
  end if;
  if p_marketplace is not null then
    v_site := private.site_name_for(p_marketplace, p_site_name);
  end if;
  perform private.own_thing_sold(v_item, p_price, p_marketplace, v_site, auth.uid());
end;
$$;

-- One paid order. Returns what came of it: 'sold', 'known' (said by hand already), 'too_late' (sold
-- elsewhere, or not at home any more), 'repeat', or 'not_ours'.
create function public.own_ebay_sold(p_user uuid, p_sku uuid, p_order_id text, p_price integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_listing public.own_ebay_listings;
  v_item public.items;
  v_sale public.own_sales;
  v_name text;
  v_outcome text;
begin
  -- The thing first, as everywhere, so that two at once do not wait for each other.
  select * into v_item from public.items where id = p_sku for update;
  select * into v_listing from public.own_ebay_listings where profile_id = p_user and sku = p_sku for update;
  if not found then
    return 'not_ours';
  end if;
  if p_order_id = any (v_listing.order_ids) then
    return 'repeat';
  end if;
  -- Sold before the sale is written down, so that this is not taken for one elsewhere.
  update public.own_ebay_listings set state = 'sold', error = null, changed_at = now(), order_ids = order_ids || p_order_id
  where id = v_listing.id;
  v_name := coalesce(nullif(v_item.title, ''), 'Your thing');
  if v_item.id is not null and v_item.in_own_place and v_item.status = 'stored' and v_item.removed_at is null
     and not private.home_sale_to_send(v_item.id) then
    perform private.own_thing_sold(v_item, p_price, 'ebay', null, p_user);
    v_outcome := 'sold';
  else
    select * into v_sale from public.own_sales where item_id = p_sku;
    if v_sale.marketplace = 'ebay' then
      update public.own_sales set price_cents = coalesce(price_cents, p_price) where item_id = p_sku;
      v_outcome := 'known';
    else
      v_outcome := 'too_late';
    end if;
    delete from public.own_posts where item_id = p_sku and marketplace = 'ebay';
  end if;
  if v_outcome <> 'known' then
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (p_user, 'own_ebay', v_item.id,
      case v_outcome when 'sold' then 'Sold on eBay' else 'Sold on eBay as well' end,
      case v_outcome
        when 'sold' then v_name || ' sold' ||
          coalesce(' for $' || to_char(p_price / 100.0, 'FM999,999,990.00'), '') ||
          '. Open eBay to see the buyer and how they get it.'
        else format('%s sold on eBay too, but it was sold already or gone from your list. Open eBay and sort it out with the buyer.', v_name)
      end);
  end if;
  return v_outcome;
end;
$$;

-- ---------------------------------------------------------------------------
-- The work every few minutes
-- ---------------------------------------------------------------------------

-- The accounts to look at: something to take off, or something for sale whose sales were not read for
-- a while. Also for a week after the last one came off: a buyer may have been just in time.
create function public.own_ebay_work(p_limit integer default 25)
returns table (profile_id uuid, orders_until timestamptz, to_end uuid[])
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select a.profile_id from public.own_ebay_accounts a
    where not a.must_reconnect
      and exists (select 1 from public.own_ebay_listings l where l.profile_id = a.profile_id
        and (l.state in ('live', 'ending') or l.changed_at > now() - interval '7 days'))
      and (a.checked_at is null or a.checked_at < now() - interval '10 minutes'
        or (a.checked_at < now() - interval '1 minute'
          and exists (select 1 from public.own_ebay_listings l where l.profile_id = a.profile_id and l.state = 'ending')))
    order by a.checked_at nulls first
    limit p_limit
    for update skip locked
  )
  update public.own_ebay_accounts a set checked_at = now()
  from due where a.profile_id = due.profile_id
  returning a.profile_id, a.orders_until,
    (select coalesce(array_agg(l.sku), '{}') from public.own_ebay_listings l
      where l.profile_id = a.profile_id and l.state = 'ending');
end;
$$;

create function public.own_ebay_read_until(p_user uuid, p_until timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$ update public.own_ebay_accounts set orders_until = greatest(orders_until, p_until) where profile_id = p_user $$;

select cron.schedule('own-ebay-sync', '*/5 * * * *', $$ select private.call_function('own-ebay-sync') $$);

-- Someone who deletes their account leaves none of this behind.
create function private.forget_own_ebay_of_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.forget_own_ebay(new.id);
  return null;
end;
$$;
create trigger profiles_forget_own_ebay after update of deleted_at on public.profiles
for each row when (old.deleted_at is null and new.deleted_at is not null)
execute function private.forget_own_ebay_of_deleted();

revoke execute on function
  private.require_own_ebay(uuid), private.forget_own_ebay(uuid), private.end_own_ebay(uuid),
  private.own_ebay_follow(), private.forget_own_ebay_of_deleted(),
  private.own_thing_sold(public.items, integer, text, text, uuid),
  public.own_ebay_start(uuid, text), public.own_ebay_returned(uuid, text),
  public.own_ebay_connected(uuid, text, text, text), public.own_ebay_forget(uuid),
  public.own_ebay_closed(text, text), public.own_ebay_token(uuid), public.own_ebay_must_reconnect(uuid),
  public.own_ebay_item(uuid, uuid),
  public.own_ebay_listed(uuid, uuid, text, text, integer, integer, boolean, text),
  public.own_ebay_ended(uuid, uuid, text), public.own_ebay_sold(uuid, uuid, text, integer),
  public.own_ebay_work(integer), public.own_ebay_read_until(uuid, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.own_ebay_start(uuid, text), public.own_ebay_returned(uuid, text),
  public.own_ebay_connected(uuid, text, text, text), public.own_ebay_forget(uuid),
  public.own_ebay_closed(text, text), public.own_ebay_token(uuid), public.own_ebay_must_reconnect(uuid),
  public.own_ebay_item(uuid, uuid),
  public.own_ebay_listed(uuid, uuid, text, text, integer, integer, boolean, text),
  public.own_ebay_ended(uuid, uuid, text), public.own_ebay_sold(uuid, uuid, text, integer),
  public.own_ebay_work(integer), public.own_ebay_read_until(uuid, timestamptz)
to service_role;
