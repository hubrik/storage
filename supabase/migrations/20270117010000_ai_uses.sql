-- What the AI is used for and what it costs us: one line for every answer, so that prices for it can
-- be based on real numbers. Only admins read it, and nobody changes or removes a line.
create type public.ai_use_kind as enum
  ('suggestion', 'photo_list', 'photo_of_one', 'price', 'sorting');

create table public.ai_uses (
  id bigint generated always as identity primary key,
  kind public.ai_use_kind not null,
  asked_by uuid references public.profiles (id),
  owner_id uuid references public.profiles (id),
  model text not null,
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  cost_usd_micros bigint check (cost_usd_micros >= 0),
  created_at timestamptz not null default now()
);
comment on table public.ai_uses is 'One line for each answer from the AI. Written by edge functions only.';
comment on column public.ai_uses.asked_by is 'Who tapped the button. Null when a scheduled job asked.';
comment on column public.ai_uses.owner_id is
  'Whose things it was about. Null when they belong to several people, or to nobody known yet.';
comment on column public.ai_uses.cost_usd_micros is
  'In millionths of a US dollar, as we are billed. Null when the price of the model is not known.';
create index ai_uses_newest on public.ai_uses (created_at desc);

alter table public.ai_uses enable row level security;
revoke all on public.ai_uses from anon, authenticated;
grant select on public.ai_uses to authenticated;
grant insert on public.ai_uses to service_role;
create policy "Admins read what the AI is used for" on public.ai_uses for select to authenticated
  using ((select private.is_admin()));
create trigger ai_uses_append_only before update or delete on public.ai_uses
  for each row execute function private.forbid_change();

-- Whose place a customer is most likely adding to: their own, or else that of the one person whose
-- things they manage. The photo is sent before anything is saved, so this is as close as it gets.
create function public.own_places_owner(p_person_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owners uuid[];
begin
  if not private.is_service() then
    raise exception 'Only the server asks this' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles where id = p_person_id and own_places and deleted_at is null) then
    return p_person_id;
  end if;
  select array_agg(p.id) into v_owners
  from public.team_members m join public.profiles p on p.id = m.owner_id
  where m.member_id = p_person_id and m.removed_at is null and m.role = 'manage'
    and p.own_places and p.deleted_at is null;
  return case when cardinality(v_owners) = 1 then v_owners[1] end;
end;
$$;
revoke execute on function public.own_places_owner(uuid) from public, anon, authenticated;
grant execute on function public.own_places_owner(uuid) to service_role;

-- One month for the back office, by what it was for and by whose things it was about. "asked" is what
-- customers and their teams asked for themselves, which leaves out our staff and the scheduled jobs.
create function public.ai_use_totals(p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month timestamp := date_trunc('month', p_month::timestamp);
begin
  perform private.require_admin();
  return (
    with uses as (
      select u.kind, u.owner_id, u.cost_usd_micros as cost, coalesce(a.role = 'customer', false) as asked
      from public.ai_uses u left join public.profiles a on a.id = u.asked_by
      where u.created_at >= v_month at time zone 'America/Vancouver'
        and u.created_at < (v_month + interval '1 month') at time zone 'America/Vancouver'
    ), kinds as (
      select kind, count(*) as uses, coalesce(sum(cost), 0) as cost from uses group by kind
    ), owners as (
      select u.owner_id, coalesce(p.full_name, p.email) as name,
        count(*) filter (where u.asked) as asked, coalesce(sum(u.cost) filter (where u.asked), 0) as asked_cost,
        count(*) as uses, coalesce(sum(u.cost), 0) as cost
      from uses u left join public.profiles p on p.id = u.owner_id
      group by u.owner_id, p.full_name, p.email
    )
    select jsonb_build_object(
      'kinds', (select coalesce(jsonb_agg(to_jsonb(k) order by k.cost desc, k.kind), '[]') from kinds k),
      'owners', (select coalesce(jsonb_agg(to_jsonb(o) order by o.cost desc, o.owner_id), '[]') from owners o),
      'unpriced', (select count(*) from uses where cost is null))
  );
end;
$$;
revoke execute on function public.ai_use_totals(date) from public, anon;
grant execute on function public.ai_use_totals(date) to authenticated;
