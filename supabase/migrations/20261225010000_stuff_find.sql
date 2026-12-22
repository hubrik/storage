-- Stuff, step 1: what the customer's own list needs to be searched, filtered and shown quickly.
-- The kind and brand of any thing they own, a main photo, small copies of every photo, and the
-- shop's words that mean the same.

-- ---------------------------------------------------------------------------
-- 1. Kind and brand, set by the owner
-- ---------------------------------------------------------------------------
-- describe_my_item keeps what is there when a value is missing, because it takes suggestions. Here the
-- owner sees both fields, so an empty one is emptied.
create or replace function public.set_my_item_kind(p_item_id uuid, p_category text, p_brand text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  if v_item.listed_at is not null then
    raise exception 'We have already checked this one. Send us a message to change it.' using errcode = '22023';
  end if;
  update public.items
  set category = nullif(p_category, ''), brand = nullif(left(trim(p_brand), 60), '')
  where id = p_item_id;
end;
$$;
revoke execute on function public.set_my_item_kind(uuid, text, text) from public, anon;
grant execute on function public.set_my_item_kind(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Main photo
-- ---------------------------------------------------------------------------
-- Kept on the photo, not as a link from items: a second link between the two tables would make every
-- "a thing with its photos" request ambiguous, also in apps already installed.
alter table public.item_photos add column is_main boolean not null default false;
comment on column public.item_photos.is_main is
  'The photo the owner picked for their own list. None picked: the app picks one. The shop does not use it.';
create unique index item_photos_one_main_idx on public.item_photos (item_id) where is_main;

create or replace function public.set_my_main_photo(p_item_id uuid, p_photo_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.my_item(p_item_id);
  if not exists (select 1 from public.item_photos where id = p_photo_id and item_id = p_item_id) then
    raise exception 'That photo is not of this thing' using errcode = '22023';
  end if;
  update public.item_photos set is_main = false where item_id = p_item_id and is_main and id <> p_photo_id;
  update public.item_photos set is_main = true where id = p_photo_id;
end;
$$;
revoke execute on function public.set_my_main_photo(uuid, uuid) from public, anon;
grant execute on function public.set_my_main_photo(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Small copies of every photo, next to the full one in the private bucket
-- ---------------------------------------------------------------------------
alter table public.item_photos add column thumb_path text;
comment on column public.item_photos.thumb_path is
  'The small copy in the private item-photos bucket, for the owner''s list. The full photo''s own path when it could not be made smaller. Empty until the photo job has made it. small_path is the public one, for the shop.';
create index item_photos_no_thumb_idx on public.item_photos (created_at desc) where thumb_path is null;

create or replace function public.photo_thumb_work(p_limit integer default 20)
returns table (photo_id uuid, storage_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job makes small photos' using errcode = '42501';
  end if;
  -- Newest first: what someone just handed over is what they look at.
  return query
  select p.id, p.storage_path from public.item_photos p
  where p.thumb_path is null
  order by p.created_at desc
  limit greatest(p_limit, 0);
end;
$$;
revoke execute on function public.photo_thumb_work(integer) from public, anon, authenticated;
grant execute on function public.photo_thumb_work(integer) to service_role;

create or replace function public.mark_photo_thumb(p_photo_id uuid, p_thumb_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service() then
    raise exception 'Only the photo job makes small photos' using errcode = '42501';
  end if;
  update public.item_photos set thumb_path = p_thumb_path where id = p_photo_id;
end;
$$;
revoke execute on function public.mark_photo_thumb(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_photo_thumb(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Words that mean the same, for the search on the phone
-- ---------------------------------------------------------------------------
create or replace function public.same_words()
returns table (word text, means text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.word, s.means from private.search_synonyms s order by s.means, s.word;
$$;
comment on function public.same_words() is 'Words with the same "means" find each other, in the shop and in a customer''s own things.';
revoke execute on function public.same_words() from public, anon;
grant execute on function public.same_words() to authenticated;
