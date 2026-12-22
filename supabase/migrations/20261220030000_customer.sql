-- Phase 3: customer actions on their own items, the bill preview, customer photos, push notifications.

-- ---------------------------------------------------------------------------
-- Owner check for customer RPCs. Locks the row; refuses anyone but the owner.
-- ---------------------------------------------------------------------------
create or replace function private.my_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  select * into v_item from public.items where id = p_item_id for update;
  if not found or v_item.owner_id is distinct from auth.uid() then
    raise exception 'That is not one of your things' using errcode = '42501';
  end if;
  return v_item;
end;
$$;
revoke execute on function private.my_item(uuid) from public, anon, authenticated;

-- A status change made by a person (not a scan) still leaves a line in the history.
create or replace function private.change_status(p_item public.items, p_to public.item_status, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_item.status = p_to then
    return;
  end if;
  perform private.transition_item(p_item.id, p_to);
  insert into public.scan_events (item_id, actor_id, action, from_status, to_status, from_location_id, to_location_id, note)
  values (p_item.id, auth.uid(), 'status_changed', p_item.status, p_to, p_item.location_id, p_item.location_id, p_note);
end;
$$;
revoke execute on function private.change_status(public.items, public.item_status, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Customer RPCs
-- ---------------------------------------------------------------------------
create or replace function public.update_my_item(p_item_id uuid, p_title text, p_description text)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  update public.items
  set title = nullif(trim(p_title), ''), description = nullif(trim(p_description), '')
  where id = p_item_id
  returning * into v_item;
  return v_item;
end;
$$;

-- Sell, or change the price of something already for sale. Prices in cents.
create or replace function public.sell_item(p_item_id uuid, p_list_price integer, p_floor_price integer)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status not in ('stored', 'for_sale') then
    raise exception 'Only stored things can be put up for sale' using errcode = '22023';
  end if;
  if coalesce(trim(v_item.title), '') = '' then
    raise exception 'Give it a name first, so buyers know what it is' using errcode = '22023';
  end if;
  if p_floor_price is null or p_floor_price < 100 then
    raise exception 'Set a lowest price of at least $1' using errcode = '22023';
  end if;
  if p_list_price is null or p_list_price < p_floor_price then
    raise exception 'The asking price cannot be below your lowest price' using errcode = '22023';
  end if;
  update public.items set list_price = p_list_price, floor_price = p_floor_price where id = p_item_id;
  perform private.change_status(v_item, 'for_sale');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- Take it off sale. Listings elsewhere are pulled in Phase 7.
create or replace function public.withdraw_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status <> 'for_sale' then
    raise exception 'Only things for sale can be taken off sale' using errcode = '22023';
  end if;
  perform private.change_status(v_item, 'stored');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

-- Ask for it back. The collection window is booked in Phase 4.
create or replace function public.bring_home(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status not in ('stored', 'for_sale') then
    raise exception 'Only stored or for-sale things can be brought home' using errcode = '22023';
  end if;
  perform private.change_status(v_item, 'return_requested');
  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;

grant execute on function
  public.update_my_item(uuid, text, text),
  public.sell_item(uuid, integer, integer),
  public.withdraw_item(uuid),
  public.bring_home(uuid)
to authenticated;

-- ---------------------------------------------------------------------------
-- Bill preview for the current month, from settings, rentals and the ledger.
-- Phase 5 turns this into monthly statements; the sums are the same.
-- ---------------------------------------------------------------------------
create or replace function public.bill_preview(p_customer_id uuid default null, p_at timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer uuid := coalesce(p_customer_id, auth.uid());
  v_settings public.settings;
  v_start timestamptz := date_trunc('month', p_at at time zone 'America/Vancouver') at time zone 'America/Vancouver';
  v_end timestamptz := (date_trunc('month', p_at at time zone 'America/Vancouver') + interval '1 month') at time zone 'America/Vancouver';
  v_month_seconds numeric := extract(epoch from (v_end - v_start));
  v_bins integer;
  v_spots integer;
  v_storage integer;
  v_intake integer;
  v_credit integer;
  v_commission integer;
  v_charges integer;
  v_net_credit integer;
begin
  if v_customer is distinct from auth.uid() and not private.is_staff() then
    raise exception 'Only staff can see another customer''s bill' using errcode = '42501';
  end if;
  select * into v_settings from public.settings;

  select
    count(*) filter (where kind = 'bin' and ended_at is null),
    count(*) filter (where kind = 'oversized' and ended_at is null),
    coalesce(sum(
      (case when kind = 'bin' then v_settings.bin_price_cents else v_settings.oversized_price_cents end)
      * case when v_settings.prorate_rentals
          then extract(epoch from (least(coalesce(ended_at, v_end), v_end) - greatest(started_at, v_start))) / v_month_seconds
          else 1 end
    ), 0)::numeric
  into v_bins, v_spots, v_storage
  from public.rentals
  where customer_id = v_customer and started_at < v_end and (ended_at is null or ended_at > v_start);
  v_storage := round(v_storage);

  select
    coalesce(sum(amount) filter (where type = 'intake'), 0),
    coalesce(-sum(amount) filter (where type = 'sale_credit'), 0),
    coalesce(sum(amount) filter (where type = 'commission'), 0)
  into v_intake, v_credit, v_commission
  from public.ledger_entries
  where customer_id = v_customer and created_at >= v_start and created_at < v_end;

  v_charges := v_storage + v_intake;
  v_net_credit := v_credit - v_commission;
  return jsonb_build_object(
    'month_start', v_start,
    'month_end', v_end,
    'bins', v_bins,
    'oversized_spots', v_spots,
    'bin_price', v_settings.bin_price_cents,
    'oversized_price', v_settings.oversized_price_cents,
    'intake_fee', v_settings.intake_fee_cents,
    'commission_rate_bps', v_settings.commission_rate_bps,
    'storage', v_storage,
    'intake', v_intake,
    'charges', v_charges,
    'sales', v_credit,
    'commission', v_commission,
    'credit', v_net_credit,
    'due', greatest(v_charges - v_net_credit, 0),
    'left_over', greatest(v_net_credit - v_charges, 0)
  );
end;
$$;
revoke execute on function public.bill_preview(uuid, timestamptz) from public, anon;
grant execute on function public.bill_preview(uuid, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Customer photos. kind 'customer_pre' means "taken by the customer".
-- ---------------------------------------------------------------------------
create policy "Owners add photos of their things" on public.item_photos for insert to authenticated
with check (
  kind = 'customer_pre'
  and storage_path like item_id::text || '/%'
  and exists (
    select 1 from public.items i
    where i.id = item_id and i.owner_id = (select auth.uid())
      and i.status not in ('sold', 'handed_over', 'returned')
  )
);

create policy "Owners upload photos of their things" on storage.objects for insert to authenticated
with check (
  bucket_id = 'item-photos'
  and exists (
    select 1 from public.items i
    where i.id::text = (storage.foldername(name))[1] and i.owner_id = (select auth.uid())
  )
);

-- ---------------------------------------------------------------------------
-- Push notifications: devices register a token; events go to an outbox that
-- the send-notifications edge function drains.
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);
create trigger push_tokens_set_updated_at before update on public.push_tokens
for each row execute function private.set_updated_at();

alter table public.push_tokens enable row level security;
create policy "People see their own devices" on public.push_tokens for select to authenticated
using (user_id = (select auth.uid()));
create policy "People remove their own devices" on public.push_tokens for delete to authenticated
using (user_id = (select auth.uid()));
revoke all on public.push_tokens from anon, authenticated;
grant select, delete on public.push_tokens to authenticated;

-- A token moves to whoever signed in on that phone last.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if p_token is null or length(p_token) not between 10 and 300 then
    raise exception 'Not a push token' using errcode = '22023';
  end if;
  insert into public.push_tokens (token, user_id, platform)
  values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;
grant execute on function public.register_push_token(text, text) to authenticated;

create type public.notification_kind as enum ('item_arrived', 'item_sold', 'item_ready', 'statement_issued');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  item_id uuid references public.items (id) on delete set null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  devices integer,
  error text
);
create index notifications_unsent_idx on public.notifications (created_at) where sent_at is null;
create index notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
create policy "People read their own notifications" on public.notifications for select to authenticated
using (user_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

create or replace function private.notify_item_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(nullif(trim(new.title), ''), 'Your item');
  v_location text;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  -- Arrived: first time in storage, not when it comes back off sale.
  if new.status = 'stored' and (tg_op = 'INSERT' or old.status in ('in_transit', 'expected')) then
    select name into v_location from public.locations where id = new.location_id;
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_arrived', new.id, v_name || ' is stored',
      'It is safe at the unit' || coalesce(' in ' || v_location, '') || '. Open the app to sell it or add details.');
  elsif new.status = 'sold' and old.status = 'for_sale' then
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_sold', new.id, v_name || ' sold',
      'Your share comes off your bill. Open the app to see it.');
  elsif new.status = 'ready' then
    insert into public.notifications (user_id, kind, item_id, title, body)
    values (new.owner_id, 'item_ready', new.id, v_name || ' is ready to collect',
      'It is on the collection shelf at the unit. Come by in your collection window.');
  end if;
  return new;
end;
$$;
revoke execute on function private.notify_item_status() from public, anon, authenticated;

create trigger items_notify_status
after insert or update of status on public.items
for each row execute function private.notify_item_status();

-- The sender claims a batch by stamping sent_at, so two runs never send the same one.
create or replace function public.claim_notifications(p_limit integer default 100)
returns setof public.notifications
language sql
security definer
set search_path = ''
as $$
  update public.notifications n set sent_at = now()
  where n.id in (
    select id from public.notifications where sent_at is null
    order by created_at limit p_limit for update skip locked
  )
  returning n.*;
$$;
revoke execute on function public.claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_notifications(integer) to service_role;
