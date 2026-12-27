-- Two gaps in billing:
-- 1. A message from Stripe counted as handled as soon as it came in. When the function stopped
--    halfway, Stripe's retry was ignored and the news was lost. Now it counts once it is done.
--    Every day, check-plans also asks Stripe about each plan, in case a message never came.
-- 2. Payments for the plan at home were not kept, nor what went back on them.

-- ---------------------------------------------------------------------------
-- Messages from Stripe
-- ---------------------------------------------------------------------------
alter table public.stripe_events add column handled_at timestamptz;
comment on column public.stripe_events.handled_at is
  'When we were done with it. Empty: being handled now, or the function stopped halfway.';
update public.stripe_events set handled_at = received_at;

-- True when this message is to be handled now: it is new, or an earlier try stopped halfway.
-- While another try can still be running it raises, so that Stripe sends it again later.
create or replace function public.stripe_event_first_seen(p_event_id text, p_type text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.stripe_events;
begin
  if not private.is_service() then
    raise exception 'Only the webhook records Stripe events' using errcode = '42501';
  end if;
  insert into public.stripe_events (id, type) values (p_event_id, p_type)
  on conflict (id) do nothing;
  if found then
    return true;
  end if;
  select * into v_event from public.stripe_events where id = p_event_id for update;
  if v_event.handled_at is not null then
    return false;
  end if;
  -- Longer than an edge function can run.
  if v_event.received_at > now() - interval '10 minutes' then
    raise exception 'That event is being handled' using errcode = '55P03';
  end if;
  update public.stripe_events set received_at = now() where id = p_event_id;
  return true;
end;
$$;

create function public.stripe_event_handled(p_event_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the webhook records Stripe events' using errcode = '42501';
  end if;
  update public.stripe_events set handled_at = now() where id = p_event_id;
end;
$$;
revoke execute on function public.stripe_event_handled(text) from public, anon, authenticated;
grant execute on function public.stripe_event_handled(text) to service_role;

-- 08:30 or 09:30 at the unit, before the bills are charged.
select cron.schedule('check-plans', '30 16 * * *', $$ select private.call_function('check-plans') $$);

-- ---------------------------------------------------------------------------
-- Payments for the plan
-- ---------------------------------------------------------------------------
-- Not in ledger_entries: the plan is paid in advance at Stripe, and never part of what someone
-- owes for storage or what their sales pay for.
create table public.home_plan_payments (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.home_plans (id) on delete restrict,
  customer_id uuid not null references public.profiles (id) on delete restrict,
  external_id text not null unique,
  stripe_payment_intent_id text unique,
  amount_cents integer not null check (amount_cents > 0),
  refunded_cents integer not null default 0 check (refunded_cents between 0 and amount_cents),
  dispute text check (dispute in ('open', 'won', 'lost')),
  paid_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.home_plan_payments is 'What someone paid for unlimited rooms and things at home, and what went back.';
comment on column public.home_plan_payments.external_id is 'The invoice at Stripe.';
comment on column public.home_plan_payments.dispute is 'They asked their bank for the money back, and how that went.';
create index home_plan_payments_customer_idx on public.home_plan_payments (customer_id, paid_at desc);
create index home_plan_payments_plan_idx on public.home_plan_payments (plan_id);
create trigger home_plan_payments_set_updated_at before update on public.home_plan_payments
  for each row execute function private.set_updated_at();

alter table public.home_plan_payments enable row level security;
revoke all on public.home_plan_payments from anon, authenticated;
grant select on public.home_plan_payments to authenticated;
create policy "Customers read their own plan payments; admins read all" on public.home_plan_payments
  for select to authenticated
  using (customer_id = (select auth.uid()) or (select private.is_admin()));

-- Safe to call again with the same payment.
create function public.record_home_plan_payment(
  p_subscription_id text,
  p_invoice_id text,
  p_payment_intent_id text,
  p_amount integer,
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
    (plan_id, customer_id, external_id, stripe_payment_intent_id, amount_cents, paid_at)
  select id, customer_id, p_invoice_id, p_payment_intent_id, p_amount, p_paid_at
  from public.home_plans where external_id = p_subscription_id
  on conflict (external_id) do nothing;
end;
$$;
revoke execute on function public.record_home_plan_payment(text, text, text, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_home_plan_payment(text, text, text, integer, timestamptz) to service_role;

-- What went back on a payment in all, and how a dispute stands. False when it is not a payment
-- for a plan that we know.
create function public.record_home_plan_money_back(
  p_payment_intent_id text,
  p_refunded integer,
  p_dispute text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the billing service records refunds' using errcode = '42501';
  end if;
  update public.home_plan_payments set
    refunded_cents = least(p_refunded, amount_cents),
    -- Messages can come in another order: one that is decided does not open again.
    dispute = case when p_dispute = 'open' then coalesce(dispute, 'open') else coalesce(p_dispute, dispute) end
  where stripe_payment_intent_id = p_payment_intent_id;
  return found;
end;
$$;
revoke execute on function public.record_home_plan_money_back(text, integer, text) from public, anon, authenticated;
grant execute on function public.record_home_plan_money_back(text, integer, text) to service_role;
