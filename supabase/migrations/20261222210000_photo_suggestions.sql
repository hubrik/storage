-- Name, notes and price suggested from an item's photos. Off until an admin turns it on, because
-- it needs an Anthropic API key and sends photos to another company.
alter table public.settings add column photo_suggestions boolean not null default false;
grant update (photo_suggestions) on public.settings to authenticated;

-- The privacy policy has to say so. Only the draft is changed: a text a lawyer checked is not.
update public.legal_documents
set body = replace(body,
  E'\n\nOur database is in Canada.',
  E'\n- Anthropic (suggestions). If you tap "Suggest from the photo", we send the photos of that thing to Anthropic in the United States, which suggests a name, notes and a price. We send nothing else about you. Anthropic may keep the photos for up to 30 days.\n\nOur database is in Canada.')
where kind = 'privacy' and version = 1 and draft;
