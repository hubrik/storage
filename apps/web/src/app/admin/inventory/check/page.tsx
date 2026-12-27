import { listCategories, listToCheck, photoUrls, smallest } from '@storage/api';
import { mainPhoto } from '@storage/core';
import Link from 'next/link';
import { CheckList } from '@/components/check-list';
import { requireTeam } from '@/lib/auth';
import { fileItem } from './actions';

export const metadata = { title: 'Check these' };

/** Things with us that the AI could not find a category for. */
export default async function CheckPage() {
  const { supabase } = await requireTeam();
  const [items, categories] = await Promise.all([listToCheck(supabase), listCategories(supabase)]);
  const things = items.map((i) => {
    const photo = mainPhoto(i.photos);
    return { ...i, photo: photo && smallest(photo) };
  });
  const urls = await photoUrls(
    supabase,
    things.flatMap((t) => t.photo ?? []),
  ).catch((): Record<string, string> => ({}));
  return (
    <>
      <Link href="/admin/inventory" className="inline-flex min-h-11 items-center underline">
        Inventory
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold">Check these</h1>
      {things.length === 0 ? (
        <p className="mt-4 text-muted">Nothing to check.</p>
      ) : (
        <>
          <p className="mt-2 text-muted">
            The AI could not find a category for these. Pick where each belongs. What you choose, it
            never changes.
          </p>
          <CheckList
            things={things.map((t) => ({
              id: t.id,
              name: t.title?.trim() || 'Untitled item',
              href: `/admin/inventory/${t.id}`,
              owner: t.owner?.full_name,
              photo: t.photo && urls[t.photo],
              guesses: t.sort_guesses,
            }))}
            categories={categories}
            file={fileItem}
          />
        </>
      )}
    </>
  );
}
