-- What its owner means to do with a thing: a note to themselves, to filter My stuff by. It never puts
-- anything up for sale, moves it or throws it out.

create type public.thing_tag as enum ('sell', 'repair', 'donate', 'store', 'recycle', 'garbage');

alter table public.items add column tags public.thing_tag[] not null default '{}';
comment on column public.items.tags is
  'What its owner means to do with it, in the order of thing_tag, each at most once. Only a note.';

-- Puts tags on one or more things and takes others off. All of them or none. In the order of their ids,
-- so that two calls never wait for each other.
create function public.tag_things(
  p_ids uuid[],
  p_add public.thing_tag[] default '{}',
  p_remove public.thing_tag[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_item public.items;
begin
  perform private.check_chosen(p_ids);
  for v_id in select distinct x from unnest(p_ids) x order by x loop
    v_item := private.my_item(v_id);
    if v_item.removed_at is not null or v_item.status in ('sold', 'handed_over', 'returned') then
      raise exception 'This item can no longer be changed' using errcode = '22023';
    end if;
    update public.items set tags = array(
      select t from unnest(enum_range(null::public.thing_tag)) t
      where (t = any (v_item.tags) or t = any (coalesce(p_add, '{}')))
        and not t = any (coalesce(p_remove, '{}'))
      order by t)
    where id = v_id;
  end loop;
end;
$$;
revoke execute on function public.tag_things(uuid[], public.thing_tag[], public.thing_tag[]) from public, anon;
grant execute on function public.tag_things(uuid[], public.thing_tag[], public.thing_tag[]) to authenticated;
