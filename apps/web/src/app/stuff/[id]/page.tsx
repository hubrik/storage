import {
  describeItem,
  getMyItem,
  itemName,
  listCategories,
  listOwnPlaces,
  listTeamsIAmOn,
  photoUrls,
  placeName,
  smallest,
} from '@storage/api';
import {
  conditionInfo,
  formatCents,
  mainPhoto,
  makeText,
  placeLine,
  SIZE_LABELS,
} from '@storage/core';
import { statusColors } from '@storage/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { Gallery } from '@/components/gallery';
import { requireSignedIn } from '@/lib/auth';
import { ThingPhoto } from '../thing-photo';

type Props = { params: Promise<{ id: string }> };

/** Null for the team, who have no things of their own: the frame around the page says so. */
const loadThing = cache(async (param: string) => {
  const id = z.uuid().safeParse(param);
  const { supabase, profile, customer } = await requireSignedIn(
    id.success ? `/stuff/${id.data}` : '/stuff',
  );
  if (!customer) return null;
  if (!id.success) notFound();
  const item = await getMyItem(supabase, id.data).catch((e: unknown) => {
    // Not there, or not theirs to see.
    if (e && typeof e === 'object' && 'code' in e && e.code === 'PGRST116') notFound();
    throw e;
  });
  return { supabase, item, mine: item.owner_id === profile.id };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const thing = await loadThing((await params).id);
  return { title: thing ? itemName(thing.item) : 'Your stuff' };
}

/** One thing to look at. It is changed, sold or brought home in the app. */
export default async function ThingPage({ params }: Props) {
  const thing = await loadThing((await params).id);
  if (!thing) return null;
  const { supabase, item, mine } = thing;
  const main = mainPhoto(item.photos);
  const photos = main ? [main, ...item.photos.filter((p) => p.id !== main.id)] : [];
  const [urls, categories, places, teams] = await Promise.all([
    photoUrls(supabase, [...new Set(photos.flatMap((p) => [p.storage_path, smallest(p)]))]).catch(
      (): Record<string, string> => ({}),
    ),
    listCategories(supabase),
    item.in_own_place ? listOwnPlaces(supabase, item.owner_id) : [],
    mine ? [] : listTeamsIAmOn(supabase),
  ]);
  const shown = photos.filter((p) => urls[p.storage_path]);
  const { group, label, meta } = describeItem(item);
  const { fg, bg } = statusColors[group];
  const name = itemName(item);
  const owner = teams.find((t) => t.owner_id === item.owner_id)?.owner_name;
  const theirs = !['sold', 'handed_over', 'returned'].includes(item.status);
  const at = item.location;

  const where = at && (
    <>
      {item.in_own_place && places.some((p) => p.id === at.id) ? (
        <Link href={`/places/${at.id}`} className="underline">
          {placeLine(places, at.id)}
        </Link>
      ) : (
        placeName(item)
      )}
    </>
  );
  const facts: [string, React.ReactNode][] = [
    ['Whose', owner],
    ['Where it is', where],
    [
      'Estimated value',
      theirs &&
        item.estimated_value != null &&
        (item.estimated_value === 0 ? 'Not much' : formatCents(item.estimated_value)),
    ],
    [mine ? 'Your price' : 'Price', item.list_price != null && formatCents(item.list_price)],
    ['Category', categories.find((c) => c.slug === item.category)?.name],
    [
      'Brand and model',
      makeText({ brand: item.brand ?? undefined, model: item.model ?? undefined }),
    ],
    ['Colour', item.color],
    ['Size', item.size_category && SIZE_LABELS[item.size_category]],
    ['Condition', item.condition && conditionInfo(item.condition).label],
    ['Marks and faults', item.condition_note],
    ['Notes', item.description],
  ];

  return (
    <>
      <Link
        href={mine ? '/stuff' : `/stuff?of=${item.owner_id}`}
        className="inline-flex min-h-11 items-center underline"
      >
        {owner ? `All of ${owner}’s stuff` : 'All your stuff'}
      </Link>
      <div className="mt-2 grid gap-8 lg:grid-cols-[3fr_2fr]">
        {shown.length > 0 ? (
          <Gallery
            photos={shown.map((p) => urls[p.storage_path]!)}
            small={shown.map((p) => urls[smallest(p)] ?? urls[p.storage_path]!)}
            title={name}
          />
        ) : (
          <ThingPhoto group={group} className="aspect-[4/3] w-full rounded-xl" />
        )}
        <div>
          <h1 className="font-display text-3xl font-bold">{name}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-3">
            <span
              className="rounded-full px-3 py-1 text-sm font-semibold"
              style={{ color: fg, background: bg }}
            >
              {label}
            </span>
            {group !== 'stored' && group !== 'other' && <span className="text-muted">{meta}</span>}
          </p>
          <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-white px-4">
            {facts.map(
              ([term, value]) =>
                value && (
                  <div key={term} className="grid grid-cols-[8.5rem_1fr] gap-3 py-3">
                    <dt className="text-sm text-muted">{term}</dt>
                    <dd className="break-words whitespace-pre-line">{value}</dd>
                  </div>
                ),
            )}
          </dl>
          {theirs && (
            <p className="mt-4 text-sm text-muted">
              {item.in_own_place
                ? 'To change it or move it, open the STOR.IST app.'
                : 'To change it, sell it or bring it home, open the STOR.IST app.'}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
