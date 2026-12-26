import {
  deliveryOf,
  describeItem,
  factsOf,
  getBinsToDeliver,
  getSorting,
  galleryPhotos,
  itemName,
  listCategories,
  listMyItems,
  listPhoto,
  listSameWords,
  photoUrls,
  sortLine,
  sortNews,
  wordsOf,
} from '@storage/api';
import { dayName, formatCents } from '@storage/core';
import Link from 'next/link';
import { WhoseThings } from '@/components/whose-things';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { StuffList, type ListedThing } from './stuff-list';

/** Everything a customer owns that we know of: with us, and in their own places. */
export default async function StuffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/stuff');
  if (!customer) return null;
  const { of } = await searchParams;
  const whose = await loadWhose(supabase, profile.id, of);
  const { team, ownerId, invitations } = whose;

  const [items, categories, sameWords, sorting, bins] = await Promise.all([
    listMyItems(supabase, ownerId),
    listCategories(supabase),
    listSameWords(supabase),
    // The list works without it.
    getSorting(supabase, ownerId).catch(() => null),
    getBinsToDeliver(supabase, ownerId).catch(() => []),
  ]);
  const mayFile = !team || team.role === 'manage';
  const line = mayFile && sorting && sortLine(sortNews(sorting, items));
  const delivery = items.map(deliveryOf).find((d) => d);
  const price = bins[0]?.price_cents;
  const kept = items.filter((i) => i.status !== 'returned');
  // The list is still useful when the pictures cannot be shown.
  const urls = await photoUrls(
    supabase,
    kept.flatMap((i) => listPhoto(i) ?? []),
  ).catch((): Record<string, string> => ({}));
  const things = kept.map((item): ListedThing => {
    const photo = listPhoto(item);
    return {
      ...factsOf(item),
      ...describeItem(item),
      title: itemName(item),
      photo: photo ? urls[photo] : undefined,
      photos: galleryPhotos(item).map((p) => p.storage_path),
      words: wordsOf(item, categories),
    };
  });

  return (
    <>
      <h1 className="font-display text-3xl font-bold">
        {team ? `${team.owner_name}’s stuff` : 'My stuff'}
      </h1>
      <WhoseThings href="/stuff" whose={whose} />
      {invitations.map((i) => (
        <p key={i.id} className="mt-4 rounded-xl bg-green-tint p-4">
          {i.owner_name} invited you to their team.{' '}
          <Link href="/account/team" className="font-semibold underline">
            Say yes or no
          </Link>
        </p>
      ))}
      {line && (
        <Link
          href={team ? `/stuff/check?of=${team.owner_id}` : '/stuff/check'}
          className={`mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border p-4 hover:border-ink ${line.toDo ? 'border-sale bg-sale-tint' : 'border-line bg-white'}`}
        >
          <span className="font-semibold underline">{line.label}</span>
          <span className="text-sm">{line.detail}</span>
        </Link>
      )}
      {(delivery || (mayFile && bins.length > 0)) && (
        <Link
          href={team ? `/deliveries?of=${team.owner_id}` : '/deliveries'}
          className="mt-4 flex min-h-11 flex-wrap items-baseline gap-x-3 rounded-xl border border-line bg-white p-4 hover:border-ink"
        >
          <span className="font-semibold underline">
            {delivery ? `Delivery ${dayName(delivery.delivery_date)}` : 'Have a bin delivered'}
          </span>
          <span className="text-sm">
            To {team ? 'their' : 'your'} door
            {!delivery && price ? ` for ${formatCents(price)}` : ''}
          </span>
        </Link>
      )}
      {things.length > 0 ? (
        <StuffList
          // Another person's things start without the search and filters of the last.
          key={ownerId}
          things={things}
          categories={categories}
          sameWords={sameWords}
          of={team?.owner_id}
        />
      ) : (
        <p className="mt-6 rounded-xl border border-line bg-white p-8 text-center text-muted">
          {team ? (
            'Nothing to show here yet.'
          ) : (
            <>
              Nothing here yet.{' '}
              <Link href="/pickups" className="font-semibold underline">
                Book a pickup
              </Link>{' '}
              and we collect your things. They show up here with photos.
            </>
          )}
        </p>
      )}
    </>
  );
}
