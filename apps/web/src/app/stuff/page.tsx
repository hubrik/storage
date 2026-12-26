import {
  describeItem,
  factsOf,
  galleryPhotos,
  itemName,
  listCategories,
  listMyItems,
  listPhoto,
  listSameWords,
  photoUrls,
  stuffChoices,
  wordsOf,
} from '@storage/api';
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

  const [items, categories, sameWords] = await Promise.all([
    listMyItems(supabase, ownerId),
    listCategories(supabase),
    listSameWords(supabase),
  ]);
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
        {team ? `${team.owner_name}’s stuff` : 'Your stuff'}
      </h1>
      <WhoseThings href="/stuff" whose={whose} />
      {invitations.map((i) => (
        <p key={i.id} className="mt-4 rounded-xl bg-green-tint p-4">
          {i.owner_name} invited you to their team. Open the STOR.IST app to answer.
        </p>
      ))}
      {things.length > 0 ? (
        <StuffList
          // Another person's things start without the search and filters of the last.
          key={ownerId}
          things={things}
          choices={stuffChoices(categories)}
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
