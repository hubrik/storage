-- A customer on the Unlimited plan connects their own AI, such as Claude or ChatGPT. The AI signs in
-- with OAuth and gets a token for that customer, which row level security treats like any other.
-- Such a token names the app in `client_id`. Here is what more is asked of it, on every request:
-- the customer still has the plan, and has not disconnected the app.

-- 'ok', 'ended' (disconnected, or signed out) or 'needs_plan'. The team cannot connect an AI: it
-- would go around their second sign-in step.
create function private.ai_access(p_user uuid, p_session uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user) then 'ended'
    when not exists (select 1 from public.profiles p where p.id = p_user and p.role = 'customer') then 'needs_plan'
    when not private.has_unlimited_home(p_user) then 'needs_plan'
    else 'ok'
  end;
$$;
revoke execute on function private.ai_access(uuid, uuid) from public, anon, authenticated;

-- How the AI that is asking stands. Null when it is no AI but the person, in our app or website.
create function private.my_ai_access()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when auth.jwt() ->> 'client_id' is not null
    then private.ai_access(auth.uid(), (auth.jwt() ->> 'session_id')::uuid) end;
$$;
revoke execute on function private.my_ai_access() from public, anon;
grant execute on function private.my_ai_access() to authenticated;

-- PostgREST runs this before every request to the API, whoever asks.
create function private.check_request()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_access text := private.my_ai_access();
begin
  if v_access = 'ended' then
    raise exception 'This AI is not connected any more. Connect it again.' using errcode = 'PT401', hint = 'ai_ended';
  elsif v_access = 'needs_plan' then
    raise exception 'Using your own AI is part of the Unlimited plan.' using errcode = 'PT403', hint = 'ai_needs_plan';
  end if;
end;
$$;
revoke execute on function private.check_request() from public;
grant execute on function private.check_request() to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'private.check_request';
notify pgrst, 'reload config';

-- Files do not go through PostgREST.
create policy "An AI needs the plan" on storage.objects as restrictive for all to authenticated
  using (coalesce((select private.my_ai_access()), 'ok') = 'ok')
  with check (coalesce((select private.my_ai_access()), 'ok') = 'ok');

-- For edge functions, which act with the service key: they say who asked.
create function public.ai_access(p_user uuid, p_session uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.ai_access(p_user, p_session);
$$;
revoke execute on function public.ai_access(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_access(uuid, uuid) to service_role;
