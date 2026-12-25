import {
  describeItem,
  factsOf,
  itemName,
  listCategories,
  listMyItems,
  listPhoto,
  listSameWords,
  listTeamsIAmOn,
  photoUrls,
  stuffChoices,
  wordsOf,
} from '@storage/api';
import Link from 'next/link';
import { requireSignedIn } from '@/lib/auth';
import { StuffList, type ListedThing } from './stuff-list';

const pill = 'flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold';

/** Everything a customer owns that we know of: with us, and in their own places. */
export default async function StuffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/stuff');
  if (!customer) return null;
  const { of } = await searchParams;
  const all = await listTeamsIAmOn(supabase);
  const teams = all.filter((t) => t.joined);
  const invitations = all.filter((t) => !t.joined);
  // Anyone else in the address, or a team they are no longer on: their own things.
  const team = teams.find((t) => t.owner_id === of);
  const ownerId = team?.owner_id ?? profile.id;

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
      words: wordsOf(item, categories),
    };
  });

  return (
    <>
      <h1 className="font-display text-3xl font-bold">
        {team ? `${team.owner_name}’s stuff` : 'Your stuff'}
      </h1>
      {teams.length > 0 && (
        <nav aria-label="Whose things" className="mt-3 flex flex-wrap gap-2">
          {[{ owner_id: '', owner_name: 'Mine' }, ...teams].map((t) => {
            const on = t.owner_id === (team?.owner_id ?? '');
            return (
              <Link
                key={t.owner_id}
                href={t.owner_id ? `/stuff?of=${t.owner_id}` : '/stuff'}
                aria-current={on ? 'page' : undefined}
                className={`${pill} ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
              >
                {t.owner_name}
              </Link>
            );
          })}
        </nav>
      )}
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
          {team
            ? 'Nothing to show here yet.'
            : 'Nothing here yet. Book a pickup in the STOR.IST app and we collect your things. They show up here with photos.'}
        </p>
      )}
    </>
  );
}
