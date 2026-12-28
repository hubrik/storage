-- Someone who has not given a name yet is shown by their email, not as "Someone". Only people on a
-- team together, or invited to one, see it, and those see each other's email in the list of the team.
create function private.name_or_email(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(trim(p.full_name), ''), case when p.deleted_at is null then nullif(trim(p.email), '') end, 'Someone')
  from public.profiles p where p.id = p_profile_id;
$$;
revoke execute on function private.name_or_email(uuid) from public, anon, authenticated;

-- "The Millers", "Rik's team", "Rik Miller". Null: the caller's own.
create or replace function private.whose(p_owner_id uuid, p_shared boolean)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_shared then coalesce(p.team_name, case when p.id = auth.uid() then 'My team'
      else split_part(private.name_or_email(p.id), ' ', 1) || '’s team' end)
    when p.id = auth.uid() then null
    else private.name_or_email(p.id) end
  from public.profiles p where p.id = p_owner_id;
$$;

create or replace function public.teams_i_am_on()
returns table (id uuid, owner_id uuid, owner_name text, role public.team_role, everything boolean, joined boolean,
  team_name text, shared boolean, own boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.owner_id, private.name_or_email(o.id), m.role, m.everything,
    m.joined_at is not null, o.team_name,
    exists (select 1 from public.locations l where l.owner_id = o.id and l.shared and l.removed_at is null)
      or exists (select 1 from public.items i where i.owner_id = o.id and i.shared and i.removed_at is null
        and i.status not in ('handed_over', 'returned')),
    m.everything or exists (select 1 from public.team_member_spaces s join public.locations l on l.id = s.location_id
      where s.team_member_id = m.id and not l.shared)
  from public.team_members m join public.profiles o on o.id = m.owner_id
  where m.removed_at is null and private.user_role() = 'customer' and m.owner_id <> auth.uid()
    and (m.member_id = auth.uid() or (m.member_id is null and m.email in (
      select lower(p.email) from public.profiles p where p.id = auth.uid()
      union select e.email from public.profile_emails e where e.profile_id = auth.uid())))
  order by m.invited_at;
$$;
