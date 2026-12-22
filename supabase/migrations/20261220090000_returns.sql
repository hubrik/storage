-- Returns after handover (decided by the owner during Phase 8 review: add `handed_over → stored`).
-- A buyer who brings a collected thing back inside the return window is refunded, the owner's
-- share and the commission are reversed, and the thing is stored again for its owner. Its label
-- was retired at handover, so staff give it a new label and scan it into a bin.

insert into private.item_transitions (from_status, to_status) values ('handed_over', 'stored');

alter table public.orders add column returned_at timestamptz;
comment on column public.orders.returned_at is 'Set when a collected order was taken back inside its return window.';

-- Cancel before handover (as before), or take back after handover inside the return window.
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
  perform private.post_ledger(v_item.owner_id, 'sale_credit', v_order.sale_price,
    case when v_returning then 'Returned by the buyer: ' else 'Sale cancelled: ' end || v_title,
    'orders', v_order.id, 'sale-cancel:' || v_order.id::text);
  perform private.post_ledger(v_item.owner_id, 'commission',
    -(select amount from public.ledger_entries where idempotency_key = 'commission:' || v_order.id::text),
    'Commission returned: ' || v_title, 'orders', v_order.id, 'commission-cancel:' || v_order.id::text);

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
revoke execute on function public.cancel_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, text, text) to service_role;

-- Staff put a returned thing (stored, with no place and no label) back: scan the bin or spot it
-- goes into, and a new label for it if it goes in a spot. move_item does the work and the scan event.
create or replace function public.put_back_item(p_item_id uuid, p_container_code text, p_new_label_code text default null)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_container public.labels;
begin
  perform private.require_staff();
  select * into v_item from public.items where id = p_item_id;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if v_item.status <> 'stored' or v_item.location_id is not null then
    raise exception 'Only a returned thing waiting to be put away can be put back here' using errcode = '22023';
  end if;
  select * into v_container from public.labels
  where code = upper(trim(p_container_code)) and retired_at is null and target_type in ('bin', 'spot');
  if not found then
    raise exception 'Scan a bin or spot label' using errcode = '22023';
  end if;
  return public.move_item(p_item_id, v_container.target_id, nullif(upper(trim(coalesce(p_new_label_code, ''))), ''));
end;
$$;
revoke execute on function public.put_back_item(uuid, text, text) from public, anon;
grant execute on function public.put_back_item(uuid, text, text) to authenticated;
