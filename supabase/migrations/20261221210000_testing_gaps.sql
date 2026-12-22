-- Gaps found in staging testing: the shop shows the return period from Settings, receipts say
-- "1 day" rather than "1 days", and two regions cannot share a name.

-- The unique (parent_id, name) index does not catch regions, which have no parent.
create unique index locations_unique_region_name on public.locations (name) where parent_id is null;

create or replace function private.days_text(p_days integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_days || case when p_days = 1 then ' day' else ' days' end;
$$;
revoke execute on function private.days_text(integer) from public, anon, authenticated;

-- Shop visitors cannot read settings; this is the one value they need. A plain (owner's rights)
-- view on purpose, like storefront_items: anon may execute no functions.
create view public.storefront_settings as
select return_window_days from public.settings;
comment on view public.storefront_settings is 'Public: the settings the shop shows to visitors.';
revoke all on public.storefront_settings from anon, authenticated;
grant select on public.storefront_settings to anon, authenticated;

-- Unchanged except for the return line in the buyer's receipt.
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
      || case when v_settings.return_window_days > 0
           then 'You can return it within ' || private.days_text(v_settings.return_window_days) || ' for a full refund.' || E'\n\n'
           else '' end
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
