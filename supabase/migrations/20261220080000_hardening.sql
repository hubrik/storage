-- Phase 8: pilot hardening. Rate limits on public lookups, customer feedback, onboarding.

-- ---------------------------------------------------------------------------
-- Rate limits: a fixed window per key, kept in the private schema.
-- ---------------------------------------------------------------------------
create table private.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

-- Count one hit; true when the key is over its limit for the current window.
create or replace function private.rate_limited(p_key text, p_max integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start <= now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start <= now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits > p_max;
end;
$$;
revoke execute on function private.rate_limited(text, integer, interval) from public, anon, authenticated;

-- For edge functions that serve the public (by caller IP). Service only.
create or replace function public.hit_rate_limit(p_key text, p_max integer, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Service only' using errcode = '42501';
  end if;
  return private.rate_limited(left(p_key, 200), p_max, make_interval(secs => p_seconds));
end;
$$;
revoke execute on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;

-- Old windows are cleared every hour.
select cron.schedule('clear-rate-limits', '17 * * * *',
  $$ delete from private.rate_limits where window_start < now() - interval '1 day' $$);

-- Label lookups (/l/<code> and the customer app): 60 a minute per signed-in customer. Staff scan
-- labels all day through the same lookup, so they are not limited. The lookup itself
-- moves to private, unchanged; the public function counts the hit first.
alter function public.lookup_label(text) set schema private;
revoke execute on function private.lookup_label(text) from public, anon, authenticated;

create or replace function public.lookup_label(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_staff()
     and private.rate_limited('label:' || auth.uid()::text, 60, interval '1 minute') then
    raise exception 'Too many label lookups. Wait a minute and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  return private.lookup_label(p_code);
end;
$$;
revoke execute on function public.lookup_label(text) from public, anon;
grant execute on function public.lookup_label(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Feedback from the customer app
-- ---------------------------------------------------------------------------
create table public.feedback (
  id uuid primary key,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (length(trim(message)) between 1 and 2000),
  screen text,
  app_version text,
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references public.profiles (id) on delete set null
);
create index feedback_open_idx on public.feedback (created_at desc) where handled_at is null;
alter table public.feedback enable row level security;
create policy "Customers read their own feedback; staff read all" on public.feedback for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_staff()));
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;

create or replace function public.send_feedback(p_id uuid, p_message text, p_screen text, p_app_version text)
returns public.feedback
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.feedback;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v_row from public.feedback where id = p_id;
  if found then
    if v_row.customer_id <> auth.uid() then
      raise exception 'Not yours' using errcode = '42501';
    end if;
    return v_row;
  end if;
  if length(trim(coalesce(p_message, ''))) = 0 then
    raise exception 'Write a few words first' using errcode = '22023';
  end if;
  if private.rate_limited('feedback:' || auth.uid()::text, 10, interval '1 hour') then
    raise exception 'Thanks! That is a lot of messages. Try again in an hour.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  insert into public.feedback (id, customer_id, message, screen, app_version)
  values (p_id, auth.uid(), left(trim(p_message), 2000), left(p_screen, 100), left(p_app_version, 40))
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function public.send_feedback(uuid, text, text, text) from public, anon;
grant execute on function public.send_feedback(uuid, text, text, text) to authenticated;

create or replace function public.handle_feedback(p_id uuid)
returns public.feedback
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.feedback;
begin
  perform private.require_staff();
  update public.feedback set handled_at = coalesce(handled_at, now()), handled_by = coalesce(handled_by, auth.uid())
  where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'No such feedback' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;
revoke execute on function public.handle_feedback(uuid) from public, anon;
grant execute on function public.handle_feedback(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Onboarding: the customer app shows its welcome once per person.
-- ---------------------------------------------------------------------------
alter table public.profiles add column onboarded_at timestamptz;

create or replace function public.finish_onboarding()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  update public.profiles set onboarded_at = coalesce(onboarded_at, now()) where id = auth.uid()
  returning onboarded_at into v_at;
  return v_at;
end;
$$;
revoke execute on function public.finish_onboarding() from public, anon;
grant execute on function public.finish_onboarding() to authenticated;

-- Seeded and existing people have seen it.
update public.profiles set onboarded_at = now() where onboarded_at is null;
