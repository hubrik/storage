-- Someone sells a thing at home themselves, on their own account on Facebook, Kijiji, eBay or another
-- site. We help with the words and the photos, and they keep track here of where it is posted and what
-- it sold for. No money goes through us, and nothing is posted by us.

-- ---------------------------------------------------------------------------
-- The sites. In a table, so that one can be added or changed without a new version of the apps.
-- ---------------------------------------------------------------------------
create table public.marketplaces (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_]{0,29}$'),
  name text not null check (length(name) between 1 and 40),
  -- Where something new is posted.
  post_url text check (post_url ~ '^https://'),
  -- The most each takes. Null when it says no number.
  title_max integer check (title_max > 0),
  description_max integer check (description_max > 0),
  photos_max integer check (photos_max > 0),
  -- False: the first line of the description is the title.
  has_title boolean not null default true,
  tip text check (length(tip) <= 200),
  sort_order integer not null default 100,
  is_active boolean not null default true
);
comment on table public.marketplaces is
  'Sites where people sell their own things on their own account. One without post_url is any other site: its name is typed.';
alter table public.marketplaces enable row level security;
create policy "Everyone signed in reads marketplaces" on public.marketplaces for select to authenticated using (true);
revoke all on public.marketplaces from anon, authenticated;
grant select on public.marketplaces to authenticated;

-- Limits and fees as found on December 30, 2026.
insert into public.marketplaces (slug, name, post_url, title_max, description_max, photos_max, has_title, tip, sort_order) values
  ('facebook', 'Facebook Marketplace', 'https://www.facebook.com/marketplace/create/item', 99, null, 10, true,
    'Mostly buyers nearby who come and get it.', 10),
  ('kijiji', 'Kijiji', 'https://www.kijiji.ca/p-post-ad.html', null, null, 10, true,
    'Mostly buyers nearby. An ad is free in most categories.', 20),
  ('ebay', 'eBay', 'https://www.ebay.ca/sl/sell', 80, null, 24, true,
    'Buyers from everywhere, so good for what is easy to mail. eBay takes a fee when it sells.', 30),
  ('poshmark', 'Poshmark', 'https://poshmark.ca/create-listing', 80, 1500, 16, true,
    'For clothes, shoes and things for the home, sent by mail. Poshmark takes $3.95 under $20, or 20% above.', 40),
  ('depop', 'Depop', 'https://www.depop.com/products/create/', null, 1000, 8, false,
    'For clothes and vintage, sent by mail. Depop takes 10% in Canada, and PayPal takes a fee too.', 50),
  ('craigslist', 'Craigslist', 'https://post.craigslist.org/', null, null, null, true,
    'Buyers nearby who come and get it.', 60),
  ('other', 'Somewhere else', null, null, null, null, true, null, 1000);

-- ---------------------------------------------------------------------------
-- Where a thing is posted, and what it sold for
-- ---------------------------------------------------------------------------
create table public.own_posts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete cascade,
  marketplace text not null references public.marketplaces (slug),
  -- The name of the site, for 'other' only.
  site_name text check (length(site_name) between 1 and 40),
  posted_by uuid references public.profiles (id),
  posted_at timestamptz not null default now(),
  constraint own_posts_other_has_a_name check ((marketplace = 'other') = (site_name is not null))
);
-- Once on each site. Taking it down deletes it.
create unique index own_posts_once on public.own_posts (item_id, marketplace, lower(coalesce(site_name, '')));

create table public.own_sales (
  item_id uuid primary key references public.items (id) on delete cascade,
  marketplace text references public.marketplaces (slug),
  site_name text check (length(site_name) between 1 and 40),
  price_cents integer check (price_cents between 0 and 10000000),
  -- Where it goes back to when the sale does not happen after all.
  from_location_id uuid references public.locations (id) on delete set null,
  sold_by uuid references public.profiles (id),
  sold_at timestamptz not null default now()
);
comment on table public.own_sales is 'Things at home that their owner sold themselves. Not our sale: no fee, no payout, no order.';

alter table public.own_posts enable row level security;
alter table public.own_sales enable row level security;
revoke all on public.own_posts, public.own_sales from anon, authenticated;
grant select on public.own_posts, public.own_sales to authenticated;
-- Whoever sees the thing. RLS on items leaves out our team, for a thing at home.
create policy "Whoever sees the thing reads its posts" on public.own_posts for select to authenticated
  using ((select private.user_role()) = 'customer' and item_id in (select id from public.items));
create policy "Whoever sees the thing reads its sale" on public.own_sales for select to authenticated
  using ((select private.user_role()) = 'customer' and item_id in (select id from public.items));

-- ---------------------------------------------------------------------------
-- A thing at home can be sold: it leaves its place, and stays on the list under Sold
-- ---------------------------------------------------------------------------
insert into private.item_transitions (from_status, to_status) values ('stored', 'handed_over');

-- As before, but for a thing its owner sold.
create or replace function private.items_own_place()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_holder uuid;
  v_shared boolean;
begin
  if new.location_id is not null then
    select owner_id, shared into v_holder, v_shared from public.locations where id = new.location_id;
    new.in_own_place := v_holder is not null;
    if tg_op = 'INSERT' and new.in_own_place then
      new.shared := v_shared and v_holder = new.owner_id;
    end if;
  elsif tg_op = 'UPDATE' then
    -- Booked for a pickup: it is ours to collect now. Not picked up, and its place is gone: at home still.
    new.in_own_place := (old.in_own_place and new.status <> 'expected')
      or (old.status = 'expected' and new.status = 'stored'
        and coalesce(current_setting('storage.going_home', true), '') = 'on');
  end if;
  if new.in_own_place or (tg_op = 'UPDATE' and old.in_own_place) then
    perform private.refuse_team();
  end if;
  if new.in_own_place then
    if v_holder is not null
       and (tg_op = 'INSERT' or (new.location_id, new.owner_id, new.shared)
         is distinct from (old.location_id, old.owner_id, old.shared))
       and not private.fits_place(new.owner_id, new.shared, v_holder, v_shared) then
      raise exception 'It cannot go there, because its owner could not get to it' using errcode = '42501';
    end if;
    -- Handed over: sold by its owner, and in no place any more.
    if new.status not in ('stored', 'returned') and not (new.status = 'handed_over' and new.location_id is null) then
      raise exception 'It is in your own place. We can only sell or hand over what we store.'
        using errcode = '22023', hint = 'own_place';
    end if;
  end if;
  if not new.in_own_place or new.status <> 'stored' then
    new.to_storage_at := null;
  end if;
  if new.status not in ('expected', 'in_transit') then
    new.home_location_id := null;
  end if;
  return new;
end;
$$;

-- As before, but what was sold stays as it is until the sale is taken back.
create or replace function private.own_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if not v_item.in_own_place then
    raise exception 'We store that one, so we move it' using errcode = '22023';
  end if;
  if v_item.removed_at is not null then
    raise exception 'That thing is no longer on your list' using errcode = 'P0002';
  end if;
  if v_item.status = 'handed_over' then
    raise exception 'It is sold. If the sale fell through, say so first.' using errcode = '22023';
  end if;
  perform private.require_own_places_on(v_item.owner_id);
  return v_item;
end;
$$;

-- As before, but what was sold does not use up the free plan.
create or replace function private.things_at_home_of(p_owner_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select ((select count(*) from public.locations l join public.items i on i.location_id = l.id
      where l.owner_id = p_owner_id and i.in_own_place and i.removed_at is null)
    + (select count(*) from public.items
      where owner_id = p_owner_id and location_id is null and in_own_place and removed_at is null
        and status <> 'handed_over'))::integer;
$$;

-- The site as it is saved: a name only for one that is not in the list.
create function private.site_name_for(p_marketplace text, p_site_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text := nullif(left(trim(p_site_name), 40), '');
begin
  if not exists (select 1 from public.marketplaces where slug = p_marketplace and is_active) then
    raise exception 'Choose where it is' using errcode = '22023';
  end if;
  if p_marketplace <> 'other' then
    return null;
  end if;
  if v_name is null then
    raise exception 'Type the name of the site' using errcode = '22023';
  end if;
  return v_name;
end;
$$;
revoke execute on function private.site_name_for(text, text) from public, anon, authenticated;

-- "I posted it there."
create function public.post_own_thing(p_item_id uuid, p_marketplace text, p_site_name text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.own_item(p_item_id);
begin
  insert into public.own_posts (item_id, marketplace, site_name, posted_by)
  values (v_item.id, p_marketplace, private.site_name_for(p_marketplace, p_site_name), auth.uid())
  on conflict (item_id, marketplace, lower(coalesce(site_name, ''))) do nothing;
end;
$$;

-- "It is not there any more." Also for a thing that was sold, or that went into storage.
create function public.unpost_own_thing(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item_id uuid;
begin
  select item_id into v_item_id from public.own_posts where id = p_post_id;
  if not found then
    return; -- sent twice
  end if;
  perform private.my_item(v_item_id);
  delete from public.own_posts where id = p_post_id;
end;
$$;

-- "It sold." Where and for how much may be left out. It leaves its place, and the post it sold from goes.
create function public.sell_own_thing(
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
  insert into public.own_sales (item_id, marketplace, site_name, price_cents, from_location_id, sold_by)
  values (v_item.id, p_marketplace, v_site, p_price, v_item.location_id, auth.uid());
  delete from public.own_posts where item_id = v_item.id and marketplace = p_marketplace
    and lower(coalesce(site_name, '')) = lower(coalesce(v_site, ''));
  perform private.set_item_custody(v_item.id, null, v_item.label_id);
  perform private.transition_item(v_item.id, 'handed_over');
  insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id, note)
  values (v_item.id, v_item.label_id, auth.uid(), 'status_changed', v_item.status, 'handed_over', v_item.location_id,
    'Sold by its owner');
end;
$$;

-- "It did not sell after all." Back where it was, if that place is still there and it still fits.
create function public.undo_own_sale(p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
  v_sale public.own_sales;
  v_place public.locations;
  v_holder uuid;
  v_free integer;
begin
  select * into v_sale from public.own_sales where item_id = v_item.id;
  if not found then
    return; -- sent twice
  end if;
  if v_item.removed_at is not null then
    raise exception 'That thing is no longer on your list' using errcode = 'P0002';
  end if;
  perform private.require_own_places_on(v_item.owner_id);
  select * into v_place from public.locations
  where id = v_sale.from_location_id and removed_at is null
    and private.fits_place(v_item.owner_id, v_item.shared, owner_id, shared);
  -- It counts again for the free plan of whoever has the place.
  v_holder := coalesce(v_place.owner_id, v_item.owner_id);
  perform 1 from public.profiles where id = v_holder for update;
  select free_things into v_free from public.settings;
  if private.things_at_home_of(v_holder) >= v_free and not private.has_unlimited_home(v_holder) then
    raise exception 'The free plan has %, and they are all used.', private.count_of(v_free, 'thing')
      using errcode = 'P0001', hint = 'free_limit';
  end if;
  delete from public.own_sales where item_id = v_item.id;
  perform private.transition_item(v_item.id, 'stored');
  if v_place.id is not null then
    perform private.set_item_custody(v_item.id, v_place.id, v_item.label_id);
  end if;
  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    from_status, to_status, to_location_id, note)
  values (v_item.id, v_item.label_id, v_place.id, auth.uid(), 'status_changed', 'handed_over', 'stored', v_place.id,
    'The sale fell through');
end;
$$;

revoke execute on function public.post_own_thing(uuid, text, text), public.unpost_own_thing(uuid),
  public.sell_own_thing(uuid, integer, text, text), public.undo_own_sale(uuid) from public, anon;
grant execute on function public.post_own_thing(uuid, text, text), public.unpost_own_thing(uuid),
  public.sell_own_thing(uuid, integer, text, text), public.undo_own_sale(uuid) to authenticated;

-- Someone who deletes their account leaves none of this behind.
create function private.forget_own_sales()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.own_posts where item_id in (select id from public.items where owner_id = new.id);
  delete from public.own_sales where item_id in (select id from public.items where owner_id = new.id);
  return null;
end;
$$;
revoke execute on function private.forget_own_sales() from public, anon, authenticated;
create trigger profiles_forget_own_sales after update of deleted_at on public.profiles
for each row when (old.deleted_at is null and new.deleted_at is not null) execute function private.forget_own_sales();
