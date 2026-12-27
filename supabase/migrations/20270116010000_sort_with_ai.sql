-- Sorting things into categories, and a kind within each ("Climbing"). The apps that read a photo
-- send both along with the name. Everything else waits in a queue, and sort-things reads the names,
-- then looks at a photo of the ones it is not sure about. What is still unclear goes on its owner's
-- list to check. What a person chose is never changed.

-- ---------------------------------------------------------------------------
-- Categories and kinds
-- ---------------------------------------------------------------------------
update public.categories set position = 15 where slug = 'other';
insert into public.categories (slug, name, position) values ('papers', 'Papers and keepsakes', 14);

create table public.category_kinds (
  slug text primary key check (slug ~ '^[a-z][a-z-]*$'),
  category text not null references public.categories (slug) on delete restrict,
  name text not null,
  position smallint not null,
  unique (category, position)
);
comment on table public.category_kinds is 'The second level: what sort of thing within a category.';
insert into public.category_kinds (category, slug, name, position) values
  ('furniture', 'seating', 'Chairs and sofas', 1),
  ('furniture', 'tables', 'Tables and desks', 2),
  ('furniture', 'beds', 'Beds and mattresses', 3),
  ('furniture', 'shelves', 'Shelves and cabinets', 4),
  ('furniture', 'furniture-parts', 'Furniture parts', 5),
  ('kitchen', 'cookware', 'Pots and pans', 1),
  ('kitchen', 'dishes', 'Dishes and glasses', 2),
  ('kitchen', 'kitchen-tools', 'Kitchen tools', 3),
  ('kitchen', 'food-storage', 'Jars and food storage', 4),
  ('home', 'decor', 'Decor', 1),
  ('home', 'bedding', 'Bedding and linen', 2),
  ('home', 'lighting', 'Lighting', 3),
  ('home', 'baskets', 'Baskets and storage', 4),
  ('home', 'windows-doors', 'Windows and doors', 5),
  ('home', 'pets', 'Pet things', 6),
  ('appliances', 'kitchen-appliances', 'Kitchen appliances', 1),
  ('appliances', 'cleaning', 'Vacuums and cleaning', 2),
  ('appliances', 'heating-cooling', 'Heating and cooling', 3),
  ('electronics', 'audio', 'Audio', 1),
  ('electronics', 'computers', 'Computers and phones', 2),
  ('electronics', 'cameras', 'Cameras', 3),
  ('electronics', 'screens', 'TVs and screens', 4),
  ('electronics', 'cables', 'Cables and power', 5),
  ('electronics', 'wearables', 'Watches and wearables', 6),
  ('bikes', 'whole-bikes', 'Bikes', 1),
  ('bikes', 'bike-parts', 'Parts and tools', 2),
  ('bikes', 'bike-helmets', 'Helmets and pads', 3),
  ('bikes', 'bike-shoes', 'Bike shoes', 4),
  ('bikes', 'bike-bags', 'Bags and racks', 5),
  ('snow', 'skis', 'Skis and poles', 1),
  ('snow', 'snowboards', 'Snowboards', 2),
  ('snow', 'snow-boots', 'Ski and snowboard boots', 3),
  ('snow', 'snow-helmets', 'Helmets and goggles', 4),
  ('snow', 'avalanche', 'Avalanche safety', 5),
  ('snow', 'tuning', 'Tuning and wax', 6),
  ('snow', 'skates-sleds', 'Skates and sleds', 7),
  ('outdoors', 'camping', 'Camping', 1),
  ('outdoors', 'climbing', 'Climbing', 2),
  ('outdoors', 'hiking', 'Hiking', 3),
  ('outdoors', 'packs', 'Packs', 4),
  ('outdoors', 'water', 'Water', 5),
  ('outdoors', 'team-sports', 'Team sports', 6),
  ('outdoors', 'fitness', 'Fitness', 7),
  ('outdoors', 'hunting-fishing', 'Fishing and hunting', 8),
  ('tools', 'hand-tools', 'Hand tools', 1),
  ('tools', 'power-tools', 'Power tools', 2),
  ('tools', 'hardware', 'Hardware', 3),
  ('tools', 'paint', 'Paint and finish', 4),
  ('tools', 'building', 'Building materials', 5),
  ('tools', 'garden', 'Garden', 6),
  ('tools', 'work-safety', 'Workwear and safety', 7),
  ('vehicles', 'car-parts', 'Parts', 1),
  ('vehicles', 'tires', 'Tires and wheels', 2),
  ('vehicles', 'car-racks', 'Racks and carriers', 3),
  ('vehicles', 'car-care', 'Fluids and care', 4),
  ('kids', 'toys', 'Toys', 1),
  ('kids', 'baby', 'Baby gear', 2),
  ('kids', 'kids-clothing', 'Kids'' clothing', 3),
  ('clothing', 'tops', 'Tops', 1),
  ('clothing', 'bottoms', 'Pants and skirts', 2),
  ('clothing', 'jackets', 'Jackets and coats', 3),
  ('clothing', 'dresses', 'Dresses and suits', 4),
  ('clothing', 'shoes', 'Shoes', 5),
  ('clothing', 'hats', 'Hats', 6),
  ('clothing', 'bags', 'Bags', 7),
  ('clothing', 'accessories', 'Accessories', 8),
  ('media', 'books', 'Books', 1),
  ('media', 'games', 'Games and puzzles', 2),
  ('media', 'records', 'Music and films', 3),
  ('media', 'instruments', 'Instruments', 4),
  ('papers', 'photos', 'Photos and albums', 1),
  ('papers', 'documents', 'Papers and files', 2),
  ('papers', 'keepsakes', 'Keepsakes', 3),
  ('other', 'office', 'Office supplies', 1),
  ('other', 'personal-care', 'Personal care', 2),
  ('other', 'crafts', 'Crafts and sewing', 3),
  ('other', 'seasonal', 'Holiday decorations', 4);
alter table public.category_kinds enable row level security;
create policy "Anyone reads kinds" on public.category_kinds for select to anon, authenticated using (true);
revoke all on public.category_kinds from anon, authenticated;
grant select on public.category_kinds to anon, authenticated;

-- ---------------------------------------------------------------------------
-- On each thing
-- ---------------------------------------------------------------------------
-- What was sorted together, so that one tap takes it all back.
create table private.sorts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  -- Taken back, or looked at and kept: what comes after is another one.
  closed_at timestamptz
);
create index on private.sorts (owner_id, last_at desc);
alter table private.sorts enable row level security;
revoke all on private.sorts from public, anon, authenticated;

alter table public.items
  add column kind text references public.category_kinds (slug) on delete restrict,
  add column category_by text check (category_by in ('person', 'ai')),
  add column category_at timestamptz,
  add column sorted_in uuid references private.sorts (id) on delete set null,
  add column sort_guesses jsonb check (jsonb_typeof(sort_guesses) = 'array'),
  add constraint items_kind_needs_category check (kind is null or category is not null);
comment on column public.items.kind is 'What sort of thing it is within its category.';
comment on column public.items.category_by is
  'Who chose the category, or took it off. What a person chose is never changed by the AI.';
comment on column public.items.sorted_in is 'The sorting that gave it its category, to take back in one go.';
comment on column public.items.sort_guesses is
  'Set when the AI could not tell: at most two of {category, kind} to choose from. Null otherwise.';
create index items_kind_idx on public.items (kind);
create index items_sorted_in on public.items (sorted_in) where sorted_in is not null;
create index items_to_check on public.items (owner_id) where sort_guesses is not null;

update public.items set category_by = 'person', category_at = updated_at where category is not null;

-- Whichever function changes it: a person did, unless private.sort_item says otherwise.
create function private.items_category_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_by text := nullif(current_setting('storage.sorting', true), '');
begin
  -- A kind belongs to one category, so it does not survive a change of that.
  if new.kind is not null and not exists (
    select 1 from public.category_kinds k where k.slug = new.kind and k.category = new.category
  ) then
    new.kind := null;
  end if;
  if tg_op = 'INSERT' and new.category is null then
    return new;
  end if;
  if tg_op = 'INSERT' or (new.category, new.kind) is distinct from (old.category, old.kind) then
    new.category_by := case v_by when 'undo' then null when 'ai' then 'ai' else 'person' end;
    new.category_at := now();
    new.sort_guesses := null;
    if v_by is distinct from 'ai' then
      new.sorted_in := null;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.items_category_by() from public, anon, authenticated;
create trigger items_category_by before insert or update of category, kind on public.items
  for each row execute function private.items_category_by();

-- ---------------------------------------------------------------------------
-- What waits to be sorted
-- ---------------------------------------------------------------------------
create table private.sort_queue (
  item_id uuid primary key references public.items (id) on delete cascade,
  -- Changes when the thing does, so an answer about its old name does not end the wait.
  asked uuid not null default gen_random_uuid(),
  step text not null default 'name' check (step in ('name', 'photo')),
  not_before timestamptz not null default now(),
  tries integer not null default 0,
  -- From its name, in case the photo does not help.
  guesses jsonb not null default '[]'
);
create index on private.sort_queue (not_before);
alter table private.sort_queue enable row level security;
revoke all on private.sort_queue from public, anon, authenticated;

-- Never one taken at the door: it can show someone's home.
create function private.sort_photo(p_item_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.small_path, p.storage_path) from public.item_photos p
  where p.item_id = p_item_id and p.kind <> 'door_verification'
  order by p.is_main desc, p.kind = 'listing' desc, p.kind = 'intake' desc, p.created_at
  limit 1;
$$;
revoke execute on function private.sort_photo(uuid) from public, anon, authenticated;

create function private.ask_sort(p_item_id uuid, p_wait interval)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.sort_queue (item_id, not_before) values (p_item_id, now() + p_wait)
  on conflict (item_id) do update
    set asked = gen_random_uuid(), step = 'name', not_before = excluded.not_before, tries = 0, guesses = '[]';
$$;
revoke execute on function private.ask_sort(uuid, interval) from public, anon, authenticated;

-- Two minutes, because what the photo said usually follows at once, and names are saved while they
-- are being typed.
create function private.items_ask_sort()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ask_sort(new.id, interval '2 minutes');
  return null;
end;
$$;
revoke execute on function private.items_ask_sort() from public, anon, authenticated;
create trigger items_ask_sort_new after insert on public.items
  for each row when (new.category is null) execute function private.items_ask_sort();
create trigger items_ask_sort_changed after update on public.items
  for each row when (
    (old.title, old.brand, old.model) is distinct from (new.title, new.brand, new.model)
    and new.category_by is distinct from 'person' and new.listed_at is null
  ) execute function private.items_ask_sort();

-- A first photo can settle what its name could not.
create function private.photos_ask_sort()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.items i where i.id = new.item_id and i.category is null and i.category_by is null) then
    perform private.ask_sort(new.item_id, interval '2 minutes');
  end if;
  return null;
end;
$$;
revoke execute on function private.photos_ask_sort() from public, anon, authenticated;
create trigger item_photos_ask_sort after insert on public.item_photos
  for each row when (new.kind <> 'door_verification') execute function private.photos_ask_sort();

insert into private.sort_queue (item_id)
select id from public.items
where category is null and status not in ('sold', 'handed_over', 'returned') and removed_at is null;

-- What the AI says. True when it was used: not over a person's choice, and not in the shop.
create function private.sort_item(p_item_id uuid, p_category text, p_kind text, p_sort_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not exists (select 1 from public.categories where slug = p_category) then
    return false;
  end if;
  perform set_config('storage.sorting', 'ai', true);
  update public.items
  set category = p_category, kind = p_kind, sorted_in = p_sort_id, sort_guesses = null
  where id = p_item_id and category_by is distinct from 'person' and listed_at is null;
  get diagnostics v_count = row_count;
  perform set_config('storage.sorting', '', true);
  return v_count > 0;
end;
$$;
revoke execute on function private.sort_item(uuid, text, text, uuid) from public, anon, authenticated;

-- With the name, from its own photo. An older app sends nothing, and then the queue sorts it.
create function private.set_sorted(p_item_id uuid, p_category text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.sort_item(p_item_id, p_category, p_kind, null) then
    delete from private.sort_queue where item_id = p_item_id;
  end if;
end;
$$;
revoke execute on function private.set_sorted(uuid, text, text) from public, anon, authenticated;

-- Sent by the staff app right after the scan that adds the thing, as set_thing_estimate is.
create function public.set_thing_sorted(p_item_id uuid, p_category text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() and not exists (
    select 1 from public.pickup_items pi join public.items i on i.id = pi.item_id
    where pi.item_id = p_item_id and i.status = 'in_transit' and private.works_pickup(pi.pickup_id)
  ) then
    raise exception 'Staff only' using errcode = '42501';
  end if;
  perform private.set_sorted(p_item_id, p_category, p_kind);
end;
$$;
revoke execute on function public.set_thing_sorted(uuid, text, text) from public, anon;
grant execute on function public.set_thing_sorted(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The job
-- ---------------------------------------------------------------------------
-- The next things to sort, all of one owner, with what that owner lately chose as examples:
-- {"step", "things": [{"item_id", "asked", "title", "brand", "model", "size", "photo"}],
--  "examples": [{"title", "brand", "category", "kind"}]}. Null when nothing waits.
-- Taking them puts them off, longer each time, so a failure is tried again.
create function public.take_sorting(p_names integer, p_photos integer)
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
  where q.not_before <= now()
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
revoke execute on function public.take_sorting(integer, integer) from public, anon, authenticated;
grant execute on function public.take_sorting(integer, integer) to service_role;

-- p_values: [{"item_id", "asked", "sure", "guesses": [{"category", "kind"}]}], the best guess first.
-- Returns how many were sorted.
create function public.save_sorting(p_values jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_wait private.sort_queue;
  v_item public.items;
  v_guesses jsonb;
  v_sort uuid;
  v_sorted integer := 0;
begin
  if not private.is_service() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for v in select * from jsonb_to_recordset(p_values) as x (item_id uuid, asked uuid, sure boolean, guesses jsonb) loop
    select * into v_item from public.items where id = v.item_id for update;
    select * into v_wait from private.sort_queue q where q.item_id = v.item_id and q.asked = v.asked;
    -- Gone or renamed while Claude was thinking: this answer is for something else.
    if v_wait.item_id is null then
      continue;
    end if;
    -- Only what is on our lists.
    select coalesce(jsonb_agg(jsonb_build_object('category', c.slug, 'kind', k.slug) order by g.n), '[]')
    into v_guesses
    from jsonb_array_elements(v.guesses) with ordinality g (e, n)
    join public.categories c on c.slug = g.e->>'category'
    left join public.category_kinds k on k.slug = g.e->>'kind' and k.category = c.slug
    where g.n <= 2;

    if v.sure and jsonb_array_length(v_guesses) > 0 then
      select id into v_sort from private.sorts
      where owner_id = v_item.owner_id and closed_at is null and last_at > now() - interval '1 hour'
      order by last_at desc limit 1;
      if v_sort is null then
        insert into private.sorts (owner_id) values (v_item.owner_id) returning id into v_sort;
      else
        update private.sorts set last_at = now() where id = v_sort;
      end if;
      if private.sort_item(v_item.id, v_guesses->0->>'category', v_guesses->0->>'kind', v_sort) then
        v_sorted := v_sorted + 1;
      end if;
    elsif v_wait.step = 'name' and private.sort_photo(v_item.id) is not null then
      update private.sort_queue
      set step = 'photo', not_before = now(), tries = 0, guesses = v_guesses where item_id = v_item.id;
      continue;
    else
      -- After a rename it may still have the category it had.
      update public.items
      set sort_guesses = case when jsonb_array_length(v_guesses) > 0 then v_guesses else v_wait.guesses end
      where id = v_item.id and category is null and category_by is null;
    end if;
    delete from private.sort_queue where item_id = v_item.id;
  end loop;
  return v_sorted;
end;
$$;
revoke execute on function public.save_sorting(jsonb) from public, anon, authenticated;
grant execute on function public.save_sorting(jsonb) to service_role;

-- The same switch as lists from photos: both are us asking Claude about a customer's things.
select cron.schedule('sort-things', '* * * * *', $$
  select private.call_function('sort-things')
  where (select pickup_photo_lists from public.settings)
    and exists (select 1 from private.sort_queue where not_before <= now())
$$);

-- ---------------------------------------------------------------------------
-- What people do
-- ---------------------------------------------------------------------------
-- Its owner, their team, or staff chooses. Choosing what the AI chose makes it theirs.
create function public.set_item_category(p_item_id uuid, p_category text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items;
  v_category text := nullif(p_category, '');
  v_kind text := nullif(p_kind, '');
begin
  if private.user_role() = 'customer' then
    v_item := private.my_item(p_item_id);
    if v_item.listed_at is not null then
      raise exception 'We have already checked this one. Send us a message to change it.' using errcode = '22023';
    end if;
  else
    perform private.require_staff();
    select * into v_item from public.items where id = p_item_id for update;
    if not found then
      raise exception 'No such item' using errcode = 'P0002';
    end if;
    if v_item.listed_at is not null and v_category is null then
      raise exception 'It is in the shop, so it needs a category' using errcode = '22023';
    end if;
  end if;
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  if v_category is not null and not exists (select 1 from public.categories where slug = v_category) then
    raise exception 'No such category' using errcode = '22023';
  end if;
  if v_kind is not null and not exists (
    select 1 from public.category_kinds where slug = v_kind and category = v_category
  ) then
    raise exception 'That kind is in another category' using errcode = '22023';
  end if;
  update public.items
  set category = v_category, kind = v_kind, category_by = 'person', category_at = now(),
    sorted_in = null, sort_guesses = null
  where id = p_item_id;
  delete from private.sort_queue where item_id = p_item_id;
end;
$$;
revoke execute on function public.set_item_category(uuid, text, text) from public, anon;
grant execute on function public.set_item_category(uuid, text, text) to authenticated;

-- Everything of one customer: themselves, or someone who manages all of it for them.
create function private.sorts_for(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner_id = auth.uid() or p_owner_id in (select private.team_owners(true));
$$;
revoke execute on function private.sorts_for(uuid) from public, anon, authenticated;

-- How sorting is going: {"on", "waiting", "sort_id", "sorted_at"}. The things say the rest.
create function public.my_sorting(p_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_on boolean;
  v_sort private.sorts;
begin
  select pickup_photo_lists into v_on from public.settings;
  if not coalesce(private.sorts_for(p_owner_id), false) then
    return jsonb_build_object('on', false, 'waiting', 0, 'sort_id', null, 'sorted_at', null);
  end if;
  select * into v_sort from private.sorts
  where owner_id = p_owner_id and closed_at is null order by last_at desc limit 1;
  return jsonb_build_object('on', v_on,
    'waiting', case when v_on then (
      select count(*) from private.sort_queue q join public.items i on i.id = q.item_id
      where i.owner_id = p_owner_id and i.removed_at is null and i.category is null and i.category_by is null
        and i.status not in ('sold', 'handed_over', 'returned')) else 0 end,
    'sort_id', v_sort.id, 'sorted_at', v_sort.last_at);
end;
$$;
revoke execute on function public.my_sorting(uuid) from public, anon;
grant execute on function public.my_sorting(uuid) to authenticated;

-- Everything without a category, again. Returns how many wait.
create function public.sort_my_things(p_owner_id uuid)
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
revoke execute on function public.sort_my_things(uuid) from public, anon;
grant execute on function public.sort_my_things(uuid) to authenticated;

-- Done with a sorting: keep it, or take back everything it sorted that nobody changed since.
create function public.close_sort(p_sort_id uuid, p_undo boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sort private.sorts;
  v_count integer := 0;
begin
  select * into v_sort from private.sorts where id = p_sort_id for update;
  if not found or not coalesce(private.sorts_for(v_sort.owner_id), false) then
    raise exception 'Those are not your things' using errcode = '42501';
  end if;
  if v_sort.closed_at is not null then
    return 0;
  end if;
  update private.sorts set closed_at = now() where id = p_sort_id;
  if p_undo then
    -- The rest of it does not go on either.
    delete from private.sort_queue q using public.items i
    where i.id = q.item_id and i.owner_id = v_sort.owner_id;
    perform set_config('storage.sorting', 'undo', true);
    update public.items set category = null, kind = null
    where sorted_in = p_sort_id and category_by = 'ai' and listed_at is null
      and status not in ('sold', 'handed_over', 'returned');
    get diagnostics v_count = row_count;
    perform set_config('storage.sorting', '', true);
  end if;
  return v_count;
end;
$$;
revoke execute on function public.close_sort(uuid, boolean) from public, anon;
grant execute on function public.close_sort(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- With the name, where a list from a photo is saved
-- ---------------------------------------------------------------------------
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.load_bin(uuid, uuid, text, jsonb)',
        'perform private.set_estimate(v_id, (v_entry->>''estimate'')::integer);',
        E'perform private.set_estimate(v_id, (v_entry->>''estimate'')::integer);\n'
        || '      perform private.set_sorted(v_id, v_entry->>''category'', v_entry->>''kind'');'),
      ('public.add_own_things(uuid, jsonb)', 'estimate integer)', 'estimate integer, category text, kind text)'),
      ('public.add_own_things(uuid, jsonb)', 'perform private.set_estimate(v_entry.id, v_entry.estimate);',
        E'perform private.set_estimate(v_entry.id, v_entry.estimate);\n'
        || '    perform private.set_sorted(v_entry.id, v_entry.category, v_entry.kind);')
    ) as x (fn, was, now)
  loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.was in v_def) = 0 then
      raise exception 'Could not change %', v.fn;
    end if;
    execute replace(v_def, v.was, v.now);
  end loop;
end;
$do$;

update public.legal_documents
set body = replace(body, 'to estimate what they are worth.',
  'to estimate what they are worth and to sort them into categories. When a name is not enough to sort a thing, we send a photo of it, but never one taken at your door.')
where kind = 'privacy' and draft and body like '%to estimate what they are worth.%';

-- ---------------------------------------------------------------------------
-- In the back office's inventory
-- ---------------------------------------------------------------------------
create or replace view public.inventory
with (security_invoker = true)
as
select
  i.id,
  i.owner_id,
  o.full_name as owner_name,
  o.email as owner_email,
  i.status,
  i.size_category,
  i.title,
  i.description,
  i.floor_price,
  i.list_price,
  i.location_id,
  loc.name as location_name,
  loc.kind as location_kind,
  parent.name as parent_location_name,
  lab.code as label_code,
  bin_label.code as bin_label_code,
  i.created_at,
  i.updated_at,
  lower(concat_ws(' ', i.title, i.description, o.full_name, o.email, loc.name, parent.name,
    lab.code, bin_label.code)) as search_text,
  i.category,
  i.kind,
  i.category_by
from public.items i
join public.profiles o on o.id = i.owner_id
left join public.locations loc on loc.id = i.location_id
left join public.locations parent on parent.id = loc.parent_id
left join public.labels lab on lab.id = i.label_id
left join public.labels bin_label
  on bin_label.target_id = i.location_id and bin_label.target_type in ('bin', 'spot', 'shelf')
  and bin_label.retired_at is null;
