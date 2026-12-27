-- How often someone can ask the AI about their things: a daily limit an admin sets for everyone,
-- and people without one. Before this it was 30 a day, fixed in the function.
alter table public.settings
  add column ai_suggestions_per_day integer not null default 100 check (ai_suggestions_per_day between 1 and 10000);
comment on column public.settings.ai_suggestions_per_day is
  'How many times a day one person can ask for a suggestion from the photo.';
grant update (ai_suggestions_per_day) on public.settings to authenticated;

alter table public.profiles add column ai_unlimited boolean not null default false;
comment on column public.profiles.ai_unlimited is
  'No daily limit on suggestions and lists from photos. Set by an admin.';

create function public.set_ai_unlimited(p_customer_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.profiles set ai_unlimited = p_on
  where id = p_customer_id and role = 'customer' and deleted_at is null;
  if not found then
    raise exception 'No such customer' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.set_ai_unlimited(uuid, boolean) from public, anon;
grant execute on function public.set_ai_unlimited(uuid, boolean) to authenticated;
