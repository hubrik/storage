-- Phase 2: staff intake. Ledger (for intake fees), idempotent intake RPC, intake fee waiver.

-- ---------------------------------------------------------------------------
-- Intake fee waiver for pilot households (admins set it)
-- ---------------------------------------------------------------------------
alter table public.profiles add column intake_fee_waived boolean not null default false;
comment on column public.profiles.intake_fee_waived is 'Pilot households can have the per-item intake fee waived.';

-- ---------------------------------------------------------------------------
-- Ledger: every charge and credit per customer. A balance is always the sum.
-- Sign: a positive amount is money the customer owes (a charge);
--       a negative amount is money in the customer's favour (credit, payment).
-- ---------------------------------------------------------------------------
create type public.ledger_type as enum (
  'storage', 'intake', 'sale_credit', 'commission', 'payment', 'payout', 'adjustment'
);

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles (id) on delete restrict,
  type public.ledger_type not null,
  amount integer not null,
  description text not null,
  ref_table text,
  ref_id uuid,
  idempotency_key text unique,
  available_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.ledger_entries.amount is 'Cents. Positive: the customer owes it. Negative: in the customer''s favour.';
comment on column public.ledger_entries.idempotency_key is 'Stops the same charge or credit posting twice, e.g. intake:<item_id>.';
comment on column public.ledger_entries.available_at is 'For sale credit: when it can be paid out (end of the return window).';

create index ledger_customer_idx on public.ledger_entries (customer_id, created_at);
create index ledger_ref_idx on public.ledger_entries (ref_table, ref_id);

create trigger ledger_append_only
before update or delete on public.ledger_entries
for each row execute function private.forbid_change();

alter table public.ledger_entries enable row level security;

create policy "Customers read their own ledger; admins read all"
on public.ledger_entries for select to authenticated
using (customer_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.ledger_entries from anon, authenticated;
grant select on public.ledger_entries to authenticated;

-- Post a ledger entry once. Returns the entry id, existing or new.
create or replace function private.post_ledger(
  p_customer_id uuid,
  p_type public.ledger_type,
  p_amount integer,
  p_description text,
  p_ref_table text,
  p_ref_id uuid,
  p_idempotency_key text,
  p_available_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.ledger_entries (customer_id, type, amount, description, ref_table, ref_id,
    idempotency_key, available_at, created_by)
  values (p_customer_id, p_type, p_amount, p_description, p_ref_table, p_ref_id,
    p_idempotency_key, coalesce(p_available_at, now()), auth.uid())
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.ledger_entries where idempotency_key = p_idempotency_key;
  end if;
  return v_id;
end;
$$;
revoke all on function private.post_ledger(uuid, public.ledger_type, integer, text, text, uuid, text, timestamptz)
  from public, anon, authenticated;

-- Intake fee: posted when an item first reaches stored, once per item, unless waived.
create or replace function private.post_intake_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fee integer;
begin
  if new.status <> 'stored' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  if (select intake_fee_waived from public.profiles where id = new.owner_id) then
    return new;
  end if;
  select intake_fee_cents into v_fee from public.settings;
  if coalesce(v_fee, 0) = 0 then
    return new;
  end if;
  perform private.post_ledger(new.owner_id, 'intake', v_fee,
    'Intake: ' || coalesce(new.title, 'item'), 'items', new.id, 'intake:' || new.id::text);
  return new;
end;
$$;

create trigger items_post_intake_fee
after insert or update of status on public.items
for each row execute function private.post_intake_fee();

-- ---------------------------------------------------------------------------
-- Idempotent create: offline clients choose the item id, so a replayed call is a no-op.
-- ---------------------------------------------------------------------------
drop function private.create_item(uuid, public.item_status, uuid, public.size_category, text);

create or replace function private.create_item(
  p_owner_id uuid,
  p_status public.item_status,
  p_location_id uuid default null,
  p_size public.size_category default null,
  p_title text default null,
  p_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_inserted integer;
begin
  if not exists (select 1 from public.profiles where id = p_owner_id and role = 'customer') then
    raise exception 'Items belong to customers' using errcode = '22023';
  end if;
  perform set_config('storage.item_write', 'on', true);
  insert into public.items (id, owner_id, status, location_id, size_category, title)
  values (v_id, p_owner_id, p_status, p_location_id, p_size, p_title)
  on conflict (id) do nothing;
  get diagnostics v_inserted = row_count;
  perform set_config('storage.item_write', '', true);
  if v_inserted = 1 then
    insert into public.scan_events (item_id, actor_id, action, to_status, to_location_id)
    values (v_id, auth.uid(), 'created', p_status, p_location_id);
  end if;
  return v_id;
end;
$$;
revoke all on function private.create_item(uuid, public.item_status, uuid, public.size_category, text, uuid)
  from public, anon, authenticated;

-- Intake at the unit: a new item goes straight into a bin (or an oversized spot).
-- p_item_id is chosen by the phone, so a retry after a dropped signal changes nothing.
create or replace function public.intake_item(
  p_item_id uuid,
  p_container_code text,
  p_owner_id uuid,
  p_size public.size_category,
  p_title text default null,
  p_item_label_code text default null
)
returns public.items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_container public.labels;
  v_item public.items;
  v_label public.labels;
begin
  perform private.require_staff();
  if p_item_id is null then
    raise exception 'The app must give the item an id' using errcode = '22023';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if found then
    if v_item.owner_id <> p_owner_id then
      raise exception 'That item id belongs to another customer' using errcode = '23505';
    end if;
    return v_item; -- replayed from the offline queue
  end if;

  v_container := private.label_by_code(p_container_code);
  if v_container.target_type not in ('bin', 'spot') then
    raise exception 'Scan a bin or a spot label first' using errcode = '22023';
  end if;
  if p_size = 'oversized' and v_container.target_type = 'bin' then
    raise exception 'Oversized items go in a spot, not a bin' using errcode = '22023';
  end if;

  perform private.ensure_rental(v_container.target_id, p_owner_id);
  perform private.create_item(p_owner_id, 'stored', v_container.target_id, p_size,
    nullif(trim(p_title), ''), p_item_id);

  if p_item_label_code is not null then
    v_label := public.bind_label(p_item_label_code, 'item', p_item_id);
  end if;

  insert into public.scan_events (item_id, label_id, subject_location_id, actor_id, action,
    to_status, to_location_id)
  values (p_item_id, coalesce(v_label.id, v_container.id), v_container.target_id, auth.uid(),
    'scanned_into_bin', 'stored', v_container.target_id);

  select * into v_item from public.items where id = p_item_id;
  return v_item;
end;
$$;
revoke all on function public.intake_item(uuid, text, uuid, public.size_category, text, text) from public, anon;
grant execute on function public.intake_item(uuid, text, uuid, public.size_category, text, text) to authenticated;

-- Staff may search customers to start an intake session (profiles RLS already lets staff read all).
create index profiles_name_search_idx on public.profiles
  using gin (to_tsvector('simple', coalesce(full_name, '') || ' ' || coalesce(email, '') || ' ' || coalesce(phone, '')));
