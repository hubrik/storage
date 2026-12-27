-- We ask before a customer's things go to an AI service, and they can change their answer any time.
-- Apple asks this of apps (guideline 5.1.2(i)).

alter table public.profiles
  add column ai_allowed boolean,
  add column ai_answered_at timestamptz;
comment on column public.profiles.ai_allowed is
  'May we send the names and photos of their things to an AI service? Null: not asked yet, so no.';

create function public.set_ai_allowed(p_allowed boolean)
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
  if p_allowed is null then
    raise exception 'Say yes or no' using errcode = '22023';
  end if;
  update public.profiles set ai_allowed = p_allowed, ai_answered_at = now() where id = auth.uid();
end;
$$;
revoke execute on function public.set_ai_allowed(boolean) from public, anon;
grant execute on function public.set_ai_allowed(boolean) to authenticated;

create function private.ai_allowed(p_person_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select ai_allowed from public.profiles where id = p_person_id), false);
$$;
revoke execute on function private.ai_allowed(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The jobs: only things of people who said yes. The rest stays in line, for when they do.
-- ---------------------------------------------------------------------------

create or replace function public.take_estimates(p_max integer)
returns table (
  item_id uuid, asked uuid, title text, brand text, model text,
  size public.size_category, condition public.item_condition, condition_note text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Nothing to go on, or no longer the owner's: not waited for.
  delete from private.estimate_queue q using public.items i
  where i.id = q.item_id and q.not_before <= now()
    and (nullif(trim(i.title), '') is null or i.removed_at is not null
      or i.status in ('sold', 'handed_over', 'returned'));
  return query
  with due as (
    select q.item_id from private.estimate_queue q join public.items i on i.id = q.item_id
    where q.not_before <= now() and q.tries < 6 and private.ai_allowed(i.owner_id)
    order by q.not_before limit least(p_max, 100)
    for update of q skip locked
  ), taken as (
    update private.estimate_queue q
    set tries = q.tries + 1, not_before = now() + interval '5 minutes' * power(3, q.tries)
    from due where q.item_id = due.item_id
    returning q.item_id, q.asked
  )
  select t.item_id, t.asked, i.title, i.brand, i.model, i.size_category, i.condition, i.condition_note
  from taken t join public.items i on i.id = t.item_id;
end;
$$;

create or replace function public.take_sorting(p_names integer, p_photos integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_step text;
  v_things jsonb;
begin
  if not private.is_service() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- No answer after all those tries: a person decides.
  update public.items i set sort_guesses = q.guesses
  from private.sort_queue q
  where q.item_id = i.id and q.tries >= 6 and q.not_before <= now()
    and i.category is null and i.category_by is null and i.removed_at is null
    and i.status not in ('sold', 'handed_over', 'returned');
  -- Those, nothing to go on, no longer the owner's, or sorted by a person meanwhile.
  delete from private.sort_queue q using public.items i
  where i.id = q.item_id and q.not_before <= now()
    and (q.tries >= 6 or i.removed_at is not null or i.category_by = 'person' or i.listed_at is not null
      or i.status in ('sold', 'handed_over', 'returned')
      or (nullif(trim(i.title), '') is null and private.sort_photo(i.id) is null));

  select i.owner_id, case when nullif(trim(i.title), '') is null then 'photo' else q.step end
  into v_owner, v_step
  from private.sort_queue q join public.items i on i.id = q.item_id
  where q.not_before <= now() and private.ai_allowed(i.owner_id)
  order by q.not_before, q.item_id limit 1;
  if v_owner is null then
    return null;
  end if;

  with due as (
    select q.item_id from private.sort_queue q join public.items i on i.id = q.item_id
    where q.not_before <= now() and i.owner_id = v_owner
      and v_step = case when nullif(trim(i.title), '') is null then 'photo' else q.step end
    order by q.not_before, q.item_id
    limit case v_step when 'name' then least(p_names, 100) else least(p_photos, 20) end
    for update of q skip locked
  ), taken as (
    update private.sort_queue q
    set tries = q.tries + 1, step = v_step, not_before = now() + interval '5 minutes' * power(3, q.tries)
    from due where q.item_id = due.item_id
    returning q.item_id, q.asked
  )
  select jsonb_agg(jsonb_build_object('item_id', t.item_id, 'asked', t.asked, 'title', i.title,
    'brand', i.brand, 'model', i.model, 'size', i.size_category,
    'photo', case v_step when 'photo' then private.sort_photo(i.id) end) order by i.created_at, i.id)
  into v_things
  from taken t join public.items i on i.id = t.item_id;

  return jsonb_build_object('step', v_step, 'things', coalesce(v_things, '[]'), 'examples', (
    select coalesce(jsonb_agg(to_jsonb(e)), '[]') from (
      select title, brand, category, kind from public.items
      where owner_id = v_owner and category_by = 'person' and category is not null
        and nullif(trim(title), '') is not null
      order by category_at desc nulls last limit 20) e));
end;
$$;

select cron.schedule('estimate-values', '* * * * *', $$
  select private.call_function('estimate-values')
  where (select pickup_photo_lists from public.settings)
    and exists (
      select 1 from private.estimate_queue q join public.items i on i.id = q.item_id
      where q.not_before <= now() and q.tries < 6 and private.ai_allowed(i.owner_id))
$$);
select cron.schedule('sort-things', '* * * * *', $$
  select private.call_function('sort-things')
  where (select pickup_photo_lists from public.settings)
    and exists (
      select 1 from private.sort_queue q join public.items i on i.id = q.item_id
      where q.not_before <= now() and private.ai_allowed(i.owner_id))
$$);

-- ---------------------------------------------------------------------------
-- What people see and ask for
-- ---------------------------------------------------------------------------

-- "ask" is new: it is their own list, and they have not said yes or no yet.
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
    and (select ai_allowed is null from public.profiles where id = p_owner_id);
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

create or replace function public.sort_my_things(p_owner_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not coalesce(private.sorts_for(p_owner_id), false) then
    raise exception 'Those are not your things' using errcode = '42501';
  end if;
  if not (select pickup_photo_lists from public.settings) then
    raise exception 'Sorting is switched off for now' using errcode = '22023';
  end if;
  -- The owner, and the one who asks for them.
  if not private.ai_allowed(p_owner_id) then
    raise exception '%', case when p_owner_id = auth.uid() then 'AI is off. You can turn it on under Account.'
      else 'The owner has not turned AI on for their things.' end using errcode = '42501';
  end if;
  if not private.ai_allowed(auth.uid()) then
    raise exception 'AI is off. You can turn it on under Account.' using errcode = '42501';
  end if;
  -- Each time costs money, so there is a daily limit, except for people an admin lifted it for.
  if not (select ai_unlimited from public.profiles where id = p_owner_id)
     and private.rate_limited('sort:' || p_owner_id, 10, interval '1 day') then
    raise exception 'That is all the sorting for today. Try again tomorrow.' using errcode = '54000';
  end if;
  perform private.ask_sort(i.id, interval '0') from public.items i
  where i.owner_id = p_owner_id and i.category is null and i.category_by is null and i.sort_guesses is null
    and i.removed_at is null and i.status not in ('sold', 'handed_over', 'returned');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

update public.legal_documents
set body = replace(body,
  'We also send the names of your things, without your name, to estimate what they are worth. Anthropic may keep what we send for up to 30 days.',
  'We also send the names of your things, and a photo when a name is not enough, without your name, to sort them and to estimate what they are worth. Anthropic may keep what we send for up to 30 days. The app and the website ask you before they send anything, and you can turn this off under Account.')
where kind = 'privacy' and draft;
