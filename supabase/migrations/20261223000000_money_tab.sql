-- The customer app keeps the card, payouts and bills under Money now, not Account.
-- These three functions are unchanged except for that word in what they tell the customer.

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
    when v_card is null then 'You have no card saved, so we cannot take the payment yet. Open the Storage.ai app, go to Money and add a card.'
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
      || 'Open the Storage.ai app, go to Money and '
      || case when v_no_card then 'add a card' else 'change your card' end || '. We then take the payment within a day.'
      || case when v_again is not null and not v_no_card then ' Otherwise we will try the same card again on ' || v_again || '.'
              when v_again is null then ' We will not try again on our own, so please do this soon.'
              else '' end
      || E'\n\n' || 'Storage.ai');
  end if;
end;
$$;
revoke execute on function private.tell_payment_failed(public.statements) from public, anon, authenticated;

create or replace function private.deletion_blockers(p_customer_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out text[] := '{}';
  v_count integer;
  v_until timestamptz;
  v_balance integer;
  v_month date := date_trunc('month', now() at time zone 'America/Vancouver')::date;
begin
  if exists (select 1 from public.pickups where customer_id = p_customer_id and status = 'booked') then
    v_out := v_out || 'You have a pickup booked. Cancel it first.'::text;
  end if;

  select count(*) into v_count from public.items
  where owner_id = p_customer_id and status in ('in_transit', 'stored', 'for_sale', 'return_requested', 'ready');
  if v_count > 0 then
    v_out := v_out || case when v_count = 1 then '1 thing is still with us. Bring it home first.'
      else format('%s things are still with us. Bring them home first.', v_count) end;
  end if;

  if exists (select 1 from public.items where owner_id = p_customer_id and status = 'sold') then
    v_out := v_out || 'Something you sold is waiting for its buyer.'::text;
  end if;

  select max(o.return_window_ends_at) into v_until
  from public.orders o join public.items i on i.id = o.item_id
  where i.owner_id = p_customer_id and o.status = 'handed_over' and o.return_window_ends_at > now();
  if v_until is not null then
    v_out := v_out || format('A buyer can still return something you sold, until %s.',
      to_char(v_until at time zone 'America/Vancouver', 'FMMonth FMDD'));
  end if;
  if exists (
    select 1 from public.orders o join public.items i on i.id = o.item_id
    where i.owner_id = p_customer_id and o.dispute_status = 'open'
  ) then
    v_out := v_out || 'A buyer has disputed a payment for something you sold.'::text;
  end if;

  if exists (select 1 from public.payouts where customer_id = p_customer_id and status in ('requested', 'approved')) then
    v_out := v_out || 'A payout to your bank is on its way.'::text;
  end if;

  -- Storage is billed after the month ends.
  if exists (
    select 1 from public.rentals r
    where r.customer_id = p_customer_id
      and (r.ended_at at time zone 'America/Vancouver')::date >= v_month - interval '1 month'
      and not exists (
        select 1 from public.statements s
        where s.customer_id = p_customer_id
          and s.period = date_trunc('month', r.ended_at at time zone 'America/Vancouver')::date
      )
  ) then
    v_out := v_out || 'Your last storage bill comes on the 1st of the month.'::text;
  end if;

  select coalesce(sum(amount), 0) into v_balance from public.ledger_entries where customer_id = p_customer_id;
  if v_balance > 0 then
    v_out := v_out || format('You owe $%s.', to_char(v_balance / 100.0, 'FM999990.00'));
  elsif v_balance < 0 then
    v_out := v_out || format('We owe you $%s. Ask for a payout under Money, or write to us if you cannot.',
      to_char(-v_balance / 100.0, 'FM999990.00'));
  end if;
  return v_out;
end;
$$;
revoke execute on function private.deletion_blockers(uuid) from public, anon, authenticated;
