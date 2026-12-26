-- The Unlimited plan bought in the iPhone app. Apple takes the payment, and home_plans keeps what
-- Apple last said about it, next to the plans paid for on the website through Stripe.

alter table public.home_plans
  add column currency text not null default 'CAD' check (currency ~ '^[A-Z]{3}$'),
  add column sandbox boolean not null default false;
comment on table public.home_plans is
  'Paid plans for unlimited rooms and things at home, as Stripe or Apple last told us.';
comment on column public.home_plans.source is 'Where it is paid: web is our website (Stripe), apple the iPhone app.';
comment on column public.home_plans.external_id is
  'The subscription at Stripe, or the first transaction (originalTransactionId) at Apple.';
comment on column public.home_plans.sandbox is 'Bought in Apple''s test mode, such as TestFlight: no money changed hands.';

alter table public.home_plan_payments
  add column currency text not null default 'CAD' check (currency ~ '^[A-Z]{3}$');
comment on column public.home_plan_payments.external_id is 'The invoice at Stripe, or the transaction at Apple.';

-- ---------------------------------------------------------------------------
-- What Stripe or Apple says about a plan now. Safe to call again with the same news.
-- ---------------------------------------------------------------------------
create function private.save_home_plan(p_customer public.profiles, p_plan public.home_plans)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apple boolean := p_plan.source = 'apple';
  v_was text;
  v_settings public.settings;
begin
  select status into v_was from public.home_plans
  where external_id = p_plan.external_id and customer_id = p_customer.id;
  insert into public.home_plans
    (customer_id, source, external_id, status, price_cents, currency, sandbox, period_end, cancels, ended_at)
  values (p_customer.id, p_plan.source, p_plan.external_id, p_plan.status, p_plan.price_cents,
    p_plan.currency, p_plan.sandbox, p_plan.period_end, p_plan.cancels, p_plan.ended_at)
  on conflict (external_id) do update set customer_id = excluded.customer_id, status = excluded.status,
    price_cents = excluded.price_cents, currency = excluded.currency, sandbox = excluded.sandbox,
    period_end = excluded.period_end, cancels = excluded.cancels, ended_at = excluded.ended_at
  -- Apple has one subscription for each Apple account. When that person buys again from another
  -- account of ours, it goes along. At Stripe a subscription never moves.
  where home_plans.source = excluded.source
    and (v_apple or home_plans.customer_id = excluded.customer_id);

  if p_customer.deleted_at is not null or v_was is null or not private.is_live_plan(v_was) then
    return;
  end if;
  if p_plan.status = 'past_due' and v_was <> 'past_due' then
    insert into public.notifications (user_id, kind, title, body)
    values (p_customer.id, 'payment_failed',
      case when v_apple then 'Your payment to Apple did not go through' else 'Your card payment did not go through' end,
      case when v_apple
        then 'Apple could not take this month''s payment for your unlimited rooms and things, and will try again. Check how you pay Apple in the Settings of your iPhone.'
        else 'We could not take this month''s payment for your unlimited rooms and things. We will try again in a few days. Check your card under Money.'
      end);
  elsif not private.has_unlimited_home(p_customer.id) then
    select * into v_settings from public.settings;
    insert into public.notifications (user_id, kind, title, body)
    values (p_customer.id, 'plan_ended', 'Your Unlimited plan has ended',
      format('Everything on your list stays. To add more, you need to be under %s and %s.',
        private.count_of(v_settings.free_rooms, 'room'), private.count_of(v_settings.free_things, 'thing')));
  end if;
end;
$$;
revoke execute on function private.save_home_plan(public.profiles, public.home_plans) from public, anon, authenticated;

create or replace function public.record_home_plan(
  p_stripe_customer_id text,
  p_subscription_id text,
  p_status text,
  p_price integer,
  p_period_end timestamptz,
  p_cancels boolean,
  p_ended_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.profiles;
  v_plan public.home_plans;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records plans' using errcode = '42501';
  end if;
  -- One at a time for each customer.
  select * into v_customer from public.profiles where stripe_customer_id = p_stripe_customer_id for update;
  if not found then
    raise exception 'No customer for that Stripe customer' using errcode = '22023';
  end if;
  v_plan.source := 'web';
  v_plan.external_id := p_subscription_id;
  v_plan.status := p_status;
  v_plan.price_cents := p_price;
  v_plan.currency := 'CAD';
  v_plan.sandbox := false;
  v_plan.period_end := p_period_end;
  v_plan.cancels := p_cancels;
  v_plan.ended_at := p_ended_at;
  perform private.save_home_plan(v_customer, v_plan);
end;
$$;

-- Whose it is, in this order: the account that the app named when it was bought, the account that
-- has it already, and the one asking for it now (someone who deleted their account and came back,
-- or who bought it outside the app). Returns that customer, or null when there is none: then
-- nothing is kept.
create function public.record_apple_plan(
  p_original_id text,
  p_account_token uuid,
  p_caller uuid,
  p_status text,
  p_price integer,
  p_currency text,
  p_sandbox boolean,
  p_period_end timestamptz,
  p_cancels boolean,
  p_ended_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.profiles;
  v_plan public.home_plans;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records plans' using errcode = '42501';
  end if;
  -- One at a time for each subscription, and then for each customer.
  perform pg_advisory_xact_lock(hashtextextended('apple_plan:' || p_original_id, 0));
  select p.* into v_customer
  from (values (1, p_account_token),
    (2, (select h.customer_id from public.home_plans h where h.external_id = p_original_id and h.source = 'apple')),
    (3, p_caller)) as t (place, id)
  join public.profiles p on p.id = t.id and p.role = 'customer' and p.deleted_at is null
  order by t.place limit 1
  for update of p;
  if not found then
    return null;
  end if;
  v_plan.source := 'apple';
  v_plan.external_id := p_original_id;
  v_plan.status := p_status;
  v_plan.price_cents := p_price;
  v_plan.currency := p_currency;
  v_plan.sandbox := p_sandbox;
  v_plan.period_end := p_period_end;
  v_plan.cancels := p_cancels;
  v_plan.ended_at := p_ended_at;
  perform private.save_home_plan(v_customer, v_plan);
  return v_customer.id;
end;
$$;
revoke execute on function public.record_apple_plan(text, uuid, uuid, text, integer, text, boolean, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_apple_plan(text, uuid, uuid, text, integer, text, boolean, timestamptz, boolean, timestamptz)
  to service_role;

-- What was paid to Apple, and what Apple gave back. Safe to call again with the same payment.
create function public.record_apple_plan_payment(
  p_original_id text,
  p_transaction_id text,
  p_account_token uuid,
  p_amount integer,
  p_currency text,
  p_refunded integer,
  p_paid_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the billing service records plan payments' using errcode = '42501';
  end if;
  insert into public.home_plan_payments
    (plan_id, customer_id, external_id, amount_cents, currency, refunded_cents, paid_at)
  select h.id,
    -- An older payment can be from before the subscription moved to another account.
    coalesce((select p.id from public.profiles p where p.id = p_account_token and p.role = 'customer'), h.customer_id),
    p_transaction_id, p_amount, p_currency, least(p_refunded, p_amount), p_paid_at
  from public.home_plans h where h.external_id = p_original_id and h.source = 'apple'
  on conflict (external_id) do update set refunded_cents = excluded.refunded_cents;
end;
$$;
revoke execute on function public.record_apple_plan_payment(text, text, uuid, integer, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_apple_plan_payment(text, text, uuid, integer, text, integer, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- The plan, now with where it is paid: only Apple can stop or change one bought in the app
-- ---------------------------------------------------------------------------
drop function public.home_plan(uuid);
create function public.home_plan(p_owner_id uuid default null)
returns table (
  unlimited boolean, rooms integer, things integer, free_rooms integer, free_things integer,
  price_cents integer, status text, paid_until timestamptz, cancels boolean, source text, currency text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_owner uuid := coalesce(p_owner_id, auth.uid());
  v_mine boolean := v_owner = auth.uid();
begin
  if private.user_role() is distinct from 'customer'
     or not (v_mine or exists (select 1 from private.my_teams(false) m where m.owner_id = v_owner)) then
    raise exception 'That is not your plan' using errcode = '42501';
  end if;
  return query
  select private.has_unlimited_home(v_owner), private.rooms_of(v_owner), private.things_at_home_of(v_owner),
    s.free_rooms, s.free_things, coalesce(p.price_cents, s.home_plan_price_cents), p.status, p.period_end,
    coalesce(p.cancels, false), p.source, coalesce(p.currency, 'CAD')
  from public.settings s
  left join lateral (
    select h.price_cents, h.status, h.period_end, h.cancels, h.source, h.currency from public.home_plans h
    where v_mine and h.customer_id = v_owner and private.is_live_plan(h.status)
    order by h.period_end desc limit 1
  ) p on true;
end;
$$;
revoke execute on function public.home_plan(uuid) from public, anon;
grant execute on function public.home_plan(uuid) to authenticated;
