-- The storage agreement, the privacy policy, and deleting an account.

-- ---------------------------------------------------------------------------
-- 1. The words: every version is kept, so we can show exactly what someone agreed to
-- ---------------------------------------------------------------------------
create type public.legal_kind as enum ('agreement', 'privacy');

create table public.legal_documents (
  kind public.legal_kind not null,
  version integer not null check (version > 0),
  title text not null check (length(trim(title)) between 3 and 120),
  body text not null check (length(trim(body)) between 20 and 60000),
  draft boolean not null default true,
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles (id) on delete set null,
  primary key (kind, version)
);
create index legal_documents_published_by_idx on public.legal_documents (published_by);
comment on table public.legal_documents is 'The latest version of each kind is the one in force. Versions are added, never changed.';
comment on column public.legal_documents.body is 'Plain text: "## " starts a heading, "- " a point, a blank line ends a paragraph.';
comment on column public.legal_documents.draft is 'Not checked by a lawyer yet. People see that it is a draft.';

alter table public.legal_documents enable row level security;
create policy "Anyone reads the agreement and the privacy policy"
on public.legal_documents for select to anon, authenticated using (true);
revoke all on public.legal_documents from anon, authenticated;
grant select on public.legal_documents to anon, authenticated;

create table public.agreement_acceptances (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  kind public.legal_kind not null default 'agreement' check (kind = 'agreement'),
  version integer not null,
  accepted_at timestamptz not null default now(),
  primary key (customer_id, version),
  foreign key (kind, version) references public.legal_documents (kind, version) on delete restrict
);
create index agreement_acceptances_document_idx on public.agreement_acceptances (kind, version);
comment on table public.agreement_acceptances is 'Who agreed to which version of the storage agreement, and when.';

alter table public.agreement_acceptances enable row level security;
create policy "Customers read their own acceptances; staff read all"
on public.agreement_acceptances for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_staff()));
revoke all on public.agreement_acceptances from anon, authenticated;
grant select on public.agreement_acceptances to authenticated;

create or replace function private.current_agreement()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select max(version) from public.legal_documents where kind = 'agreement'
$$;
revoke execute on function private.current_agreement() from public, anon, authenticated;

-- The version is the one the person was looking at. If a newer one is out, they must read that.
create or replace function public.accept_agreement(p_version integer)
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
  if p_version is distinct from private.current_agreement() then
    raise exception 'The agreement has changed. Read the new one first.' using errcode = 'P0001', hint = 'agreement_changed';
  end if;
  insert into public.agreement_acceptances (customer_id, version)
  values (auth.uid(), p_version)
  on conflict do nothing;
  select accepted_at into v_at from public.agreement_acceptances
  where customer_id = auth.uid() and version = p_version;
  return v_at;
end;
$$;
revoke execute on function public.accept_agreement(integer) from public, anon;
grant execute on function public.accept_agreement(integer) to authenticated;

create or replace function public.publish_legal_document(
  p_kind public.legal_kind, p_title text, p_body text, p_draft boolean
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  if not private.is_admin() then
    raise exception 'Only admins can publish this' using errcode = '42501';
  end if;
  -- One at a time, so two admins never take the same number.
  perform pg_advisory_xact_lock(hashtext('legal_documents'));
  select coalesce(max(version), 0) + 1 into v_version from public.legal_documents where kind = p_kind;
  insert into public.legal_documents (kind, version, title, body, draft, published_by)
  values (p_kind, v_version, trim(p_title), trim(p_body), p_draft, auth.uid());
  return v_version;
end;
$$;
revoke execute on function public.publish_legal_document(public.legal_kind, text, text, boolean) from public, anon;
grant execute on function public.publish_legal_document(public.legal_kind, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Nothing is picked up before the customer has agreed
-- ---------------------------------------------------------------------------
alter table public.profiles add column deleted_at timestamptz;
comment on column public.profiles.deleted_at is 'The person deleted their account. The row stays for the bills and orders that point at it.';

create or replace function private.require_agreement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where id = new.customer_id and deleted_at is not null) then
    raise exception 'This account was deleted' using errcode = '42501';
  end if;
  if private.current_agreement() is not null and not exists (
    select 1 from public.agreement_acceptances
    where customer_id = new.customer_id and version = private.current_agreement()
  ) then
    raise exception 'Read and accept the storage agreement first' using errcode = 'P0001', hint = 'agreement';
  end if;
  return new;
end;
$$;
revoke execute on function private.require_agreement() from public, anon, authenticated;
create trigger pickups_require_agreement before insert on public.pickups
for each row execute function private.require_agreement();

-- ---------------------------------------------------------------------------
-- 3. Who to write to about privacy
-- ---------------------------------------------------------------------------
alter table public.settings
  add column privacy_email text check (privacy_email is null or privacy_email ~ '^[^@\s]+@[^@\s]+$');
grant update (privacy_email) on public.settings to authenticated;
create or replace view public.storefront_settings as
select return_window_days, privacy_email from public.settings;

-- ---------------------------------------------------------------------------
-- 4. Deleting an account
-- ---------------------------------------------------------------------------

-- What has to finish first, in words for the customer. Empty: the account can go now.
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
    v_out := v_out || format('We owe you $%s. Ask for a payout under Account, or write to us if you cannot.',
      to_char(-v_balance / 100.0, 'FM999990.00'));
  end if;
  return v_out;
end;
$$;
revoke execute on function private.deletion_blockers(uuid) from public, anon, authenticated;

create or replace function public.account_deletion_blockers()
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  return private.deletion_blockers(auth.uid());
end;
$$;
revoke execute on function public.account_deletion_blockers() from public, anon;
grant execute on function public.account_deletion_blockers() to authenticated;

-- Takes the person out of the records. Bills, sales, payouts and the scan history stay, without a
-- name on them, because the law wants them kept. The delete-account function then removes the
-- photos, the card at Stripe and the sign-in. Safe to run twice.
create or replace function public.erase_account(p_customer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who public.profiles;
  v_blockers text[];
begin
  if not private.is_service() then
    raise exception 'Only the account service deletes accounts' using errcode = '42501';
  end if;
  select * into v_who from public.profiles where id = p_customer_id for update;
  if not found or v_who.deleted_at is not null then
    return;
  end if;
  if v_who.role <> 'customer' then
    raise exception 'Team accounts are removed by an admin' using errcode = '42501';
  end if;
  v_blockers := private.deletion_blockers(p_customer_id);
  if cardinality(v_blockers) > 0 then
    raise exception '%', array_to_string(v_blockers, ' ') using errcode = 'P0001', hint = 'blocked';
  end if;

  delete from public.push_tokens where user_id = p_customer_id;
  delete from public.notifications where user_id = p_customer_id;
  delete from public.feedback where customer_id = p_customer_id;
  delete from public.emails where lower(to_email) = lower(v_who.email);
  update public.pickups set address = 'Removed', notes = null, signed_off_name = null
  where customer_id = p_customer_id;
  update public.items set description = null where owner_id = p_customer_id;
  -- The Stripe id stays: a late dispute on a paid bill still has to find this account.
  update public.profiles
  set full_name = 'Deleted customer', email = null, phone = null,
      stripe_payment_method_id = null, card_brand = null, card_last4 = null,
      payouts_ready = false, deleted_at = now()
  where id = p_customer_id;
end;
$$;
revoke execute on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 5. First drafts. A lawyer has not checked them.
-- ---------------------------------------------------------------------------
insert into public.legal_documents (kind, version, title, body, draft) values
('agreement', 1, 'Storage agreement', $doc$This is the agreement between you and Storage.ai for storing and selling your things.

## What we do
- We pick up your things, photograph and label them, and store them at our unit.
- You can see everything you store in the app, and bring things home at a time you book.
- We sell a thing only after you choose to sell it.

## Your things
- You own everything you give us, or the owner has agreed that you may store and sell it.
- You still own your things while we store them.
- Tell us before the pickup about anything fragile, valuable or hard to carry.

## What we cannot take
- Food, plants, animals, or anything that rots, leaks or smells.
- Fuel, propane, paint, chemicals, batteries that are not built in, fireworks, or anything that can burn or explode.
- Guns, ammunition and other weapons.
- Cannabis, drugs, alcohol and tobacco.
- Cash, passports, identity papers, and papers or files you cannot replace.
- Jewellery, art and collectibles, unless we agree in writing first.
- Anything stolen, recalled, or illegal to own or sell.

If we find one of these, we may refuse it, ask you to collect it, or dispose of it safely if it is dangerous.

## What you pay
- You pay each month for each bin and each large spot you use, plus a one-time fee for each thing we take in. The prices are in the app.
- We tell you at least 30 days before a price goes up.
- Your bill comes on the 1st for the month before. We take it from your sales first, then charge your card.
- Storage charges stop when your bin or spot is empty. That day still counts.

## Selling
- You set the price and the lowest price you would take. We list the thing and hand it to the buyer.
- We keep the selling fee shown in the app. The rest comes off your bill, and you can have what is left paid to your bank.
- If a buyer returns a thing, or their bank takes the payment back, we take your share of that sale back.
- You describe your things honestly. You are responsible if something is not yours to sell.

## If something is lost or damaged
- We take reasonable care of your things.
- If we lose or damage something, we pay what it was worth, used, up to a limit. The limit is still to be set with our insurer and lawyer.
- We do not pay for ordinary ageing, for damage that was there when we picked it up, or for things we cannot take.
- Tell us within 30 days of getting your things back.
- Our insurance may not cover your things. Ask your home insurer if yours does.

## If you do not pay
- If a payment fails, we email you and try your card again.
- BC law gives us a claim on things we store until their storage is paid for. We may keep them until you pay.
- If you still do not pay, we may sell them to cover what you owe. We follow the Commercial Liens Act, including the written notice it requires. Anything left over is yours.

## Ending this
- You can stop at any time. Book a time to collect your things, and pay your last bill.
- We can end this with 30 days' notice by email.
- If you do not collect your things after that, and do not answer us, we treat them as unpaid storage.

## Changes and law
- If we change this agreement, we ask you to accept the new version in the app.
- The laws of British Columbia apply. Nothing here takes away rights that the law gives you as a consumer.$doc$, true),
('privacy', 1, 'Privacy policy', $doc$This says what Storage.ai knows about you, why, and what you can do about it.

## What we keep
- Your name, email, phone number and pickup address.
- Your things: names, notes, sizes, photos, where they are, and each time they were moved.
- Your bills, sales, credit and payouts.
- The kind of card you saved and its last four digits. Stripe keeps the card number. We never see it.
- What you send us as feedback, and which version of the app sent it.
- If you buy something: your name, email, phone number and order.

## Why
- To pick up, store, sell and return things.
- To bill you, pay you, and refund buyers.
- To tell you what is happening, by email and by notification if you allow it.
- To find and fix problems in the app.

We do not sell your information or use it for advertising.

## Who else sees it
- Our staff and drivers see what they need for the job.
- Photos and notes of a thing you sell are public while it is for sale, in our shop and on the other sites where we list it. Your name and address are never shown.
- Buyers do not learn who you are.
- Companies that run parts of the service for us: Supabase (database and photos), Stripe (payments), Resend (email), Expo, Apple and Google (notifications), Sentry (error reports), and eBay and Facebook (listings).

Our database is in Canada. Some of these companies keep information in other countries, where the laws of those countries apply.

## How long
- We keep your account while you use it.
- When you delete it, we remove your name, contact details, addresses, card, photos and messages.
- We keep bills, sales, payouts and the record of what we stored, without your name on them, for as long as tax and other laws require.
- Stripe keeps its own payment records.
- Our backups can still hold what we removed for up to 30 days. Then those are gone too.

## What you can do
- See and change your details, or ask us for a copy of what we have.
- Turn off notifications in your phone's settings.
- Delete your account in the app, under Account, or on our website at /delete-account.

If you are not happy with our answer, you can go to the Office of the Information and Privacy Commissioner for British Columbia.$doc$, true);
