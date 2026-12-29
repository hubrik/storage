-- Terms for the app and the Unlimited plan. A person accepts them before paying, and gets a copy by
-- email when the plan starts. Both texts here are drafts: a lawyer has not checked them.

create table public.app_terms_acceptances (
  customer_id uuid not null references public.profiles (id) on delete restrict,
  kind public.legal_kind not null default 'app_terms' check (kind = 'app_terms'),
  version integer not null,
  accepted_at timestamptz not null default now(),
  primary key (customer_id, version),
  foreign key (kind, version) references public.legal_documents (kind, version)
);
create index app_terms_acceptances_document_idx on public.app_terms_acceptances (kind, version);
comment on table public.app_terms_acceptances is
  'Who agreed to which version of the app and plan terms, and that they are 19 or older. Apart from agreement_acceptances, which app versions already on phones read without the kind.';

alter table public.app_terms_acceptances enable row level security;
create policy "Customers read their own app terms; staff read those of their people"
on public.app_terms_acceptances for select to authenticated
using (
  customer_id = (select auth.uid())
  or ((select private.is_staff())
    and ((select private.is_admin()) or customer_id in (select private.my_people())))
);
revoke all on public.app_terms_acceptances from anon, authenticated;
grant select on public.app_terms_acceptances to authenticated;

create function public.accept_app_terms(p_version integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  -- Only the person agrees, never an AI for them.
  if private.my_ai_access() is not null then
    raise exception 'Only you can accept the terms yourself' using errcode = '42501';
  end if;
  if p_version is distinct from (select max(version) from public.legal_documents where kind = 'app_terms') then
    raise exception 'The terms have changed. Read the new ones first.' using errcode = 'P0001', hint = 'terms_changed';
  end if;
  insert into public.app_terms_acceptances (customer_id, version)
  values (auth.uid(), p_version)
  on conflict do nothing;
  select accepted_at into v_at from public.app_terms_acceptances
  where customer_id = auth.uid() and version = p_version;
  return v_at;
end;
$$;
revoke execute on function public.accept_app_terms(integer) from public, anon;
grant execute on function public.accept_app_terms(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- What they bought, in an email they can keep.
-- ---------------------------------------------------------------------------
create function private.email_plan_copy(p_customer public.profiles, p_plan public.home_plans)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_accepted public.app_terms_acceptances;
  v_terms public.legal_documents;
  v_apple boolean := p_plan.source = 'apple';
  v_day text := 'FMMonth FMDD, YYYY';
begin
  if p_customer.email is null or p_customer.deleted_at is not null then
    return;
  end if;
  select * into v_accepted from public.app_terms_acceptances
  where customer_id = p_customer.id order by version desc limit 1;
  -- An older app can sell the plan without asking first: then they get the terms in force.
  select * into v_terms from public.legal_documents
  where kind = 'app_terms' and (v_accepted.version is null or version = v_accepted.version)
  order by version desc limit 1;

  insert into public.emails (to_email, to_name, subject, body)
  values (p_customer.email, p_customer.full_name, 'Your STOR.IST Unlimited plan', concat_ws(E'\n\n',
    'Your Unlimited plan has started. Keep this email: it says what you bought and on what terms.',
    concat_ws(E'\n',
      'Plan: STOR.IST Unlimited, for as many areas and things at home as you like',
      format('Started: %s', to_char(now() at time zone 'America/Vancouver', v_day)),
      format('Price: $%s %s a month', to_char(p_plan.price_cents / 100.0, 'FM999990.00'), p_plan.currency),
      format('Paid through: %s', case when v_apple then 'Apple' else 'our website, by card' end),
      case when p_plan.cancels
        then format('It ends on %s.', to_char(p_plan.period_end at time zone 'America/Vancouver', v_day))
        else format('It renews every month until you cancel. The next payment is on %s.',
          to_char(p_plan.period_end at time zone 'America/Vancouver', v_day)) end),
    case when v_apple
      then 'To cancel, open the Settings of your iPhone, tap your name, then Subscriptions.'
      else 'To cancel, open {{site}}/places/plan and choose "Cancel the plan".' end,
    case when v_accepted.version is null
      then format('These are the terms in force, version %s:', v_terms.version)
      else format('These are the terms you accepted on %s, version %s:',
        to_char(v_accepted.accepted_at at time zone 'America/Vancouver', v_day), v_terms.version) end,
    upper(v_terms.title),
    regexp_replace(v_terms.body, '^## ', '', 'gn')));
end;
$$;
revoke execute on function private.email_plan_copy(public.profiles, public.home_plans) from public, anon, authenticated;

-- As in 20270125010000_apple_plan.sql, and it sends the copy when a plan starts.
create or replace function private.save_home_plan(p_customer public.profiles, p_plan public.home_plans)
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

  -- Paid for now, and not before: also when they come back after it had ended.
  if p_plan.status in ('active', 'trialing') and not coalesce(private.is_live_plan(v_was), false) then
    perform private.email_plan_copy(p_customer, p_plan);
  end if;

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

-- ---------------------------------------------------------------------------
-- The drafts.
-- ---------------------------------------------------------------------------
insert into public.legal_documents (kind, version, title, body, draft) values
('app_terms', 1, 'App and plan terms', trim($text$
These are the terms between you and STOR.IST for using our app and website to keep track of your things. If you store things with us or sell through us, the storage agreement applies to that as well.

## Who can use it
- You need to be 19 or older to have an account. Children in your home can help you, but the account is yours.
- Give us an email address that works. We send your sign-in codes there. Do not share those codes with anyone.
- One person holds each account. You can invite others to a team, and you choose what they can see and change.

## What you get
- You can list your places and things, add photos, print or scan labels, and find things again.
- The free plan has a limit on areas and things. Your plan page shows the limit and how much of it you use.
- The Unlimited plan has no limit on areas and things at home. It does not include storage with us, pickups or deliveries. Those have their own prices.

## Paying for Unlimited
- The plan page shows the price and the currency before you pay. You pay for one month at a time, in advance.
- The plan renews by itself every month, and we charge the same way of paying again, until you cancel.
- If you buy on our website, you pay us by card through Stripe. If you buy in the iPhone app, you pay Apple, and Apple's terms for payment and refunds apply as well.
- If a payment fails, we or Apple try again for some days. If it still fails, the plan ends.
- We email you before we raise the price of a plan you already have, at least 30 days ahead. You can cancel before the new price starts.

## Cancelling
- You can cancel at any time. On our website, open your plan page. If you pay Apple, open Subscriptions in the settings of your iPhone.
- The plan then runs to the end of the month you paid for, and nothing more is charged.
- Write to us if you think you were charged by mistake, or if you want a refund. Any refund the law gives you applies.

## When Unlimited ends
- Nothing is deleted. You keep your list, places and photos, and can still see, move, change and remove them.
- You cannot add more until you are under the limits of the free plan.
- An AI assistant that you connected to your account stops working with it.

## What is yours
- Your list, photos and notes belong to you. We use them only to run the service for you, as the privacy policy says.
- Only add photos and words that you are allowed to use, and nothing illegal.
- You can delete your account at any time, in the app or at /delete-account. If you pay Apple, cancel that plan with Apple too.

## AI
- AI features are your choice, and off until you turn them on. You can change your choices under Account.
- AI makes mistakes. Check names, categories and values before you rely on them.
- An estimated value is a guess at a second-hand price. It is not an appraisal, and not proof of value for insurance.

## What the app is not
- The app is a record that you keep. It does not insure your things, and it does not protect them.
- Keep your own copy of anything important, such as receipts and serial numbers.
- We work to keep the service running and your list safe, but it can be down or have faults.

## If something goes wrong
- Tell us, and we will try to put it right.
- We can pause or close an account that is used to break the law, harm others or attack the service. We tell you why, unless the law stops us, and give back what you paid for the time you cannot use.

## Changes
- When we change these terms in a way that matters to you, we email you at least 30 days ahead. If you do not agree, you can cancel before the change starts.
- We keep every version, and the one you accepted stays on record.

## Law
- The laws of British Columbia and of Canada apply. Nothing here takes away rights that the law gives you as a consumer.
$text$, E' \n'), true);

insert into public.legal_documents (kind, version, title, body, draft)
select 'privacy', max(version) + 1, 'Privacy policy', trim($text$
This says what STOR.IST knows about you, why, who else sees it, and what you can do about it.

## What we keep
- Your account: name, email and phone number, and your choices, such as whether AI may be used.
- Your home, if you list it: the names of places, floors, areas and shelves, their sizes, their photos, and how they are laid out. We do not need the address of your home for this.
- Your things: names, notes, sizes, photos, estimated values, where they are, whose they are, and each time they were moved.
- Your team: who you invited, their email, and what they may see and change.
- Your plan: whether you have Unlimited, what you paid and when. If you bought it from Apple, Apple gives us a number for the purchase, not your card or your Apple Account.
- Which terms you accepted, which version, and when.
- If you use our storage: pickup addresses, bookings, bills, sales, credit and payouts.
- The kind of card you saved and its last four digits. Stripe keeps the card number. We never see it.
- What you send us as feedback, and which version of the app sent it.
- If you buy something in our shop: your name, email, phone number and order.
- If you ask about a thing in the shop: your question, and your email if you give it. We use the email only to send you the answer. The question and the answer are public. Your email is not.

## Why
- To show you your things and places, on every device you use and to the people you share them with.
- To pick up, store, sell and return things, if you ask us to.
- To take payment for your plan and storage, pay you, and refund buyers.
- To tell you what is happening, by email and by notification if you allow it.
- To find and fix problems, and to keep accounts safe.

We do not sell your information or use it for advertising.

## Who sees what you keep at home
- You, and the people on your team, as far as you allowed.
- Our staff and drivers cannot see your places at home or the things in them in our tools. Someone who looks after the database can reach it, and does so only to fix a problem or when the law requires it.
- A thing you ask us to pick up shows to the staff and drivers who need to see it.

## Who else sees it
- Our staff and drivers see what they need for storage and pickups. We record which of them opened a customer's details, and when.
- Photos and notes of a thing you sell are public while it is for sale, in our shop and on the other sites where we list it. Your name and address are never shown, and buyers do not learn who you are.
- Companies that run parts of the service for us: Supabase (database and photos), Vercel (website), Stripe (payments), Resend (email), Expo, Apple and Google (the apps and notifications), Sentry (error reports), and eBay and Facebook (listings).
- Anthropic, in the United States, if you turn AI on. The next part says what we send.

Our database is in Canada. Some of these companies keep information in the United States and other countries. The courts and authorities there can ask for it under their own laws.

## AI, if you say yes
There are three separate choices, and each one is off until you turn it on. You can change them under Account at any time.
- When you ask: we send the photos you choose, and Anthropic suggests a name, a category, a condition and a price.
- By itself: we send the names of your things, and at times a photo of one, to sort them and estimate what they are worth.
- Our team: a driver or our staff may send photos of things you hand over, and the names on your booking, to make the list. A photo taken at your door can show the room around the things.

We do not send your name or address. A photo can still show something personal, so look at it first. Anthropic may keep what we send for up to 30 days.

If staff photograph things at our storage before they know whose they are, that photo can go to Anthropic too.

## Your own AI assistant
- With Unlimited you can connect your own AI assistant, such as Claude or ChatGPT. It then sees and changes what you can, and we give it what it asks for.
- The company behind that assistant handles what it receives under its own policy, not this one.
- You can disconnect it under Account.

## How long
- We keep your account, list and photos while you have an account.
- When you delete your account, we remove your name, contact details, addresses, card, places, photos, notes and messages.
- We keep bills, sales, payouts, plan payments, the terms you accepted, and the record of what we stored, without your name on them, for as long as tax and other laws require.
- Stripe and Apple keep their own payment records.
- Our backups can still hold what we removed for up to 30 days. Then those are gone too.

## What you can do
- See and correct your details, in the app or on our website.
- Ask us for a copy of what we have about you, and who we shared it with. We answer within 30 business days.
- Change your AI choices, take people off your team, and turn off notifications.
- Delete your account in the app, under Account, or on our website at /delete-account.
- Ask us a question or make a complaint. The person responsible for privacy at STOR.IST reads and answers these.

If you are not happy with our answer, you can go to the Office of the Information and Privacy Commissioner for British Columbia, at oipc.bc.ca.

## Age
Accounts are for people 19 and older. We do not knowingly keep accounts of anyone younger. If you think we have one, tell us and we delete it.

## Changes
When we change this policy in a way that matters to you, we tell you by email before it starts.
$text$, E' \n'), true
from public.legal_documents where kind = 'privacy';
