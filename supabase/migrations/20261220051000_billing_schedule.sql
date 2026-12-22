-- Phase 5: scheduled jobs.
--   statements-monthly  1st of the month, 01:00 at the unit: make last month's statements (SQL only)
--   charge-statements   daily, 09:00 at the unit: charge bills that are due (edge function)
--   send-notifications  every minute: send queued push notifications (edge function)
-- The two edge-function jobs read the project URL and the secret key from Vault
-- (names: project_url, service_key). Without them they do nothing; set them once per
-- environment, see docs/decisions.md.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
-- The job's requests (with the service key in their headers) wait in net.http_request_queue.
-- Clients never use pg_net.
revoke usage on schema net from anon, authenticated;

-- A scheduled job (pg_cron, no signed-in user) counts as the service, like a call with the
-- service key. Requests through the API always carry a role, so they never match the second case.
create or replace function private.is_service()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}') = '{}'
          and coalesce(current_setting('role', true), 'none') in ('none', 'postgres')
          and session_user = 'postgres')
$$;
revoke execute on function private.is_service() from public, anon, authenticated;

-- POST to one of our edge functions with the service key. Returns the pg_net request id,
-- or null when the Vault secrets are not set.
create or replace function private.call_function(p_name text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_key';
  if v_url is null or v_key is null then
    return null;
  end if;
  return net.http_post(
    url := rtrim(v_url, '/') || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function private.call_function(text) from public, anon, authenticated;

-- Times are UTC: 09:00 UTC is 01:00 or 02:00 at the unit, after the month has ended there.
select cron.schedule('statements-monthly', '0 9 1 * *', $$ select public.run_statements() $$);
select cron.schedule('charge-statements', '0 17 * * *', $$ select private.call_function('charge-statements') $$);
select cron.schedule('send-notifications', '* * * * *', $$ select private.call_function('send-notifications') $$);
