-- Before real households: disputes and refunds on shop sales, bills by email, a saved card before
-- the first pickup, unpaid bills shown at the counter, and a lowest price a sale is worth doing for.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
alter table public.settings
  add column minimum_price_cents integer not null default 4500 check (minimum_price_cents >= 100),
  add column card_required boolean not null default true;
comment on column public.settings.minimum_price_cents is
  'The lowest price a customer can put on a thing. Below about $47 a sale costs more in time and card fees than the commission brings in.';
comment on column public.settings.card_required is 'A customer saves a card before booking a pickup.';
grant update (minimum_price_cents, card_required) on public.settings to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Disputes and Stripe refunds on shop sales
-- ---------------------------------------------------------------------------
alter table public.orders
  add column dispute_id text,
  add column dispute_status text check (dispute_status in ('open', 'won', 'lost')),
  add column dispute_amount integer,
  add column dispute_due_at timestamptz,
  add column stripe_refunds jsonb not null default '{}';
comment on column public.orders.dispute_status is
  'The buyer asked their bank for the money back. While open, the owner''s credit is not paid out and the thing is not handed over.';
comment on column public.orders.dispute_due_at is 'Answer the dispute in Stripe by then.';
comment on column public.orders.stripe_refunds is
  'Refunds made in the Stripe dashboard, by refund id, in cents. A full refund also cancels the order.';
create index orders_payment_intent_idx on public.orders (stripe_payment_intent_id);
create index orders_open_dispute_idx on public.orders (id) where dispute_status = 'open';

-- The buyer has their money back without the thing coming back through cancel_order. Not collected
-- yet: the order is cancelled and the thing goes back on sale. Collected: only the money is undone,
-- because the buyer still has the thing.
create or replace function private.undo_sale(p_order_id uuid, p_refund_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_item public.items;
  v_owner public.profiles;
  v_title text;
  v_sale public.ledger_entries;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.status = 'refunded' then
    return;
  end if;
  select * into v_item from public.items where id = v_order.item_id;
  v_title := coalesce(nullif(trim(v_item.title), ''), 'item');
  if v_order.status = 'paid' then
    perform public.cancel_order(p_order_id, p_refund_id, p_reason);
  else
    -- Same keys as cancel_order: one reversal per order, dated like the credit it undoes.
    select * into v_sale from public.ledger_entries where idempotency_key = 'sale:' || v_order.id::text;
    perform private.post_ledger(v_item.owner_id, 'sale_credit', v_order.sale_price,
      'Buyer refunded: ' || v_title, 'orders', v_order.id, 'sale-cancel:' || v_order.id::text, v_sale.available_at);
    perform private.post_ledger(v_item.owner_id, 'commission',
      -(select amount from public.ledger_entries where idempotency_key = 'commission:' || v_order.id::text),
      'Commission returned: ' || v_title, 'orders', v_order.id, 'commission-cancel:' || v_order.id::text,
      v_sale.available_at);
    update public.orders set status = 'refunded', refunded_at = now(), refund_reason = left(p_reason, 300),
      stripe_refund_id = p_refund_id
    where id = p_order_id;
  end if;

  select * into v_owner from public.profiles where id = v_item.owner_id;
  if v_owner.email is not null then
    insert into public.emails (to_email, to_name, subject, body, order_id)
    values (v_owner.email, v_owner.full_name, 'The sale of ' || v_title || ' was undone',
      'The buyer of ' || v_title || ' got their money back, so the ' || private.money(v_order.sale_price)
      || ' sale no longer counts towards your bill, and neither does our commission. '
      || case when v_order.status = 'paid' then 'It is still at the unit, and it is for sale again.'
         else 'If you have already been paid for it, the amount is on your next bill. Reply to us if you have questions.' end
      || E'\n\n' || 'Storage.ai',
      v_order.id);
  end if;
end;
$$;
revoke execute on function private.undo_sale(uuid, text, text) from public, anon, authenticated;

-- Stripe reports a dispute on a shop payment: opened, won or lost. Returns false when the payment
-- is not a shop order's. Safe to run again, and in any order.
create or replace function public.record_order_dispute(
  p_payment_intent_id text,
  p_dispute_id text,
  p_state text,
  p_amount integer,
  p_due_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_title text;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records disputes' using errcode = '42501';
  end if;
  if p_state not in ('open', 'won', 'lost') then
    raise exception 'A dispute is open, won or lost' using errcode = '22023';
  end if;
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent_id for update;
  if not found then
    return false;
  end if;
  -- A late "opened" after the bank decided changes nothing.
  if v_order.dispute_id = p_dispute_id and v_order.dispute_status in ('won', 'lost') and p_state = 'open' then
    return true;
  end if;
  update public.orders set dispute_id = p_dispute_id, dispute_status = p_state, dispute_amount = p_amount,
    dispute_due_at = coalesce(p_due_at, dispute_due_at)
  where id = v_order.id;

  if p_state = 'open' and v_order.dispute_status is distinct from 'open' then
    select coalesce(nullif(trim(title), ''), 'item') into v_title from public.items where id = v_order.item_id;
    insert into public.emails (to_email, to_name, subject, body, order_id)
    select p.email, p.full_name, 'A buyer disputed a payment: ' || v_title,
      coalesce(v_order.buyer_name, 'The buyer') || ' asked their bank to take back ' || private.money(p_amount)
      || ' for ' || v_title || '. Answer it in the Stripe dashboard'
      || case when p_due_at is null then ''
         else ' by ' || trim(to_char(p_due_at at time zone 'America/Vancouver', 'FMMonth FMDD')) end
      || E'.\n\nUntil the bank decides, the owner''s money from this sale is not paid out'
      || case when v_order.status = 'paid' then ', and the thing cannot be handed over.' else '.' end
      || E'\n\n' || 'Storage.ai',
      v_order.id
    from public.profiles p where p.role = 'admin' and p.email is not null;
  elsif p_state = 'lost' and p_amount >= v_order.sale_price then
    -- A dispute over part of the price stays for an admin to settle (the order shows it).
    perform private.undo_sale(v_order.id, null, 'The buyer''s bank took the payment back');
  end if;
  return true;
end;
$$;
revoke execute on function public.record_order_dispute(text, text, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.record_order_dispute(text, text, text, integer, timestamptz) to service_role;

-- A refund made in the Stripe dashboard on a shop payment. All of it: the sale is undone. Part of
-- it: only noted on the order, for an admin to decide who bears it. Returns false when the payment
-- is not a shop order's.
create or replace function public.record_order_refund(p_payment_intent_id text, p_refund_id text, p_amount integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records refunds' using errcode = '42501';
  end if;
  select * into v_order from public.orders where stripe_payment_intent_id = p_payment_intent_id for update;
  if not found then
    return false;
  end if;
  if v_order.status = 'refunded' then
    return true;
  end if;
  update public.orders set stripe_refunds = stripe_refunds || jsonb_build_object(p_refund_id, p_amount)
  where id = v_order.id returning * into v_order;
  if (select sum(value::integer) from jsonb_each_text(v_order.stripe_refunds)) >= v_order.sale_price then
    perform private.undo_sale(v_order.id, p_refund_id, 'Refunded in Stripe');
  end if;
  return true;
end;
$$;
revoke execute on function public.record_order_refund(text, text, integer) from public, anon, authenticated;
grant execute on function public.record_order_refund(text, text, integer) to service_role;

-- A dispute on a bill payment that we won: the money is back, so it counts as paid again.
create or replace function public.record_card_dispute_won(p_stripe_customer_id text, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.ledger_entries;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records disputes' using errcode = '42501';
  end if;
  select e.* into v_entry from public.ledger_entries e
  join public.profiles p on p.id = e.customer_id and p.stripe_customer_id = p_stripe_customer_id
  where e.idempotency_key = 'reversal:' || p_reference;
  if found then
    perform private.post_ledger(v_entry.customer_id, 'adjustment', -v_entry.amount, 'Card payment dispute settled',
      null, null, 'reversal-undone:' || p_reference);
  end if;
end;
$$;
revoke execute on function public.record_card_dispute_won(text, text) from public, anon, authenticated;
grant execute on function public.record_card_dispute_won(text, text) to service_role;

-- A disputed thing stays at the unit.
create or replace function private.block_disputed_handover()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.orders
             where item_id = new.id and status = 'paid' and dispute_status = 'open') then
    raise exception 'The buyer disputed this payment. Keep it here and ask an admin.'
      using errcode = '42501', hint = 'disputed';
  end if;
  return new;
end;
$$;
revoke execute on function private.block_disputed_handover() from public, anon, authenticated;
create trigger items_block_disputed_handover
before update of status on public.items
for each row when (old.status = 'sold' and new.status = 'handed_over')
execute function private.block_disputed_handover();

-- Unchanged except that disputed credit is not paid out.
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
      -- Credit from a sale whose payment is disputed waits too, until the bank decides.
      coalesce(sum(amount) filter (where available_at > p_at or (ref_table = 'orders' and ref_id in (
        select o.id from public.orders o where o.dispute_status = 'open'))), 0)::integer as pending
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

-- ---------------------------------------------------------------------------
-- 3. Bills and failed payments: a notification and an email
-- ---------------------------------------------------------------------------
create or replace function private.tell_statement(p_statement public.statements)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who public.profiles;
  v_month text := trim(to_char(p_statement.period, 'FMMonth YYYY'));
  v_card text;
  v_next text;
begin
  select * into v_who from public.profiles where id = p_statement.customer_id;
  v_card := case when v_who.stripe_payment_method_id is not null
    then coalesce(initcap(v_who.card_brand), 'card') || coalesce(' ending in ' || v_who.card_last4, '') end;
  v_next := case
    when p_statement.amount_due = 0 then 'Nothing to pay this month.'
    when v_card is null then 'You have no card saved, so we cannot take the payment yet. Open the Storage.ai app, go to Account and add a card.'
    else 'We will charge your ' || v_card || '. You do not need to do anything.' end;

  insert into public.notifications (user_id, kind, title, body)
  values (v_who.id, 'statement_issued', 'Your ' || v_month || ' bill',
    case
      when p_statement.amount_due = 0 then 'Nothing to pay this month. Open the app to see the details.'
      when v_card is null then private.money(p_statement.amount_due) || ' to pay. Add a card in the app so we can take the payment.'
      else private.money(p_statement.amount_due) || ' will be charged to your card. Open the app to see the details.' end);

  if v_who.email is not null then
    insert into public.emails (to_email, to_name, subject, body)
    values (v_who.email, v_who.full_name,
      'Your ' || v_month || ' bill: ' || private.money(p_statement.amount_due),
      'Your Storage.ai bill for ' || v_month || E'.\n\n'
      || 'Storage: ' || private.money(p_statement.storage) || E'\n'
      || case when p_statement.intake <> 0 then 'Intake: ' || private.money(p_statement.intake) || E'\n' else '' end
      || case when p_statement.tax <> 0 then 'Tax: ' || private.money(p_statement.tax) || E'\n' else '' end
      || case when p_statement.adjustments > 0 then 'Other charges: ' || private.money(p_statement.adjustments) || E'\n'
              when p_statement.adjustments < 0 then 'Credit from us: -' || private.money(-p_statement.adjustments) || E'\n'
              else '' end
      || case when p_statement.carried_in <> 0 then 'Unpaid from earlier bills: ' || private.money(p_statement.carried_in) || E'\n' else '' end
      || case when p_statement.credit_applied <> 0 then 'Paid by your sales: -' || private.money(p_statement.credit_applied) || E'\n' else '' end
      || 'To pay: ' || private.money(p_statement.amount_due) || E'\n\n'
      || v_next || E'\n\n' || 'Storage.ai');
  end if;
end;
$$;
revoke execute on function private.tell_statement(public.statements) from public, anon, authenticated;

create or replace function private.tell_payment_failed(p_statement public.statements)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who public.profiles;
  v_month text := trim(to_char(p_statement.period, 'FMMonth YYYY'));
  v_again text := trim(to_char(p_statement.next_attempt_at at time zone 'America/Vancouver', 'FMMonth FMDD'));
  v_no_card boolean;
begin
  select * into v_who from public.profiles where id = p_statement.customer_id;
  v_no_card := v_who.stripe_payment_method_id is null;

  insert into public.notifications (user_id, kind, title, body)
  values (v_who.id, 'payment_failed',
    case when v_no_card then 'Your bill is waiting for a card' else 'Your card payment did not go through' end,
    case when v_no_card then private.money(p_statement.amount_due) || ' to pay. Open the app to add a card.'
      when v_again is null then 'We could not charge your card. Open the app to update it, and we will be in touch.'
      else 'We will try again on ' || v_again || '. Open the app to update your card.' end);

  if v_who.email is not null then
    insert into public.emails (to_email, to_name, subject, body)
    values (v_who.email, v_who.full_name,
      case when v_no_card then 'Add a card for your ' || v_month || ' bill'
        else 'Your ' || v_month || ' payment did not go through' end,
      case when v_no_card
        then 'Your ' || v_month || ' bill of ' || private.money(p_statement.amount_due) || ' is not paid, because you have no card saved. '
        else 'We could not charge ' || private.money(p_statement.amount_due) || ' for your ' || v_month || ' bill to your '
          || coalesce(initcap(v_who.card_brand), 'card') || coalesce(' ending in ' || v_who.card_last4, '') || '. ' end
      || 'Open the Storage.ai app, go to Account and '
      || case when v_no_card then 'add a card' else 'change your card' end || '. We then take the payment within a day.'
      || case when v_again is not null and not v_no_card then ' Otherwise we will try the same card again on ' || v_again || '.'
              when v_again is null then ' We will not try again on our own, so please do this soon.'
              else '' end
      || E'\n\n' || 'Storage.ai');
  end if;
end;
$$;
revoke execute on function private.tell_payment_failed(public.statements) from public, anon, authenticated;

-- Unchanged except for how the customer is told.
create or replace function private.build_statement(p_customer_id uuid, p_period date)
returns public.statements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statement public.statements;
  v_settings public.settings;
  v_period_end_at timestamptz := ((p_period + interval '1 month')::timestamp) at time zone 'America/Vancouver';
  v_month text := to_char(p_period, 'YYYY-MM');
  v_month_name text := trim(to_char(p_period, 'FMMonth YYYY'));
  v_rental record;
  v_charge integer;
  v_taxable integer;
  v_carried integer;
  v_balance integer;
begin
  select * into v_statement from public.statements where customer_id = p_customer_id and period = p_period;
  if found then
    return v_statement;
  end if;
  -- One statement build per customer at a time.
  perform 1 from public.profiles where id = p_customer_id for update;
  select * into v_statement from public.statements where customer_id = p_customer_id and period = p_period;
  if found then
    return v_statement;
  end if;
  select * into v_settings from public.settings;

  -- Storage for the month, one entry per bin or spot.
  for v_rental in
    select r.id, r.kind, r.started_at, r.ended_at, l.name
    from public.rentals r join public.locations l on l.id = r.location_id
    where r.customer_id = p_customer_id
      and r.started_at < v_period_end_at
      and (r.ended_at is null or (r.ended_at at time zone 'America/Vancouver')::date >= p_period)
  loop
    v_charge := private.rental_charge(v_rental.kind, v_rental.started_at, v_rental.ended_at, p_period);
    if v_charge > 0 then
      perform private.post_ledger(p_customer_id, 'storage', v_charge,
        'Storage: ' || case when v_rental.kind = 'bin' then 'bin ' else 'spot ' end || v_rental.name || ', ' || v_month_name,
        'rentals', v_rental.id, 'storage:' || v_rental.id::text || ':' || v_month);
    end if;
  end loop;

  -- Tax on storage and intake not yet on a statement (rate is 0 until an accountant confirms).
  if v_settings.storage_tax_rate_bps > 0 then
    select coalesce(sum(e.amount), 0) into v_taxable
    from public.ledger_entries e
    where e.customer_id = p_customer_id and e.type in ('storage', 'intake')
      and not exists (select 1 from public.statement_entries se where se.entry_id = e.id)
      and (e.created_at < v_period_end_at or e.idempotency_key like 'storage:%:' || v_month);
    if v_taxable > 0 then
      perform private.post_ledger(p_customer_id, 'tax',
        round(v_taxable::numeric * v_settings.storage_tax_rate_bps / 10000)::integer,
        'Tax, ' || v_month_name, null, null, 'tax:' || p_customer_id::text || ':' || v_month);
    end if;
  end if;

  -- Unpaid earlier statements are included in this one instead of being charged again.
  select coalesce(sum(amount_due), 0) into v_carried
  from public.statements
  where customer_id = p_customer_id and period < p_period and status in ('due', 'failed');
  update public.statements set status = 'carried_over', next_attempt_at = null
  where customer_id = p_customer_id and period < p_period and status in ('due', 'failed');

  insert into public.statements (customer_id, period, total_charges, credit_applied, amount_due, status)
  values (p_customer_id, p_period, 0, 0, 0, 'settled')
  returning * into v_statement;

  insert into public.statement_entries (statement_id, entry_id)
  select v_statement.id, e.id
  from public.ledger_entries e
  where e.customer_id = p_customer_id
    and not exists (select 1 from public.statement_entries se where se.entry_id = e.id)
    and (e.created_at < v_period_end_at
         or e.idempotency_key like 'storage:%:' || v_month
         or e.idempotency_key = 'tax:' || p_customer_id::text || ':' || v_month);

  -- The balance counts every entry up to the end of the month, plus this month's storage.
  select coalesce(sum(e.amount), 0) into v_balance
  from public.ledger_entries e
  where e.customer_id = p_customer_id
    and (e.created_at < v_period_end_at
         or exists (select 1 from public.statement_entries se where se.entry_id = e.id and se.statement_id = v_statement.id));
  -- A charge still in flight for an earlier statement is not charged again here.
  v_balance := v_balance - (select coalesce(sum(amount_due), 0) from public.statements
    where customer_id = p_customer_id and period < p_period and status = 'processing');

  update public.statements s set
    storage = t.storage,
    intake = t.intake,
    tax = t.tax,
    adjustments = t.adjustments,
    sales = t.sales,
    commission = t.commission,
    total_charges = t.storage + t.intake + t.tax + t.adjustments,
    carried_in = v_carried,
    amount_due = greatest(v_balance, 0),
    credit_applied = greatest(least(t.storage + t.intake + t.tax + t.adjustments + v_carried - greatest(v_balance, 0),
                                    t.storage + t.intake + t.tax + t.adjustments + v_carried), 0),
    status = case when v_balance > 0 then 'due'::public.statement_status else 'settled' end,
    next_attempt_at = case when v_balance > 0 then now() end
  from (
    select
      coalesce(sum(e.amount) filter (where e.type = 'storage'), 0)::integer as storage,
      coalesce(sum(e.amount) filter (where e.type = 'intake'), 0)::integer as intake,
      coalesce(sum(e.amount) filter (where e.type = 'tax'), 0)::integer as tax,
      coalesce(sum(e.amount) filter (where e.type = 'adjustment'), 0)::integer as adjustments,
      coalesce(-sum(e.amount) filter (where e.type = 'sale_credit'), 0)::integer as sales,
      coalesce(sum(e.amount) filter (where e.type = 'commission'), 0)::integer as commission
    from public.statement_entries se join public.ledger_entries e on e.id = se.entry_id
    where se.statement_id = v_statement.id
  ) t
  where s.id = v_statement.id
  returning s.* into v_statement;

  perform private.tell_statement(v_statement);

  return v_statement;
end;
$$;

create or replace function public.record_statement_failure(
  p_statement_id uuid,
  p_payment_intent_id text,
  p_error text,
  p_attempt integer default null
)
returns public.statements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statement public.statements;
  v_retry integer[];
  v_next timestamptz;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records payments' using errcode = '42501';
  end if;
  select * into v_statement from public.statements where id = p_statement_id for update;
  if not found then
    raise exception 'No such statement' using errcode = '22023';
  end if;
  if v_statement.status in ('paid', 'settled', 'carried_over') then
    return v_statement;
  end if;
  if v_statement.status = 'failed' and v_statement.stripe_payment_intent_id is not distinct from p_payment_intent_id then
    return v_statement;
  end if;
  -- A late report about an earlier attempt does not override the one in flight.
  if p_attempt is not null and p_attempt < v_statement.attempts then
    return v_statement;
  end if;
  select payment_retry_days into v_retry from public.settings;
  v_next := case when v_statement.attempts <= cardinality(v_retry)
    then now() + make_interval(days => v_retry[v_statement.attempts]) end;
  update public.statements set status = 'failed', stripe_payment_intent_id = p_payment_intent_id,
    last_error = left(p_error, 500), next_attempt_at = v_next, claimed_at = null
  where id = p_statement_id
  returning * into v_statement;
  perform private.tell_payment_failed(v_statement);
  return v_statement;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A saved card before a pickup, and unpaid bills at the counter
-- ---------------------------------------------------------------------------
create or replace function private.require_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select card_required from public.settings)
     and (select stripe_payment_method_id is null from public.profiles where id = new.customer_id) then
    raise exception 'Add a card for your bill first' using errcode = '22023', hint = 'no_card';
  end if;
  return new;
end;
$$;
revoke execute on function private.require_card() from public, anon, authenticated;
create trigger pickups_require_card before insert on public.pickups
for each row execute function private.require_card();

-- What the owner collecting this thing has not paid: bills whose charge failed or is still waiting,
-- never more than they owe now. 0 for a buyer. This month's storage is not billed yet, so it does
-- not count.
create or replace function public.handover_unpaid(p_item_code text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
begin
  perform private.require_staff();
  v_item := private.item_by_label(p_item_code);
  if v_item.status = 'sold' then
    return 0;
  end if;
  return least(
    (select coalesce(sum(amount_due), 0) from public.statements
     where customer_id = v_item.owner_id and status in ('due', 'failed')),
    greatest((select coalesce(sum(amount), 0) from public.ledger_entries where customer_id = v_item.owner_id), 0)
  )::integer;
end;
$$;
revoke execute on function public.handover_unpaid(text) from public, anon;
grant execute on function public.handover_unpaid(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The lowest price: unchanged except that the minimum comes from settings
-- ---------------------------------------------------------------------------
create or replace function public.sell_item(p_item_id uuid, p_list_price integer, p_floor_price integer)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
  v_minimum integer;
begin
  if v_item.status not in ('stored', 'for_sale') then
    raise exception 'Only stored things can be put up for sale' using errcode = '22023';
  end if;
  if coalesce(trim(v_item.title), '') = '' then
    raise exception 'Give it a name first, so buyers know what it is' using errcode = '22023';
  end if;
  select minimum_price_cents into v_minimum from public.settings;
  if p_floor_price is null or p_floor_price < v_minimum then
    raise exception 'Set a lowest price of at least %', private.money(v_minimum) using errcode = '22023';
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
