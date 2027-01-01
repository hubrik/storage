-- Trust between a host and the people who store with them: surprise checks, what went wrong, reviews,
-- reports, and everything out of a space when a host has to stop at once.
--
-- No money moves for a claim. What someone asks for is kept, and an admin closes it with words: who
-- pays waits for the insurer. Nobody reads or writes the tables directly.

alter table public.settings
  add column host_check_days integer not null default 30 check (host_check_days between 1 and 365),
  add column host_check_hours integer not null default 24 check (host_check_hours between 1 and 168),
  add column host_check_bins integer not null default 3 check (host_check_bins between 1 and 20),
  add column host_claim_days integer not null default 14 check (host_claim_days between 1 and 365);
comment on column public.settings.host_check_days is 'About how often a host gets a surprise check. The day itself is drawn.';
comment on column public.settings.host_claim_days is 'How long after things were collected someone can say that something is wrong.';
grant update (host_check_days, host_check_hours, host_check_bins, host_claim_days) on public.settings to authenticated;

-- When the next one comes. Apart from the application, so that a host never reads it.
create table public.host_check_plans (
  application_id uuid primary key references public.host_applications (id) on delete cascade,
  next_at timestamptz not null
);

create table public.host_spot_checks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.host_applications (id) on delete cascade,
  practice boolean not null,
  code text not null, -- on a piece of paper in each photo, so that it is a new one
  -- open: the host still has to do it. answered: we look at the photos.
  status text not null default 'open' check (status in ('open', 'answered', 'right', 'wrong', 'off')),
  asked_at timestamptz not null default now(),
  due_at timestamptz not null,
  reminded_at timestamptz,
  missed_at timestamptz, -- it can still be done after that
  answered_at timestamptz,
  looked_at timestamptz,
  looked_by uuid references public.profiles (id) on delete set null,
  words text check (length(words) <= 1000)
);
create unique index host_spot_checks_one_open on public.host_spot_checks (application_id, practice) where status = 'open';
create index host_spot_checks_application on public.host_spot_checks (application_id, asked_at desc);

create table public.host_spot_check_bins (
  check_id uuid not null references public.host_spot_checks (id) on delete cascade,
  bin_id uuid not null references public.locations (id) on delete cascade,
  seal text, -- what we have, at that moment
  seal_read text, -- what the host read on it
  photo text,
  at timestamptz,
  primary key (check_id, bin_id)
);
create index host_spot_check_bins_bin on public.host_spot_check_bins (bin_id);

-- Something is damaged or missing. It stays when a stay or an account is gone: it can matter later.
create table public.host_claims (
  id uuid primary key,
  stay_id uuid references public.host_stays (id) on delete set null,
  application_id uuid references public.host_applications (id) on delete set null,
  renter_id uuid not null references public.profiles (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  opened_by text not null check (opened_by in ('renter', 'host')),
  practice boolean not null,
  kind text not null check (kind in ('damaged', 'missing', 'space', 'other')),
  asks_cents integer check (asks_cents between 0 and 10000000), -- for us and who asks, never the other one
  status text not null default 'open' check (status in ('open', 'closed', 'withdrawn')),
  outcome text check (outcome in ('renter', 'host', 'agreed', 'none')),
  closing_words text check (length(closing_words) <= 2000),
  opened_at timestamptz not null default clock_timestamp(),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  constraint host_claims_closed check ((status = 'open') = (closed_at is null)
    and (status = 'closed') = (outcome is not null and closing_words is not null))
);
create unique index host_claims_one_open on public.host_claims (stay_id, opened_by) where status = 'open';
create index host_claims_renter on public.host_claims (renter_id);
create index host_claims_host on public.host_claims (host_id);
create index host_claims_application on public.host_claims (application_id);

create table public.host_claim_items (
  claim_id uuid not null references public.host_claims (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  title text not null,
  primary key (claim_id, item_id)
);
create index host_claim_items_item on public.host_claim_items (item_id);

create table public.host_claim_notes (
  id uuid primary key,
  claim_id uuid not null references public.host_claims (id) on delete cascade,
  side text not null check (side in ('renter', 'host', 'team')),
  author_id uuid references public.profiles (id) on delete set null,
  words text not null check (length(words) between 3 and 2000),
  photos text[] not null default '{}' check (cardinality(photos) <= 6),
  at timestamptz not null default clock_timestamp()
);
create index host_claim_notes_claim on public.host_claim_notes (claim_id, at);

create table public.host_reviews (
  stay_id uuid not null references public.host_stays (id) on delete cascade,
  side text not null check (side in ('renter', 'host')),
  stars smallint not null check (stars between 1 and 5),
  words text check (length(words) <= 1000),
  at timestamptz not null default now(),
  hidden_at timestamptz,
  hidden_why text check (length(hidden_why) <= 1000),
  primary key (stay_id, side)
);

create table public.host_reports (
  id uuid primary key,
  stay_id uuid references public.host_stays (id) on delete set null,
  application_id uuid references public.host_applications (id) on delete set null,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  about_id uuid not null references public.profiles (id) on delete cascade,
  words text not null check (length(words) between 3 and 2000),
  at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  closing_words text check (length(closing_words) <= 2000)
);
create index host_reports_open on public.host_reports (at) where closed_at is null;
create index host_reports_reporter on public.host_reports (reporter_id);
create index host_reports_about on public.host_reports (about_id);

create table public.host_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
create index host_blocks_blocked on public.host_blocks (blocked_id);

-- Everything has to leave a space soon: the host is ill, moves away, or there was a flood.
create table public.host_move_outs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.host_applications (id) on delete cascade,
  practice boolean not null,
  reason text not null check (length(reason) between 3 and 1000),
  collect_by date not null,
  started_at timestamptz not null default now(),
  started_by uuid references public.profiles (id) on delete set null,
  ended_at timestamptz,
  called_off boolean not null default false
);
create unique index host_move_outs_one_live on public.host_move_outs (application_id, practice) where ended_at is null;

create table public.host_move_out_stays (
  move_out_id uuid not null references public.host_move_outs (id) on delete cascade,
  stay_id uuid not null references public.host_stays (id) on delete cascade,
  asked_us_at timestamptz, -- they cannot come, so we collect it
  was_notice_by text,
  was_ends_on date,
  primary key (move_out_id, stay_id)
);
create index host_move_out_stays_stay on public.host_move_out_stays (stay_id);

-- What we fetched ourselves: a bin, or a large thing.
create table public.host_move_out_pieces (
  id bigint generated always as identity primary key,
  move_out_id uuid not null references public.host_move_outs (id) on delete cascade,
  stay_id uuid not null references public.host_stays (id) on delete cascade,
  bin_id uuid references public.locations (id) on delete set null,
  item_id uuid references public.items (id) on delete set null,
  name text not null,
  seal text,
  seal_whole boolean,
  to_id uuid references public.locations (id) on delete set null, -- empty in a practice
  words text check (length(words) <= 1000),
  at timestamptz not null default now(),
  by uuid references public.profiles (id) on delete set null
);
create index host_move_out_pieces_move_out on public.host_move_out_pieces (move_out_id);

alter table public.host_applications
  add column stop_asked_at timestamptz,
  add column stop_words text check (length(stop_words) <= 1000);
comment on column public.host_applications.stop_asked_at is 'The host says they have to stop at once. An admin starts the move-out.';

alter table public.host_check_plans enable row level security;
alter table public.host_spot_checks enable row level security;
alter table public.host_spot_check_bins enable row level security;
alter table public.host_claims enable row level security;
alter table public.host_claim_items enable row level security;
alter table public.host_claim_notes enable row level security;
alter table public.host_reviews enable row level security;
alter table public.host_reports enable row level security;
alter table public.host_blocks enable row level security;
alter table public.host_move_outs enable row level security;
alter table public.host_move_out_stays enable row level security;
alter table public.host_move_out_pieces enable row level security;
revoke all on public.host_check_plans, public.host_spot_checks, public.host_spot_check_bins, public.host_claims,
  public.host_claim_items, public.host_claim_notes, public.host_reviews, public.host_reports, public.host_blocks,
  public.host_move_outs, public.host_move_out_stays, public.host_move_out_pieces from anon, authenticated;

alter table public.host_events drop constraint host_events_what_check;
alter table public.host_events add constraint host_events_what_check check (what in (
  'applied', 'changed', 'check_passed', 'check_failed', 'approved', 'refused', 'second_look', 'host_paused',
  'host_resumed', 'team_paused', 'team_resumed', 'withdrawn', 'trained', 'helper_added', 'helper_cleared',
  'helper_removed', 'stay_added', 'stay_ended', 'taken_back', 'spot_check_asked', 'spot_check_missed',
  'spot_check_right', 'spot_check_wrong', 'claim_opened', 'claim_closed', 'stop_asked', 'move_out_started',
  'move_out_ended', 'move_out_called_off', 'review_hidden'));

-- ---------------------------------------------------------------------------
-- Photos: both sides of a claim see its photos, and we see those of a check too
-- ---------------------------------------------------------------------------
create function private.host_evidence_photos()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select unnest(n.photos) from public.host_claim_notes n join public.host_claims c on c.id = n.claim_id
  where auth.uid() in (c.renter_id, c.host_id) or private.is_admin()
  union all
  select b.photo from public.host_spot_check_bins b where b.photo is not null and private.is_admin();
$$;
create policy "Both sides and admins read photos of what went wrong" on storage.objects for select to authenticated
  using (bucket_id = 'host-photos' and name in (select private.host_evidence_photos()));

create function private.check_own_photos(p_photos text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(p_photos) > 6 then
    raise exception 'At most 6 photos' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_photos) p where p is null or p !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'Those are not your photos' using errcode = '42501';
  end if;
end;
$$;

-- Someone who leaves takes their photos along, but not what a claim is decided on.
create function public.host_photos_to_keep(p_customer_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select unnest(n.photos) from public.host_claim_notes n where n.author_id = p_customer_id;
$$;

-- ---------------------------------------------------------------------------
-- Surprise checks
-- ---------------------------------------------------------------------------
-- The bins of a check that are still there and have no photo yet.
create function private.host_check_left(p_check_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.host_spot_check_bins c join public.host_bins b on b.location_id = c.bin_id
  where c.check_id = p_check_id and c.photo is null;
$$;

create function private.tell_host_of(a public.host_applications, p_title text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.tell_person(a.host_id, p_title, p_body, 'See it in the STOR.IST Staff app, or under My places, Hosting.');
$$;

-- False when there is nothing to look at. In a practice no bin has a seal on record yet.
create function private.make_host_check(a public.host_applications, p_practice boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.settings;
  v_bins uuid[];
  v_id uuid;
begin
  select * into s from public.settings;
  select array_agg(x.location_id) into v_bins from (
    select b.location_id from public.host_bins b join public.host_stays y on y.id = b.stay_id
    where y.application_id = a.id and y.ended_at is null and y.practice = p_practice and (p_practice or b.seal is not null)
      and exists (select 1 from public.items i where i.location_id = b.location_id and i.removed_at is null)
    order by random() limit s.host_check_bins) x;
  if v_bins is null then
    return false;
  end if;
  insert into public.host_spot_checks (application_id, practice, code, due_at)
  values (a.id, p_practice, substr(private.new_host_code(), 1, 4), now() + make_interval(hours => s.host_check_hours))
  returning id into v_id;
  insert into public.host_spot_check_bins (check_id, bin_id) select v_id, unnest(v_bins);
  perform private.add_host_event(a.id, 'spot_check_asked', case when p_practice then 'Practice' end);
  perform private.tell_host_of(a, 'A surprise check: take ' || case cardinality(v_bins) when 1 then 'a photo' else cardinality(v_bins) || ' photos' end,
    'Take a photo of the bins we name, closed, with the seal and the code of this check. You have ' || s.host_check_hours || ' hours.'
      || case when p_practice then ' This is a practice.' else ' Nothing new can come in when it is missed.' end);
  return true;
end;
$$;

-- We stop new bookings, until an admin ends the pause.
create function private.pause_for_check(p_application_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.host_applications set team_paused_at = now(), team_pause_reason = p_reason
  where id = p_application_id and team_paused_at is null and status = 'approved';
  if found then
    perform private.add_host_event(p_application_id, 'team_paused', p_reason);
  end if;
end;
$$;

-- Every hour: what was missed, a reminder, and now and then a new check.
create function private.run_host_checks()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  c public.host_spot_checks;
  r record;
  v_days integer;
begin
  select host_check_days into v_days from public.settings;
  -- The application first, as everywhere else.
  for r in select x.id, x.application_id from public.host_spot_checks x join public.host_applications y on y.id = x.application_id
    where x.status = 'open' order by x.id for update of y skip locked
  loop
    select * into c from public.host_spot_checks where id = r.id and status = 'open' for update;
    continue when not found;
    select * into a from public.host_applications where id = r.application_id;
    if private.host_check_left(c.id) = 0 then
      -- The bins were collected in between.
      update public.host_spot_checks set status = case when exists (select 1 from public.host_spot_check_bins
        where check_id = c.id and photo is not null) then 'answered' else 'off' end, answered_at = now() where id = c.id;
    elsif c.missed_at is null and c.due_at < now() then
      update public.host_spot_checks set missed_at = now() where id = c.id;
      perform private.add_host_event(a.id, 'spot_check_missed', case when c.practice then 'Practice' end);
      if not c.practice then
        perform private.pause_for_check(a.id, 'You missed a surprise check. Do it now, and we look at it with you.');
      end if;
      perform private.tell_host_of(a, 'You missed a surprise check', case when c.practice then 'This was a practice. You can still do it.'
        else 'Nothing new can come in for now. Do the check now. We contact you.' end);
    elsif c.reminded_at is null and c.missed_at is null and c.due_at < now() + interval '6 hours' then
      update public.host_spot_checks set reminded_at = now() where id = c.id;
      perform private.tell_host_of(a, 'Your surprise check waits', 'Take the photos today. There are less than 6 hours left.');
    end if;
  end loop;

  insert into public.host_check_plans (application_id, next_at)
  select x.id, now() + v_days * (0.5 + random()) * interval '1 day' from public.host_applications x
  where x.status = 'approved' and exists (select 1 from public.host_bins b join public.host_stays s on s.id = b.stay_id
    where s.application_id = x.id and not s.practice and s.ended_at is null and b.seal is not null)
  on conflict do nothing;
  for r in select p.application_id from public.host_check_plans p join public.host_applications y on y.id = p.application_id
    where p.next_at <= now() and y.status = 'approved'
      and extract(hour from now() at time zone y.timezone) between 9 and 17
      and not exists (select 1 from public.host_spot_checks x where x.application_id = y.id and not x.practice and x.status = 'open')
      and not exists (select 1 from public.host_move_outs m where m.application_id = y.id and not m.practice and m.ended_at is null)
    order by p.application_id for update of y skip locked
  loop
    select * into a from public.host_applications where id = r.application_id;
    perform private.make_host_check(a, false);
    -- Drawn again in the next round, or once something is there again.
    delete from public.host_check_plans where application_id = a.id;
  end loop;
end;
$$;
select cron.schedule('host-checks', '11 * * * *', $$ select private.run_host_checks() $$);

create function public.ask_host_check(p_application_id uuid, p_practice boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_application_id);
begin
  if exists (select 1 from public.host_spot_checks where application_id = a.id and practice = p_practice and status = 'open') then
    raise exception 'They still have a check to do' using errcode = '55000';
  end if;
  if not private.make_host_check(a, p_practice) then
    raise exception 'There is no closed bin to check' using errcode = '55000';
  end if;
end;
$$;

-- One bin: a photo with the seal and the code, and the number on the seal.
create function public.answer_host_check(p_check_id uuid, p_bin_id uuid, p_seal text, p_photo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_spot_checks;
  v_read text := upper(regexp_replace(coalesce(p_seal, ''), '\s', '', 'g'));
  v_seal text;
begin
  perform private.require_host_place((select application_id from public.host_spot_checks where id = p_check_id));
  select * into c from public.host_spot_checks where id = p_check_id for update;
  if exists (select 1 from public.host_spot_check_bins where check_id = c.id and bin_id = p_bin_id and photo = p_photo) then
    return; -- sent twice
  end if;
  if c.status <> 'open' then
    raise exception 'This check is done' using errcode = '55000';
  end if;
  if v_read !~ '^[A-Z0-9-]{3,20}$' then
    raise exception 'Type the number that is on the seal' using errcode = '22023';
  end if;
  if p_photo is null then
    raise exception 'Take a photo first' using errcode = '22023';
  end if;
  perform private.check_own_photos(array[p_photo]);
  select seal into v_seal from public.host_bins where location_id = p_bin_id;
  update public.host_spot_check_bins set seal = v_seal, seal_read = v_read, photo = p_photo, at = now()
  where check_id = c.id and bin_id = p_bin_id;
  if not found then
    raise exception 'That bin is not in this check' using errcode = '42501';
  end if;
  if private.host_check_left(c.id) = 0 then
    update public.host_spot_checks set status = 'answered', answered_at = now() where id = c.id;
  end if;
end;
$$;

-- An admin looked at the photos.
create function public.close_host_check(p_id uuid, p_right boolean, p_words text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  c public.host_spot_checks;
  v_words text := nullif(trim(p_words), '');
begin
  a := private.lock_host((select application_id from public.host_spot_checks where id = p_id));
  select * into c from public.host_spot_checks where id = p_id for update;
  if c.status <> 'answered' and not (c.status = 'open' and c.missed_at is not null) then
    raise exception 'There is nothing to look at yet' using errcode = '55000';
  end if;
  if p_right and c.status = 'open' then
    raise exception 'They have not sent every photo yet' using errcode = '55000';
  end if;
  if not p_right and v_words is null then
    raise exception 'Say what is not right. The host reads it' using errcode = '22023';
  end if;
  update public.host_spot_checks set status = case when p_right then 'right' else 'wrong' end, looked_at = now(),
    looked_by = auth.uid(), words = v_words where id = c.id;
  perform private.add_host_event(a.id, case when p_right then 'spot_check_right' else 'spot_check_wrong' end, v_words);
  if not p_right and not c.practice then
    perform private.pause_for_check(a.id, v_words);
  end if;
  perform private.tell_host_of(a, case when p_right then 'Your surprise check is right' else 'Something in your surprise check is not right' end,
    coalesce(v_words, 'Thank you. Everything is as it should be.'));
end;
$$;

-- ---------------------------------------------------------------------------
-- What both sides share
-- ---------------------------------------------------------------------------
-- The stay, for one of its two sides, with everything locked. A practice too.
create function private.lock_my_stay(p_stay_id uuid, out s public.host_stays, out a public.host_applications, out side text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.refuse_team();
  select x.* into a from public.host_applications x join public.host_stays y on y.application_id = x.id
  where y.id = p_stay_id for update of x;
  select * into s from public.host_stays where id = p_stay_id for update;
  side := case auth.uid() when s.renter_id then 'renter' when a.host_id then 'host' end;
  if side is null then
    raise exception 'That is not yours' using errcode = '42501';
  end if;
end;
$$;

-- What was there, and what was collected a short time ago.
create function private.host_claimable_items(p_stay_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select item_id from private.host_stay_items(p_stay_id)
  union
  select x.item_id from public.host_visits v join public.host_visit_items x on x.visit_id = v.id
  where v.stay_id = p_stay_id and v.kind = 'out' and v.status = 'done'
    and v.ended_at > now() - (select host_claim_days from public.settings) * interval '1 day'
  union
  select i.id from public.host_move_out_pieces p join public.items i on i.id = p.item_id or i.location_id = p.bin_id
  join public.host_stays s on s.id = p.stay_id and s.renter_id = i.owner_id
  where p.stay_id = p_stay_id and p.at > now() - (select host_claim_days from public.settings) * interval '1 day';
$$;

create function private.can_claim(s public.host_stays)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.accepted_at is not null
    and (s.ended_at is null or s.ended_at > now() - (select host_claim_days from public.settings) * interval '1 day')
    and not (s.practice and s.ended_at is not null);
$$;

-- ---------------------------------------------------------------------------
-- Something is damaged or missing
-- ---------------------------------------------------------------------------
create function private.tell_claim(c public.host_claims, p_from text, p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_from <> 'renter' then
    perform private.tell_person(c.renter_id, p_title, p_body, 'See it under Transfer, Store with a host, Problems and reviews.');
  end if;
  if p_from <> 'host' then
    perform private.tell_person(c.host_id, p_title, p_body, 'See it under My places, Hosting, Problems and reviews.');
  end if;
end;
$$;

-- The phone gives the ids, so sending it twice opens it once.
create function public.open_host_claim(
  p_id uuid, p_stay_id uuid, p_kind text, p_item_ids uuid[], p_words text, p_photos text[], p_asks_cents integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  c public.host_claims;
begin
  select * into m from private.lock_my_stay(p_stay_id);
  if exists (select 1 from public.host_claims where id = p_id and stay_id = p_stay_id and opened_by = m.side) then
    return;
  end if;
  if not private.can_claim(m.s) then
    raise exception 'That is too long ago, or nothing was there yet' using errcode = '55000';
  end if;
  if exists (select 1 from public.host_claims where stay_id = p_stay_id and opened_by = m.side and status = 'open') then
    raise exception 'You told us about something there already. Add to that one' using errcode = '55000';
  end if;
  if p_kind is null or p_kind not in ('damaged', 'missing', 'space', 'other') or (p_kind = 'space' and m.side <> 'host') then
    raise exception 'Say what is wrong' using errcode = '22023';
  end if;
  if p_kind in ('damaged', 'missing') and coalesce(cardinality(p_item_ids), 0) = 0 then
    raise exception 'Pick the things it is about' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_words, ''))) not between 3 and 2000 then
    raise exception 'Say what happened' using errcode = '22023';
  end if;
  if p_asks_cents not between 0 and 10000000 then
    raise exception 'That amount is not possible' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_item_ids) x where x not in (select private.host_claimable_items(p_stay_id))) then
    raise exception 'Not all of that was there' using errcode = '42501';
  end if;
  perform private.check_own_photos(p_photos);
  insert into public.host_claims (id, stay_id, application_id, renter_id, host_id, opened_by, practice, kind, asks_cents)
  values (p_id, p_stay_id, (m.a).id, (m.s).renter_id, (m.a).host_id, m.side, (m.s).practice, p_kind, p_asks_cents) returning * into c;
  insert into public.host_claim_items (claim_id, item_id, title)
  select distinct c.id, i.id, coalesce(i.title, 'Thing') from public.items i where i.id = any (p_item_ids);
  insert into public.host_claim_notes (id, claim_id, side, author_id, words, photos)
  values (gen_random_uuid(), c.id, m.side, auth.uid(), trim(p_words), coalesce(p_photos, '{}'));
  perform private.add_host_event(c.application_id, 'claim_opened', case when c.practice then 'Practice' end);
  perform private.tell_claim(c, m.side, private.first_name(auth.uid()) || ' told us that something is wrong',
    E'They wrote:\n\n' || trim(p_words) || E'\n\nAdd what you know, with photos. We read both sides and decide.'
      || case when c.practice then ' This is a practice.' else '' end);
end;
$$;

create function private.lock_my_claim(p_claim_id uuid)
returns public.host_claims
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_claims;
begin
  select * into c from public.host_claims where id = p_claim_id for update;
  if not found or not (private.is_admin() or auth.uid() in (c.renter_id, c.host_id)) then
    raise exception 'That is not yours' using errcode = '42501';
  end if;
  return c;
end;
$$;

-- Either side, or an admin. Both read it.
create function public.add_to_host_claim(p_id uuid, p_claim_id uuid, p_words text, p_photos text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_claims := private.lock_my_claim(p_claim_id);
  v_side text := case auth.uid() when c.renter_id then 'renter' when c.host_id then 'host' else 'team' end;
begin
  if exists (select 1 from public.host_claim_notes where id = p_id and claim_id = c.id) then
    return;
  end if;
  if c.status <> 'open' then
    raise exception 'This is closed' using errcode = '55000';
  end if;
  if length(trim(coalesce(p_words, ''))) not between 3 and 2000 then
    raise exception 'Write what you want to say' using errcode = '22023';
  end if;
  if (select count(*) from public.host_claim_notes where claim_id = c.id) >= 100 then
    raise exception 'There is a lot here already. We look at it first' using errcode = '55000';
  end if;
  perform private.check_own_photos(p_photos);
  insert into public.host_claim_notes (id, claim_id, side, author_id, words, photos)
  values (p_id, c.id, v_side, auth.uid(), trim(p_words), coalesce(p_photos, '{}'));
  perform private.tell_claim(c, v_side, case v_side when 'team' then 'STOR.IST' else private.first_name(auth.uid()) end
    || ' wrote about what went wrong', trim(p_words));
end;
$$;

-- Who opened it takes it back.
create function public.withdraw_host_claim(p_claim_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_claims := private.lock_my_claim(p_claim_id);
begin
  if auth.uid() <> (case c.opened_by when 'renter' then c.renter_id else c.host_id end) then
    raise exception 'Only who told us can take it back' using errcode = '42501';
  end if;
  if c.status = 'withdrawn' then
    return;
  elsif c.status <> 'open' then
    raise exception 'This is closed' using errcode = '55000';
  end if;
  update public.host_claims set status = 'withdrawn', closed_at = now() where id = c.id;
  perform private.tell_claim(c, c.opened_by, 'It is taken back', private.first_name(auth.uid()) || ' took back what they told us.');
end;
$$;

-- An admin, with words that both read. No money moves.
create function public.close_host_claim(p_claim_id uuid, p_outcome text, p_words text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.host_claims;
begin
  perform private.require_admin();
  c := private.lock_my_claim(p_claim_id);
  if c.status <> 'open' then
    raise exception 'This is closed' using errcode = '55000';
  end if;
  if p_outcome is null or p_outcome not in ('renter', 'host', 'agreed', 'none') then
    raise exception 'Say how it ended' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_words, ''))) not between 3 and 2000 then
    raise exception 'Say why. Both of them read it' using errcode = '22023';
  end if;
  update public.host_claims set status = 'closed', outcome = p_outcome, closing_words = trim(p_words), closed_at = now(),
    closed_by = auth.uid() where id = c.id;
  if c.application_id is not null then
    perform private.add_host_event(c.application_id, 'claim_closed', case when c.practice then 'Practice' end);
  end if;
  perform private.tell_claim(c, 'team', 'We looked at what went wrong', trim(p_words));
end;
$$;

-- ---------------------------------------------------------------------------
-- Reviews: one for each stay, from each side
-- ---------------------------------------------------------------------------
-- Once both wrote one, or after two weeks. So nobody waits to hit back.
create function private.review_shows(r public.host_reviews)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select r.hidden_at is null and (r.at < now() - interval '14 days'
    or exists (select 1 from public.host_reviews o where o.stay_id = r.stay_id and o.side <> r.side));
$$;

create function private.can_review(s public.host_stays)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not s.practice and exists (select 1 from public.host_visits v where v.stay_id = s.id and v.status = 'done');
$$;

create function public.review_host_stay(p_stay_id uuid, p_stars integer, p_words text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_words text := nullif(trim(p_words), '');
  r public.host_reviews;
begin
  select * into m from private.lock_my_stay(p_stay_id);
  if not private.can_review(m.s) then
    raise exception 'You can do that once you both confirmed a visit' using errcode = '55000';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'Give 1 to 5 stars' using errcode = '22023';
  end if;
  if length(v_words) > 1000 then
    raise exception 'At most 1000 letters' using errcode = '22023';
  end if;
  select * into r from public.host_reviews where stay_id = p_stay_id and side = m.side;
  if r.stay_id is not null and (r.hidden_at is not null or private.review_shows(r)) then
    raise exception 'People can read it already, so it stays as it is' using errcode = '55000';
  end if;
  insert into public.host_reviews (stay_id, side, stars, words) values (p_stay_id, m.side, p_stars, v_words)
  on conflict (stay_id, side) do update set stars = excluded.stars, words = excluded.words;
end;
$$;

-- What others said about a host or someone who stores: how many, and how good.
create function private.host_rating(p_user uuid, p_side text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('count', count(*), 'stars', round(avg(r.stars), 1))
  from public.host_reviews r join public.host_stays s on s.id = r.stay_id join public.host_applications a on a.id = s.application_id
  where r.side = case p_side when 'host' then 'renter' else 'host' end and private.review_shows(r)
    and p_user = case p_side when 'host' then a.host_id else s.renter_id end;
$$;

create function private.host_said(p_host_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('by', x.who, 'stars', x.stars, 'words', x.words, 'at', x.at) order by x.at desc), '[]')
  from (select private.first_name(s.renter_id) as who, r.stars, r.words, r.at
    from public.host_reviews r join public.host_stays s on s.id = r.stay_id join public.host_applications a on a.id = s.application_id
    where a.host_id = p_host_id and r.side = 'renter' and r.words is not null and private.review_shows(r)
    order by r.at desc limit 5) x;
$$;

create function public.hide_host_review(p_stay_id uuid, p_side text, p_why text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if length(trim(coalesce(p_why, ''))) not between 3 and 1000 then
    raise exception 'Say why' using errcode = '22023';
  end if;
  update public.host_reviews set hidden_at = now(), hidden_why = trim(p_why)
  where stay_id = p_stay_id and side = p_side and hidden_at is null;
  if not found then
    raise exception 'No such review' using errcode = 'P0002';
  end if;
  perform private.add_host_event((select application_id from public.host_stays where id = p_stay_id), 'review_hidden', trim(p_why));
end;
$$;

-- ---------------------------------------------------------------------------
-- Report and block. The other one never hears about it from us.
-- ---------------------------------------------------------------------------
create function private.host_blocked(p_one uuid, p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.host_blocks
    where (blocker_id, blocked_id) in ((p_one, p_other), (p_other, p_one)));
$$;

-- They cannot ask each other any more. What is stored stays, and can be collected.
create function public.block_host_person(p_stay_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_other uuid;
begin
  select * into m from private.lock_my_stay(p_stay_id);
  v_other := case m.side when 'renter' then (m.a).host_id else (m.s).renter_id end;
  if p_on then
    insert into public.host_blocks (blocker_id, blocked_id) values (auth.uid(), v_other) on conflict do nothing;
  else
    delete from public.host_blocks where blocker_id = auth.uid() and blocked_id = v_other;
  end if;
end;
$$;

create function public.report_host_person(p_id uuid, p_stay_id uuid, p_words text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
begin
  select * into m from private.lock_my_stay(p_stay_id);
  if length(trim(coalesce(p_words, ''))) not between 3 and 2000 then
    raise exception 'Say what happened' using errcode = '22023';
  end if;
  if (select count(*) from public.host_reports where reporter_id = auth.uid() and closed_at is null) >= 20 then
    raise exception 'You told us a lot already. We look at that first' using errcode = '55000';
  end if;
  insert into public.host_reports (id, stay_id, application_id, reporter_id, about_id, words)
  values (p_id, p_stay_id, (m.a).id, auth.uid(), case m.side when 'renter' then (m.a).host_id else (m.s).renter_id end, trim(p_words))
  on conflict (id) do nothing;
end;
$$;

create function public.close_host_report(p_id uuid, p_words text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if length(trim(coalesce(p_words, ''))) not between 3 and 2000 then
    raise exception 'Say what you did' using errcode = '22023';
  end if;
  update public.host_reports set closed_at = now(), closed_by = auth.uid(), closing_words = trim(p_words)
  where id = p_id and closed_at is null;
  if not found then
    raise exception 'This is closed' using errcode = '55000';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Everything out, at once
-- ---------------------------------------------------------------------------
create function private.live_move_out(p_application_id uuid, p_practice boolean)
returns public.host_move_outs
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.host_move_outs where application_id = p_application_id and practice = p_practice and ended_at is null;
$$;

-- The host tells us that they cannot go on.
create function public.ask_host_stop(p_words text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.my_host_application();
begin
  if length(trim(coalesce(p_words, ''))) not between 3 and 1000 then
    raise exception 'Say what happened' using errcode = '22023';
  end if;
  if not exists (select 1 from public.host_stays where application_id = a.id and ended_at is null and accepted_at is not null) then
    raise exception 'You keep nothing for anyone' using errcode = '55000';
  end if;
  update public.host_applications set stop_asked_at = now(), stop_words = trim(p_words) where id = a.id;
  perform private.add_host_event(a.id, 'stop_asked', trim(p_words));
end;
$$;

create function public.start_host_move_out(p_application_id uuid, p_practice boolean, p_reason text, p_collect_by date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications := private.lock_host(p_application_id);
  m public.host_move_outs;
  v public.host_visits;
  s public.host_stays;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if (private.live_move_out(a.id, p_practice)).id is not null then
    raise exception 'That is going on already' using errcode = '55000';
  end if;
  if length(v_reason) not between 3 and 1000 then
    raise exception 'Say why. Everyone who stores there reads it' using errcode = '22023';
  end if;
  if p_collect_by is null or p_collect_by not between private.host_today(a.id) and private.host_today(a.id) + 90 then
    raise exception 'Give a last day in the next 90 days' using errcode = '22023';
  end if;
  if not exists (select 1 from public.host_stays where application_id = a.id and practice = p_practice and ended_at is null and accepted_at is not null) then
    raise exception 'Nobody stores there' using errcode = '55000';
  end if;
  if not p_practice and exists (select 1 from public.host_visits where application_id = a.id and kind = 'in' and status in ('open', 'checking')) then
    raise exception 'Someone is bringing things there now. Wait until that visit is done' using errcode = '55000';
  end if;
  insert into public.host_move_outs (application_id, practice, reason, collect_by, started_by)
  values (a.id, p_practice, v_reason, p_collect_by, auth.uid()) returning * into m;
  if not p_practice then
    for v in select * from public.host_visits where application_id = a.id and kind = 'in' and status in ('asked', 'booked') order by id loop
      perform private.end_host_visit(v.id, 'cancelled', 'host', v_reason);
      perform private.tell_renter(v, 'Your visit is off', E'This host has to stop, so you cannot bring anything there.\n\nWhy: ' || v_reason);
    end loop;
    perform private.pause_for_check(a.id, 'Everything has to leave your space: ' || v_reason);
  end if;
  for s in select * from public.host_stays where application_id = a.id and practice = p_practice and ended_at is null
    and accepted_at is not null order by id for update
  loop
    insert into public.host_move_out_stays (move_out_id, stay_id, was_notice_by, was_ends_on) values (m.id, s.id, s.notice_by, s.ends_on);
    if not p_practice and (s.ends_on is null or s.ends_on > p_collect_by) then
      update public.host_stays set notice_by = 'host', ends_on = p_collect_by where id = s.id;
    end if;
    perform private.tell_person(s.renter_id, 'Collect your things from your host soon',
      private.first_name(a.host_id) || ' has to stop storing. Please collect everything by ' || to_char(p_collect_by, 'FMMonth FMDD, YYYY')
        || E'.\n\nWhy: ' || v_reason || E'\n\nIf you cannot come, say so in the app, and we collect it for you.'
        || case when p_practice then ' This is a practice: you have nothing to do.' else '' end,
      'See it under Transfer, Store with a host.');
  end loop;
  update public.host_applications set stop_asked_at = null where id = a.id;
  perform private.add_host_event(a.id, 'move_out_started', case when p_practice then 'Practice: ' else '' end || v_reason);
  perform private.tell_host_of(a, 'Everything leaves your space', 'We told the people who store with you to collect by '
    || to_char(p_collect_by, 'FMMonth FMDD, YYYY') || '. What they cannot collect, we come and get.'
    || case when p_practice then ' This is a practice.' else '' end);
end;
$$;

-- "I cannot come": then we go and get it.
create function public.ask_us_to_collect(p_stay_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
begin
  select * into m from private.lock_my_stay(p_stay_id);
  update public.host_move_out_stays x set asked_us_at = coalesce(x.asked_us_at, now())
  from public.host_move_outs o where x.stay_id = p_stay_id and o.id = x.move_out_id and o.ended_at is null and m.side = 'renter';
  if not found then
    raise exception 'You can collect it yourself' using errcode = '55000';
  end if;
end;
$$;

-- What is still in the space: each bin with something in it, and each large thing.
create function private.move_out_left(m public.host_move_outs)
returns table (stay_id uuid, bin_id uuid, item_id uuid, name text, seal text, things integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, t.bin_id, case when t.bin_id is null then i.id end,
    case when t.bin_id is null then coalesce(i.title, 'Thing') else l.name end, b.seal, count(*)::integer
  from public.host_stays s cross join lateral private.host_stay_items(s.id) t join public.items i on i.id = t.item_id
  left join public.locations l on l.id = t.bin_id left join public.host_bins b on b.location_id = t.bin_id
  where s.application_id = m.application_id and s.practice = m.practice and s.ended_at is null
    and not exists (select 1 from public.host_move_out_pieces p where p.move_out_id = m.id
      and (p.bin_id = t.bin_id or (t.bin_id is null and p.item_id = i.id)))
  group by s.id, t.bin_id, case when t.bin_id is null then i.id end,
    case when t.bin_id is null then coalesce(i.title, 'Thing') else l.name end, b.seal;
$$;

-- We have it in our hands: a whole bin with its label, or a large thing. It goes to a place of ours,
-- and nothing is charged for it there. In a practice nothing moves.
create function public.fetch_from_host(p_move_out_id uuid, p_piece_id uuid, p_seal_whole boolean default null, p_to_id uuid default null, p_words text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  m public.host_move_outs;
  s public.host_stays;
  w record;
  v public.host_visits;
  v_to public.locations;
  v_from uuid;
  v_name text;
  v_space text;
  v_label uuid;
  v_item public.items;
begin
  a := private.lock_host((select application_id from public.host_move_outs where id = p_move_out_id));
  select * into m from public.host_move_outs where id = p_move_out_id for update;
  if m.ended_at is not null then
    raise exception 'This is over' using errcode = '55000';
  end if;
  if exists (select 1 from public.host_move_out_pieces where move_out_id = m.id and p_piece_id in (bin_id, item_id)) then
    return;
  end if;
  select * into w from private.move_out_left(m) x where p_piece_id in (x.bin_id, x.item_id);
  if not found then
    raise exception 'That is not there any more' using errcode = 'P0002';
  end if;
  if w.bin_id is not null and p_seal_whole is null then
    raise exception 'Look at the seal first' using errcode = '22023';
  end if;
  select * into s from public.host_stays where id = w.stay_id for update;
  if not m.practice then
    select * into v_to from public.locations where id = p_to_id and not hosted and owner_id is null and removed_at is null
      and kind in ('shelf', 'locker', 'floor');
    if not found then
      raise exception 'Choose where it goes' using errcode = '22023';
    end if;
    select * into v from public.host_visits where stay_id = s.id and status in ('asked', 'booked', 'open', 'checking');
    if v.status in ('open', 'checking') then
      raise exception 'They are there to collect it now' using errcode = '55000';
    elsif v.id is not null then
      update public.host_visits set status = 'cancelled', ended_by = 'host', ended_at = now(), words = 'We collected it for you' where id = v.id;
    end if;
    select name into v_space from public.locations where id = a.site_id;
    perform set_config('storage.host_work', 'on', true);
    if w.bin_id is not null then
      select parent_id into v_from from public.locations where id = w.bin_id for update;
      select id into v_label from public.labels where target_type = 'bin' and target_id = w.bin_id and retired_at is null;
      -- Every host has a Bin 1.
      v_name := w.name || ' from ' || v_space;
      if exists (select 1 from public.locations where parent_id = v_to.id and name = v_name and removed_at is null) then
        v_name := v_name || ' ' || substr(w.bin_id::text, 1, 4);
      end if;
      update public.locations set parent_id = v_to.id, name = v_name where id = w.bin_id;
      delete from public.host_bins where location_id = w.bin_id;
      insert into public.scan_events (label_id, subject_location_id, actor_id, action, from_location_id, to_location_id)
      values (v_label, w.bin_id, auth.uid(), 'bin_moved', v_from, v_to.id);
      insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action, from_status, to_status, from_location_id, to_location_id)
      select i.id, coalesce(i.label_id, v_label), w.bin_id, auth.uid(), 'moved_with_bin', i.status, i.status, v_from, v_to.id
      from public.items i where i.location_id = w.bin_id;
    else
      select * into v_item from public.items where id = w.item_id for update;
      if v_to.kind <> 'shelf' then
        select id into v_from from public.locations where parent_id = v_to.id and kind = 'spot' and name = 'From hosts' and removed_at is null;
        if v_from is null then
          insert into public.locations (kind, name, parent_id) values ('spot', 'From hosts', v_to.id) returning id into v_from;
        end if;
        select * into v_to from public.locations where id = v_from;
      end if;
      perform private.set_item_custody(v_item.id, v_to.id, v_item.label_id);
      insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action, from_status, to_status, from_location_id, to_location_id)
      values (v_item.id, v_item.label_id, v_to.id, auth.uid(), 'item_moved', v_item.status, v_item.status, v_item.location_id, v_to.id);
    end if;
    perform set_config('storage.host_work', '', true);
  end if;
  insert into public.host_move_out_pieces (move_out_id, stay_id, bin_id, item_id, name, seal, seal_whole, to_id, words, by)
  values (m.id, s.id, w.bin_id, w.item_id, w.name, w.seal, p_seal_whole, v_to.id, nullif(trim(p_words), ''), auth.uid());
  if not m.practice then
    perform private.tidy_host_stay(s.id);
    if not exists (select 1 from private.move_out_left(m) x where x.stay_id = s.id) then
      perform private.tell_person(s.renter_id, 'We have your things',
        'We collected what was still with ' || private.first_name(a.host_id) || ', and keep it at ' || coalesce((
          select l.name from public.locations l where l.id = private.location_site_id(v_to.id)), 'our storage')
          || '. We do not charge you for that now. Write to us about when you want it back.', 'See it under My stuff.');
    end if;
  end if;
end;
$$;

-- Everything is out. Or it was not needed: then who stores there goes on as before.
create function public.end_host_move_out(p_id uuid, p_called_off boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.host_applications;
  m public.host_move_outs;
  r record;
begin
  a := private.lock_host((select application_id from public.host_move_outs where id = p_id));
  select * into m from public.host_move_outs where id = p_id for update;
  if m.ended_at is not null then
    return;
  end if;
  if not p_called_off and exists (select 1 from private.move_out_left(m)) then
    raise exception 'Not everything is out yet' using errcode = '55000';
  end if;
  update public.host_move_outs set ended_at = now(), called_off = p_called_off where id = m.id;
  if p_called_off then
    for r in select s.id, s.renter_id, x.was_notice_by, x.was_ends_on from public.host_move_out_stays x
      join public.host_stays s on s.id = x.stay_id where x.move_out_id = m.id and s.ended_at is null order by s.id for update of s
    loop
      update public.host_stays set notice_by = r.was_notice_by, ends_on = r.was_ends_on where id = r.id and not m.practice;
      perform private.tell_person(r.renter_id, 'Your things can stay', private.first_name(a.host_id) || ' goes on storing them.'
        || case when m.practice then ' This was a practice.' else '' end, 'See it under Transfer, Store with a host.');
    end loop;
  end if;
  perform private.add_host_event(a.id, case when p_called_off then 'move_out_called_off' else 'move_out_ended' end,
    case when m.practice then 'Practice' end);
  perform private.tell_host_of(a, case when p_called_off then 'Things can stay in your space' else 'Everything is out of your space' end,
    case when m.practice then 'The practice is over.' else 'We end the pause when you can take things in again.' end);
end;
$$;

-- ---------------------------------------------------------------------------
-- What each side sees
-- ---------------------------------------------------------------------------
create function private.claim_notes(p_claim_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'side', n.side, 'words', n.words, 'photos', n.photos, 'at', n.at) order by n.at, n.id), '[]')
  from public.host_claim_notes n where n.claim_id = p_claim_id;
$$;

-- Problems and reviews, for someone who stores and for a host. First names only, and never what the
-- other one asks for.
create function public.my_host_trust()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'claim_days', c.host_claim_days,
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'you', y.side,
        'other', private.first_name(case y.side when 'renter' then a.host_id else s.renter_id end),
        'practice', s.practice, 'ended', s.ended_at is not null, 'can_claim', private.can_claim(s),
        'can_review', private.can_review(s) and (mine.stay_id is null or not (mine.hidden_at is not null or private.review_shows(mine))),
        'blocked', exists (select 1 from public.host_blocks b where b.blocker_id = auth.uid()
          and b.blocked_id = case y.side when 'renter' then a.host_id else s.renter_id end),
        'review', case when mine.stay_id is not null then jsonb_build_object('stars', mine.stars, 'words', mine.words) end,
        'their_review', case when private.review_shows(theirs) then jsonb_build_object('stars', theirs.stars, 'words', theirs.words) end,
        'things', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing')) order by i.created_at, i.id)
          from public.items i where i.id in (select private.host_claimable_items(s.id))), '[]')
      ) order by s.ended_at is not null, s.created_at desc, s.id)
      from public.host_stays s join public.host_applications a on a.id = s.application_id
      cross join lateral (select case auth.uid() when s.renter_id then 'renter' else 'host' end as side) y
      left join public.host_reviews mine on mine.stay_id = s.id and mine.side = y.side
      left join public.host_reviews theirs on theirs.stay_id = s.id and theirs.side <> y.side
      where auth.uid() in (s.renter_id, a.host_id)
        and (s.ended_at is null or s.ended_at > now() - c.host_claim_days * interval '1 day')), '[]'),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'you', y.side, 'mine', x.opened_by = y.side,
        'other', private.first_name(case y.side when 'renter' then x.host_id else x.renter_id end),
        'practice', x.practice, 'kind', x.kind, 'status', x.status, 'opened_at', x.opened_at,
        'asks_cents', case when x.opened_by = y.side then x.asks_cents end,
        'outcome', x.outcome, 'closing_words', x.closing_words, 'closed_at', x.closed_at,
        'items', coalesce((select jsonb_agg(t.title order by t.title) from public.host_claim_items t where t.claim_id = x.id), '[]'),
        'notes', private.claim_notes(x.id)) order by x.status <> 'open', x.opened_at desc)
      from public.host_claims x cross join lateral (select case auth.uid() when x.renter_id then 'renter' else 'host' end as side) y
      where auth.uid() in (x.renter_id, x.host_id)), '[]'))
  from public.settings c;
$$;

-- Everything an admin has to look at, or with a host, everything of that host.
create function public.host_trust(p_application_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'application_id', x.application_id, 'renter_id', x.renter_id, 'host_id', x.host_id,
        'renter', coalesce(r.full_name, r.email, 'Customer'), 'host', coalesce(h.full_name, h.email, 'Customer'),
        'opened_by', x.opened_by, 'practice', x.practice, 'kind', x.kind, 'asks_cents', x.asks_cents, 'status', x.status,
        'outcome', x.outcome, 'closing_words', x.closing_words, 'opened_at', x.opened_at, 'closed_at', x.closed_at,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', t.item_id, 'title', t.title, 'photo', private.photo_of(t.item_id)) order by t.title)
          from public.host_claim_items t where t.claim_id = x.id), '[]'),
        'notes', private.claim_notes(x.id),
        -- What both of them confirmed before.
        'visits', coalesce((select jsonb_agg(jsonb_build_object('kind', v.kind, 'at', v.ended_at, 'problem', v.problem,
            'items', (select coalesce(jsonb_agg(coalesce(i.title, 'Thing') order by i.title), '[]') from public.host_visit_items vi
              join public.items i on i.id = vi.item_id where vi.visit_id = v.id),
            'seals', private.host_visit_bins_shown(v.id)) order by v.ended_at)
          from public.host_visits v where v.stay_id = x.stay_id and v.status = 'done'), '[]')
      ) order by x.status <> 'open', x.opened_at desc)
      from public.host_claims x join public.profiles r on r.id = x.renter_id join public.profiles h on h.id = x.host_id
      where case when p_application_id is null then x.status = 'open' else x.application_id = p_application_id end), '[]'),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'application_id', c.application_id, 'host', coalesce(h.full_name, h.email, 'Customer'),
        'practice', c.practice, 'code', c.code, 'status', c.status, 'asked_at', c.asked_at, 'due_at', c.due_at, 'missed_at', c.missed_at,
        'answered_at', c.answered_at, 'words', c.words,
        'bins', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'seal', b.seal, 'seal_read', b.seal_read, 'photo', b.photo, 'at', b.at) order by l.name), '[]')
          from public.host_spot_check_bins b join public.locations l on l.id = b.bin_id where b.check_id = c.id)) order by c.asked_at desc)
      from public.host_spot_checks c join public.host_applications a on a.id = c.application_id join public.profiles h on h.id = a.host_id
      where case when p_application_id is null then c.status = 'answered' or (c.status = 'open' and c.missed_at is not null)
        else c.application_id = p_application_id end), '[]'),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'application_id', x.application_id, 'reporter_id', x.reporter_id, 'about_id', x.about_id,
        'reporter', coalesce(r.full_name, r.email, 'Customer'), 'about', coalesce(o.full_name, o.email, 'Customer'),
        'blocked', exists (select 1 from public.host_blocks b where b.blocker_id = x.reporter_id and b.blocked_id = x.about_id),
        'words', x.words, 'at', x.at, 'closed_at', x.closed_at, 'closing_words', x.closing_words) order by x.closed_at is not null, x.at desc)
      from public.host_reports x join public.profiles r on r.id = x.reporter_id join public.profiles o on o.id = x.about_id
      where case when p_application_id is null then x.closed_at is null else x.application_id = p_application_id end), '[]'),
    'stops', coalesce((
      select jsonb_agg(jsonb_build_object('application_id', a.id, 'host', coalesce(h.full_name, h.email, 'Customer'),
        'words', a.stop_words, 'at', a.stop_asked_at) order by a.stop_asked_at)
      from public.host_applications a join public.profiles h on h.id = a.host_id
      where a.stop_asked_at is not null and (p_application_id is null or a.id = p_application_id)), '[]'),
    'move_outs', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'application_id', m.application_id, 'host', coalesce(h.full_name, h.email, 'Customer'),
        'practice', m.practice, 'reason', m.reason, 'collect_by', m.collect_by, 'started_at', m.started_at, 'ended_at', m.ended_at,
        'called_off', m.called_off,
        'people', (select coalesce(jsonb_agg(jsonb_build_object('stay_id', s.id, 'renter_id', r.id, 'renter', coalesce(r.full_name, r.email, 'Customer'),
            'phone', r.phone, 'asked_us_at', x.asked_us_at,
            'visit_at', (select v.starts_at from public.host_visits v where v.stay_id = s.id and v.kind = 'out' and v.status in ('booked', 'open', 'checking')),
            'left', case when m.ended_at is null then (select coalesce(jsonb_agg(jsonb_build_object('id', coalesce(l.bin_id, l.item_id), 'bin', l.bin_id is not null,
              'name', l.name, 'seal', l.seal, 'things', l.things) order by l.name), '[]') from private.move_out_left(m) l where l.stay_id = s.id) else '[]' end,
            'fetched', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'seal', p.seal, 'seal_whole', p.seal_whole, 'words', p.words,
              'at', p.at, 'to', t.name) order by p.id), '[]')
              from public.host_move_out_pieces p left join public.locations t on t.id = p.to_id where p.move_out_id = m.id and p.stay_id = s.id)
          ) order by r.full_name, s.id), '[]')
          from public.host_move_out_stays x join public.host_stays s on s.id = x.stay_id join public.profiles r on r.id = s.renter_id
          where x.move_out_id = m.id)) order by m.ended_at is not null, m.started_at desc)
      from public.host_move_outs m join public.host_applications a on a.id = m.application_id join public.profiles h on h.id = a.host_id
      where case when p_application_id is null then m.ended_at is null else m.application_id = p_application_id end), '[]'),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('stay_id', r.stay_id, 'side', r.side, 'by', coalesce(w.full_name, w.email, 'Customer'),
        'stars', r.stars, 'words', r.words, 'at', r.at, 'shows', private.review_shows(r), 'hidden_why', r.hidden_why) order by r.at desc)
      from public.host_reviews r join public.host_stays s on s.id = r.stay_id join public.host_applications a on a.id = s.application_id
      join public.profiles w on w.id = case r.side when 'renter' then s.renter_id else a.host_id end
      where a.id = p_application_id), '[]'));
end;
$$;

create function public.count_host_trouble()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_admin() then (
    (select count(*) from public.host_claims where status = 'open')
    + (select count(*) from public.host_spot_checks where status = 'answered' or (status = 'open' and missed_at is not null))
    + (select count(*) from public.host_reports where closed_at is null)
    + (select count(*) from public.host_applications where stop_asked_at is not null)
    + (select count(*) from public.host_move_outs where ended_at is null))::integer else 0 end;
$$;

-- ---------------------------------------------------------------------------
-- What was there already
-- ---------------------------------------------------------------------------
-- With what others said, and without who is blocked.
CREATE OR REPLACE FUNCTION public.find_hosts(p_bins integer, p_large integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.can_rent(auth.uid()) then
    raise exception 'Storing with a host is not open yet' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'host', private.first_name(a.host_id), 'area', a.area,
      'place_kind', a.place_kind, 'intro', a.intro, 'timezone', a.timezone,
      'opening', private.host_shown(a) -> 'opening', 'bins_left', r.bins, 'large_left', r.large,
      'bin_price_cents', a.bin_price_cents, 'large_price_cents', a.large_price_cents,
      'bin_intake_cents', a.bin_intake_cents, 'thing_intake_cents', a.thing_intake_cents,
      'rating', private.host_rating(a.host_id, 'host'), 'said', private.host_said(a.host_id))
      order by a.bin_price_cents * p_bins + a.large_price_cents * p_large, a.area, a.id)
    from public.host_applications a cross join lateral private.host_room_left(a.id) r
    where a.status = 'approved' and private.host_listed(a) and r.bins >= p_bins and r.large >= p_large
      and a.host_id <> auth.uid() and not private.host_blocked(a.host_id, auth.uid())
      and not exists (select 1 from public.host_helpers h where h.application_id = a.id and h.profile_id = auth.uid())
  ), '[]');
end;
$function$;

CREATE OR REPLACE FUNCTION public.ask_host(p_visit_id uuid, p_application_id uuid, p_what text, p_bins integer, p_large integer, p_starts_at timestamp with time zone, p_photos text[], p_rules_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.host_applications;
  s public.host_stays;
  v public.host_visits;
  v_left record;
begin
  if not private.can_rent(auth.uid()) then
    raise exception 'Storing with a host is not open yet' using errcode = '42501';
  end if;
  select * into a from public.host_applications where id = p_application_id for update;
  if exists (select 1 from public.host_visits x join public.host_stays y on y.id = x.stay_id
    where x.id = p_visit_id and y.renter_id = auth.uid()) then
    return;
  end if;
  if a.id is null or a.host_id = auth.uid() or not private.host_listed(a) or private.host_blocked(a.host_id, auth.uid()) or exists (
    select 1 from public.host_helpers h where h.application_id = a.id and h.profile_id = auth.uid()) then
    raise exception 'This host takes nothing in now. Choose another one' using errcode = '55000';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and stripe_payment_method_id is not null) then
    raise exception 'Add a card first. It is charged when you both confirm what came in' using errcode = '55000', hint = 'no_card';
  end if;
  if exists (select 1 from public.host_charges where renter_id = auth.uid() and status = 'failed') then
    raise exception 'A payment for your storage did not go through. Change your card first' using errcode = '55000', hint = 'host_unpaid';
  end if;
  if p_rules_version is null then
    raise exception 'Say yes to the rules first' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_what, ''))) not between 3 and 1000 then
    raise exception 'Say what you want to bring' using errcode = '22023';
  end if;
  if coalesce(p_bins, -1) < 0 or coalesce(p_large, -1) < 0 or p_bins + p_large = 0 then
    raise exception 'Say how many bins or large things you bring' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_photos) p where p !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'Those are not your photos' using errcode = '42501';
  end if;
  select * into v_left from private.host_room_left(a.id);
  if p_bins > v_left.bins or p_large > v_left.large then
    raise exception 'That does not fit there any more' using errcode = '55000';
  end if;
  if p_starts_at is null or not exists (select 1 from private.host_free_times(a.id) t where t = p_starts_at) then
    raise exception 'That time is taken or closed. Pick another one' using errcode = '55000';
  end if;
  select * into s from public.host_stays where application_id = a.id and renter_id = auth.uid() and ended_at is null for update;
  if s.practice then
    raise exception 'You are in a practice with this host. It has to end first' using errcode = '55000';
  elsif s.ends_on is not null then
    raise exception 'This storage ends soon. Collect your things, or take the notice back first' using errcode = '55000';
  elsif exists (select 1 from public.host_visits x where x.stay_id = s.id and x.status in ('asked', 'booked', 'open', 'checking')) then
    raise exception 'You have a visit planned with this host already' using errcode = '55000';
  end if;
  if s.id is null then
    insert into public.host_stays (application_id, renter_id, created_by) values (a.id, auth.uid(), auth.uid()) returning * into s;
  end if;
  insert into public.host_visits (id, stay_id, application_id, kind, status, starts_at, what, bins, large, photos,
    bin_price_cents, large_price_cents, bin_intake_cents, thing_intake_cents, rules_version, code)
  values (p_visit_id, s.id, a.id, 'in', 'asked', p_starts_at, trim(p_what), p_bins, p_large, coalesce(p_photos, '{}'),
    a.bin_price_cents, a.large_price_cents, a.bin_intake_cents, a.thing_intake_cents, p_rules_version, private.new_host_code())
  returning * into v;
  perform private.tell_host(v, private.first_name(auth.uid()) || ' wants to store with you',
    'They want to come ' || private.host_when(v) || ' with ' || p_bins || ' bins and ' || p_large
      || E' large things.\n\nSay yes or no within 3 days.');
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_host_storage()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'can_find', private.can_rent(auth.uid()),
    'notice_days', (select jsonb_build_object('you', host_notice_renter_days, 'host', host_notice_host_days,
      'claim', host_claim_days) from public.settings),
    'card', (select stripe_payment_method_id is not null from public.profiles where id = auth.uid()),
    'payments', coalesce((
      select jsonb_agg(private.host_charge_shown(c) || jsonb_build_object('host', private.first_name(c.host_id)) order by c.created_at desc)
      from (select * from public.host_charges where renter_id = auth.uid() and status <> 'waived' order by created_at desc limit 60) c), '[]'),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'application_id', a.id, 'host', private.first_name(a.host_id), 'area', a.area,
        'address', case when s.accepted_at is not null and s.ended_at is null then a.address end,
        'timezone', a.timezone, 'opening', private.host_shown(a) -> 'opening',
        'accepted', s.accepted_at is not null, 'ended', s.ended_at is not null,
        'notice_by', s.notice_by, 'ends_on', s.ends_on,
        -- Everything has to leave at once, and if they asked us to get it.
        'leaving', (select jsonb_build_object('reason', m.reason, 'asked_us', x.asked_us_at is not null)
          from public.host_move_outs m join public.host_move_out_stays x on x.move_out_id = m.id
          where x.stay_id = s.id and m.ended_at is null),
        -- The last surprise check that was right, for a bin of theirs.
        'checked_at', (select max(b.at) from public.host_spot_check_bins b join public.host_spot_checks c on c.id = b.check_id
          join public.host_bins h on h.location_id = b.bin_id where h.stay_id = s.id and c.status = 'right'),
        'rent', case when s.rent_to is not null then jsonb_build_object('paid_to', s.rent_to,
          'month_cents', coalesce((select sum(r.each_cents * r.count) from private.host_rented(s.id) r), 0)) end,
        'bins', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'seal', b.seal) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id where b.stay_id = s.id), '[]'),
        'things', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing'), 'bin_id', t.bin_id,
            'photo', private.photo_of(i.id)) order by i.created_at, i.id)
          from private.host_stay_items(s.id) t join public.items i on i.id = t.item_id), '[]'),
        'visit', case when v.status in ('asked', 'booked', 'open', 'checking')
          or (v.status in ('declined', 'cancelled', 'expired') and v.ended_at > now() - interval '14 days') then
          jsonb_build_object('id', v.id, 'kind', v.kind, 'status', v.status, 'starts_at', v.starts_at, 'what', v.what,
            'bins', v.bins, 'large', v.large, 'words', v.words, 'ended_by', v.ended_by, 'problem', v.problem,
            'code', case when v.status = 'booked' then v.code end,
            'bill', case when v.status = 'checking' then private.host_visit_bill(v) end,
            'bin_price_cents', v.bin_price_cents, 'large_price_cents', v.large_price_cents,
            'bin_intake_cents', v.bin_intake_cents, 'thing_intake_cents', v.thing_intake_cents,
            'items', coalesce((select jsonb_agg(x.item_id) from public.host_visit_items x where x.visit_id = v.id), '[]'),
            'seals', private.host_visit_bins_shown(v.id)) end
      ) order by s.ended_at is not null, s.created_at desc)
      from public.host_stays s join public.host_applications a on a.id = s.application_id
      left join lateral (select * from public.host_visits x where x.stay_id = s.id
        order by x.status in ('asked', 'booked', 'open', 'checking') desc, x.asked_at desc limit 1) v on true
      where s.renter_id = auth.uid() and not s.practice
        and (s.ended_at is null or (s.ended_at > now() - interval '14 days' and v.status in ('declined', 'cancelled', 'expired')
          -- Only the last word of each host.
          and not exists (select 1 from public.host_visits y join public.host_stays z on z.id = y.stay_id
            where z.application_id = a.id and z.renter_id = s.renter_id and y.asked_at > v.asked_at)))), '[]'));
$function$;

CREATE OR REPLACE FUNCTION public.host_work()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'place_name', a.place_name, 'mine', a.host_id = auth.uid(), 'state', private.host_state(a),
    'trained', case when a.host_id = auth.uid() then a.trained_at is not null else exists (
      select 1 from public.host_helpers h
      where h.application_id = a.id and h.profile_id = auth.uid() and h.trained_at is not null) end,
    'bins_max', a.bins_max, 'large_max', a.large_max, 'timezone', a.timezone, 'listed', private.host_listed(a),
    'notice_days', (select host_notice_host_days from public.settings),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'practice', c.practice, 'code', c.code, 'due_at', c.due_at, 'missed', c.missed_at is not null,
        'bins', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'done', b.photo is not null) order by l.name), '[]')
          from public.host_spot_check_bins b join public.locations l on l.id = b.bin_id
          join public.host_bins h on h.location_id = b.bin_id where b.check_id = c.id)) order by c.due_at)
      from public.host_spot_checks c where c.application_id = a.id and c.status = 'open'), '[]'),
    'move_outs', coalesce((select jsonb_agg(jsonb_build_object('practice', m.practice, 'reason', m.reason, 'collect_by', m.collect_by) order by m.started_at)
      from public.host_move_outs m where m.application_id = a.id and m.ended_at is null), '[]'),
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'stay_id', v.stay_id, 'renter', private.first_name(s.renter_id),
        'kind', v.kind, 'status', v.status, 'starts_at', v.starts_at, 'what', v.what, 'bins', v.bins, 'large', v.large,
        'photos', v.photos, 'problem', v.problem,
        'rating', case when v.status = 'asked' then private.host_rating(s.renter_id, 'renter') end,
        'missing', case when v.status = 'open' then private.host_visit_missing(v) end,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', coalesce(i.title, 'Thing'), 'bin_id', t.bin_id)
            order by i.created_at, i.id)
          from public.host_visit_items x join public.items i on i.id = x.item_id
          left join private.host_stay_items(v.stay_id) t on t.item_id = i.id where x.visit_id = v.id), '[]'),
        'seals', private.host_visit_bins_shown(v.id)) order by v.starts_at, v.id)
      from public.host_visits v join public.host_stays s on s.id = v.stay_id
      where v.application_id = a.id and v.status in ('asked', 'booked', 'open', 'checking')), '[]'),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'renter', private.first_name(s.renter_id), 'practice', s.practice,
        'notice_by', s.notice_by, 'ends_on', s.ends_on,
        'cannot_take_in', coalesce(private.host_cannot_take_in(a, s.practice),
          case when not s.practice and private.open_visit(s.id, 'in') is null then 'You take things in at a booked visit, after their code' end),
        'bins', coalesce((
          select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'code', lb.code, 'seal', b.seal) order by l.created_at, l.id)
          from public.host_bins b join public.locations l on l.id = b.location_id
          left join public.labels lb on lb.target_type = 'bin' and lb.target_id = l.id and lb.retired_at is null
          where b.stay_id = s.id), '[]'),
        'things', coalesce((
          select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'code', il.code,
            'bin_id', t.bin_id, 'at', i.created_at, 'photo', private.photo_of(i.id)) order by i.created_at desc, i.id)
          from private.host_stay_items(s.id) t join public.items i on i.id = t.item_id
          left join public.labels il on il.id = i.label_id), '[]')
      ) order by s.created_at, s.id)
      from public.host_stays s where s.application_id = a.id and s.ended_at is null and s.accepted_at is not null), '[]')
  ) || private.host_room_used(a.id) order by a.host_id = auth.uid() desc, a.created_at), '[]')
  from public.host_applications a where a.id in (select private.my_host_places());
$function$;

CREATE OR REPLACE FUNCTION public.give_host_notice(p_stay_id uuid, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.host_stays;
  a public.host_applications;
  v_side text;
  v_day date;
  v_other uuid;
begin
  select x.* into a from public.host_applications x join public.host_stays y on y.application_id = x.id
  where y.id = p_stay_id for update of x;
  select * into s from public.host_stays where id = p_stay_id for update;
  v_side := case auth.uid() when s.renter_id then 'renter' when a.host_id then 'host' end;
  if v_side is null then
    raise exception 'That is not yours to end' using errcode = '42501';
  end if;
  if s.ended_at is not null or s.accepted_at is null or s.practice then
    raise exception 'There is nothing to end' using errcode = '55000';
  end if;
  if (private.live_move_out(a.id, false)).id is not null then
    raise exception 'Everything leaves this space already. Collect it by %', to_char(s.ends_on, 'FMMonth FMDD') using errcode = '55000';
  end if;
  v_other := case v_side when 'renter' then a.host_id else s.renter_id end;
  if not p_on then
    if s.notice_by is distinct from v_side then
      raise exception 'You did not give notice' using errcode = '55000';
    end if;
    update public.host_stays set notice_by = null, ends_on = null where id = s.id;
    perform private.tell_person(v_other, 'The notice is taken back',
      private.first_name(auth.uid()) || ' took the notice back. The storage goes on.',
      case v_side when 'host' then 'See it under Transfer, Store with a host.' else 'See it in the STOR.IST Staff app.' end);
    return;
  end if;
  select (now() at time zone a.timezone)::date + case v_side when 'renter' then host_notice_renter_days else host_notice_host_days end
  into v_day from public.settings;
  if s.ends_on is not null and s.ends_on <= v_day then
    raise exception 'It ends on % already', to_char(s.ends_on, 'FMMonth FMDD') using errcode = '55000';
  end if;
  update public.host_stays set notice_by = v_side, ends_on = v_day where id = s.id;
  if v_side = 'host' then
    perform private.tell_person(s.renter_id, 'Your host stops storing your things',
      'Please collect everything by ' || to_char(v_day, 'FMMonth FMDD, YYYY') || '. Pick a time in the app.', 'See it under Transfer, Store with a host.');
  else
    perform private.tell_person(a.host_id, private.first_name(s.renter_id) || ' stops storing with you',
      'They collect everything by ' || to_char(v_day, 'FMMonth FMDD, YYYY') || '.', 'See it in the STOR.IST Staff app.');
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.end_host_stay(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.host_stays;
  v_item uuid;
begin
  perform private.require_admin();
  -- The application first, as the host's own functions do.
  perform 1 from public.host_applications x join public.host_stays y on y.application_id = x.id where y.id = p_id for update of x;
  select * into s from public.host_stays where id = p_id for update;
  if s.id is null or s.ended_at is not null then
    raise exception 'That has ended already' using errcode = 'P0002';
  end if;
  if not s.practice then
    raise exception 'It ends when they have collected everything' using errcode = '55000';
  end if;
  if exists (select 1 from public.host_claims where stay_id = s.id and status = 'open') then
    raise exception 'Close what went wrong first' using errcode = '55000';
  end if;
  if (private.live_move_out(s.application_id, true)).id is not null then
    raise exception 'Finish the practice move-out first' using errcode = '55000';
  end if;
  update public.host_spot_checks set status = 'off', answered_at = now()
  where application_id = s.application_id and practice and status = 'open';
  for v_item in select item_id from private.host_stay_items(s.id) order by item_id loop
    perform private.host_thing_gone(v_item, 'Practice ended');
  end loop;
  update public.labels l set retired_at = now()
  where l.target_type = 'bin' and l.retired_at is null
    and l.target_id in (select location_id from public.host_bins where stay_id = s.id);
  update public.host_stays set ended_at = now() where id = s.id;
  perform private.add_host_event(s.application_id, 'stay_ended', 'Practice');
end;
$function$;

CREATE OR REPLACE FUNCTION private.deletion_blockers(p_customer_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_out text[] := '{}';
  v_count integer;
  v_until timestamptz;
  v_balance integer;
  v_month date := date_trunc('month', now() at time zone 'America/Vancouver')::date;
begin
  if exists (select 1 from public.pickups where customer_id = p_customer_id and status = 'booked') then
    v_out := v_out || 'You have a pickup booked. Cancel it first.'::text;
  end if;

  select count(*) into v_count from public.items
  where owner_id = p_customer_id and not in_own_place and status in ('in_transit', 'stored', 'for_sale', 'return_requested', 'ready');
  if v_count > 0 then
    v_out := v_out || case when v_count = 1 then '1 thing is still with us. Bring it home first.'
      else format('%s things are still with us. Bring them home first.', v_count) end;
  end if;

  if exists (select 1 from public.host_stays s join public.host_applications a on a.id = s.application_id
    where a.host_id = p_customer_id and s.ended_at is null and s.accepted_at is not null) then
    v_out := v_out || 'You still keep things for someone as a host. They have to be collected first.'::text;
  end if;
  if exists (select 1 from public.host_visits v join public.host_stays s on s.id = v.stay_id
    where s.renter_id = p_customer_id and v.status in ('asked', 'booked', 'open', 'checking')) then
    v_out := v_out || 'You have a visit planned with a host. Cancel it first.'::text;
  end if;
  select sum(amount_cents) into v_count from public.host_charges
  where renter_id = p_customer_id and status in ('due', 'processing', 'failed');
  if v_count > 0 then
    v_out := v_out || format('You owe %s for storage with a host.', private.money(v_count));
  end if;
  if exists (select 1 from public.host_charges where host_id = p_customer_id and status in ('due', 'processing')) then
    v_out := v_out || 'Rent for your space is on its way to you.'::text;
  end if;
  if exists (select 1 from public.host_claims where status = 'open' and p_customer_id in (renter_id, host_id)) then
    v_out := v_out || 'Something that went wrong with a host is still open. We decide on it first.'::text;
  end if;
  if exists (select 1 from public.items where owner_id = p_customer_id and status = 'sold') then
    v_out := v_out || 'Something you sold is waiting for its buyer.'::text;
  end if;

  select max(o.return_window_ends_at) into v_until
  from public.orders o join public.items i on i.id = o.item_id
  where i.owner_id = p_customer_id and o.status = 'handed_over' and o.return_window_ends_at > now();
  if v_until is not null then
    v_out := v_out || format('A buyer can still return something you sold, until %s.',
      to_char(v_until at time zone 'America/Vancouver', 'FMMonth FMDD'));
  end if;
  if exists (
    select 1 from public.orders o join public.items i on i.id = o.item_id
    where i.owner_id = p_customer_id and o.dispute_status = 'open'
  ) then
    v_out := v_out || 'A buyer has disputed a payment for something you sold.'::text;
  end if;

  if exists (select 1 from public.payouts where customer_id = p_customer_id and status in ('requested', 'approved')) then
    v_out := v_out || 'A payout to your bank is on its way.'::text;
  end if;

  -- Storage is billed after the month ends.
  if exists (
    select 1 from public.rentals r
    where r.customer_id = p_customer_id
      and (r.ended_at at time zone 'America/Vancouver')::date >= v_month - interval '1 month'
      and not exists (
        select 1 from public.statements s
        where s.customer_id = p_customer_id
          and s.period = date_trunc('month', r.ended_at at time zone 'America/Vancouver')::date
      )
  ) then
    v_out := v_out || 'Your last storage bill comes on the 1st of the month.'::text;
  end if;

  select coalesce(sum(amount), 0) into v_balance from public.ledger_entries where customer_id = p_customer_id;
  if v_balance > 0 then
    v_out := v_out || format('You owe $%s.', to_char(v_balance / 100.0, 'FM999990.00'));
  elsif v_balance < 0 then
    v_out := v_out || format('We owe you $%s. Ask for a payout under Money, or write to us if you cannot.',
      to_char(-v_balance / 100.0, 'FM999990.00'));
  end if;
  return v_out;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------------
revoke execute on function
  private.host_evidence_photos,
  private.check_own_photos,
  private.host_check_left,
  private.tell_host_of,
  private.make_host_check,
  private.pause_for_check,
  private.run_host_checks,
  private.lock_my_stay,
  private.host_claimable_items,
  private.can_claim,
  private.tell_claim,
  private.lock_my_claim,
  private.review_shows,
  private.can_review,
  private.host_rating,
  private.host_said,
  private.host_blocked,
  private.live_move_out,
  private.move_out_left,
  private.claim_notes
from public, anon, authenticated;
grant execute on function private.host_evidence_photos() to authenticated;

revoke execute on function
  public.host_photos_to_keep,
  public.ask_host_check,
  public.answer_host_check,
  public.close_host_check,
  public.open_host_claim,
  public.add_to_host_claim,
  public.withdraw_host_claim,
  public.close_host_claim,
  public.review_host_stay,
  public.hide_host_review,
  public.block_host_person,
  public.report_host_person,
  public.close_host_report,
  public.ask_host_stop,
  public.start_host_move_out,
  public.ask_us_to_collect,
  public.fetch_from_host,
  public.end_host_move_out,
  public.my_host_trust,
  public.host_trust,
  public.count_host_trouble
from public, anon;
revoke execute on function public.host_photos_to_keep(uuid) from authenticated;
grant execute on function public.host_photos_to_keep(uuid) to service_role;
grant execute on function
  public.ask_host_check,
  public.answer_host_check,
  public.close_host_check,
  public.open_host_claim,
  public.add_to_host_claim,
  public.withdraw_host_claim,
  public.close_host_claim,
  public.review_host_stay,
  public.hide_host_review,
  public.block_host_person,
  public.report_host_person,
  public.close_host_report,
  public.ask_host_stop,
  public.start_host_move_out,
  public.ask_us_to_collect,
  public.fetch_from_host,
  public.end_host_move_out,
  public.my_host_trust,
  public.host_trust,
  public.count_host_trouble
to authenticated;
