import { getListingDraft, listCategories, missingForShop, shopPhotos } from '@storage/api';
import { formatCents } from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AddPhoto } from '@/components/add-photo';
import { requireTeam } from '@/lib/auth';
import { ListingForm } from './listing-form';

export const metadata = { title: 'Check a thing' };

export default async function ListThingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireTeam();
  const [draft, categories] = await Promise.all([
    getListingDraft(supabase, id),
    listCategories(supabase),
  ]);
  if (!draft) notFound();
  const photos = shopPhotos(draft.photos);
  const signed = photos.length
    ? await supabase.storage.from('item-photos').createSignedUrls(
        photos.map((p) => p.storage_path),
        600,
      )
    : { data: [] };
  const missing = missingForShop(draft);
  return (
    <>
      <Link href="/admin/to-list" className="text-sm text-muted underline">
        ← Ready to list
      </Link>
      <h1 className="mt-2 font-display text-3xl font-bold">{draft.title ?? 'No name yet'}</h1>
      <p className="mt-1 text-sm text-muted">
        {draft.list_price != null
          ? `Its owner asks ${formatCents(draft.list_price)}`
          : 'It has no price yet'}
        {draft.location && ` · on ${draft.location.name}`} ·{' '}
        <Link href={`/admin/inventory/${draft.id}`} className="underline">
          its history
        </Link>
      </p>

      {draft.status !== 'for_sale' ? (
        <p className="mt-6">Its owner is not selling it right now.</p>
      ) : (
        <>
          {draft.listed_at ? (
            <p role="status" className="mt-4 rounded-xl bg-green-tint p-4 font-semibold">
              It is in the shop.{' '}
              <Link href={`/items/${draft.id}`} className="underline">
                See it
              </Link>{' '}
              or{' '}
              <Link href="/admin/to-list" className="underline">
                check the next one
              </Link>
              .
            </p>
          ) : (
            <p className="mt-4 rounded-xl bg-sale-tint p-4">
              {missing.length ? (
                <>
                  Not in the shop yet. It still needs <strong>{missing.join(', ')}</strong>.
                </>
              ) : (
                'Not in the shop yet. What the owner filled in may be a guess, so check it all.'
              )}
            </p>
          )}
          <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_1.4fr]">
            <section aria-labelledby="photos">
              <h2 id="photos" className="font-display text-xl font-bold">
                Shop photos
              </h2>
              <p className="mt-1 text-sm text-muted">
                Show all of it, then each mark or fault up close.
              </p>
              {photos.length > 0 && (
                <ul className="mt-3 grid grid-cols-2 gap-2">
                  {photos.map((p, i) => (
                    <li key={p.id}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
                      <img
                        src={signed.data?.[i]?.signedUrl ?? ''}
                        alt={`Shop photo ${i + 1}`}
                        className="aspect-square w-full rounded-lg object-cover"
                      />
                    </li>
                  ))}
                </ul>
              )}
              <AddPhoto
                itemId={draft.id}
                shop
                label="Add shop photo"
                name="Shop photo"
                done={
                  draft.listed_at != null
                    ? 'Photo added. It shows in the shop within a minute or so.'
                    : 'Photo added. It shows in the shop once this is listed.'
                }
              />
            </section>
            <section aria-labelledby="listing">
              <h2 id="listing" className="mb-3 font-display text-xl font-bold">
                What buyers read
              </h2>
              <ListingForm draft={draft} categories={categories} />
            </section>
          </div>
        </>
      )}
    </>
  );
}
