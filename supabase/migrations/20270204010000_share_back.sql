-- Someone on a team can let the person who started it see their own things too, without an invitation:
-- the two already know each other. It is the same seat as after an invitation, the other way around, so
-- it shows under their own team, where they change it or stop it.
create function public.share_back(p_team_id uuid, p_role public.team_role)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.profiles;
  v_holder public.profiles;
  v_id uuid;
begin
  -- Locked, so two requests at once cannot both pass the limit.
  select * into v_me from public.profiles where id = auth.uid() for update;
  if not found or v_me.deleted_at is not null or v_me.role <> 'customer' then
    raise exception 'Only customers have a team' using errcode = '42501';
  end if;
  if p_role is null then
    raise exception 'Choose what they can do' using errcode = 'P0001';
  end if;
  select o.* into v_holder from public.team_members m join public.profiles o on o.id = m.owner_id
  where m.id = p_team_id and m.member_id = v_me.id and m.removed_at is null and o.deleted_at is null;
  if not found then
    raise exception 'You are not on that team' using errcode = 'P0002';
  end if;

  -- Already there with less, or invited and still to answer. Never a second seat.
  select m.id into v_id from public.team_members m
  where m.owner_id = v_me.id and m.removed_at is null
    and (m.member_id = v_holder.id or (m.member_id is null and (m.email = lower(v_holder.email)
      or m.email in (select e.email from public.profile_emails e where e.profile_id = v_holder.id))))
  order by m.member_id nulls last limit 1;
  if found then
    update public.team_members set role = p_role, everything = true, member_id = v_holder.id,
      joined_at = coalesce(joined_at, now())
    where id = v_id;
    perform private.set_team_spaces(v_id, v_me.id, null);
    return v_id;
  end if;

  if (select count(*) from public.team_members where owner_id = v_me.id and removed_at is null) >= 10 then
    raise exception 'A team can have 10 people. Remove one first.' using errcode = 'P0001';
  end if;
  insert into public.team_members (owner_id, email, member_id, role, everything, joined_at)
  values (v_me.id, lower(v_holder.email), v_holder.id, p_role, true, now())
  returning id into v_id;
  return v_id;
end;
$$;

-- Of the teams the caller is on: those whose holder sees everything of theirs.
create function public.teams_i_share_with()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.team_members m
  join public.team_members back on back.owner_id = m.member_id and back.member_id = m.owner_id
  where m.member_id = auth.uid() and m.removed_at is null and back.removed_at is null and back.everything;
$$;

revoke execute on function public.share_back(uuid, public.team_role), public.teams_i_share_with() from public, anon;
grant execute on function public.share_back(uuid, public.team_role), public.teams_i_share_with() to authenticated;
