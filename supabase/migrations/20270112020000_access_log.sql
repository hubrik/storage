-- Who on the team opened a customer's details, and who changed someone's access. Only admins read it,
-- and nobody changes or removes a line.
create type public.access_action as enum
  ('customer_opened', 'customer_found', 'sites_changed', 'second_step_reset');

create table public.access_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles (id),
  subject_id uuid not null references public.profiles (id),
  action public.access_action not null,
  note text,
  created_at timestamptz not null default now()
);
comment on table public.access_log is
  'actor_id looked at, or changed the access of, subject_id. Written by functions only.';
create index access_log_newest on public.access_log (created_at desc);
create index access_log_subject on public.access_log (subject_id, created_at desc);
create index access_log_actor on public.access_log (actor_id, created_at desc);

alter table public.access_log enable row level security;
revoke all on public.access_log from anon, authenticated;
grant select on public.access_log to authenticated;
create policy "Admins read the access log" on public.access_log for select to authenticated
  using ((select private.is_admin()));
create trigger access_log_append_only before update or delete on public.access_log
  for each row execute function private.forbid_change();

-- Opening the same customer again within ten minutes is one visit.
create function private.log_access(p_actor uuid, p_subject uuid, p_action public.access_action, p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.access_log (actor_id, subject_id, action, note)
  select p_actor, p_subject, p_action, p_note
  where p_action in ('sites_changed', 'second_step_reset') or not exists (
    select 1 from public.access_log l
    where l.actor_id = p_actor and l.subject_id = p_subject and l.action = p_action
      and l.created_at > now() - interval '10 minutes'
  );
$$;
revoke execute on function private.log_access(uuid, uuid, public.access_action, text) from public, anon, authenticated;

-- For edge functions, which act with the service key: they say who asked.
create function public.log_customer_found(p_actor uuid, p_customer uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.log_access(p_actor, p_customer, 'customer_found');
$$;
revoke execute on function public.log_customer_found(uuid, uuid) from public, anon, authenticated;
grant execute on function public.log_customer_found(uuid, uuid) to service_role;

-- When a phone with someone's authenticator is lost. They are signed out everywhere, and set up a new
-- one if it is required.
create function public.reset_second_step(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_profile_id = auth.uid() then
    raise exception 'Change your own under Second sign-in step' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id and role <> 'customer') then
    raise exception 'This person is not on the team' using errcode = 'P0002';
  end if;
  delete from auth.mfa_factors where user_id = p_profile_id;
  delete from auth.sessions where user_id = p_profile_id;
  perform private.log_access(auth.uid(), p_profile_id, 'second_step_reset');
end;
$$;
revoke execute on function public.reset_second_step(uuid) from public, anon;
grant execute on function public.reset_second_step(uuid) to authenticated;

-- For the staff pages: who has an authenticator.
create function public.team_second_steps()
returns table (profile_id uuid, has_one boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return query
    select p.id, exists (select 1 from auth.mfa_factors m where m.user_id = p.id and m.status = 'verified')
    from public.profiles p where p.role <> 'customer';
end;
$$;
revoke execute on function public.team_second_steps() from public, anon;
grant execute on function public.team_second_steps() to authenticated;
