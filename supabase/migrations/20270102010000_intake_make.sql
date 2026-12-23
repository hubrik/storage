-- Things added to a bin at the unit get a brand and model too, read from their photo.
create or replace function public.set_intake_make(p_item_id uuid, p_brand text, p_model text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  perform private.set_make(p_item_id, p_brand, p_model);
end;
$$;
comment on function public.set_intake_make(uuid, text, text) is
  'Staff say who made a thing they just took in. Null leaves what is there, empty clears it.';
revoke execute on function public.set_intake_make(uuid, text, text) from public, anon;
grant execute on function public.set_intake_make(uuid, text, text) to authenticated;
