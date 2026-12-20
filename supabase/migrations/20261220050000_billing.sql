-- Phase 5: billing, credit and payouts.
-- The ledger decides what each customer owes; Stripe only moves the money (edge functions).
--
-- Statements: on the first of the month each customer's storage for the month just ended is
-- posted to the ledger, and every entry not yet on a statement is gathered onto one. Credit is
-- applied first: the amount due is the customer's ledger balance, if positive. The card is
-- charged by the charge-statements edge function; Stripe's answer, by the response or by the
-- webhook, is recorded here once.
--
-- Payouts: sale credit offsets the bill at once but can be paid out only after the buyer return
-- window (ledger available_at). An admin approves each payout; the approve-payout edge function
-- makes the transfer and records it here.

-- ---------------------------------------------------------------------------
-- Settings and profile fields
-- ---------------------------------------------------------------------------
alter type public.ledger_type add value if not exists 'tax';
alter type public.notification_kind add value if not exists 'payment_failed';
alter type public.notification_kind add value if not exists 'payout_sent';

alter table public.settings
  add column payment_retry_days integer[] not null default '{3,5,7}'
    check (cardinality(payment_retry_days) <= 10 and 0 < all (payment_retry_days));
comment on column public.settings.payment_retry_days is
  'After a failed card payment, try again after these many days (one per retry), then stop.';
grant update (payment_retry_days) on public.settings to authenticated;

alter table public.profiles
  add column stripe_payment_method_id text,
  add column card_brand text,
  add column card_last4 text,
  add column payouts_ready boolean not null default false;
comment on column public.profiles.stripe_payment_method_id is 'The saved card used for monthly bills. Set by the Stripe webhook.';
comment on column public.profiles.payouts_ready is 'Stripe can transfer to this customer''s connected account. Set by the payout-onboarding function.';

-- True when the request comes from a server holding the service key.
create or replace function private.is_service()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;
revoke execute on function private.is_service() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage charge for one rental in one month, prorated by day (settings.prorate_rentals).
-- A rental is charged for every day it is open, the start and end days included.
-- ---------------------------------------------------------------------------
create or replace function private.rental_charge(
  p_kind public.rental_kind,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_period date
)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_settings public.settings;
  v_price integer;
  v_period_end date := (p_period + interval '1 month')::date;
  v_from date := greatest((p_started_at at time zone 'America/Vancouver')::date, p_period);
  v_to date := least(coalesce((p_ended_at at time zone 'America/Vancouver')::date + 1, v_period_end), v_period_end);
  v_days integer := greatest(v_to - v_from, 0);
begin
  select * into v_settings from public.settings;
  v_price := case when p_kind = 'bin' then v_settings.bin_price_cents else v_settings.oversized_price_cents end;
  if v_days = 0 then
    return 0;
  end if;
  if not v_settings.prorate_rentals then
    return v_price;
  end if;
  return round(v_price::numeric * v_days / (v_period_end - p_period))::integer;
end;
$$;
revoke execute on function private.rental_charge(public.rental_kind, timestamptz, timestamptz, date)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sales: credit for the sale price and a commission debit, both paid out only after the
-- return window. Orders (Phase 6) call this when an order is paid.
-- ---------------------------------------------------------------------------
create or replace function private.post_sale(
  p_item_id uuid,
  p_price integer,
  p_ref_table text,
  p_ref_id uuid,
  p_sold_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_settings public.settings;
  v_available timestamptz;
  v_name text;
begin
  select * into v_item from public.items where id = p_item_id;
  if not found then
    raise exception 'No such item' using errcode = 'P0002';
  end if;
  if p_price <= 0 then
    raise exception 'A sale needs a price' using errcode = '22023';
  end if;
  select * into v_settings from public.settings;
  v_available := p_sold_at + make_interval(days => v_settings.return_window_days);
  v_name := coalesce(nullif(trim(v_item.title), ''), 'item');
  perform private.post_ledger(v_item.owner_id, 'sale_credit', -p_price, 'Sold: ' || v_name,
    p_ref_table, p_ref_id, 'sale:' || p_ref_id::text, v_available);
  perform private.post_ledger(v_item.owner_id, 'commission',
    round(p_price::numeric * v_settings.commission_rate_bps / 10000)::integer,
    'Commission: ' || v_name, p_ref_table, p_ref_id, 'commission:' || p_ref_id::text, v_available);
end;
$$;
revoke execute on function private.post_sale(uuid, integer, text, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- What a customer can be paid out now: credit whose return window has ended, less anything
-- they owe. Credit still inside its window offsets the bill but is not paid out.
-- ---------------------------------------------------------------------------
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
    (select min(available_at) from public.ledger_entries
     where customer_id = p_customer_id and available_at > p_at and amount < 0)
  from e
$$;
revoke execute on function private.payout_position(uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Statements
-- ---------------------------------------------------------------------------
create type public.statement_status as enum (
  'settled',       -- nothing to charge: credit covered it, or nothing was owed
  'due',           -- waiting for the card charge
  'processing',    -- a charge is in flight
  'paid',
  'failed',        -- the charge failed; next_attempt_at says when it is tried again
  'carried_over'   -- unpaid, and included in a later statement instead
);

create table public.statements (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  period date not null check (extract(day from period) = 1),
  storage integer not null default 0,
  intake integer not null default 0,
  tax integer not null default 0,
  adjustments integer not null default 0,
  sales integer not null default 0,
  commission integer not null default 0,
  total_charges integer not null,
  credit_applied integer not null,
  carried_in integer not null default 0,
  amount_due integer not null check (amount_due >= 0),
  status public.statement_status not null,
  stripe_payment_intent_id text,
  attempts integer not null default 0,
  claimed_at timestamptz,
  next_attempt_at timestamptz,
  last_error text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (customer_id, period)
);
comment on column public.statements.period is 'First day of the month billed.';
comment on column public.statements.total_charges is 'Storage, intake fees, tax and charges added by an admin, in cents.';
comment on column public.statements.credit_applied is 'Sale credit (after commission) used to pay this statement.';
comment on column public.statements.carried_in is 'Unpaid amount from earlier statements, included here.';
comment on column public.statements.amount_due is 'Charged to the card: the customer''s balance when the statement was made, if positive.';

create index statements_period_idx on public.statements (period);
create index statements_charge_idx on public.statements (next_attempt_at) where status in ('due', 'failed');

create trigger statements_set_updated_at
before update on public.statements
for each row execute function private.set_updated_at();

-- Which ledger entries a statement covers. An entry is on at most one statement.
create table public.statement_entries (
  statement_id uuid not null references public.statements (id) on delete cascade,
  entry_id uuid not null unique references public.ledger_entries (id) on delete restrict,
  primary key (statement_id, entry_id)
);

alter table public.statements enable row level security;
alter table public.statement_entries enable row level security;

create policy "Customers read their own statements; admins read all"
on public.statements for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_admin()));

create policy "Customers read their own statement lines; admins read all"
on public.statement_entries for select to authenticated
using (exists (select 1 from public.statements s where s.id = statement_id
  and (s.customer_id = (select auth.uid()) or (select private.is_admin()))));

revoke all on public.statements, public.statement_entries from anon, authenticated;
grant select on public.statements, public.statement_entries to authenticated;

-- Make one customer's statement for a month. Idempotent: returns the existing one.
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

  insert into public.notifications (user_id, kind, title, body)
  values (p_customer_id, 'statement_issued', 'Your ' || v_month_name || ' bill',
    case when v_statement.amount_due > 0
      then '$' || to_char(v_statement.amount_due / 100.0, 'FM999990.00') || ' will be charged to your card. Open the app to see the details.'
      else 'Nothing to pay this month. Open the app to see the details.' end);

  return v_statement;
end;
$$;
revoke execute on function private.build_statement(uuid, date) from public, anon, authenticated;

-- Make statements for every customer with something to bill. Admins (dashboard) or the
-- scheduled job. Defaults to the month just ended at the unit.
create or replace function public.run_statements(p_period date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := coalesce(p_period,
    (date_trunc('month', now() at time zone 'America/Vancouver') - interval '1 month')::date);
  v_period_end_at timestamptz := ((v_period + interval '1 month')::timestamp) at time zone 'America/Vancouver';
  v_customer uuid;
  v_count integer := 0;
begin
  if not (private.is_admin() or private.is_service()) then
    raise exception 'Only admins make statements' using errcode = '42501';
  end if;
  if extract(day from v_period) <> 1 then
    raise exception 'A statement period starts on the first of a month' using errcode = '22023';
  end if;
  if v_period_end_at > now() then
    raise exception 'That month has not ended yet' using errcode = '22023';
  end if;
  for v_customer in
    select p.id from public.profiles p
    where p.role = 'customer'
      and not exists (select 1 from public.statements s where s.customer_id = p.id and s.period = v_period)
      and (
        exists (select 1 from public.rentals r where r.customer_id = p.id
                and r.started_at < v_period_end_at
                and (r.ended_at is null or (r.ended_at at time zone 'America/Vancouver')::date >= v_period))
        or exists (select 1 from public.ledger_entries e where e.customer_id = p.id
                   and e.created_at < v_period_end_at
                   and not exists (select 1 from public.statement_entries se where se.entry_id = e.id))
      )
    order by p.id
  loop
    perform private.build_statement(v_customer, v_period);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function public.run_statements(date) from public, anon;
grant execute on function public.run_statements(date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Charging the card (called by the charge-statements and stripe-webhook edge functions)
-- ---------------------------------------------------------------------------

-- Claim statements to charge now; each claimed one moves to processing so no two runs charge it.
-- The amount charged is never more than the customer owes now (credit or a payment may have
-- arrived since the statement was made); a statement with nothing left to charge is settled.
-- A statement stuck in processing for an hour (the job died mid-run) is claimed again with the
-- same attempt number, so Stripe sees the same idempotency key and does not charge twice.
create or replace function public.claim_statement_charges(p_limit integer default 50)
returns table (
  statement_id uuid,
  customer_id uuid,
  period date,
  amount_due integer,
  attempt integer,
  stripe_customer_id text,
  stripe_payment_method_id text
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row public.statements;
  v_balance integer;
  v_in_flight integer;
  v_amount integer;
begin
  if not private.is_service() then
    raise exception 'Only the billing job charges cards' using errcode = '42501';
  end if;
  for v_row in
    select s.* from public.statements s
    where (s.status in ('due', 'failed') and s.next_attempt_at <= now())
       or (s.status = 'processing' and s.claimed_at < now() - interval '1 hour')
    order by s.next_attempt_at nulls first
    limit greatest(p_limit, 0)
    for update skip locked
  loop
    select coalesce(sum(e.amount), 0) into v_balance from public.ledger_entries e where e.customer_id = v_row.customer_id;
    select coalesce(sum(s.amount_due), 0) into v_in_flight from public.statements s
    where s.customer_id = v_row.customer_id and s.status = 'processing' and s.id <> v_row.id;
    v_amount := least(v_row.amount_due, greatest(v_balance - v_in_flight, 0));
    if v_amount = 0 then
      update public.statements s set status = 'settled', amount_due = 0, next_attempt_at = null, claimed_at = null
      where s.id = v_row.id;
      continue;
    end if;
    update public.statements s set
      status = 'processing',
      amount_due = v_amount,
      attempts = case when v_row.status = 'processing' then s.attempts else s.attempts + 1 end,
      claimed_at = now()
    where s.id = v_row.id
    returning * into v_row;
    return query
    select v_row.id, v_row.customer_id, v_row.period, v_row.amount_due, v_row.attempts,
      p.stripe_customer_id, p.stripe_payment_method_id
    from public.profiles p where p.id = v_row.customer_id;
  end loop;
end;
$$;
revoke execute on function public.claim_statement_charges(integer) from public, anon, authenticated;
grant execute on function public.claim_statement_charges(integer) to service_role;

-- A charge succeeded. Safe to call more than once (response and webhook both report it).
create or replace function public.record_statement_payment(
  p_statement_id uuid,
  p_payment_intent_id text,
  p_amount integer
)
returns public.statements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statement public.statements;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records payments' using errcode = '42501';
  end if;
  select * into v_statement from public.statements where id = p_statement_id for update;
  if not found then
    raise exception 'No such statement' using errcode = '22023';
  end if;
  perform private.post_ledger(v_statement.customer_id, 'payment', -p_amount,
    'Card payment, ' || trim(to_char(v_statement.period, 'FMMonth YYYY')),
    'statements', v_statement.id, 'payment:' || p_payment_intent_id);
  -- Money that arrives for a statement already carried into a later one still lands in the
  -- ledger, so the later statement's charge is reduced (claim_statement_charges).
  if v_statement.status not in ('paid', 'carried_over') then
    update public.statements set status = 'paid', paid_at = now(), next_attempt_at = null, claimed_at = null,
      stripe_payment_intent_id = p_payment_intent_id, last_error = null
    where id = p_statement_id
    returning * into v_statement;
  end if;
  return v_statement;
end;
$$;
revoke execute on function public.record_statement_payment(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.record_statement_payment(uuid, text, integer) to service_role;

-- A charge failed. Schedules the next try from settings, or stops after the last one.
-- The same failure reported twice (response and webhook) changes nothing the second time.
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
  insert into public.notifications (user_id, kind, title, body)
  values (v_statement.customer_id, 'payment_failed', 'Your card payment did not go through',
    case when v_next is null
      then 'We could not charge your card. Open the app to update it, and we will be in touch.'
      else 'We will try again on ' || trim(to_char(v_next at time zone 'America/Vancouver', 'FMMonth FMDD'))
        || '. Open the app to update your card.' end);
  return v_statement;
end;
$$;
revoke execute on function public.record_statement_failure(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.record_statement_failure(uuid, text, text, integer) to service_role;

-- The card saved through Stripe Checkout (webhook). The function looks up the customer by
-- the Stripe customer id it created for them.
create or replace function public.set_stripe_customer(p_customer_id uuid, p_stripe_customer_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the billing service links Stripe customers' using errcode = '42501';
  end if;
  update public.profiles set stripe_customer_id = p_stripe_customer_id
  where id = p_customer_id and (stripe_customer_id is null or stripe_customer_id = p_stripe_customer_id);
  if not found then
    raise exception 'That customer already has a different Stripe customer' using errcode = '23505';
  end if;
end;
$$;
revoke execute on function public.set_stripe_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.set_stripe_customer(uuid, text) to service_role;

create or replace function public.save_card(
  p_stripe_customer_id text,
  p_payment_method_id text,
  p_brand text,
  p_last4 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_service() then
    raise exception 'Only the billing service saves cards' using errcode = '42501';
  end if;
  update public.profiles set stripe_payment_method_id = p_payment_method_id,
    card_brand = left(p_brand, 30), card_last4 = left(p_last4, 4)
  where stripe_customer_id = p_stripe_customer_id
  returning id into v_id;
  if v_id is null then
    raise exception 'No customer for that Stripe customer' using errcode = '22023';
  end if;
  -- A failed bill is tried again straight away with the new card.
  update public.statements set next_attempt_at = now()
  where customer_id = v_id and status = 'failed';
  return v_id;
end;
$$;
revoke execute on function public.save_card(text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_card(text, text, text, text) to service_role;

-- Money given back to the customer by Stripe (a refund, or a dispute the customer opened):
-- the payment no longer counts, so the amount goes back on their balance. Once per reference.
create or replace function public.record_card_reversal(
  p_stripe_customer_id text,
  p_reference text,
  p_amount integer,
  p_description text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer uuid;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records refunds' using errcode = '42501';
  end if;
  select id into v_customer from public.profiles where stripe_customer_id = p_stripe_customer_id;
  if v_customer is null or p_amount <= 0 then
    return;
  end if;
  perform private.post_ledger(v_customer, 'adjustment', p_amount, left(p_description, 200),
    null, null, 'reversal:' || p_reference);
end;
$$;
revoke execute on function public.record_card_reversal(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_card_reversal(text, text, integer, text) to service_role;

-- Does this statement belong to this Stripe customer? The webhook checks before acting.
create or replace function public.statement_stripe_customer(p_statement_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.stripe_customer_id from public.statements s join public.profiles p on p.id = s.customer_id
  where s.id = p_statement_id and private.is_service()
$$;
revoke execute on function public.statement_stripe_customer(uuid) from public, anon, authenticated;
grant execute on function public.statement_stripe_customer(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Stripe webhook events: each event id is stored, and a repeat is ignored.
-- ---------------------------------------------------------------------------
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

-- True the first time an event id is seen.
create or replace function public.stripe_event_first_seen(p_event_id text, p_type text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted text;
begin
  if not private.is_service() then
    raise exception 'Only the webhook records Stripe events' using errcode = '42501';
  end if;
  insert into public.stripe_events (id, type) values (p_event_id, p_type)
  on conflict (id) do nothing
  returning id into v_inserted;
  return v_inserted is not null;
end;
$$;
revoke execute on function public.stripe_event_first_seen(text, text) from public, anon, authenticated;
grant execute on function public.stripe_event_first_seen(text, text) to service_role;

-- A handler failed after the event was stored: forget it, so Stripe's retry is handled.
create or replace function public.forget_stripe_event(p_event_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the webhook records Stripe events' using errcode = '42501';
  end if;
  delete from public.stripe_events where id = p_event_id;
end;
$$;
revoke execute on function public.forget_stripe_event(text) from public, anon, authenticated;
grant execute on function public.forget_stripe_event(text) to service_role;

-- ---------------------------------------------------------------------------
-- Adjustments (admins): a charge (positive) or a credit (negative), with a reason.
-- ---------------------------------------------------------------------------
create or replace function public.post_adjustment(
  p_adjustment_id uuid,
  p_customer_id uuid,
  p_amount integer,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins post adjustments' using errcode = '42501';
  end if;
  if p_amount = 0 or nullif(trim(p_reason), '') is null then
    raise exception 'An adjustment needs an amount and a reason' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_customer_id and role = 'customer') then
    raise exception 'No such customer' using errcode = '22023';
  end if;
  return private.post_ledger(p_customer_id, 'adjustment', p_amount, left(trim(p_reason), 200),
    null, null, 'adjustment:' || p_adjustment_id::text);
end;
$$;
revoke execute on function public.post_adjustment(uuid, uuid, integer, text) from public, anon;
grant execute on function public.post_adjustment(uuid, uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Payouts
-- ---------------------------------------------------------------------------
create type public.payout_status as enum ('requested', 'approved', 'paid', 'rejected', 'failed');

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  amount integer not null check (amount > 0),
  status public.payout_status not null default 'requested',
  stripe_transfer_id text unique,
  note text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index payouts_one_open on public.payouts (customer_id) where status in ('requested', 'approved');
create index payouts_status_idx on public.payouts (status, created_at);

create trigger payouts_set_updated_at
before update on public.payouts
for each row execute function private.set_updated_at();

alter table public.payouts enable row level security;
create policy "Customers read their own payouts; admins read all"
on public.payouts for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_admin()));
revoke all on public.payouts from anon, authenticated;
grant select on public.payouts to authenticated;

-- What the customer sees on the Account tab.
create or replace function public.payout_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pos record;
  v_minimum integer;
  v_ready boolean;
  v_open public.payouts;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v_pos from private.payout_position(auth.uid());
  select payout_minimum_cents into v_minimum from public.settings;
  select payouts_ready into v_ready from public.profiles where id = auth.uid();
  select * into v_open from public.payouts where customer_id = auth.uid() and status in ('requested', 'approved');
  return jsonb_build_object(
    'credit', greatest(-v_pos.balance, 0),
    'owed', greatest(v_pos.balance, 0),
    'payable', v_pos.payable,
    'pending_credit', v_pos.pending_credit,
    'next_available_at', v_pos.next_available_at,
    'minimum', v_minimum,
    'bank_ready', coalesce(v_ready, false),
    'open_request', case when v_open.id is null then null
      else jsonb_build_object('id', v_open.id, 'amount', v_open.amount, 'status', v_open.status, 'created_at', v_open.created_at) end
  );
end;
$$;
revoke execute on function public.payout_summary() from public, anon;
grant execute on function public.payout_summary() to authenticated;

-- A customer asks for everything payable. Refused below the minimum, before the return
-- window ends, or before Stripe can pay them.
create or replace function public.request_payout(p_payout_id uuid)
returns public.payouts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.payouts;
  v_pos record;
  v_minimum integer;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'customer') then
    raise exception 'Only customers request payouts' using errcode = '42501';
  end if;
  select * into v_payout from public.payouts where id = p_payout_id;
  if found then
    if v_payout.customer_id <> auth.uid() then
      raise exception 'Not your payout' using errcode = '42501';
    end if;
    return v_payout;
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.payouts where customer_id = auth.uid() and status in ('requested', 'approved')) then
    raise exception 'You already have a payout on its way' using errcode = '23505', hint = 'open_request';
  end if;
  if not (select payouts_ready from public.profiles where id = auth.uid()) then
    raise exception 'Add your bank account first' using errcode = '22023', hint = 'no_bank';
  end if;
  select * into v_pos from private.payout_position(auth.uid());
  select payout_minimum_cents into v_minimum from public.settings;
  if v_pos.payable < greatest(v_minimum, 1) then
    raise exception 'Not enough credit to pay out yet' using errcode = '22023',
      hint = case when v_pos.pending_credit > 0 then 'not_available_yet' else 'below_minimum' end;
  end if;
  insert into public.payouts (id, customer_id, amount) values (p_payout_id, auth.uid(), v_pos.payable)
  returning * into v_payout;
  return v_payout;
end;
$$;
revoke execute on function public.request_payout(uuid) from public, anon;
grant execute on function public.request_payout(uuid) to authenticated;

-- Approval, step 1 (approve-payout edge function, for an admin): check the credit is still
-- payable and mark the payout approved. Returns what the transfer needs.
create or replace function public.begin_payout(p_payout_id uuid, p_admin_id uuid)
returns table (payout_id uuid, amount integer, stripe_account_id text, status public.payout_status)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.payouts;
  v_pos record;
begin
  if not private.is_service() then
    raise exception 'Only the payout service approves payouts' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_admin_id and role = 'admin') then
    raise exception 'Only admins approve payouts' using errcode = '42501';
  end if;
  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found then
    raise exception 'No such payout' using errcode = '22023';
  end if;
  if v_payout.status = 'requested' then
    perform 1 from public.profiles where id = v_payout.customer_id for update;
    select * into v_pos from private.payout_position(v_payout.customer_id);
    if v_pos.payable < v_payout.amount then
      raise exception 'Only % can be paid out now', v_pos.payable using errcode = '22023', hint = 'not_available_yet';
    end if;
    update public.payouts set status = 'approved', decided_by = p_admin_id, decided_at = now()
    where id = p_payout_id returning * into v_payout;
  end if;
  return query
  select v_payout.id, v_payout.amount, p.stripe_connect_account_id, v_payout.status
  from public.profiles p where p.id = v_payout.customer_id;
end;
$$;
revoke execute on function public.begin_payout(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_payout(uuid, uuid) to service_role;

-- Approval, step 2: the transfer was made. Posts the payout to the ledger once.
create or replace function public.complete_payout(p_payout_id uuid, p_transfer_id text)
returns public.payouts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.payouts;
begin
  if not private.is_service() then
    raise exception 'Only the payout service completes payouts' using errcode = '42501';
  end if;
  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found or v_payout.status not in ('approved', 'paid') then
    raise exception 'That payout is not approved' using errcode = '22023';
  end if;
  perform private.post_ledger(v_payout.customer_id, 'payout', v_payout.amount, 'Paid to your bank account',
    'payouts', v_payout.id, 'payout:' || v_payout.id::text);
  if v_payout.status = 'approved' then
    update public.payouts set status = 'paid', stripe_transfer_id = p_transfer_id
    where id = p_payout_id returning * into v_payout;
    insert into public.notifications (user_id, kind, title, body)
    values (v_payout.customer_id, 'payout_sent', 'Money on its way',
      '$' || to_char(v_payout.amount / 100.0, 'FM999990.00') || ' is on its way to your bank account.');
  end if;
  return v_payout;
end;
$$;
revoke execute on function public.complete_payout(uuid, text) from public, anon, authenticated;
grant execute on function public.complete_payout(uuid, text) to service_role;

-- The transfer failed: nothing was posted, the customer can ask again.
create or replace function public.fail_payout(p_payout_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the payout service records payouts' using errcode = '42501';
  end if;
  update public.payouts set status = 'failed', note = left(p_error, 500)
  where id = p_payout_id and status = 'approved';
end;
$$;
revoke execute on function public.fail_payout(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_payout(uuid, text) to service_role;

create or replace function public.reject_payout(p_payout_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins decide payouts' using errcode = '42501';
  end if;
  update public.payouts set status = 'rejected', note = left(nullif(trim(p_note), ''), 500),
    decided_by = auth.uid(), decided_at = now()
  where id = p_payout_id and status = 'requested';
  if not found then
    raise exception 'That payout is not waiting for a decision' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.reject_payout(uuid, text) from public, anon;
grant execute on function public.reject_payout(uuid, text) to authenticated;

-- The connected account (payout-onboarding edge function).
create or replace function public.set_payout_account(p_customer_id uuid, p_account_id text, p_ready boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the payout service links bank accounts' using errcode = '42501';
  end if;
  update public.profiles set stripe_connect_account_id = p_account_id, payouts_ready = p_ready
  where id = p_customer_id and (stripe_connect_account_id is null or stripe_connect_account_id = p_account_id);
  if not found then
    raise exception 'That customer already has a different connected account' using errcode = '23505';
  end if;
end;
$$;
revoke execute on function public.set_payout_account(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_payout_account(uuid, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- The running bill in the app uses the same day-based storage charge as statements.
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
  v_period date := date_trunc('month', p_at at time zone 'America/Vancouver')::date;
  v_start timestamptz := v_period::timestamp at time zone 'America/Vancouver';
  v_end timestamptz := (v_period + interval '1 month')::timestamp at time zone 'America/Vancouver';
  v_bins integer;
  v_spots integer;
  v_storage integer;
  v_intake integer;
  v_credit integer;
  v_commission integer;
  v_tax integer;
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
    coalesce(sum(private.rental_charge(kind, started_at, ended_at, v_period)), 0)
  into v_bins, v_spots, v_storage
  from public.rentals
  where customer_id = v_customer and started_at < v_end
    and (ended_at is null or (ended_at at time zone 'America/Vancouver')::date >= v_period);

  select
    coalesce(sum(amount) filter (where type = 'intake'), 0),
    coalesce(-sum(amount) filter (where type = 'sale_credit'), 0),
    coalesce(sum(amount) filter (where type = 'commission'), 0)
  into v_intake, v_credit, v_commission
  from public.ledger_entries
  where customer_id = v_customer and created_at >= v_start and created_at < v_end;

  v_tax := round((v_storage + v_intake)::numeric * v_settings.storage_tax_rate_bps / 10000)::integer;
  v_charges := v_storage + v_intake + v_tax;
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
    'tax', v_tax,
    'charges', v_charges,
    'sales', v_credit,
    'commission', v_commission,
    'credit', v_net_credit,
    'due', greatest(v_charges - v_net_credit, 0),
    'left_over', greatest(v_net_credit - v_charges, 0)
  );
end;
$$;
