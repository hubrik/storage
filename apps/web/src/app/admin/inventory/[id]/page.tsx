import {
  getItem,
  getListingDraft,
  getSettings,
  listMoveTargets,
  listCategories,
} from '@storage/api';
import { CUSTOMER_STATUS_LABELS, formatCents, OFFICE_TZ } from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusBadge } from '@/components/status-badge';
import { AddPhoto } from '@/components/add-photo';
import { requireTeam } from '@/lib/auth';
import { MOVABLE } from '@/lib/movable';
import { SCAN_LABELS } from '@/lib/scan-labels';
import { DetailsForm } from './details-form';
import { MoveForm } from './move-form';
import { PutBackForm } from './put-back-form';

const PHOTO_LABELS: Record<string, string> = {
  customer_pre: 'From the owner, private',
  door_verification: 'At the door, private',
  intake: 'Shop photo',
  listing: 'Shop photo',
};

const when = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: OFFICE_TZ,
});

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireTeam();
  const [data, listing, categories] = await Promise.all([
    getItem(supabase, id),
    getListingDraft(supabase, id),
    listCategories(supabase),
  ]);
  if (!data || !listing) notFound();
  const { item, photos, history } = data;

  const movable = item.location_id && item.owner_id && MOVABLE.includes(item.status ?? '');
  const move = movable
    ? await Promise.all([
        listMoveTargets(supabase, {
          ownerId: item.owner_id!,
          locationId: item.location_id,
          oversized: item.size_category === 'oversized',
        }),
        getSettings(supabase),
      ])
    : null;

  const signed = photos.length
    ? await supabase.storage.from('item-photos').createSignedUrls(
        photos.map((p) => p.storage_path),
        600,
      )
    : { data: [] };

  return (
    <>
      <Link href="/admin/inventory" className="text-sm text-muted underline">
        ← Inventory
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-3xl font-bold">{item.title ?? 'Untitled item'}</h1>
        {item.status && <StatusBadge status={item.status} />}
      </div>
      <p className="mt-1 text-sm text-muted">
        {item.owner_name ?? item.owner_email} ·{' '}
        {item.location_id ? (
          <Link href={`/admin/locations/${item.location_id}`} className="underline">
            {item.location_name}
          </Link>
        ) : (
          'no location'
        )}
        {item.parent_location_name && ` on ${item.parent_location_name}`} · label{' '}
        <span className="font-mono">
          {item.label_code ??
            (item.bin_label_code ? `${item.bin_label_code} (${item.location_kind})` : 'none')}
        </span>
        {item.location_id && (
          <>
            {' '}
            ·{' '}
            <Link href={`/admin/map?place=${item.location_id}`} className="underline">
              Show on the map
            </Link>
          </>
        )}
        {item.status && ` · customer sees “${CUSTOMER_STATUS_LABELS[item.status]}”`}
      </p>

      {move && (
        <MoveForm
          id={item.id!}
          from={item.location_name ?? 'here'}
          targets={move[0]}
          shelfPrice={move[1].shelf_price_cents}
          hasLabel={item.label_code != null}
        />
      )}

      {item.status === 'for_sale' && (
        <p className="mt-4">
          {listing.listed_at ? 'It is in the shop.' : 'It is not in the shop yet.'}{' '}
          <Link
            href={`/admin/to-list/${item.id}`}
            className="font-semibold text-green-dark underline"
          >
            {listing.listed_at ? 'Change the listing' : 'Check it and put it in the shop'}
          </Link>
        </p>
      )}

      {item.status === 'stored' && !item.location_id && (
        <section aria-labelledby="put-back" className="mt-6 max-w-md">
          <h2 id="put-back" className="font-display text-xl font-bold">
            Put back in storage
          </h2>
          <div className="mt-3 rounded-xl border border-line bg-white p-4">
            <PutBackForm id={item.id!} />
          </div>
        </section>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="details">
          <h2 id="details" className="font-display text-xl font-bold">
            Details
          </h2>
          <div className="mt-3 rounded-xl border border-line bg-white p-4">
            <DetailsForm
              id={item.id!}
              title={item.title}
              description={item.description}
              size={item.size_category}
              category={item.category}
              kind={item.kind}
              byAi={item.category_by === 'ai'}
              categories={categories}
            />
            <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted">Floor price</dt>
              <dd>{item.floor_price != null ? formatCents(item.floor_price) : '—'}</dd>
              <dt className="text-muted">List price</dt>
              <dd>{item.list_price != null ? formatCents(item.list_price) : '—'}</dd>
            </dl>
          </div>

          <h2 className="mt-6 font-display text-xl font-bold">Photos</h2>
          {photos.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No photos yet.</p>
          ) : (
            <ul className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((p, i) => (
                <li key={p.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs */}
                  <img
                    src={signed.data?.[i]?.signedUrl ?? ''}
                    alt={`${PHOTO_LABELS[p.kind] ?? p.kind} ${i + 1}`}
                    className="aspect-square w-full rounded-lg object-cover"
                  />
                  <p className="mt-1 text-xs text-muted">{PHOTO_LABELS[p.kind] ?? p.kind}</p>
                </li>
              ))}
            </ul>
          )}
          {(item.status === 'stored' || item.status === 'for_sale') && (
            <AddPhoto
              itemId={item.id!}
              shop
              label="Add shop photo"
              name="Shop photo"
              done={
                listing.listed_at != null
                  ? 'Photo added. It shows in the shop within a minute or so.'
                  : 'Photo added. It shows in the shop once this is listed.'
              }
            />
          )}
        </section>

        <section aria-labelledby="history">
          <h2 id="history" className="font-display text-xl font-bold">
            Scan history
          </h2>
          <ol className="mt-3 flex flex-col gap-2">
            {history.map((e) => (
              <li key={e.id} className="rounded-xl border border-line bg-white p-3 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="font-semibold">{SCAN_LABELS[e.action] ?? e.action}</span>
                  <time dateTime={e.occurred_at} className="text-muted">
                    {when.format(new Date(e.occurred_at))}
                  </time>
                </div>
                <div className="mt-1 text-muted">
                  {e.from_location?.name && `${e.from_location.name} → `}
                  {e.to_location?.name}
                  {e.from_status &&
                    e.to_status &&
                    e.from_status !== e.to_status &&
                    ` · ${e.from_status} → ${e.to_status}`}
                  {e.label?.code && ` · label ${e.label.code}`}
                  {e.actor?.full_name && ` · ${e.actor.full_name}`}
                  {e.note && ` · ${e.note}`}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
