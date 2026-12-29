-- Three separate choices about AI, where there was one question for everything:
--   ai_allowed  when they ask: suggestions from a photo
--   ai_auto     by itself: sorting and estimated values
--   ai_team     our drivers and staff photograph what they hand over
-- Null is not asked yet, which counts as a no.
alter table public.profiles
  add column ai_auto boolean,
  add column ai_team boolean;
comment on column public.profiles.ai_allowed is
  'May photos go to an AI service when they ask for suggestions? Null: not asked yet, so no.';
comment on column public.profiles.ai_auto is
  'May names and photos go to an AI service by themselves, to sort and price things? Null: not asked yet, so no.';
comment on column public.profiles.ai_team is
  'May our drivers and staff send photos of their things to an AI service? Null: not asked yet, so no.';
grant select (ai_auto, ai_team) on public.profiles to authenticated;

-- The one question they answered named sorting and values, so that answer stands for both. It did
-- not name our drivers: only a no carries over.
update public.profiles
set ai_auto = ai_allowed, ai_team = case when ai_allowed = false then false end
where ai_allowed is not null;

-- What is left out (null) stays as it was.
create function public.set_ai_choices(
  p_suggest boolean default null,
  p_auto boolean default null,
  p_team boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  -- Only the person says yes, never an AI for them.
  if private.my_ai_access() is not null then
    raise exception 'Only you can change this yourself, under Account' using errcode = '42501';
  end if;
  if coalesce(p_suggest, p_auto, p_team) is null then
    raise exception 'Say yes or no' using errcode = '22023';
  end if;
  update public.profiles
  set ai_allowed = coalesce(p_suggest, ai_allowed), ai_auto = coalesce(p_auto, ai_auto),
    ai_team = coalesce(p_team, ai_team), ai_answered_at = now()
  where id = auth.uid();
end;
$$;
revoke execute on function public.set_ai_choices(boolean, boolean, boolean) from public, anon;
grant execute on function public.set_ai_choices(boolean, boolean, boolean) to authenticated;

-- Apps already on phones still ask the one question, about suggestions, sorting and values.
create or replace function public.set_ai_allowed(p_allowed boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.set_ai_choices(p_allowed, p_allowed, case when p_allowed then null else p_allowed end);
end;
$$;

-- Used by the two jobs and by sorting on request, so it is about what happens by itself.
create or replace function private.ai_allowed(p_person_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select ai_auto from public.profiles where id = p_person_id), false);
$$;
comment on function private.ai_allowed(uuid) is
  'Whether AI may sort and price their things (profiles.ai_auto). For suggestions and for our team, see functions/_shared/ai-allowed.ts.';

-- As before, and it asks when they have not chosen about sorting.
create or replace function public.my_sorting(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_on boolean;
  v_ask boolean;
  v_sort private.sorts;
begin
  select pickup_photo_lists into v_on from public.settings;
  if not coalesce(private.sorts_for(p_owner_id), false) then
    return jsonb_build_object('on', false, 'waiting', 0, 'sort_id', null, 'sorted_at', null, 'ask', false);
  end if;
  v_ask := v_on and p_owner_id = auth.uid()
    and (select ai_auto is null from public.profiles where id = p_owner_id);
  v_on := v_on and private.ai_allowed(p_owner_id);
  select * into v_sort from private.sorts
  where owner_id = p_owner_id and closed_at is null order by last_at desc limit 1;
  return jsonb_build_object('on', v_on,
    'waiting', case when v_on then (
      select count(*) from private.sort_queue q join public.items i on i.id = q.item_id
      where i.owner_id = p_owner_id and i.removed_at is null and i.category is null and i.category_by is null
        and i.status not in ('sold', 'handed_over', 'returned')) else 0 end,
    'sort_id', v_sort.id, 'sorted_at', v_sort.last_at, 'ask', v_ask);
end;
$$;
