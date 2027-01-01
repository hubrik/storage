-- What only the person does themselves, the exact shape of a photo's path, and no passwords from
-- signing up.

-- A customer's own AI looks after things and places. Letting someone into the account, where its
-- emails go, getting paid and agreeing to the terms are for the person. This is on the tables, so
-- that it holds however a row gets there. Taking someone off is still fine.
create function private.only_the_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.jwt() ->> 'client_id' is not null then
    raise exception 'Only you can do this yourself, in the app or on stor.ist' using errcode = '42501', hint = 'only_the_person';
  end if;
  return new;
end;
$$;
revoke execute on function private.only_the_person() from public, anon, authenticated;

create trigger only_the_person before insert or update of owner_id, member_id, email, role, everything, joined_at
  on public.team_members for each row execute function private.only_the_person();
create trigger only_the_person before insert on private.email_codes
  for each row execute function private.only_the_person();
create trigger only_the_person before insert on public.profile_emails
  for each row execute function private.only_the_person();
create trigger only_the_person before insert on public.payouts
  for each row execute function private.only_the_person();
create trigger only_the_person before insert on public.agreement_acceptances
  for each row execute function private.only_the_person();
create trigger only_the_person before insert on public.host_helpers
  for each row execute function private.only_the_person();

-- A photo is one file in the folder of its thing.
alter table public.item_photos add constraint item_photos_in_own_folder
  check (starts_with(storage_path, item_id::text || '/')
    and substr(storage_path, 38) ~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$');

-- We sign people in with a code by email. A password typed while signing up was typed before anyone
-- showed that the email is theirs, so it is gone once they do. Accounts that we make ourselves, in
-- Supabase or with the service key, are confirmed without an email and keep theirs.
create function private.forget_sign_up_password()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.encrypted_password := '';
  return new;
end;
$$;
revoke execute on function private.forget_sign_up_password() from public, anon, authenticated;
create trigger forget_sign_up_password
before update of email_confirmed_at on auth.users
for each row
when (old.email_confirmed_at is null and new.email_confirmed_at is not null and old.confirmation_sent_at is not null)
execute function private.forget_sign_up_password();
