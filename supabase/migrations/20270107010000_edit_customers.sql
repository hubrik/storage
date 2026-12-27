-- Admins edit customers in the back office. Names and phones already go through row security, and the
-- main email through the change-main-email function. This takes an extra email off, for one that is
-- wrong: it would keep getting copies of the customer's bills.
create or replace function public.remove_customer_email(p_customer_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if not exists (select 1 from public.profiles where id = p_customer_id and role = 'customer') then
    raise exception 'That is not a customer' using errcode = '22023';
  end if;
  delete from public.profile_emails where profile_id = p_customer_id and email = lower(trim(p_email));
end;
$$;
revoke execute on function public.remove_customer_email(uuid, text) from public, anon;
grant execute on function public.remove_customer_email(uuid, text) to authenticated;
