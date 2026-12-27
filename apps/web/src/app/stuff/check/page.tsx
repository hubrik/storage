import {
  categoryName,
  getSorting,
  itemName,
  listCategories,
  listMyItems,
  listPhoto,
  photoUrls,
  sortNews,
} from '@storage/api';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AiQuestion } from '@/components/ai-help';
import { CheckList } from '@/components/check-list';
import { RefreshSoon } from '@/components/refresh-soon';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { fileThing } from '../actions';
import { LastSorting, SortButton } from './forms';

export const metadata: Metadata = { title: 'Sorting with AI' };

/** What the AI could not place, what it sorted last, and a way to take that back. */
export default async function CheckPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, profile, customer } = await requireSignedIn('/stuff/check');
  if (!customer) return null;
  const { of } = await searchParams;
  const { team, ownerId } = await loadWhose(supabase, profile.id, of);
  const [items, categories, sorting] = await Promise.all([
    listMyItems(supabase, ownerId),
    listCategories(supabase),
    getSorting(supabase, ownerId),
  ]);
  const { toCheck, sorted, waiting, unsorted } = sortNews(sorting, items);
  const mayFile = !team || team.role === 'manage';
  const urls = await photoUrls(
    supabase,
    toCheck.flatMap((i) => listPhoto(i) ?? []),
  ).catch((): Record<string, string> => ({}));
  const back = team ? `/stuff?of=${team.owner_id}` : '/stuff';

  return (
    <>
      <Link href={back} className="inline-flex min-h-11 items-center underline">
        {team ? `All of ${team.owner_name}’s stuff` : 'All my stuff'}
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold">
        {toCheck.length > 0 ? 'Check these' : 'Sorting with AI'}
      </h1>
      {waiting > 0 && (
        <>
          <p role="status" className="mt-4 rounded-xl bg-green-tint p-4">
            Sorting {waiting} {waiting === 1 ? 'thing' : 'things'} now. It takes a few minutes, and
            you do not have to wait here.
          </p>
          <RefreshSoon every={15} />
        </>
      )}
      {toCheck.length > 0 && mayFile && (
        <>
          <p className="mt-2 text-muted">
            The AI could not place {toCheck.length === 1 ? 'this one' : `these ${toCheck.length}`}.
            Pick where {toCheck.length === 1 ? 'it belongs' : 'each belongs'}. What you choose, it
            never changes.
          </p>
          <CheckList
            things={toCheck.map((i) => {
              const photo = listPhoto(i);
              return {
                id: i.id,
                name: itemName(i),
                href: `/stuff/${i.id}`,
                photo: photo && urls[photo],
                guesses: i.sort_guesses,
              };
            })}
            categories={categories}
            file={fileThing}
          />
        </>
      )}
      {sorted.length > 0 && sorting.sort_id && (
        <LastSorting
          id={sorting.sort_id}
          things={sorted.map((i) => ({
            id: i.id,
            name: itemName(i),
            place: categoryName(categories, i.category, i.kind) ?? '',
          }))}
        />
      )}
      {sorting.ask && (
        <div className="mt-6">
          <AiQuestion allowed={null} />
        </div>
      )}
      {unsorted > 0 && <SortButton owner={ownerId} count={unsorted} />}
      {!sorting.ask && toCheck.length + sorted.length + waiting + unsorted === 0 && (
        <p className="mt-4 rounded-xl border border-line bg-white p-8 text-center text-muted">
          Nothing to check. Everything has a category.
        </p>
      )}
    </>
  );
}
