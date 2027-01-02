-- What an insurer asks about a thing: its serial number, when it was bought, and the receipts. Apart from
-- the thing itself, because the team reads that. These are only for its owner and whoever they share it with.

create table public.item_insurance (
  item_id uuid primary key references public.items (id) on delete cascade,
  serial_number text check (char_length(serial_number) between 1 and 80),
  bought_on text check (bought_on ~ '^\d{4}(-\d\d(-\d\d)?)?$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.item_insurance.bought_on is
  'As precise as its owner knows it: 2021, 2021-06 or 2021-06-14.';
create trigger item_insurance_set_updated_at before update on public.item_insurance
for each row execute function private.set_updated_at();

create table public.item_receipts (
  id uuid primary key,
  item_id uuid not null references public.items (id) on delete cascade,
  storage_path text not null unique check (storage_path like item_id::text || '/%'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index item_receipts_item_idx on public.item_receipts (item_id);

-- The things whose details and receipts the caller may see, or with p_change may change. Never the team.
create function private.insurance_items(p_change boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from public.items i
  where i.owner_id = auth.uid() and i.removed_at is null and private.user_role() = 'customer'
  union
  select t from private.team_items(p_change) t where private.user_role() = 'customer';
$$;
revoke execute on function private.insurance_items(boolean) from public, anon;
grant execute on function private.insurance_items(boolean) to authenticated;

alter table public.item_insurance enable row level security;
alter table public.item_receipts enable row level security;
create policy "Owners and who they share with read details for insurance" on public.item_insurance
  for select to authenticated using (item_id in (select private.insurance_items(false)));
create policy "Owners and who they share with read receipts" on public.item_receipts
  for select to authenticated using (item_id in (select private.insurance_items(false)));
revoke all on public.item_insurance, public.item_receipts from anon, authenticated;
grant select on public.item_insurance, public.item_receipts to authenticated;

-- Private, as <item_id>/<file>: a receipt can have an address and part of a card number on it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 15728640, array['image/jpeg', 'application/pdf'])
on conflict (id) do nothing;
create policy "Read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts'
    and (storage.foldername(name))[1] in (select t::text from private.insurance_items(false) t));
create policy "Add receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts'
    and (storage.foldername(name))[1] in (select t::text from private.insurance_items(true) t));
create policy "Remove receipts" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts'
    and (storage.foldername(name))[1] in (select t::text from private.insurance_items(true) t));

-- The thing, locked, when the caller may change this about it.
create function private.item_to_insure(p_item_id uuid)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.items := private.my_item(p_item_id);
begin
  if p_item_id not in (select private.insurance_items(true)) then
    raise exception 'That is not one of your things' using errcode = '42501';
  end if;
  if v_item.status in ('sold', 'handed_over', 'returned') then
    raise exception 'This item can no longer be changed' using errcode = '22023';
  end if;
  return v_item;
end;
$$;
revoke execute on function private.item_to_insure(uuid) from public, anon, authenticated;

-- Both at once. Empty or null empties it.
create function public.set_my_insurance_details(p_item_id uuid, p_serial_number text, p_bought_on text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_serial text := nullif(trim(p_serial_number), '');
  v_bought text := nullif(trim(p_bought_on), '');
begin
  perform private.item_to_insure(p_item_id);
  if char_length(v_serial) > 80 then
    raise exception 'A serial number has up to 80 characters' using errcode = '22023';
  end if;
  if v_bought is not null then
    begin
      if v_bought !~ '^\d{4}(-\d\d(-\d\d)?)?$'
         or to_char((v_bought || substr('-01-01', char_length(v_bought) - 3))::date, 'YYYY') < '1900'
         -- A day ahead: it can be tomorrow already where they are.
         or v_bought > left(to_char(now() + interval '1 day', 'YYYY-MM-DD'), char_length(v_bought)) then
        raise exception 'bad date' using errcode = '22008';
      end if;
    exception when data_exception then
      raise exception 'Type when you bought it as a year, or a date that is not in the future'
        using errcode = '22023';
    end;
  end if;
  if v_serial is null and v_bought is null then
    delete from public.item_insurance where item_id = p_item_id;
  else
    insert into public.item_insurance (item_id, serial_number, bought_on)
    values (p_item_id, v_serial, v_bought)
    on conflict (item_id) do update
      set serial_number = excluded.serial_number, bought_on = excluded.bought_on;
  end if;
end;
$$;
revoke execute on function public.set_my_insurance_details(uuid, text, text) from public, anon;
grant execute on function public.set_my_insurance_details(uuid, text, text) to authenticated;

-- Puts an uploaded file with a thing. Safe to send twice.
create function public.add_receipt(p_id uuid, p_item_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.item_to_insure(p_item_id);
  if exists (select 1 from public.item_receipts where id = p_id and item_id = p_item_id and storage_path = p_path) then
    return;
  end if;
  if p_path not like p_item_id::text || '/%' or not exists (
    select 1 from storage.objects where bucket_id = 'receipts' and name = p_path) then
    raise exception 'That receipt is not there' using errcode = '22023';
  end if;
  if (select count(*) from public.item_receipts where item_id = p_item_id) >= 10 then
    raise exception 'A thing can have up to 10 receipts' using errcode = '22023';
  end if;
  insert into public.item_receipts (id, item_id, storage_path, created_by)
  values (p_id, p_item_id, p_path, auth.uid());
end;
$$;
revoke execute on function public.add_receipt(uuid, uuid, text) from public, anon;
grant execute on function public.add_receipt(uuid, uuid, text) to authenticated;

-- After its file is gone. Safe to send twice.
create function public.remove_receipt(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item_id uuid;
begin
  select item_id into v_item_id from public.item_receipts where id = p_id;
  if not found then
    return;
  end if;
  perform private.item_to_insure(v_item_id);
  delete from public.item_receipts where id = p_id;
end;
$$;
revoke execute on function public.remove_receipt(uuid) from public, anon;
grant execute on function public.remove_receipt(uuid) to authenticated;

-- Gone with the account. The receipts go with their files, in the function delete-account.
do $do$
declare
  v_def text := pg_get_functiondef('public.erase_account(uuid)'::regprocedure);
  v_was text := 'update public.items set description = null where owner_id = p_customer_id;';
begin
  if position(v_was in v_def) = 0 then
    raise exception 'Could not change erase_account';
  end if;
  execute replace(v_def, v_was, v_was
    || E'\n  delete from public.item_insurance where item_id in (select id from public.items where owner_id = p_customer_id);');
end;
$do$;

update public.legal_documents
set body = replace(body, '- Your things: names, notes, sizes, photos, where they are, and each time they were moved.',
  '- Your things: names, notes, sizes, photos, where they are, and each time they were moved.'
  || E'\n- For insurance, if you add them: serial numbers, when you bought things, and receipts. Our team does not see these in the back office.')
where kind = 'privacy' and draft;
