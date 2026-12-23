-- People can add more emails to their account. Each one is confirmed with a code and gets a copy of
-- what we email to the main one. Signing in stays with the main email, and any confirmed email can
-- become the main one.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.profile_emails (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- One confirmed email belongs to one account.
  email text primary key check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+$' and length(email) <= 254),
  created_at timestamptz not null default now()
);
comment on table public.profile_emails is
  'Confirmed extra emails of an account. The main one, used to sign in, is profiles.email.';
create index profile_emails_profile_idx on public.profile_emails (profile_id);

alter table public.profile_emails enable row level security;
create policy "Read own extra emails; staff and admins read all"
on public.profile_emails for select
to authenticated
using (profile_id = (select auth.uid()) or (select private.is_staff()));
revoke all on public.profile_emails from anon, authenticated;
grant select on public.profile_emails to authenticated;
grant select on public.profile_emails to service_role;

-- Codes that were sent. Kept for a day, to limit how many one person can send.
create table private.email_codes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts integer not null default 0,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
create index email_codes_profile_idx on private.email_codes (profile_id, created_at);
create index email_codes_email_idx on private.email_codes (email, created_at);
alter table private.email_codes enable row level security;
revoke all on private.email_codes from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Add and remove
-- ---------------------------------------------------------------------------
create or replace function public.request_email_code(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.profiles;
  v_email text := lower(trim(p_email));
  v_code text;
begin
  -- Locked, so two requests at once cannot both pass the limits.
  select * into v_me from public.profiles where id = auth.uid() for update;
  if not found or v_me.deleted_at is not null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;
  if v_email = lower(v_me.email) then
    raise exception 'That is already your main email' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profile_emails where email = v_email and profile_id = v_me.id) then
    raise exception 'That email is already on your account' using errcode = 'P0001';
  end if;
  if (select count(*) from public.profile_emails where profile_id = v_me.id) >= 5 then
    raise exception 'You can have 5 extra emails. Remove one first.' using errcode = 'P0001';
  end if;

  delete from private.email_codes where created_at < now() - interval '1 day';
  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));
  if (select count(*) from private.email_codes
      where (profile_id = v_me.id or email = v_email) and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'Too many codes for now. Try again in an hour.' using errcode = 'P0001';
  end if;

  -- 6 digits from a cryptographic source.
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(7), 'hex'))::bit(56)::bigint) % 1000000)::text, 6, '0');
  update private.email_codes set used = true where profile_id = v_me.id and not used;
  insert into private.email_codes (profile_id, email, code_hash)
  values (v_me.id, v_email, extensions.crypt(v_code, extensions.gen_salt('bf')));
  -- Whether the email has an account of its own is only said after the code, to whoever can read it.
  insert into public.emails (to_email, subject, body)
  values (v_email, 'Your STOR.iST code to add this email',
    'Someone asked to add this email to a STOR.iST account. If that was you, enter this code in the app:' || E'\n\n'
    || v_code || E'\n\n'
    || 'The code works for 15 minutes. If it was not you, you can ignore this email.');
  -- Now, instead of at the next minute.
  perform private.call_function('send-emails');
end;
$$;
revoke execute on function public.request_email_code(text) from public, anon;
grant execute on function public.request_email_code(text) to authenticated;

-- Answers 'added', 'wrong' (also when the code is too old) or 'taken'. It does not raise for those:
-- that would undo the count of attempts.
create or replace function public.confirm_email_code(p_email text, p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.profiles;
  v_email text := lower(trim(p_email));
  v_row private.email_codes;
  v_other uuid;
begin
  select * into v_me from public.profiles where id = auth.uid() for update;
  if not found or v_me.deleted_at is not null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v_row from private.email_codes
  where profile_id = v_me.id and email = v_email and not used
    and attempts < 5 and created_at > now() - interval '15 minutes'
  order by created_at desc limit 1 for update;
  if not found then
    return 'wrong';
  end if;
  if v_row.code_hash <> extensions.crypt(trim(coalesce(p_code, '')), v_row.code_hash) then
    update private.email_codes set attempts = attempts + 1 where id = v_row.id;
    return 'wrong';
  end if;
  update private.email_codes set used = true where id = v_row.id;

  -- The same lock as a new sign-up with this email (private.check_auth_email).
  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));
  if exists (select 1 from public.profile_emails where email = v_email) then
    return 'taken';
  end if;
  select id into v_other from auth.users where lower(email) = v_email and id <> v_me.id;
  if found then
    -- Someone typed this email at sign-in but never entered the code: an empty account that nobody
    -- has opened. The person here has shown the email is theirs.
    begin
      delete from auth.users
      where id = v_other and email_confirmed_at is null and last_sign_in_at is null;
      if not found then
        return 'taken';
      end if;
    exception when foreign_key_violation then
      return 'taken';
    end;
  end if;

  -- Before the row exists, so this goes to the emails that were on the account already.
  if v_me.email is not null then
    insert into public.emails (to_email, to_name, subject, body)
    values (v_me.email, v_me.full_name, 'An email was added to your account',
      v_email || ' was added to your STOR.iST account. It now gets a copy of your bills and notices.' || E'\n\n'
      || 'If this was not you, tell us right away: {{site}}/contact');
  end if;
  insert into public.profile_emails (profile_id, email) values (v_me.id, v_email);
  return 'added';
end;
$$;
revoke execute on function public.confirm_email_code(text, text) from public, anon;
grant execute on function public.confirm_email_code(text, text) to authenticated;

create or replace function public.remove_email(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.profile_emails where profile_id = auth.uid() and email = lower(trim(p_email));
end;
$$;
revoke execute on function public.remove_email(text) from public, anon;
grant execute on function public.remove_email(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The sign-in email and the profile stay the same
-- ---------------------------------------------------------------------------
-- An extra email cannot open a second, empty account by signing in with it.
create or replace function private.check_auth_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(lower(new.email), 0));
  if exists (select 1 from public.profile_emails where email = lower(new.email) and profile_id <> new.id) then
    raise exception 'That email is an extra email of another account' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_auth_email() from public, anon, authenticated;
create trigger check_auth_email
before insert or update of email on auth.users
for each row execute function private.check_auth_email();

-- A new main email: the old one stays on the account as an extra, and is told.
create or replace function private.main_email_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_who public.profiles;
begin
  select * into v_who from public.profiles where id = new.id for update;
  -- Deleting an account also changes this email, to something unreadable.
  if not found or v_who.deleted_at is not null or new.deleted_at is not null or new.email is null then
    return new;
  end if;
  delete from public.profile_emails where profile_id = new.id and email = lower(new.email);
  update public.profiles set email = lower(new.email) where id = new.id;
  if v_who.email is not null and lower(v_who.email) <> lower(new.email) then
    insert into public.profile_emails (profile_id, email) values (new.id, lower(v_who.email))
    on conflict (email) do nothing;
    insert into public.emails (to_email, to_name, subject, body)
    values (lower(v_who.email), v_who.full_name, 'Your main email was changed',
      'You now sign in to STOR.iST with ' || lower(new.email) || '. This email still gets a copy of your bills and notices.'
      || E'\n\n' || 'If this was not you, tell us right away: {{site}}/contact');
  end if;
  return new;
end;
$$;
revoke execute on function private.main_email_changed() from public, anon, authenticated;
create trigger main_email_changed
after update of email on auth.users
for each row when (new.email is distinct from old.email)
execute function private.main_email_changed();

-- ---------------------------------------------------------------------------
-- 4. Copies: whatever is emailed to the main email also goes to the extra ones
-- ---------------------------------------------------------------------------
create or replace function private.copy_email_to_extras()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An extra email is never anyone's main one, so a copy makes no more copies.
  insert into public.emails (to_email, to_name, subject, body, order_id)
  select x.email, new.to_name, new.subject, new.body, new.order_id
  from public.profiles p join public.profile_emails x on x.profile_id = p.id
  where lower(p.email) = lower(new.to_email);
  return new;
end;
$$;
revoke execute on function private.copy_email_to_extras() from public, anon, authenticated;
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));
create trigger emails_copy_to_extras
after insert on public.emails
for each row execute function private.copy_email_to_extras();

-- ---------------------------------------------------------------------------
-- 5. Deleting an account takes the extra emails too. The rest is unchanged.
-- ---------------------------------------------------------------------------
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
  delete from public.emails where lower(to_email) in (
    select email from public.profile_emails where profile_id = p_customer_id);
  delete from public.profile_emails where profile_id = p_customer_id;
  delete from private.email_codes where profile_id = p_customer_id;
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
