-- Paying for storage with a host.
--
-- The renter's card is charged when both sides confirm what came in: a month ahead for it, and once for
-- the work of taking it in. After that every month on the same day, for what is there. Things that come
-- later pay for the rest of that month. Each charge is one payment at Stripe, which sends the host's part
-- to the host's own Stripe account at once: it never waits with us. We keep a share of the rent
-- (settings.host_share_bps), and nothing of the intake.
--
-- A month that began is not paid back, but with a last day set, nobody pays past that day. A charge is
-- one row here, made once for each month and each visit, so it can never be asked twice.
--
-- Nobody reads or writes the tables directly.

alter table public.settings
  add column host_share_bps integer not null default 2000 check (host_share_bps between 0 and 5000);
comment on column public.settings.host_share_bps is 'What we keep of a host''s rent, in hundredths of a percent. Nothing of the intake.';
grant update (host_share_bps) on public.settings to authenticated;

alter table public.host_stays
  add column rent_from date,
  add column rent_to date,
  add constraint host_stays_rent check ((rent_from is null) = (rent_to is null));
comment on column public.host_stays.rent_from is 'The day the months are counted from.';
comment on column public.host_stays.rent_to is 'Charged up to here. This day itself is in the next month.';

-- The visit it came with has its price.
alter table public.host_bins add column visit_id uuid references public.host_visits (id) on delete set null;

create table public.host_charges (
  id uuid primary key default gen_random_uuid(),
  -- They can go, when someone deletes their account. What was paid stays.
  stay_id uuid references public.host_stays (id) on delete set null,
  visit_id uuid references public.host_visits (id) on delete set null,
  application_id uuid references public.host_applications (id) on delete set null,
  renter_id uuid not null references public.profiles (id),
  host_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('visit', 'month')),
  period_from date,
  period_to date,
  lines jsonb not null,
  rent_cents integer not null check (rent_cents >= 0),
  intake_cents integer not null check (intake_cents >= 0),
  amount_cents integer not null generated always as (rent_cents + intake_cents) stored,
  share_cents integer not null check (share_cents between 0 and rent_cents),
  host_cents integer not null generated always as (rent_cents + intake_cents - share_cents) stored,
  -- waived: too little to charge, or we let it go.
  status text not null default 'due' check (status in ('due', 'processing', 'paid', 'failed', 'waived')),
  attempts integer not null default 0,
  failures integer not null default 0,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  -- Of the try that is going on, so that the same try sent again is the same in every part.
  payment_method_id text,
  account_id text,
  payment_intent_id text,
  last_error text,
  paid_at timestamptz,
  refunded_cents integer not null default 0 check (refunded_cents between 0 and rent_cents + intake_cents),
  host_back_cents integer not null default 0 check (host_back_cents >= 0),
  dispute text check (dispute in ('open', 'won', 'lost')),
  created_at timestamptz not null default clock_timestamp(),
  constraint host_charges_period check (period_to > period_from),
  constraint host_charges_paid check (status <> 'paid' or (paid_at is not null and payment_intent_id is not null))
);
create unique index host_charges_month on public.host_charges (stay_id, period_from) where kind = 'month';
create unique index host_charges_visit on public.host_charges (visit_id);
create index host_charges_renter on public.host_charges (renter_id, created_at desc);
create index host_charges_host on public.host_charges (host_id, created_at desc);
create index host_charges_to_do on public.host_charges (next_attempt_at) where status in ('due', 'processing', 'failed');
create index host_charges_payment on public.host_charges (payment_intent_id);
create index host_charges_application on public.host_charges (application_id);

create table public.host_refunds (
  id uuid primary key,
  charge_id uuid not null references public.host_charges (id),
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'asked' check (status in ('asked', 'done', 'failed')),
  stripe_refund_id text unique,
  reason text check (length(reason) <= 500),
  asked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index host_refunds_charge on public.host_refunds (charge_id);

alter table public.host_charges enable row level security;
alter table public.host_refunds enable row level security;
revoke all on public.host_charges, public.host_refunds from anon, authenticated;

-- ---------------------------------------------------------------------------
-- What there is to pay
-- ---------------------------------------------------------------------------
create function private.host_today(p_application_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone timezone)::date from public.host_applications where id = p_application_id;
$$;

-- What is there now, each at the price of the visit it came with. Or only what came with one visit.
create function private.host_rented(p_stay_id uuid, p_visit_id uuid default null)
returns table (what text, each_cents integer, count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select x.what, x.each_cents, count(*)::integer
  from (
    select 'bin' as what, coalesce(v.bin_price_cents, a.bin_price_cents) as each_cents
    from public.host_bins b join public.host_stays s on s.id = b.stay_id
    join public.host_applications a on a.id = s.application_id
    left join public.host_visits v on v.id = b.visit_id
    where s.id = p_stay_id and (p_visit_id is null or b.visit_id = p_visit_id)
      and exists (select 1 from public.items i where i.location_id = b.location_id and i.removed_at is null)
    union all
    select 'large', coalesce(v.large_price_cents, a.large_price_cents)
    from private.host_stay_items(p_stay_id) t join public.host_stays s on s.id = p_stay_id
    join public.host_applications a on a.id = s.application_id
    left join lateral (select y.* from public.host_visit_items x join public.host_visits y on y.id = x.visit_id
      where x.item_id = t.item_id and y.stay_id = s.id and y.kind = 'in' order by y.asked_at desc limit 1) v on true
    where t.bin_id is null and (p_visit_id is null or v.id = p_visit_id)
  ) x
  group by x.what, x.each_cents;
$$;

-- The month a day is in, counted from the first day. From the 31st it is the last day of a short month.
create function private.host_month(p_first date, p_day date)
returns table (starts date, ends date)
language sql
immutable
set search_path = ''
as $$
  select (p_first + make_interval(months => n))::date, (p_first + make_interval(months => n + 1))::date
  from generate_series(0, 1200) n
  where (p_first + make_interval(months => n + 1))::date > p_day
  order by n limit 1;
$$;

-- What a visit that brings things costs: the work, and rent until the next month begins.
create function private.host_visit_bill(v public.host_visits)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.host_stays;
  v_today date := private.host_today(v.application_id);
  v_new boolean;
  v_to date;
  m record;
  v_lines jsonb;
begin
  select * into s from public.host_stays where id = v.stay_id;
  if s.practice or v.kind <> 'in' then
    return null;
  end if;
  -- The months begin again when nothing else is there any more.
  v_new := s.rent_to is null or (s.rent_to <= v_today and not exists (
      select 1 from private.host_stay_items(s.id) t
      where t.item_id not in (select item_id from public.host_visit_items where visit_id = v.id)));
  select * into m from private.host_month(case when v_new then v_today else s.rent_from end, v_today);
  -- A month that is not charged yet brings its own bill, with these things on it.
  v_to := case when v_new then m.ends else greatest(s.rent_to, v_today) end;
  select jsonb_agg(l order by l ->> 'what', (l ->> 'each_cents')::integer) into v_lines
  from (
    select jsonb_build_object('what', r.what || '_rent', 'count', r.count, 'each_cents', r.each_cents,
      'cents', round(r.each_cents::numeric * r.count * (v_to - v_today) / (m.ends - m.starts))::integer) as l
    from private.host_rented(s.id, v.id) r where v_to > v_today
    union all
    select jsonb_build_object('what', r.what || '_intake', 'count', sum(r.count),
      'each_cents', case r.what when 'bin' then v.bin_intake_cents else v.thing_intake_cents end,
      'cents', sum(r.count) * case r.what when 'bin' then v.bin_intake_cents else v.thing_intake_cents end)
    from private.host_rented(s.id, v.id) r group by r.what
  ) x where (l ->> 'cents')::integer > 0;
  return jsonb_build_object('new', v_new, 'from', v_today, 'to', v_to, 'lines', coalesce(v_lines, '[]'),
    'cents', coalesce((select sum((l ->> 'cents')::integer) from jsonb_array_elements(v_lines) l), 0));
end;
$$;

create function private.add_host_charge(s public.host_stays, p_visit_id uuid, p_from date, p_to date, p_lines jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rent integer;
  v_intake integer;
begin
  select coalesce(sum((l ->> 'cents')::integer) filter (where l ->> 'what' like '%_rent'), 0),
    coalesce(sum((l ->> 'cents')::integer) filter (where l ->> 'what' like '%_intake'), 0)
  into v_rent, v_intake from jsonb_array_elements(p_lines) l;
  if v_rent + v_intake = 0 then
    return;
  end if;
  insert into public.host_charges (stay_id, visit_id, application_id, renter_id, host_id, kind, period_from, period_to,
    lines, rent_cents, intake_cents, share_cents, status, next_attempt_at)
  select s.id, p_visit_id, a.id, s.renter_id, a.host_id, case when p_visit_id is null then 'month' else 'visit' end,
    case when p_to > p_from then p_from end, case when p_to > p_from then p_to end, p_lines, v_rent, v_intake,
    round(v_rent * x.host_share_bps / 10000.0)::integer,
    -- Stripe takes nothing under 50 cents.
    case when v_rent + v_intake < 50 then 'waived' else 'due' end, case when v_rent + v_intake >= 50 then now() end
  from public.host_applications a, public.settings x where a.id = s.application_id
  on conflict do nothing;
end;
$$;

-- The month ahead for everyone whose month is over. In the morning at the space, and not while a visit
-- of that day can still change what is there.
create function private.make_host_charges()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  s public.host_stays;
  m record;
  v_today date;
  v_to date;
  v_lines jsonb;
begin
  for r in select y.id from public.host_stays y join public.host_applications a on a.id = y.application_id
    where y.ended_at is null and not y.practice and y.rent_to <= (now() at time zone a.timezone)::date
      and extract(hour from now() at time zone a.timezone) >= 9
    order by y.id for update of a skip locked
  loop
    select * into s from public.host_stays where id = r.id and ended_at is null for update;
    continue when not found;
    v_today := private.host_today(s.application_id);
    continue when s.rent_to > v_today - 3 and exists (select 1 from public.host_visits v
      where v.stay_id = s.id and (v.status in ('open', 'checking') or (v.status = 'booked'
        and (v.starts_at at time zone (select timezone from public.host_applications where id = s.application_id))::date <= v_today)));
    while s.rent_to <= v_today loop
      select * into m from private.host_month(s.rent_from, s.rent_to);
      v_to := case when s.ends_on > s.rent_to then least(m.ends, s.ends_on) else m.ends end;
      select jsonb_agg(jsonb_build_object('what', x.what || '_rent', 'count', x.count, 'each_cents', x.each_cents,
        'cents', round(x.each_cents::numeric * x.count * (v_to - s.rent_to) / (m.ends - m.starts))::integer) order by x.what, x.each_cents)
      into v_lines from private.host_rented(s.id) x;
      -- Nothing there: the next visit begins a new month.
      exit when v_lines is null;
      perform private.add_host_charge(s, null, s.rent_to, v_to, v_lines);
      update public.host_stays set rent_to = v_to where id = s.id returning * into s;
    end loop;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Charging the card (the charge-hosts and stripe-webhook functions)
-- ---------------------------------------------------------------------------
-- As for bills: each one is claimed, so no two runs charge it. One that is stuck for an hour is the same
-- try again, with the same card and account, so that Stripe sees it is the same.
create function public.claim_host_charges(p_limit integer default 50)
returns table (id uuid, attempt integer, again boolean, amount_cents integer, host_cents integer, period_from date,
  stripe_customer_id text, payment_method_id text, account_id text, first_try_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  c public.host_charges;
  v_again boolean;
begin
  if not private.is_service() then
    raise exception 'Only the billing job charges cards' using errcode = '42501';
  end if;
  for c in
    select x.* from public.host_charges x
    where (x.status in ('due', 'failed') and x.next_attempt_at <= now())
      or (x.status = 'processing' and x.claimed_at < now() - interval '1 hour')
    order by x.next_attempt_at nulls first limit greatest(p_limit, 0) for update skip locked
  loop
    v_again := c.status = 'processing';
    if v_again then
      update public.host_charges x set claimed_at = now() where x.id = c.id returning * into c;
    else
      update public.host_charges x set status = 'processing', claimed_at = now(), attempts = x.attempts + 1,
        payment_method_id = (select p.stripe_payment_method_id from public.profiles p where p.id = c.renter_id),
        account_id = (select p.stripe_connect_account_id from public.profiles p where p.id = c.host_id and p.payouts_ready)
      where x.id = c.id returning * into c;
    end if;
    return query select c.id, c.attempts, v_again, c.amount_cents, c.host_cents, c.period_from,
      p.stripe_customer_id, c.payment_method_id, c.account_id, c.created_at
    from public.profiles p where p.id = c.renter_id;
  end loop;
end;
$$;

create function private.host_charge_words(c public.host_charges)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg((l ->> 'count') || ' ' || case l ->> 'what'
      when 'bin_rent' then case l ->> 'count' when '1' then 'bin' else 'bins' end
      when 'large_rent' then case l ->> 'count' when '1' then 'large thing' else 'large things' end
      when 'bin_intake' then case l ->> 'count' when '1' then 'bin taken in' else 'bins taken in' end
      else case l ->> 'count' when '1' then 'large thing taken in' else 'large things taken in' end end
    || ': ' || private.money((l ->> 'cents')::integer), E'\n')
    || coalesce(E'\n' || 'Rent from ' || to_char(c.period_from, 'FMMonth FMDD') || ' to ' || to_char(c.period_to - 1, 'FMMonth FMDD, YYYY'), '')
  from jsonb_array_elements(c.lines) l;
$$;

-- Safe to call twice: the answer and the webhook both tell us.
create function public.record_host_payment(p_charge_id uuid, p_payment_intent_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_charges;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records payments' using errcode = '42501';
  end if;
  select * into c from public.host_charges where id = p_charge_id for update;
  if not found then
    raise exception 'No such charge' using errcode = '22023';
  end if;
  if c.status = 'paid' then
    -- Should never happen. An admin sees it, and pays it back.
    if c.payment_intent_id <> p_payment_intent_id then
      update public.host_charges set last_error = 'paid_twice: ' || p_payment_intent_id where id = c.id;
    end if;
    return;
  end if;
  update public.host_charges set status = 'paid', paid_at = now(), payment_intent_id = p_payment_intent_id,
    next_attempt_at = null, claimed_at = null, last_error = null where id = c.id returning * into c;
  perform private.tell_person(c.renter_id, 'You paid ' || private.money(c.amount_cents) || ' for storage',
    'For your storage with ' || private.first_name(c.host_id) || E'.\n\n' || private.host_charge_words(c), 'See it under Money.');
  perform private.tell_person(c.host_id, private.money(c.host_cents) || ' from ' || private.first_name(c.renter_id),
    private.host_charge_words(c) || E'\n\n' || case when c.share_cents > 0 then 'STOR.IST keeps ' || private.money(c.share_cents) || ' of the rent. ' else '' end
      || 'Your part is in your Stripe account, and goes to your bank from there.', 'See it under My places, Hosting.');
end;
$$;

-- The card said no. Tries again after the days in the settings, then stops.
create function public.record_host_failure(p_charge_id uuid, p_payment_intent_id text, p_error text, p_attempt integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_charges;
  v_days integer[];
  v_next timestamptz;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records payments' using errcode = '42501';
  end if;
  select * into c from public.host_charges where id = p_charge_id for update;
  if not found then
    raise exception 'No such charge' using errcode = '22023';
  end if;
  -- Told twice, or about an earlier try.
  if c.status <> 'processing' or p_attempt is distinct from c.attempts then
    return;
  end if;
  select payment_retry_days into v_days from public.settings;
  v_next := now() + make_interval(days => v_days[c.failures + 1]);
  update public.host_charges set status = 'failed', failures = failures + 1, payment_intent_id = p_payment_intent_id,
    last_error = left(p_error, 500), next_attempt_at = v_next, claimed_at = null where id = c.id returning * into c;
  perform private.tell_person(c.renter_id, 'Your card payment did not go through',
    'We could not charge ' || private.money(c.amount_cents) || ' for your storage with ' || private.first_name(c.host_id) || '. '
      || case when p_error = 'no_card' then 'Add a card' else 'Change your card' end || ' under Money, and we try again at once.'
      || case when v_next is not null then ' Otherwise we try again on '
        || to_char(v_next at time zone 'America/Vancouver', 'FMMonth FMDD') || '.' else '' end,
    'See it under Money.');
end;
$$;

-- It could not be charged, and not because of the card: the host's account at Stripe, or something of
-- ours. The renter did nothing wrong and hears nothing. An admin sees it.
create function public.hold_host_charge(p_charge_id uuid, p_error text, p_attempt integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the billing service records payments' using errcode = '42501';
  end if;
  update public.host_charges set status = 'due', last_error = left(p_error, 500), claimed_at = null,
    next_attempt_at = now() + interval '1 day'
  where id = p_charge_id and status = 'processing' and attempts = p_attempt;
end;
$$;

-- Whose charge a payment is for. The webhook looks before it acts.
create function public.host_charge_customer(p_charge_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.stripe_customer_id from public.host_charges c join public.profiles p on p.id = c.renter_id
  where c.id = p_charge_id and private.is_service();
$$;

-- ---------------------------------------------------------------------------
-- Money back
-- ---------------------------------------------------------------------------
-- An admin pays a charge back, or a part. What the host got of it comes back from the host too.
create function public.begin_host_refund(p_refund_id uuid, p_charge_id uuid, p_amount_cents integer, p_reason text, p_admin_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_charges;
  r public.host_refunds;
begin
  if not private.is_service() then
    raise exception 'Only the billing service pays back' using errcode = '42501';
  end if;
  select * into c from public.host_charges where id = p_charge_id for update;
  select * into r from public.host_refunds where id = p_refund_id;
  if r.id is not null then
    if r.charge_id <> p_charge_id or r.amount_cents <> p_amount_cents or r.status = 'failed' then
      raise exception 'Open the page again and try once more' using errcode = '22023';
    end if;
    return c.payment_intent_id; -- sent twice
  end if;
  if c.id is null or c.status <> 'paid' then
    raise exception 'That was not paid' using errcode = '22023';
  end if;
  if c.dispute in ('open', 'lost') then
    raise exception 'The bank decides about this one: it was disputed' using errcode = '22023';
  end if;
  if coalesce(p_amount_cents, 0) <= 0 or p_amount_cents > c.amount_cents - c.refunded_cents
    - (select coalesce(sum(amount_cents), 0) from public.host_refunds where charge_id = c.id and status = 'asked') then
    raise exception 'At most % can go back', private.money(c.amount_cents - c.refunded_cents) using errcode = '22023';
  end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'Say why. Both of them read it' using errcode = '22023';
  end if;
  insert into public.host_refunds (id, charge_id, amount_cents, reason, asked_by)
  values (p_refund_id, c.id, p_amount_cents, trim(p_reason), p_admin_id);
  return c.payment_intent_id;
end;
$$;

-- One of ours, or one made at Stripe itself. Each counts once. False: that payment is not for a host.
create function public.record_host_refund(p_payment_intent_id text, p_stripe_refund_id text, p_amount_cents integer,
  p_from_host boolean, p_refund_id uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_charges;
  r public.host_refunds;
  v_back integer := 0;
begin
  if not private.is_service() then
    raise exception 'Only the billing service pays back' using errcode = '42501';
  end if;
  select * into c from public.host_charges where payment_intent_id = p_payment_intent_id for update;
  if not found then
    return false;
  end if;
  if exists (select 1 from public.host_refunds where stripe_refund_id = p_stripe_refund_id) then
    return true;
  end if;
  update public.host_refunds set status = 'done', stripe_refund_id = p_stripe_refund_id
  where id = p_refund_id and charge_id = c.id and status <> 'done' returning * into r;
  if r.id is null then
    insert into public.host_refunds (id, charge_id, amount_cents, status, stripe_refund_id)
    values (gen_random_uuid(), c.id, p_amount_cents, 'done', p_stripe_refund_id) returning * into r;
  end if;
  if p_from_host then
    v_back := case when c.refunded_cents + p_amount_cents >= c.amount_cents then c.host_cents - c.host_back_cents
      else least(round(c.host_cents::numeric * p_amount_cents / c.amount_cents)::integer, c.host_cents - c.host_back_cents) end;
  end if;
  update public.host_charges set refunded_cents = least(refunded_cents + p_amount_cents, amount_cents),
    host_back_cents = host_back_cents + v_back where id = c.id;
  perform private.tell_person(c.renter_id, private.money(p_amount_cents) || ' comes back to you',
    'For your storage with ' || private.first_name(c.host_id) || '. It is on your card within 10 days.' || coalesce(E'\n\nWhy: ' || r.reason, ''),
    'See it under Money.');
  if v_back > 0 then
    perform private.tell_person(c.host_id, private.money(v_back) || ' goes back to ' || private.first_name(c.renter_id),
      'We paid ' || private.money(p_amount_cents) || ' back, and your part of it comes out of your Stripe account, or out of the rent that comes next.'
        || coalesce(E'\n\nWhy: ' || r.reason, ''), 'See it under My places, Hosting.');
  end if;
  return true;
end;
$$;

create function public.fail_host_refund(p_refund_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the billing service pays back' using errcode = '42501';
  end if;
  update public.host_refunds set status = 'failed' where id = p_refund_id and status = 'asked';
end;
$$;

-- The renter went to their bank. Lost: what the host got goes back as well. False: not for a host.
create function public.record_host_dispute(p_payment_intent_id text, p_state text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_charges;
begin
  if not private.is_service() then
    raise exception 'Only the billing service records disputes' using errcode = '42501';
  end if;
  select * into c from public.host_charges where payment_intent_id = p_payment_intent_id for update;
  if not found then
    return false;
  end if;
  -- Events come late or in another order: what the bank decided stays.
  if c.dispute in ('won', 'lost') and p_state = 'open' or c.dispute = p_state then
    return true;
  end if;
  update public.host_charges set dispute = p_state,
    host_back_cents = case p_state when 'lost' then host_cents else host_back_cents end where id = c.id;
  if p_state = 'lost' then
    perform private.tell_person(c.host_id, 'A payment was taken back',
      'The bank of ' || private.first_name(c.renter_id) || ' took ' || private.money(c.amount_cents)
        || ' back. Your part comes out of your Stripe account, or out of the rent that comes next. Write to us if you have questions.',
      'See it under My places, Hosting.');
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- What an admin can do about it
-- ---------------------------------------------------------------------------
create function public.try_host_charge_again(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.host_charges set next_attempt_at = now() where id = p_id and status in ('due', 'failed');
  if not found then
    raise exception 'There is nothing to try again' using errcode = '55000';
  end if;
  perform private.call_function('charge-hosts');
end;
$$;

create function public.let_host_charge_go(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.host_charges set status = 'waived', next_attempt_at = null where id = p_id and status in ('due', 'failed');
  if not found then
    raise exception 'It is paid, or being charged now' using errcode = '55000';
  end if;
end;
$$;

create function private.host_charge_shown(c public.host_charges)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', c.id, 'kind', c.kind, 'from', c.period_from, 'to', c.period_to, 'lines', c.lines,
    'amount_cents', c.amount_cents, 'refunded_cents', c.refunded_cents, 'status', c.status,
    'next_try_at', case when c.status = 'failed' then c.next_attempt_at end, 'dispute', c.dispute,
    'at', coalesce(c.paid_at, c.created_at));
$$;

create function private.host_charge_for_admin(c public.host_charges)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.host_charge_shown(c) || jsonb_build_object('application_id', c.application_id,
    'renter_id', c.renter_id, 'renter', coalesce(r.full_name, r.email), 'host', coalesce(h.full_name, h.email),
    'host_cents', c.host_cents, 'share_cents', c.share_cents, 'host_back_cents', c.host_back_cents,
    'last_error', c.last_error, 'payment_intent_id', c.payment_intent_id)
  from public.profiles r, public.profiles h where r.id = c.renter_id and h.id = c.host_id;
$$;

-- Payments that went wrong, for every host.
create function public.host_payments_to_look_at()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(private.host_charge_for_admin(c) order by c.created_at)
    from public.host_charges c
    where c.status in ('due', 'failed') and c.last_error is not null or c.dispute = 'open' or c.last_error like 'paid_twice%'
      or c.status = 'processing' and c.claimed_at < now() - interval '3 hours'), '[]');
end;
$$;

-- For the host: what came in, and what they got of it. Not why something was not paid.
create function public.my_host_money()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'share_bps', (select host_share_bps from public.settings),
    'bank_ready', (select payouts_ready from public.profiles where id = auth.uid()),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'renter', private.first_name(c.renter_id), 'kind', c.kind,
        'from', c.period_from, 'to', c.period_to, 'lines', c.lines, 'share_cents', c.share_cents,
        'host_cents', c.host_cents, 'host_back_cents', c.host_back_cents,
        'status', case when c.status in ('due', 'processing') then 'due' else c.status end,
        'at', coalesce(c.paid_at, c.created_at)) order by c.created_at desc)
      from (select * from public.host_charges where host_id = auth.uid() and status <> 'waived'
        order by created_at desc limit 60) c), '[]'));
$$;

-- ---------------------------------------------------------------------------
-- What was there already, now with money
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.host_add_bin(p_stay_id uuid, p_bin_id uuid, p_label_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.host_stays := private.host_stay(p_stay_id);
  v_nr integer;
begin
  if exists (select 1 from public.host_bins where location_id = p_bin_id and stay_id = s.id) then
    return;
  end if;
  perform private.check_host_intake(s);
  if (select bins from private.host_room_left(s.application_id)) <= 0 then
    raise exception 'It is full: there is no room for another bin' using errcode = '55000';
  end if;
  -- One more than the highest: a practice that ended leaves gaps.
  select coalesce(max(substring(name from '^Bin (\d{1,6})$')::integer), 0) + 1 into v_nr from public.locations
  where parent_id = private.host_room(s.application_id) and kind = 'bin';
  perform set_config('storage.host_work', 'on', true);
  insert into public.locations (id, kind, name, parent_id)
  values (p_bin_id, 'bin', 'Bin ' || v_nr, private.host_room(s.application_id));
  perform set_config('storage.host_work', '', true);
  insert into public.host_bins (location_id, stay_id, visit_id) values (p_bin_id, s.id, private.open_visit(s.id, 'in'));
  perform private.bind_label_internal(p_label_code, 'bin', p_bin_id);
end;
$function$;

-- With a card, and nothing that was not paid.
CREATE OR REPLACE FUNCTION public.ask_host(p_visit_id uuid, p_application_id uuid, p_what text, p_bins integer, p_large integer, p_starts_at timestamp with time zone, p_photos text[], p_rules_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.host_applications;
  s public.host_stays;
  v public.host_visits;
  v_left record;
begin
  if not private.can_rent(auth.uid()) then
    raise exception 'Storing with a host is not open yet' using errcode = '42501';
  end if;
  select * into a from public.host_applications where id = p_application_id for update;
  if exists (select 1 from public.host_visits x join public.host_stays y on y.id = x.stay_id
    where x.id = p_visit_id and y.renter_id = auth.uid()) then
    return;
  end if;
  if a.id is null or a.host_id = auth.uid() or not private.host_listed(a) or exists (
    select 1 from public.host_helpers h where h.application_id = a.id and h.profile_id = auth.uid()) then
    raise exception 'This host takes nothing in now. Choose another one' using errcode = '55000';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and stripe_payment_method_id is not null) then
    raise exception 'Add a card first. It is charged when you both confirm what came in' using errcode = '55000', hint = 'no_card';
  end if;
  if exists (select 1 from public.host_charges where renter_id = auth.uid() and status = 'failed') then
    raise exception 'A payment for your storage did not go through. Change your card first' using errcode = '55000', hint = 'host_unpaid';
  end if;
  if p_rules_version is null then
    raise exception 'Say yes to the rules first' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_what, ''))) not between 3 and 1000 then
    raise exception 'Say what you want to bring' using errcode = '22023';
  end if;
  if coalesce(p_bins, -1) < 0 or coalesce(p_large, -1) < 0 or p_bins + p_large = 0 then
    raise exception 'Say how many bins or large things you bring' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_photos) p where p !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'Those are not your photos' using errcode = '42501';
  end if;
  select * into v_left from private.host_room_left(a.id);
  if p_bins > v_left.bins or p_large > v_left.large then
    raise exception 'That does not fit there any more' using errcode = '55000';
  end if;
  if p_starts_at is null or not exists (select 1 from private.host_free_times(a.id) t where t = p_starts_at) then
    raise exception 'That time is taken or closed. Pick another one' using errcode = '55000';
  end if;
  select * into s from public.host_stays where application_id = a.id and renter_id = auth.uid() and ended_at is null for update;
  if s.practice then
    raise exception 'You are in a practice with this host. It has to end first' using errcode = '55000';
  elsif s.ends_on is not null then
    raise exception 'This storage ends soon. Collect your things, or take the notice back first' using errcode = '55000';
  elsif exists (select 1 from public.host_visits x where x.stay_id = s.id and x.status in ('asked', 'booked', 'open', 'checking')) then
    raise exception 'You have a visit planned with this host already' using errcode = '55000';
  end if;
  if s.id is null then
    insert into public.host_stays (application_id, renter_id, created_by) values (a.id, auth.uid(), auth.uid()) returning * into s;
  end if;
  insert into public.host_visits (id, stay_id, application_id, kind, status, starts_at, what, bins, large, photos,
    bin_price_cents, large_price_cents, bin_intake_cents, thing_intake_cents, rules_version, code)
  values (p_visit_id, s.id, a.id, 'in', 'asked', p_starts_at, trim(p_what), p_bins, p_large, coalesce(p_photos, '{}'),
    a.bin_price_cents, a.large_price_cents, a.bin_intake_cents, a.thing_intake_cents, p_rules_version, private.new_host_code())
  returning * into v;
  perform private.tell_host(v, private.first_name(auth.uid()) || ' wants to store with you',
    'They want to come ' || private.host_when(v) || ' with ' || p_bins || ' bins and ' || p_large
      || E' large things.\n\nSay yes or no within 3 days.');
end;
$function$;

-- What came in is charged from here.
CREATE OR REPLACE FUNCTION public.confirm_host_visit(p_visit_id uuid, p_right boolean, p_problem text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.host_visits := private.lock_host_visit(p_visit_id, 'renter');
  v_item public.items;
  v_list text;
  v_bill jsonb;
  s public.host_stays;
begin
  if v.status = 'done' and p_right then
    return;
  end if;
  if v.status <> 'checking' then
    raise exception 'Your host is not done yet' using errcode = '55000';
  end if;
  if not p_right then
    if length(trim(coalesce(p_problem, ''))) not between 3 and 1000 then
      raise exception 'Say what is not right' using errcode = '22023';
    end if;
    update public.host_visits set status = 'open', problem = trim(p_problem), checked_at = null where id = v.id;
    return;
  end if;
  select string_agg(coalesce(i.title, 'Thing') || coalesce(', in ' || l.name || coalesce(' with seal ' || b.seal, ''), ''), E'\n' order by l.name, i.title)
  into v_list
  from public.host_visit_items x join public.items i on i.id = x.item_id
  left join public.locations l on l.id = i.location_id and l.kind = 'bin'
  left join public.host_bins b on b.location_id = l.id
  where x.visit_id = v.id;
  if v.kind = 'out' then
    perform set_config('storage.host_work', 'on', true);
    for v_item in select i.* from public.items i join public.host_visit_items x on x.item_id = i.id where x.visit_id = v.id order by i.id for update of i
    loop
      perform private.transition_item(v_item.id, 'returned');
      perform private.set_item_custody(v_item.id, null, null);
      update public.labels set retired_at = now() where id = v_item.label_id and retired_at is null;
      insert into public.scan_events (item_id, label_id, actor_id, action, from_status, to_status, from_location_id)
      values (v_item.id, v_item.label_id, v.opened_by, 'handed_over', v_item.status, 'returned', v_item.location_id);
    end loop;
    perform set_config('storage.host_work', '', true);
  end if;
  if v.kind = 'in' then
    v_bill := private.host_visit_bill(v);
    if (v_bill ->> 'new')::boolean then
      update public.host_stays set rent_from = (v_bill ->> 'from')::date, rent_to = (v_bill ->> 'to')::date where id = v.stay_id;
    end if;
    select * into s from public.host_stays where id = v.stay_id;
    perform private.add_host_charge(s, v.id, (v_bill ->> 'from')::date, (v_bill ->> 'to')::date, v_bill -> 'lines');
  end if;
  perform private.end_host_visit(v.id, 'done', null, null);
  perform private.tell_renter(v, case when v.kind = 'in' then 'Your things are with your host' else 'You collected your things' end,
    E'You both confirmed this:\n\n' || v_list);
  perform private.tell_host(v, case when v.kind = 'in' then 'You are looking after new things' else 'Things were collected' end,
    E'You both confirmed this:\n\n' || v_list);
  if v.kind = 'in' then
    perform private.call_function('charge-hosts');
  end if;
end;
$function$;

-- With what they pay.
CREATE OR REPLACE FUNCTION public.my_host_storage()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'can_find', private.can_rent(auth.uid()),
    'notice_days', (select jsonb_build_object('you', host_notice_renter_days, 'host', host_notice_host_days) from public.settings),
    'card', (select stripe_payment_method_id is not null from public.profiles where id = auth.uid()),
    'payments', coalesce((
      select jsonb_agg(private.host_charge_shown(c) || jsonb_build_object('host', private.first_name(c.host_id)) order by c.created_at desc)
      from (select * from public.host_charges where renter_id = auth.uid() and status <> 'waived' order by created_at desc limit 60) c), '[]'),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'application_id', a.id, 'host', private.first_name(a.host_id), 'area', a.area,
        'address', case when s.accepted_at is not null and s.ended_at is null then a.address end,
        'timezone', a.timezone, 'opening', private.host_shown(a) -> 'opening',
        'accepted', s.accepted_at is not null, 'ended', s.ended_at is not null,
        'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'rent', case when s.rent_to is not null then jsonb_build_object('paid_to', s.rent_to,
          'month_cents', coalesce((select sum(r.each_cents * r.count) from private.host_rented(s.id) r), 0)) end,
        'bins', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'seal', b.seal) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id where b.stay_id = s.id), '[]'),
        'things', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing'), 'bin_id', t.bin_id,
            'photo', private.photo_of(i.id)) order by i.created_at, i.id)
          from private.host_stay_items(s.id) t join public.items i on i.id = t.item_id), '[]'),
        'visit', case when v.status in ('asked', 'booked', 'open', 'checking')
          or (v.status in ('declined', 'cancelled', 'expired') and v.ended_at > now() - interval '14 days') then
          jsonb_build_object('id', v.id, 'kind', v.kind, 'status', v.status, 'starts_at', v.starts_at, 'what', v.what,
            'bins', v.bins, 'large', v.large, 'words', v.words, 'ended_by', v.ended_by, 'problem', v.problem,
            'code', case when v.status = 'booked' then v.code end,
            'bill', case when v.status = 'checking' then private.host_visit_bill(v) end,
            'bin_price_cents', v.bin_price_cents, 'large_price_cents', v.large_price_cents,
            'bin_intake_cents', v.bin_intake_cents, 'thing_intake_cents', v.thing_intake_cents,
            'items', coalesce((select jsonb_agg(x.item_id) from public.host_visit_items x where x.visit_id = v.id), '[]'),
            'seals', private.host_visit_bins_shown(v.id)) end
      ) order by s.ended_at is not null, s.created_at desc)
      from public.host_stays s join public.host_applications a on a.id = s.application_id
      left join lateral (select * from public.host_visits x where x.stay_id = s.id
        order by x.status in ('asked', 'booked', 'open', 'checking') desc, x.asked_at desc limit 1) v on true
      where s.renter_id = auth.uid() and not s.practice
        and (s.ended_at is null or (s.ended_at > now() - interval '14 days' and v.status in ('declined', 'cancelled', 'expired')
          -- Only the last word of each host.
          and not exists (select 1 from public.host_visits y join public.host_stays z on z.id = y.stay_id
            where z.application_id = a.id and z.renter_id = s.renter_id and y.asked_at > v.asked_at)))), '[]'));
$function$;

-- With the payments.
CREATE OR REPLACE FUNCTION public.get_host(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.host_applications;
begin
  perform private.require_admin();
  select * into a from public.host_applications where id = p_id;
  if not found then
    return null;
  end if;
  perform private.log_access(auth.uid(), a.host_id, 'customer_opened', 'Host application');
  return private.host_shown(a) || (
    select jsonb_build_object('host_id', p.id, 'host_name', p.full_name, 'host_email', p.email, 'host_phone', p.phone)
    from public.profiles p where p.id = a.host_id
  ) || jsonb_build_object(
    'stays', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'renter_id', s.renter_id,
        'renter', coalesce(r.full_name, r.email), 'practice', s.practice, 'created_at', s.created_at,
        'ended_at', s.ended_at, 'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'bins', (select count(*) from public.host_bins b where b.stay_id = s.id),
        'things', (select count(*) from private.host_stay_items(s.id)),
        'visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'status', v.status,
          'starts_at', v.starts_at, 'words', v.words, 'broken_seals', (select count(*) from public.host_visit_bins b
            where b.visit_id = v.id and not b.seal_whole)) order by v.starts_at desc)
          from public.host_visits v where v.stay_id = s.id), '[]')) order by s.created_at desc, s.id), '[]')
      from public.host_stays s join public.profiles r on r.id = s.renter_id where s.application_id = a.id),
    'payments', (
      select coalesce(jsonb_agg(private.host_charge_for_admin(c) order by c.created_at desc), '[]')
      from (select * from public.host_charges where application_id = a.id order by created_at desc limit 100) c),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'what', e.what, 'note', e.note,
        'at', e.created_at, 'by', w.full_name) order by e.id desc), '[]')
      from public.host_events e left join public.profiles w on w.id = e.actor_id where e.application_id = a.id),
    'earlier', (
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'place_name', o.place_name, 'reason', o.reason,
        'created_at', o.created_at) order by o.created_at desc), '[]')
      from public.host_applications o where o.host_id = a.host_id and o.id <> a.id));
end;
$function$;

-- And what they owe for storage with a host.
CREATE OR REPLACE FUNCTION public.save_card(p_stripe_customer_id text, p_payment_method_id text, p_brand text, p_last4 text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  update public.host_charges set next_attempt_at = now() where renter_id = v_id and status = 'failed';
  if found then
    perform private.call_function('charge-hosts');
  end if;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.deletion_blockers(p_customer_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where owner_id = p_customer_id and not in_own_place and status in ('in_transit', 'stored', 'for_sale', 'return_requested', 'ready');
  if v_count > 0 then
    v_out := v_out || case when v_count = 1 then '1 thing is still with us. Bring it home first.'
      else format('%s things are still with us. Bring them home first.', v_count) end;
  end if;

  if exists (select 1 from public.host_stays s join public.host_applications a on a.id = s.application_id
    where a.host_id = p_customer_id and s.ended_at is null and s.accepted_at is not null) then
    v_out := v_out || 'You still keep things for someone as a host. They have to be collected first.'::text;
  end if;
  if exists (select 1 from public.host_visits v join public.host_stays s on s.id = v.stay_id
    where s.renter_id = p_customer_id and v.status in ('asked', 'booked', 'open', 'checking')) then
    v_out := v_out || 'You have a visit planned with a host. Cancel it first.'::text;
  end if;
  select sum(amount_cents) into v_count from public.host_charges
  where renter_id = p_customer_id and status in ('due', 'processing', 'failed');
  if v_count > 0 then
    v_out := v_out || format('You owe %s for storage with a host.', private.money(v_count));
  end if;
  if exists (select 1 from public.host_charges where host_id = p_customer_id and status in ('due', 'processing')) then
    v_out := v_out || 'Rent for your space is on its way to you.'::text;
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
$function$;

select cron.schedule('charge-hosts', '41 * * * *', $$ select private.make_host_charges(), private.call_function('charge-hosts') $$);

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.host_today(uuid), private.host_rented(uuid, uuid), private.host_month(date, date),
  private.host_visit_bill(public.host_visits), private.add_host_charge(public.host_stays, uuid, date, date, jsonb),
  private.make_host_charges(), private.host_charge_words(public.host_charges),
  private.host_charge_shown(public.host_charges), private.host_charge_for_admin(public.host_charges)
from public, anon, authenticated;

revoke execute on function
  public.claim_host_charges(integer), public.record_host_payment(uuid, text),
  public.record_host_failure(uuid, text, text, integer), public.hold_host_charge(uuid, text, integer),
  public.host_charge_customer(uuid), public.begin_host_refund(uuid, uuid, integer, text, uuid),
  public.record_host_refund(text, text, integer, boolean, uuid), public.fail_host_refund(uuid),
  public.record_host_dispute(text, text)
from public, anon, authenticated;
grant execute on function
  public.claim_host_charges(integer), public.record_host_payment(uuid, text),
  public.record_host_failure(uuid, text, text, integer), public.hold_host_charge(uuid, text, integer),
  public.host_charge_customer(uuid), public.begin_host_refund(uuid, uuid, integer, text, uuid),
  public.record_host_refund(text, text, integer, boolean, uuid), public.fail_host_refund(uuid),
  public.record_host_dispute(text, text)
to service_role;

revoke execute on function
  public.try_host_charge_again(uuid), public.let_host_charge_go(uuid), public.host_payments_to_look_at(), public.my_host_money()
from public, anon;
grant execute on function
  public.try_host_charge_again(uuid), public.let_host_charge_go(uuid), public.host_payments_to_look_at(), public.my_host_money()
to authenticated;
