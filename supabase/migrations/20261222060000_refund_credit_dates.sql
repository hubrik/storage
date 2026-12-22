-- Found in staging testing: after a refund, the owner's app still showed the refunded sale as money
-- on its way until that sale's return window ended. The sale waited for its window, but its
-- reversal counted at once, which could also hold back other credit that was ready to pay out.
-- Nothing was ever overpaid. The ledger is append-only, so refunds made before this correct
-- themselves when their window ends.

-- Unchanged except for the date of the two reversals.
create or replace function public.cancel_order(p_order_id uuid, p_refund_id text, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item public.items;
  v_owner public.profiles;
  v_booking uuid;
  v_returning boolean;
  v_title text;
  v_available timestamptz;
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
  v_returning := v_order.status = 'handed_over';
  if v_returning and now() > v_order.return_window_ends_at then
    raise exception 'The return window for this order has ended' using errcode = '22023', hint = 'window_ended';
  end if;
  select * into v_item from public.items where id = v_order.item_id for update;
  v_title := coalesce(nullif(trim(v_item.title), ''), 'item');

  -- Reverse the owner's credit and the commission (same keys as a cancel: one reversal per order).
  -- Each reversal counts from the same day as the credit it cancels, so the two always net to zero.
  select available_at into v_available from public.ledger_entries
  where idempotency_key = 'sale:' || v_order.id::text;
  perform private.post_ledger(v_item.owner_id, 'sale_credit', v_order.sale_price,
    case when v_returning then 'Returned by the buyer: ' else 'Sale cancelled: ' end || v_title,
    'orders', v_order.id, 'sale-cancel:' || v_order.id::text, v_available);
  perform private.post_ledger(v_item.owner_id, 'commission',
    -(select amount from public.ledger_entries where idempotency_key = 'commission:' || v_order.id::text),
    'Commission returned: ' || v_title, 'orders', v_order.id, 'commission-cancel:' || v_order.id::text, v_available);

  if v_returning then
    -- Back in storage for its owner; staff relabel it and scan it into a bin.
    perform private.change_status(v_item, 'stored', 'Returned by the buyer: ' || left(p_reason, 200));
    select * into v_owner from public.profiles where id = v_item.owner_id;
    if v_owner.email is not null then
      insert into public.emails (to_email, to_name, subject, body, order_id)
      values (v_owner.email, v_owner.full_name, v_title || ' was returned',
        'The buyer returned ' || v_title || ' within the return window and has been refunded, so the '
        || private.money(v_order.sale_price) || ' sale no longer counts towards your bill. '
        || 'It is back in storage at the unit, and you can put it up for sale again in the app.'
        || E'\n\n' || 'Storage.ai, Nelson BC',
        v_order.id);
    end if;
  else
    select b.id into v_booking from public.collection_bookings b where b.order_id = v_order.id and b.status = 'booked';
    if v_booking is not null then
      update public.collection_bookings set status = 'cancelled' where id = v_booking;
    end if;
    if v_item.status = 'sold' then
      perform private.change_status(v_item, 'for_sale', 'Order cancelled and refunded');
    end if;
  end if;

  update public.orders set status = 'refunded', refunded_at = now(), refund_reason = left(p_reason, 300),
    stripe_refund_id = p_refund_id, returned_at = case when v_returning then now() end
  where id = p_order_id
  returning * into v_order;
  return v_order;
end;
$$;

-- Unchanged except for next_available_at.
create or replace function private.payout_position(p_customer_id uuid, p_at timestamptz default now())
returns table (balance integer, pending_credit integer, payable integer, next_available_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select
      coalesce(sum(amount), 0)::integer as balance,
      coalesce(sum(amount) filter (where available_at > p_at), 0)::integer as pending
    from public.ledger_entries
    where customer_id = p_customer_id
  )
  select
    e.balance,
    greatest(-e.pending, 0),
    -- Paid out: credit left after the bill, and only the part past its window.
    greatest(least(-e.balance, -(e.balance - e.pending)), 0),
    -- A refunded sale nets to zero and is not credit to wait for.
    (select min(s.available_at) from (
       select l.available_at from public.ledger_entries l
       where l.customer_id = p_customer_id and l.available_at > p_at
       group by l.ref_table, l.ref_id, l.available_at
       having sum(l.amount) < 0
     ) s)
  from e
$$;
