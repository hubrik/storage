-- Terms for the app and the Unlimited plan. A person accepts them before paying, and gets a copy by
-- email when the plan starts. Both texts here are drafts: a lawyer has not checked them.

-- Accounts are for adults. Everyone with one says so once, by ticking a box.
alter table public.profiles add column adult_at timestamptz;
comment on column public.profiles.adult_at is 'When they said that they are 19 or older. Null: not asked yet.';
grant select (adult_at) on public.profiles to authenticated;

create function public.confirm_adult()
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
  if private.my_ai_access() is not null then
    raise exception 'Only you can say this yourself' using errcode = '42501';
  end if;
  update public.profiles set adult_at = coalesce(adult_at, now()) where id = auth.uid()
  returning adult_at into v_at;
  return v_at;
end;
$$;
revoke execute on function public.confirm_adult() from public, anon;
grant execute on function public.confirm_adult() to authenticated;

-- Who sells the plan, and how to reach them: on the order and in the copy by email.
alter table public.settings
  add column business_name text check (length(business_name) between 1 and 200),
  add column business_address text check (length(business_address) between 1 and 300),
  add column support_email text check (support_email ~ '^[^@\s]+@[^@\s]+$'),
  add column support_phone text check (length(support_phone) between 1 and 40);
comment on column public.settings.business_name is 'The full legal name of the business behind STOR.IST.';
grant update (business_name, business_address, support_email, support_phone) on public.settings to authenticated;

create or replace view public.storefront_settings as
select
  return_window_days,
  privacy_email,
  bin_price_cents,
  shelf_price_cents,
  oversized_price_cents,
  intake_fee_cents,
  bin_intake_fee_cents,
  commission_rate_bps,
  home_plan_price_cents,
  free_rooms,
  free_things,
  business_name,
  business_address,
  support_email,
  support_phone
from public.settings;

-- One row for each order they agreed to, so buying again later is agreed to again.
create table public.app_terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  kind public.legal_kind not null default 'app_terms' check (kind = 'app_terms'),
  version integer not null,
  lives_in_bc boolean not null check (lives_in_bc),
  accepted_at timestamptz not null default now(),
  foreign key (kind, version) references public.legal_documents (kind, version)
);
create index app_terms_acceptances_customer_idx on public.app_terms_acceptances (customer_id, accepted_at desc);
create index app_terms_acceptances_document_idx on public.app_terms_acceptances (kind, version);
comment on table public.app_terms_acceptances is
  'Who agreed to which version of the app and plan terms before paying, and that they live in British Columbia. Apart from agreement_acceptances, which app versions already on phones read without the kind.';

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

-- Before each purchase. The plan is only for people in British Columbia for now: the rules for
-- subscriptions differ elsewhere.
create function public.accept_app_terms(p_version integer, p_in_bc boolean)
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
  if (select adult_at from public.profiles where id = auth.uid()) is null then
    raise exception 'Confirm that you are 19 or older first' using errcode = 'P0001';
  end if;
  if p_in_bc is not true then
    raise exception 'Unlimited is only for people who live in British Columbia for now' using errcode = 'P0001';
  end if;
  insert into public.app_terms_acceptances (customer_id, version, lives_in_bc)
  values (auth.uid(), p_version, true)
  returning accepted_at into v_at;
  return v_at;
end;
$$;
revoke execute on function public.accept_app_terms(integer, boolean) from public, anon;
grant execute on function public.accept_app_terms(integer, boolean) to authenticated;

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
  v_zone text := 'America/Vancouver';
  v_day text := 'FMMonth FMDD, YYYY';
  v_until text := to_char(p_plan.period_end at time zone 'America/Vancouver', 'FMMonth FMDD, YYYY');
  v_price text := format('$%s %s', to_char(p_plan.price_cents / 100.0, 'FM999990.00'), p_plan.currency);
  v_us public.settings;
begin
  if p_customer.email is null or p_customer.deleted_at is not null then
    return;
  end if;
  select * into v_accepted from public.app_terms_acceptances
  where customer_id = p_customer.id order by accepted_at desc limit 1;
  -- An older app can sell the plan without asking first: then they get the terms in force.
  select * into v_terms from public.legal_documents
  where kind = 'app_terms' and (v_accepted.version is null or version = v_accepted.version)
  order by version desc limit 1;

  select * into v_us from public.settings;

  insert into public.emails (to_email, to_name, subject, body)
  values (p_customer.email, p_customer.full_name, 'Your STOR.IST Unlimited plan', concat_ws(E'\n\n',
    'Your Unlimited plan has started. Keep this email: it says what you bought and on what terms.',
    'STOR.IST UNLIMITED, MONTHLY SUBSCRIPTION',
    concat_ws(E'\n',
      'Sold by: ' || concat_ws(', ',
        case when v_us.business_name is null then 'STOR.IST' else v_us.business_name || ', operating as STOR.IST' end,
        v_us.business_address, v_us.support_phone, v_us.support_email),
      'Sold to: ' || concat_ws(', ', p_customer.full_name, p_customer.email),
      'Order: ' || p_plan.external_id,
      format('Agreed on: %s, Pacific time',
        to_char(coalesce(v_accepted.accepted_at, now()) at time zone v_zone, v_day || ', HH12:MI AM')),
      'You get: as many areas and things at home as you like, on the STOR.IST website and in our iPhone app, and you can connect your own AI assistant. You need the internet and a current browser or iPhone.',
      'Not included: storage with us, pickups, deliveries and selling.'),
    concat_ws(E'\n',
      format('Paid period: %s to %s', to_char(now() at time zone v_zone, v_day), v_until),
      format('Price: %s a month', v_price),
      case when v_apple then 'Taxes: see your receipt from Apple' else 'Taxes: none added' end,
      case when v_apple then 'Paid through: Apple, which sends its own receipt'
        else format('Total: %s a month, paid by card through Stripe', v_price) end,
      case when p_plan.cancels then format('It ends on %s.', v_until)
        else format('It renews by itself every month at this price until you cancel. The next payment is on %s.', v_until) end),
    case when v_apple
      then 'You can cancel at any time, without a fee. Open the Settings of your iPhone, tap your name, then Subscriptions. Do it at least a day before the next payment.'
      else 'You can cancel at any time, without a fee. Open {{site}}/places/plan and choose "Cancel the plan".' end
      || coalesce(' Or write to ' || v_us.support_email || '.', ''),
    'You then keep Unlimited to the end of the time you paid for. We do not usually refund unused days when you change your mind. The refunds promised in the terms, and your rights under the law, still apply.',
    (select format('Our privacy policy, version %s: {{site}}/privacy', max(version))
      from public.legal_documents where kind = 'privacy'),
    case when v_accepted.version is null
      then format('These are the terms in force, version %s:', v_terms.version)
      else format('These are the terms you accepted, version %s:', v_terms.version) end,
    upper(v_terms.title),
    -- Links as "words (address)", and no marks for headings and bold.
    regexp_replace(regexp_replace(replace(v_terms.body, '**', ''),
      '\[([^\]]+)\]\((https?://[^)]+)\)', '\1 (\2)', 'g'), '^## ', '', 'gn')));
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
These terms are between you and **[legal supplier name]**, operating as **STOR.IST**. They cover the app and website you use to keep track of your things at home. Your order summary forms part of your paid agreement.

**Contact us** at hubrik@gmail.com, 250-551-0420 or [business mailing address, city, province, postal code, Canada]. You can use these details for support, billing and cancellation.

## Your account and your team
You must be 19 or older to open an account or join a team. During the paid pilot, Unlimited is offered to British Columbia residents. Give us an email address you can use and keep your sign-in codes private. Tell us promptly if someone else gains access.

Each person uses their own account. A child may help you sort things while you supervise. Keep control of the app and do not share your login. Invite only people you trust. Review what each member can see or change. Removing someone stops future access through that invitation. It cannot recall copies they already made.

## What each plan includes
- **Free** lets you catalogue one area, such as a room, and up to 50 things. You can add photos, print or scan labels and find your things again.
- **Unlimited** removes the area and item limits for your home inventory and lets you connect a compatible AI assistant where available. Unlimited refers to areas and items. We show any separate price for optional AI use and ask you to agree before charging for it.

You need a compatible device and an internet connection to sign in and sync. Check the current requirements shown before you subscribe. Neither plan includes physical storage, pickups, deliveries or selling. You only agree to those services if you separately request them and accept their terms.

## What you pay and when the plan renews
**Unlimited is a monthly subscription. It renews automatically every month until you cancel.** Before you confirm, we show your price, currency, taxes, total, payment dates and any offer or trial terms, including what you will pay afterwards. We email you a copy of your order and these terms when you subscribe. By subscribing, you authorize the monthly charge in advance using your chosen payment method until you cancel.

For a web purchase, Stripe processes the card payment for us. For an iPhone in-app purchase, Apple bills your Apple Account. Apple’s payment and refund processes also apply. Check your receipt to see who billed you. Use the same STOR.IST account on your devices to avoid a second subscription.

If a payment fails, we or Apple may retry an amount already due. Check your billing notice to update your payment details. If payment is not completed, your account returns to Free when paid access and any applicable grace period end. Use the cancellation steps below even if a payment has failed.

## How to cancel or request a refund
**You may cancel your renewal at any time, before or after it renews, without a cancellation fee or penalty.** You do not need to delete your account.

- **Website purchase.** Open [Your plan](https://stor.ist/places/plan) and choose the cancellation option, or email us from your account address.
- **Apple purchase.** Open [Apple Subscriptions](https://apps.apple.com/account/subscriptions), choose STOR.IST and cancel. Apple can process a renewal up to 24 hours before the next period. Cancelling earlier helps avoid a charge already being processed. You can still contact us at any time.

We accept notices sent to us by any method the law permits. Include enough information to identify the account, what you want cancelled and, if you are claiming a legal remedy, the reason. Keep a dated copy. If you cannot use a cancellation control or you were charged after giving notice, contact us. We will help resolve the charge and honour any obligations we have.

For an ordinary BC cancellation, future renewals stop. You keep Unlimited through the paid period shown on your receipt. We generally do not refund unused days just because you changed your mind. There are no physical items to return or exchange with this digital plan. This does not limit refunds we promise below or your legal rights, including those that may apply if you did not receive the agreed service or required contract information.

Report duplicate or incorrect charges to us. For an Apple charge, you can also [request an Apple refund](https://reportaproblem.apple.com/). Contact us if Apple cannot resolve it. We remain responsible for remedies we owe you.

## When Unlimited ends
A downgrade alone does not delete your places, lists or photos. You can still see, move, edit and remove what you already have. You can add an area or item when the addition fits the Free limits. Any assistant connected through Unlimited loses access. That assistant’s provider may still have copies it previously received.

## Your content and optional AI
You keep your rights in the material you add. You give us permission to store, copy, display and process it only as needed to provide and secure the features you choose, including sharing with your team as you direct. We use service providers for these tasks. Our privacy policy explains what happens to retained records. Only add content you have authority to use and share.

AI features are optional. You can enter details yourself. Under Account you can change AI permissions or disconnect your own assistant. A connected assistant may have the same power as you to read and change information, including shared records. Check its access and actions carefully.

AI can make mistakes. Verify descriptions, categories and prices before using them. A suggested resale price or replacement cost is only an estimate. It does not establish ownership or insured value and cannot replace a professional appraisal.

## Keeping your records safe
We use reasonable care to run and secure the service. Maintenance, errors and interruptions can occur. Keep separate copies of important photos, serial numbers and receipts. The app records information you supply. It does not insure or physically protect your things, verify ownership or guarantee recovery of every record.

If data is lost or the service fails, contact us promptly. We will investigate, take reasonable steps to restore access or recover records and explain what we can do. Your legal remedies remain available.

## If we restrict or close an account
Do not use the service for unlawful activity, to harm others, to access information without permission or to interfere with the service. If we have reasonable grounds to believe this is happening, we may limit the affected access while we investigate.

We normally explain the problem and give you a reasonable chance to correct it. We may act immediately to comply with law or contain a serious risk. We will explain as soon as it is lawful and safe, restrict access only as long as reasonably necessary and restore it when the risk is resolved. A serious or repeated breach, an unresolved risk or a legal obligation may require closure.

Contact us for a review by a person. Where lawful and safe, we will help you obtain your records. You can still cancel. If we suspend your paid access or close the account, we will refund the unused portion of the paid period for which we denied access. On closure we stop renewals we control and help you stop any Apple renewal. We will account for any refund Apple issues and pay the balance we owe you.

## If you delete your account
Save any records you need first. Start deletion in Account or on the [delete account page](https://stor.ist/delete-account). We stop future web renewals for the deleted account. **Deleting your account does not by itself cancel an Apple subscription.** Cancel it with Apple too. Immediate deletion ends your access, even during a paid period. We will explain what must be retained and how to resolve any separate storage, sale or billing matter. Deletion does not waive refund rights.

## Changes to your price or service
The **monthly subscription price** is the only contract term we may change for your existing subscription without a new agreement. We will give you written notice that we can show you received **30 to 60 days** before a change takes effect. The notice will show the new wording, old and new prices, what changes, when it starts and how to cancel. If a change increases your obligations or reduces ours, you may cancel at any time without charge or penalty.

We will keep your existing price if we cannot establish timely receipt or any required approval. We will ask for your agreement before changing other contract terms or materially changing the service or how we provide it. Silence does not count as agreement. We keep a record of the version you accepted.

## Your legal rights
The laws of British Columbia and the applicable laws of Canada govern these terms, subject to any mandatory protections that apply where you live. Nothing here takes away rights or remedies the law gives you. You may seek help from us, a regulator, a tribunal or a court as the law allows.
$text$, E' \n'), true);

insert into public.legal_documents (kind, version, title, body, draft)
select 'privacy', max(version) + 1, 'Privacy policy', trim($text$
**[legal supplier name]**, operating as **STOR.IST**, is responsible for the personal information we control. This policy covers home inventory, subscriptions, teams and optional AI. The section on storage and the shop applies only where those services are offered and you use them.

**Privacy Officer · Rik Logtenberg** · rik@stor.ist · 250-551-0420 · [business mailing address, city, province, postal code, Canada]

You can use the service without turning on AI or sharing your inventory with a team. We do not sell your personal information or use it for advertising.

## What we collect and why
- **Your name, email, phone number if supplied, age and eligibility confirmations, sign-in activity and preferences.** Set up and protect your account, confirm eligibility, send codes and respond to requests.
- **Places, floors, rooms, shelves, bins, layouts, dimensions, labels and photos you add.** Organize and find things across your devices. You do not need to give a street address just to list a room.
- **Item names, photos, notes, sizes, ownership details, locations, movement history and estimated values.** Maintain your inventory and provide any features you choose.
- **Team invitations, email addresses, membership, permissions and changes.** Invite people, control access and help investigate mistakes or misuse.
- **Plan, purchase identifiers, receipts, amounts, dates, renewals, refunds, terms versions and recorded choices.** Activate and restore paid features, resolve billing questions, record permissions and meet recordkeeping duties.
- **Support messages, app version, security and error logs, device and notification identifiers where used.** Troubleshoot problems, secure the service and deliver requested notifications. You can disable push notifications in your device settings.

Stripe handles web card payments and may provide card type and last four digits. For Apple purchases, we receive purchase and subscription information to verify your plan. We do not need your Apple password or full payment card number. Do not include them in messages or photos.

## Who can see your inventory
Your inventory is private by default. Team members can view or change information according to their access. They may keep copies they saved before you removed their access.

Routine storage and driver tools do not give staff access to your whole home inventory. If you request a pickup, assigned workers see the booking and relevant items. We log staff access to customer details in the storage tools. Authorized technical staff may access records as necessary for support, security, maintenance or a legal duty. We may disclose information when the law requires or authorizes it.

We use access restrictions and other reasonable safeguards. No online service can eliminate every risk. Photos and room layouts can reveal valuable possessions and where they are kept. Avoid including people, children, addresses, documents, access codes or unrelated rooms. Contact the Privacy Officer promptly if you think information has been exposed.

## Service providers and countries
We use Supabase for our database and photos, Vercel for the website, Stripe for web payments, Resend for email, Expo, Apple and Google for app or notification services, and Sentry for error reporting. Apple also handles iPhone purchases. The sections below describe optional AI and listing services.

Our primary database is in Canada. Service providers may process or store information in the United States or other countries. Local courts or authorities may obtain access under their laws. We remain responsible for information under our control and require safeguards from providers processing it for us. Ask our Privacy Officer about our providers and cross-border practices.

## Three separate choices for STOR.IST’s AI features
Each choice starts off. If you turn one on, we send the information described for it to **Anthropic in the United States**. Choose only the features you want. Turning on one does not turn on another.

- **Suggestions you request.** When you ask, we send the photos you choose, or up to three photos of the item you ask about, to suggest a name, notes, brand, category, condition, possible resale price and replacement cost.
- **Automatic sorting and estimates.** While enabled, we can send item names and details such as brand, size and condition in the background and, when needed, an item photo to sort things and estimate value. We do not use photos taken at your door for this background feature.
- **Help with a pickup.** With your permission, staff may send a photo of the things you hand over and the names of items on your booking to prepare a list with estimated values. A photo at your door can include the surrounding room. You may decline and use manual intake.

We do not add your account name or address to these requests. Item names and images can still identify you or someone else. Crop out identifying details first. US processing creates a risk of access under foreign law. AI output can also be wrong. Review it before relying on it.

Anthropic says its standard API inputs and outputs are normally deleted from its systems within 30 days. Different features, agreements, safety investigations and legal obligations can change that period. See [Anthropic’s retention information](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data). Information you save in your own list follows our retention rules below.

Turn a choice off under Account or contact us. We stop future optional transfers for that choice. This cannot undo past processing. You can still enter and edit items yourself. **We do not send photos of unidentified owners’ items to AI.** If an item needs to be matched, we use a temporary reference and manual checks. We limit any necessary, lawfully collected internal record to that task.

## Connecting your own AI assistant
This is a separate choice for Unlimited users. An assistant you connect, such as Claude or ChatGPT, can request inventory information and make changes on your behalf. Access can be as broad as your own access, including shared records. Read the permission screen before connecting. Connect only if you have authority to share all the information within that scope.

The assistant provider handles what it receives under its own terms, retention rules and privacy policy. It may process information outside Canada. Its controls can differ from those for STOR.IST’s Anthropic requests. Disconnect under Account to stop future access. A downgrade also stops the connection. Disconnecting cannot reverse earlier changes or remove copies already held by that provider.

## If you use physical storage or the shop
- For pickup, storage and return, we use addresses, bookings, contact details, labels, condition photos, movement records and bills. Staff and drivers receive what they need to do the job. A necessary condition record is separate from permission to use AI.
- To sell an item, we use the listing details you approve, sale price, credits, refunds and payout records. We show approved photos and descriptions in our shop and on selected services such as eBay and Facebook. We do not publish your account name or home address as part of the listing. A photo or your wording may reveal personal details. Other sites and people can retain copies after removal.
- For purchases, we use contact and order details for payment, collection, returns and safety notices. Shop questions and answers are public. Keep personal details out of them. An optional email supplied for a question is used only to send the answer and is not displayed with it.

## How long we keep records
We keep your account and inventory while you use the service. A downgrade does not delete your records. When you request deletion, we verify the request, remove access and delete or de-identify information we no longer need. We remove stored payment links we control. Apple, Stripe and other independent providers retain their own records under their rules.

We may need limited identifiable records for unsettled bills, stored goods, refunds, taxes, safety recalls, fraud investigations, legal claims and proof of agreements. For example, BC law can require information used in a decision directly affecting you to be kept for at least one year after that use. Where federal retailer traceability rules apply, we generally keep the source’s name and address and the place and period of sale for six years after the relevant year ends.

We restrict access to retained records, review why we still need them, and delete or de-identify them when the purpose ends and there is no continuing legal or business need. Deleted information may remain in protected backups until the backup cycle expires. We reapply deletions if a backup is restored. Shared records belonging to others and copies they have saved may remain.

## Your choices and complaints
- Edit your details, change team access, disconnect assistants and change optional AI settings. You can withdraw consent on reasonable notice, subject to legal limits. We will explain any effect on the service.
- Write to the Privacy Officer for access to your personal information, details of its use and disclosure, correction of errors or a copy of our privacy practices. We may verify your identity and protect other people’s information. We aim to respond to written access requests within 30 calendar days of receipt and meet applicable legal deadlines. If we need a permitted extension or must refuse all or part, we will explain why, the next date where relevant and how to seek review.
- Start account deletion under Account or at [Delete your account](https://stor.ist/delete-account). Save important records first. Cancel Apple billing separately using [Apple Subscriptions](https://apps.apple.com/account/subscriptions). Contact us about any outstanding storage, order or payment issue. We will explain which records we still need.
- Contact our Privacy Officer with a concern. We will investigate and respond. You can also contact the [Office of the Information and Privacy Commissioner for BC](https://www.oipc.bc.ca/) or, where federal law applies, the [Office of the Privacy Commissioner of Canada](https://www.priv.gc.ca/en/).

## Age and policy changes
Accounts, including team accounts, are for people aged 19 and over. Tell us if you suspect an underage account. We will review it, restrict access where appropriate and close confirmed underage accounts. We apply the same limits on retaining information.

We will tell you about significant changes before they take effect. We will explain new purposes and seek fresh consent where required before using or sharing your information in a new way.
$text$, E' \n'), true
from public.legal_documents where kind = 'privacy';
