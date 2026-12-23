-- Marketplace step 1, trust: nothing reaches the shop before staff have checked it, buyers can ask
-- questions, and the return period starts when the buyer has the thing.

-- ---------------------------------------------------------------------------
-- 1. What a thing is and what state it is in
-- ---------------------------------------------------------------------------
create table public.categories (
  slug text primary key check (slug ~ '^[a-z][a-z-]*$'),
  name text not null,
  position smallint not null
);
comment on table public.categories is 'Where things sit in the shop, in the order shown.';
insert into public.categories (slug, name, position) values
  ('furniture', 'Furniture', 1),
  ('kitchen', 'Kitchen and dining', 2),
  ('home', 'Home and decor', 3),
  ('appliances', 'Appliances', 4),
  ('electronics', 'Electronics', 5),
  ('bikes', 'Bikes', 6),
  ('snow', 'Ski and snowboard', 7),
  ('outdoors', 'Camping, water and sports', 8),
  ('tools', 'Tools and garden', 9),
  ('vehicles', 'Car and truck parts', 10),
  ('kids', 'Kids and baby', 11),
  ('clothing', 'Clothing and shoes', 12),
  ('media', 'Books, music and games', 13),
  ('other', 'Everything else', 14);
alter table public.categories enable row level security;
create policy "Anyone reads categories" on public.categories for select to anon, authenticated using (true);
revoke all on public.categories from anon, authenticated;
grant select on public.categories to anon, authenticated;

create type public.item_condition as enum ('like_new', 'very_good', 'good', 'worn');

alter table public.items
  add column category text references public.categories (slug) on update cascade on delete restrict,
  add column brand text check (length(brand) <= 60),
  add column condition public.item_condition,
  add column condition_note text check (length(condition_note) <= 500),
  add column width_cm numeric(5, 1) check (width_cm > 0),
  add column depth_cm numeric(5, 1) check (depth_cm > 0),
  add column height_cm numeric(5, 1) check (height_cm > 0),
  add column listed_at timestamptz,
  add constraint items_listed_when_checked check (
    listed_at is null or (category is not null and condition is not null)
  );
create index items_category_idx on public.items (category);
create index items_to_list_idx on public.items (updated_at) where status = 'for_sale' and listed_at is null;
comment on column public.items.condition is 'The owner''s guess until staff list the thing; after that, what staff saw.';
comment on column public.items.condition_note is 'Wear and faults a buyer should know about.';
comment on column public.items.listed_at is
  'When staff checked it and put it in the shop. For sale without this: the owner wants to sell it and staff still have to check it.';

-- Off sale, or back from a buyer: it is checked again before it returns to the shop. A sale that is
-- cancelled before collection keeps its place, because the thing never left.
create or replace function private.clear_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status not in ('for_sale', 'sold', 'handed_over') then
    new.listed_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.clear_listing() from public, anon, authenticated;
create trigger items_clear_listing before update of status on public.items
for each row execute function private.clear_listing();

-- The owner's own guess, for staff to check. Not after staff have listed it.
create or replace function public.describe_my_item(
  p_item_id uuid, p_category text, p_brand text, p_condition public.item_condition
)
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
  if v_item.listed_at is not null then
    raise exception 'We have already checked this one. Send us a message to change it.' using errcode = '22023';
  end if;
  update public.items set
    category = coalesce(p_category, category),
    brand = coalesce(nullif(left(trim(p_brand), 60), ''), brand),
    condition = coalesce(p_condition, condition)
  where id = p_item_id
  returning * into v_item;
  return v_item;
end;
$$;
revoke execute on function public.describe_my_item(uuid, text, text, public.item_condition) from public, anon;
grant execute on function public.describe_my_item(uuid, text, text, public.item_condition) to authenticated;

-- Everything staff fill in on the listing screen. Also used to correct a thing already in the shop.
create or replace function public.save_listing_details(
  p_item_id uuid,
  p_title text,
  p_description text,
  p_category text,
  p_brand text,
  p_condition public.item_condition,
  p_condition_note text,
  p_width_cm numeric,
  p_depth_cm numeric,
  p_height_cm numeric
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status not in ('stored', 'for_sale') then
    raise exception 'Only things in storage or for sale can be changed here' using errcode = '22023';
  end if;
  if v_item.listed_at is not null
     and (p_category is null or p_condition is null or nullif(trim(p_title), '') is null) then
    raise exception 'It is in the shop, so it needs a name, a category and a condition' using errcode = '22023';
  end if;
  update public.items set
    title = nullif(trim(p_title), ''),
    description = nullif(trim(p_description), ''),
    category = p_category,
    brand = nullif(trim(p_brand), ''),
    condition = p_condition,
    condition_note = nullif(trim(p_condition_note), ''),
    width_cm = p_width_cm,
    depth_cm = p_depth_cm,
    height_cm = p_height_cm
  where id = p_item_id
  returning * into v_item;
  return v_item;
end;
$$;
revoke execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric)
  from public, anon;
grant execute on function public.save_listing_details(uuid, text, text, text, text, public.item_condition, text, numeric, numeric, numeric)
  to authenticated;

-- Staff have checked it: it goes in the shop and out to the other channels.
create or replace function public.list_item(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id for update;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status <> 'for_sale' then
    raise exception 'Its owner is not selling it' using errcode = '22023';
  end if;
  if v_item.listed_at is not null then
    return v_item;
  end if;
  if nullif(trim(v_item.title), '') is null then
    raise exception 'Give it a name first' using errcode = '22023';
  end if;
  if v_item.list_price is null then
    raise exception 'It has no price yet. Ask its owner.' using errcode = '22023';
  end if;
  if v_item.category is null then
    raise exception 'Pick a category first' using errcode = '22023';
  end if;
  if v_item.condition is null then
    raise exception 'Pick its condition first' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.item_photos where item_id = p_item_id and kind in ('intake', 'listing')
  ) then
    raise exception 'Add a shop photo first' using errcode = '22023';
  end if;
  update public.items set listed_at = now() where id = p_item_id returning * into v_item;
  insert into public.notifications (user_id, kind, item_id, title, body)
  values (v_item.owner_id, 'item_listed', v_item.id, trim(v_item.title) || ' is in the shop',
    'We checked it and put it up for ' || private.money(v_item.list_price) || '.');
  return v_item;
end;
$$;
revoke execute on function public.list_item(uuid) from public, anon;
grant execute on function public.list_item(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The shop and the other channels show only what staff have checked
-- ---------------------------------------------------------------------------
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
   where a.id = i.location_id) as pickup_city,
  i.category,
  g.name as category_name,
  i.brand,
  i.condition,
  i.condition_note,
  i.width_cm,
  i.depth_cm,
  i.height_cm,
  i.listed_at
from public.items i
join public.categories g on g.slug = i.category
where i.status = 'for_sale' and i.listed_at is not null
  and i.list_price is not null and nullif(trim(i.title), '') is not null;

-- For someone who opens a link to a thing that is gone: its name and category, nothing else.
create view public.storefront_sold as
select i.id, i.title, i.category
from public.items i
where i.status in ('sold', 'handed_over') and i.listed_at is not null and nullif(trim(i.title), '') is not null
  and exists (
    select 1 from public.orders o
    where o.item_id = i.id and o.status <> 'refunded' and o.created_at > now() - interval '90 days'
  );
comment on view public.storefront_sold is 'Public: names of things sold in the last 90 days, for old links.';
revoke all on public.storefront_sold from anon, authenticated;
grant select on public.storefront_sold to anon, authenticated;

-- How to reach each site that is open. The street address is for buyers, after they pay.
create view public.storefront_sites as
select l.id, l.name, nullif(trim(l.city), '') as city, nullif(trim(l.phone), '') as phone,
  nullif(trim(l.email), '') as email
from public.locations l
where l.kind = 'site' and l.timezone is not null;
comment on view public.storefront_sites is 'Public: the city, phone and email of each open site.';
revoke all on public.storefront_sites from anon, authenticated;
grant select on public.storefront_sites to anon, authenticated;

-- Unchanged except that a thing is listed elsewhere once staff have checked it, and a change to its
-- condition reaches the channels too.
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
     and new.description is not distinct from old.description
     and new.condition is not distinct from old.condition
     and new.condition_note is not distinct from old.condition_note
     and new.listed_at is not distinct from old.listed_at then
    return new;
  end if;
  select * into v_settings from public.settings;

  if new.status = 'for_sale' and new.listed_at is not null then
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
create or replace trigger items_sync_listings
after insert or update of status, list_price, title, description, condition, condition_note, listed_at on public.items
for each row execute function private.sync_listings_for_item();

-- ---------------------------------------------------------------------------
-- 3. Questions from buyers. Staff answer; buyers and owners never see each other's details.
-- ---------------------------------------------------------------------------
create table public.item_questions (
  id uuid primary key,
  item_id uuid not null references public.items (id) on delete cascade,
  question text not null check (length(trim(question)) between 3 and 500),
  asker_email text check (asker_email ~ '^[^@\s]+@[^@\s]+$' and length(asker_email) <= 254),
  answer text check (length(trim(answer)) between 1 and 1000),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  answered_by uuid references public.profiles (id) on delete set null,
  hidden_at timestamptz,
  constraint item_questions_answered check ((answer is null) = (answered_at is null))
);
create index item_questions_item_idx on public.item_questions (item_id, answered_at);
create index item_questions_open_idx on public.item_questions (created_at) where answered_at is null and hidden_at is null;
create index item_questions_answered_by_idx on public.item_questions (answered_by);
comment on column public.item_questions.asker_email is 'Only to send the answer. Cleared once it is answered or removed.';

alter table public.item_questions enable row level security;
create policy "Staff read questions" on public.item_questions for select to authenticated
using ((select private.is_staff()));
revoke all on public.item_questions from anon, authenticated;
grant select on public.item_questions to authenticated;

create view public.storefront_questions as
select q.id, q.item_id, q.question, q.answer, q.answered_at
from public.item_questions q
join public.items i on i.id = q.item_id
where q.answered_at is not null and q.hidden_at is null and i.status = 'for_sale' and i.listed_at is not null;
comment on view public.storefront_questions is 'Public: answered questions about things in the shop. Never who asked.';
revoke all on public.storefront_questions from anon, authenticated;
grant select on public.storefront_questions to anon, authenticated;

-- Called by the ask-question function, which limits how often one address can ask.
create or replace function public.ask_question(p_id uuid, p_item_id uuid, p_question text, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  if not private.is_service() then
    raise exception 'Only the shop sends questions' using errcode = '42501';
  end if;
  if exists (select 1 from public.item_questions where id = p_id) then
    return;
  end if;
  -- One at a time per thing, so the limit below holds.
  select * into v_item from public.items where id = p_item_id for update;
  if not found or v_item.status <> 'for_sale' or v_item.listed_at is null then
    raise exception 'Sorry, this is no longer for sale' using errcode = '22023';
  end if;
  if (select count(*) from public.item_questions
      where item_id = p_item_id and answered_at is null and hidden_at is null) >= 20 then
    raise exception 'There are many questions about this already. Try again tomorrow.' using errcode = '22023';
  end if;
  insert into public.item_questions (id, item_id, question, asker_email)
  values (p_id, p_item_id, trim(p_question), nullif(trim(p_email), ''));
  insert into public.notifications (user_id, kind, item_id, title, body)
  select p.id, 'buyer_question', v_item.id, 'Question about ' || coalesce(v_item.title, 'a thing'),
    left(trim(p_question), 150)
  from public.profiles p where p.role in ('staff', 'admin');
end;
$$;
revoke execute on function public.ask_question(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ask_question(uuid, uuid, text, text) to service_role;

-- The question can be tidied before everyone sees it, to take out a name or a phone number.
create or replace function public.answer_question(p_id uuid, p_question text, p_answer text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_question public.item_questions;
  v_title text;
begin
  perform private.require_staff();
  select * into v_question from public.item_questions where id = p_id for update;
  if not found then
    raise exception 'No such question' using errcode = 'P0002';
  end if;
  if length(trim(coalesce(p_question, ''))) < 3 or length(trim(coalesce(p_answer, ''))) = 0 then
    raise exception 'Write an answer first' using errcode = '22023';
  end if;
  update public.item_questions set
    question = trim(p_question), answer = trim(p_answer), hidden_at = null, asker_email = null,
    answered_at = coalesce(answered_at, now()), answered_by = auth.uid()
  where id = p_id;
  if v_question.asker_email is not null then
    select coalesce(nullif(trim(title), ''), 'the thing you asked about') into v_title
    from public.items where id = v_question.item_id;
    insert into public.emails (to_email, subject, body)
    values (v_question.asker_email, 'Your question about ' || v_title,
      'You asked: ' || trim(p_question) || E'\n\n' || 'Our answer: ' || trim(p_answer) || E'\n\n'
      || 'See it here:' || E'\n' || '{{site}}/items/' || v_question.item_id::text || E'\n\n' || 'Storage.ai');
  end if;
end;
$$;
revoke execute on function public.answer_question(uuid, text, text) from public, anon;
grant execute on function public.answer_question(uuid, text, text) to authenticated;

create or replace function public.hide_question(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  update public.item_questions set hidden_at = coalesce(hidden_at, now()), asker_email = null where id = p_id;
  if not found then
    raise exception 'No such question' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.hide_question(uuid) from public, anon;
grant execute on function public.hide_question(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The return period starts when the buyer collects the thing, not when they pay
-- ---------------------------------------------------------------------------
alter table public.orders
  alter column return_window_ends_at drop not null,
  add column return_window_days integer check (return_window_days >= 0);
update public.orders set return_window_days = (select return_window_days from public.settings);
alter table public.orders alter column return_window_days set not null;
update public.orders set return_window_ends_at = null where status = 'paid';
comment on column public.orders.return_window_days is 'What the buyer was promised when they paid.';
comment on column public.orders.return_window_ends_at is 'Set when the buyer collects it. Empty until then.';

create or replace function private.order_handed_over()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'handed_over' and old.status = 'sold' then
    update public.orders
    set status = 'handed_over', return_window_ends_at = now() + make_interval(days => return_window_days)
    where item_id = new.id and status = 'paid';
  end if;
  return new;
end;
$$;

-- Unchanged except that a sale's credit waits for the buyer to collect the thing and for their
-- return period to end. The entries themselves never change, so the date comes from the order.
create or replace function private.payout_position(p_customer_id uuid, p_at timestamptz default now())
returns table (balance integer, pending_credit integer, payable integer, next_available_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with l as (
    select e.amount, e.ref_table, e.ref_id,
      case o.status
        when 'paid' then 'infinity'::timestamptz
        when 'handed_over' then greatest(e.available_at, o.return_window_ends_at)
        else e.available_at
      end as available_at,
      -- Credit from a sale whose payment is disputed waits too, until the bank decides.
      coalesce(o.dispute_status = 'open', false) as disputed
    from public.ledger_entries e
    left join public.orders o on e.ref_table = 'orders' and o.id = e.ref_id
    where e.customer_id = p_customer_id
  ), e as (
    select
      coalesce(sum(amount), 0)::integer as balance,
      coalesce(sum(amount) filter (where available_at > p_at or disputed), 0)::integer as pending
    from l
  )
  select
    e.balance,
    greatest(-e.pending, 0),
    -- Paid out: credit left after the bill, and only the part past its window.
    greatest(least(-e.balance, -(e.balance - e.pending)), 0),
    -- A refunded sale nets to zero and is not credit to wait for. Not collected yet: no date to give.
    (select min(s.available_at) from (
       select l.available_at from l
       where l.available_at > p_at and l.available_at < 'infinity'
       group by l.ref_table, l.ref_id, l.available_at
       having sum(l.amount) < 0
     ) s)
  from e
$$;

-- Unchanged except for the return period, and that a thing staff have not checked cannot be bought.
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

  if v_item.status <> 'for_sale' or v_item.listed_at is null or p_amount < coalesce(v_item.floor_price, 1) then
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
    stripe_checkout_session_id, stripe_payment_intent_id, return_window_days)
  values (v_item.id, 'storefront', p_amount, nullif(trim(p_buyer_name), ''), nullif(trim(p_buyer_email), ''),
    nullif(trim(p_buyer_phone), ''), p_buyer_token, p_session_id, p_payment_intent_id,
    v_settings.return_window_days)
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
           then 'You can return it within ' || private.days_text(v_settings.return_window_days) || ' of collecting it for a full refund.' || E'\n\n'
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
      || ', comes off your bill now. Once the buyer has collected it'
      || case when v_settings.return_window_days > 0
           then ' and has had ' || private.days_text(v_settings.return_window_days) || ' to return it' else '' end
      || ', you can also have it paid to your bank. Open the app to see it.' || E'\n\n' || v_site,
      v_order.id);
  end if;
  return v_payment;
end;
$$;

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
    external_order_id, return_window_days)
  values (v_item.id, p_channel, p_price, greatest(coalesce(p_fees, 0), 0), nullif(trim(p_buyer_name), ''),
    nullif(trim(p_buyer_email), ''), nullif(trim(p_buyer_phone), ''), p_external_order_id,
    v_settings.return_window_days)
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
      || ', comes off your bill now. Once the buyer has collected it'
      || case when v_settings.return_window_days > 0
           then ' and has had ' || private.days_text(v_settings.return_window_days) || ' to return it' else '' end
      || ', you can also have it paid to your bank. Open the app to see it.' || E'\n\n' || 'Storage.ai',
      v_order.id);
  end if;
  return v_seen;
end;
$$;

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
    'return_window_days', v_order.return_window_days,
    'return_window_ends_at', v_order.return_window_ends_at,
    'why', case when v_order.status <> 'refunded' then null
      when v_order.returned_at is not null then 'returned' else 'cancelled' end,
    'site', private.item_site(v_order.item_id),
    'booking', case when v_booking.id is null then null
      else jsonb_build_object('id', v_booking.id, 'window_id', v_booking.window_id, 'starts_at', v_booking.starts_at, 'ends_at', v_booking.ends_at) end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. What the shop says. A lawyer has not checked these.
-- ---------------------------------------------------------------------------
insert into public.legal_documents (kind, version, title, body, draft) values
('buyer_terms', 1, 'Buyer terms', $doc$These are the terms when you buy something in the Storage.ai shop.

## What you are buying
- Everything here is second-hand and belongs to a local household. We store it, check it, and sell it for them.
- We look at each thing before it goes in the shop, and describe the condition and the wear we can see.
- We do not test everything. If we have not tried something, ask us before you buy.
- There is one of each thing. If someone else pays a moment before you, we refund you in full.

## Paying
- The price you see is what you pay. Prices are in Canadian dollars.
- You pay by card through Stripe. We never see your card number.

## Collecting
- You book a time to collect it after you pay. We send the address with your receipt.
- Bring your order page or your email.
- Look it over before you take it home. If it is not as described, tell us then and we refund you.
- If you cannot make your time, pick another one on your order page.
- If you do not collect it, we contact you. If we cannot reach you, we may cancel the order and refund you.

## Returns
- You can return a thing for a full refund within the return period shown in the shop. It starts when you collect the thing.
- Bring it back in the condition you got it, to the place where you collected it.
- We refund the card you paid with.

## What we do not promise
- Second-hand things come without a warranty from us, unless we say so.
- Check anything that affects safety before you use it, such as helmets, car seats, climbing gear and electrical things.

## Law
- The laws of British Columbia apply. Nothing here takes away rights that the law gives you as a consumer.$doc$, true);

-- The privacy policy has to say what is new. Only the draft is changed: a text a lawyer checked is not.
update public.legal_documents
set body = replace(replace(body,
  '- If you buy something: your name, email, phone number and order.',
  E'- If you buy something: your name, email, phone number and order.\n- If you ask about a thing in the shop: your question, and your email if you give it. We use the email only to send you the answer. The question and the answer are public. Your email is not.'),
  'which suggests a name, notes and a price.',
  'which suggests a name, notes, a category, a brand, a condition and a price.')
where kind = 'privacy' and version = 1 and draft;
