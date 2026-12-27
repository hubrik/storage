-- A second sign-in step for the team: a code from an authenticator app, after the emailed one.
-- Supabase Auth keeps the authenticators (auth.mfa_factors) and marks a session that passed as aal2.
-- Anyone who has set one up must use it. An admin can make everyone set one up (settings). Until the
-- step is done, a team member has no more access than a stranger: the role checks below say no, and
-- every policy and function goes through them.

alter table public.settings add column second_step_required boolean not null default false;
comment on column public.settings.second_step_required is
  'Everyone on the team must use an authenticator app. People who have one use it either way.';

grant update (second_step_required) on public.settings to authenticated; -- the policy lets only admins

-- none: a customer. done: passed. enter: has one, and has not given its code. set_up: must set one up.
-- offered: has none, and may go on without.
create function private.second_step(p_user uuid, p_aal text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p.role = 'customer' then 'none'
    when f.has_one and coalesce(p_aal, '') = 'aal2' then 'done'
    when f.has_one then 'enter'
    when (select second_step_required from public.settings) then 'set_up'
    else 'offered'
  end
  from public.profiles p,
    lateral (select exists (
      select 1 from auth.mfa_factors m where m.user_id = p.id and m.status = 'verified'
    ) as has_one) f
  where p.id = p_user;
$$;
revoke execute on function private.second_step(uuid, text) from public, anon, authenticated;

create function private.second_step_done()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.second_step(auth.uid(), auth.jwt() ->> 'aal') in ('none', 'done', 'offered'), false);
$$;
revoke execute on function private.second_step_done() from public, anon;
grant execute on function private.second_step_done() to authenticated;

-- For the apps, to know which screen to show.
create function public.my_second_step()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.second_step(auth.uid(), auth.jwt() ->> 'aal');
$$;
revoke execute on function public.my_second_step() from public, anon;
grant execute on function public.my_second_step() to authenticated;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() = 'admin', false) and private.second_step_done();
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() in ('staff', 'admin'), false) and private.second_step_done();
$$;

create or replace function private.is_driver()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.user_role() = 'driver', false) and private.second_step_done();
$$;

-- PT401 answers as "401, sign in", so the staff app keeps what it has queued and sends it after the code.
create function private.require_second_step()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.second_step_done() then
    raise exception 'Enter the code from your authenticator app first' using errcode = 'PT401', hint = 'second_step';
  end if;
end;
$$;
revoke execute on function private.require_second_step() from public, anon, authenticated;

create or replace function private.require_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  if not private.is_staff() then
    raise exception 'Only staff can do this' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  if not private.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.require_self_or_admin(p_profile_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_second_step();
  if auth.uid() is null or (p_profile_id is distinct from auth.uid() and not private.is_admin()) then
    raise exception 'You can only see your own' using errcode = '42501';
  end if;
end;
$$;

-- Someone's own staff record, hours and pay wait for the second step too.
create policy "After the second step" on public.staff_members as restrictive for all to authenticated
  using ((select private.second_step_done())) with check ((select private.second_step_done()));
create policy "After the second step" on public.staff_shifts as restrictive for all to authenticated
  using ((select private.second_step_done())) with check ((select private.second_step_done()));
create policy "After the second step" on public.staff_pay as restrictive for all to authenticated
  using ((select private.second_step_done())) with check ((select private.second_step_done()));
create policy "After the second step" on public.staff_pay_rates as restrictive for all to authenticated
  using ((select private.second_step_done())) with check ((select private.second_step_done()));

-- Whoever makes it required has to have passed it, so nobody shuts themselves out by accident.
create function private.check_second_step_setting()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and private.second_step(auth.uid(), auth.jwt() ->> 'aal') is distinct from 'done' then
    raise exception 'Set up your own second sign-in step first' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_second_step_setting() from public, anon, authenticated;
create trigger settings_check_second_step
  before update of second_step_required on public.settings
  for each row when (new.second_step_required and not old.second_step_required)
  execute function private.check_second_step_setting();
