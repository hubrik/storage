import {
  getPlace,
  locationSize,
  placePhotoUrls,
  thingPhoto,
  type PlaceWithContents,
  type StoredThing,
} from '@storage/api';
import { TEAM_PLACE } from '@storage/core';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PlaceDetails, PlaceThumb } from '@/components/place-details';
import { StatusBadge } from '@/components/status-badge';
import { requireTeam } from '@/lib/auth';
import { saveLocationSize } from '../actions';
import { ScanForm } from '../scan-form';

export const metadata = { title: 'Location' };

type Place = PlaceWithContents['place'];

const href = (id: string) => `/admin/locations/${id}`;
const holds = (p: Place) => p.kind === 'bin' || p.kind === 'spot';
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nameOf = (owner: StoredThing['owner'] | undefined) => owner?.full_name ?? owner?.email;

export default async function LocationPage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase } = await requireTeam();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getPlace(supabase, id.data) : null;
  if (!found) notFound();
  const { place, path, inside, label, things, arriving, renters } = found;

  const byId = new Map([place, ...inside].map((p) => [p.id, p]));
  const childrenOf = (parentId: string) => inside.filter((p) => p.parent_id === parentId);
  /** The bins and spots in a place, at any depth. Itself, when it is one. */
  const holdersIn = (p: Place): Place[] =>
    holds(p) ? [p] : childrenOf(p.id).flatMap((c) => holdersIn(c));
  const thingsAt = new Map<string, number>();
  for (const { location } of things)
    if (location) thingsAt.set(location.id, (thingsAt.get(location.id) ?? 0) + 1);
  const coming = new Set(arriving.map((t) => t.binId));
  const ownerAt = (p: Place) =>
    nameOf(
      renters.get(p.id) ??
        things.find((t) => t.location?.id === p.id)?.owner ??
        arriving.find((t) => t.binId === p.id)?.owner,
    );
  const inUse = (p: Place) => renters.has(p.id) || thingsAt.has(p.id) || coming.has(p.id);
  const usage = (p: Place) => {
    const all = holdersIn(p);
    return all.length > 0 ? `${all.filter(inUse).length} of ${all.length} in use` : 'no bins yet';
  };
  const thingsIn = (p: Place): number =>
    (thingsAt.get(p.id) ?? 0) + childrenOf(p.id).reduce((sum, c) => sum + thingsIn(c), 0);

  const order = new Map([...byId.keys()].map((key, i) => [key, i]));
  const rows = things
    .map((thing) => ({ thing, at: byId.get(thing.location?.id ?? '') }))
    .sort((a, b) => (order.get(a.at?.id ?? '') ?? 0) - (order.get(b.at?.id ?? '') ?? 0));
  const comingRows = arriving.map((thing) => ({ thing, at: byId.get(thing.binId) }));

  const paths = [...things, ...arriving].flatMap((t) => {
    const photo = thingPhoto(t);
    return photo ? [photo.thumb_path ?? photo.storage_path] : [];
  });
  const [signed, placePhotos] = await Promise.all([
    paths.length ? supabase.storage.from('item-photos').createSignedUrls(paths, 600) : { data: [] },
    placePhotoUrls(
      supabase,
      [place, ...childrenOf(place.id)].flatMap((p) => p.photo_path ?? []),
      600,
    ).catch((): Record<string, string> => ({})),
  ]);
  const urls = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));

  const table = (list: typeof rows) => (
    <ThingsTable rows={list} urls={urls} showWhere={!holds(place)} />
  );

  return (
    <>
      <nav aria-label="Where it is" className="flex flex-wrap gap-x-2 text-sm text-muted">
        <Link href="/admin/locations" className="underline">
          Locations
        </Link>
        {path.map((p) => (
          <span key={p.id}>
            <span aria-hidden>› </span>
            <Link href={href(p.id)} className="underline">
              {p.name}
            </Link>
          </span>
        ))}
      </nav>
      <h1 className="mt-2 font-display text-3xl font-bold">{place.name}</h1>
      <p className="mt-1 text-sm text-muted">
        <span className="capitalize">{TEAM_PLACE[place.kind]}</span> ·{' '}
        {holds(place) ? (inUse(place) ? (ownerAt(place) ?? 'In use') : 'Free') : usage(place)}
        {label && (
          <>
            {' '}
            · label{' '}
            <a
              href={`/admin/labels/pdf?codes=${label}&layout=thermal`}
              className="font-mono underline"
              title="Print this label"
            >
              {label}
            </a>
          </>
        )}
        {place.kind !== 'region' && (
          <>
            {' '}
            ·{' '}
            <Link href={`/admin/map?place=${place.id}`} className="underline">
              Show on the map
            </Link>
          </>
        )}
      </p>
      {(place.kind === 'bin' || place.kind === 'shelf' || place.kind === 'spot') && (
        <div className="mt-3">
          <ScanForm
            id={place.id}
            kind={place.kind}
            name={place.name}
            hasLabel={!!label}
            prominent
          />
        </div>
      )}

      {place.kind !== 'region' && (
        <PlaceDetails
          key={place.id}
          id={place.id}
          kind={place.kind}
          name={place.name}
          size={locationSize(place)}
          hasPhoto={!!place.photo_path}
          photo={placePhotos[place.photo_path ?? '']}
          canChange
          saveSize={saveLocationSize}
        />
      )}

      {!holds(place) && (
        <section aria-labelledby="inside" className="mt-6">
          <h2 id="inside" className="font-display text-xl font-bold">
            {place.kind === 'shelf' ? 'Bins' : 'Places in it'}
          </h2>
          {inside.length === 0 ? (
            <p className="mt-2 text-muted">
              {place.kind === 'shelf' ? 'No bins in' : 'Nothing in'} {place.name} yet. Add to it
              under{' '}
              <Link href="/admin/locations" className="underline">
                Locations
              </Link>
              .
            </p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-line rounded-xl border border-line bg-white px-4 text-sm">
              {childrenOf(place.id).map((p) => (
                <li key={p.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-x-3">
                    <PlaceThumb src={placePhotos[p.photo_path ?? '']} />
                    <Link href={href(p.id)} className="font-semibold underline">
                      {p.name}
                    </Link>
                    <span className="text-muted">
                      {TEAM_PLACE[p.kind]} ·{' '}
                      {holds(p) ? (inUse(p) ? (ownerAt(p) ?? 'in use') : 'free') : usage(p)}
                      {thingsIn(p) > 0 && ` · ${count(thingsIn(p), 'item')}`}
                    </span>
                  </div>
                  {!holds(p) && holdersIn(p).length > 0 && (
                    <ul
                      aria-label={`Bins and spots in ${p.name}`}
                      className="mt-2 flex flex-wrap gap-2"
                    >
                      {holdersIn(p).map((b) => (
                        <li key={b.id}>
                          <Link
                            href={href(b.id)}
                            prefetch={false}
                            aria-label={`${b.name}, ${inUse(b) ? 'in use' : 'free'}`}
                            className={`inline-flex min-h-9 items-center rounded-md border px-2.5 text-xs font-semibold ${
                              inUse(b)
                                ? 'border-green-dark bg-green-light'
                                : 'border-dashed border-field bg-white'
                            }`}
                          >
                            {b.name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-labelledby="items" className="mt-6">
        <h2 id="items" className="font-display text-xl font-bold">
          {things.length > 0 ? count(things.length, 'item') : 'Items'}
        </h2>
        {things.length > 0 ? (
          table(rows)
        ) : (
          <p className="mt-2 text-muted">No items in {place.name}.</p>
        )}
      </section>

      {arriving.length > 0 && (
        <section aria-labelledby="arriving" className="mt-6">
          <h2 id="arriving" className="font-display text-xl font-bold">
            On the way here
          </h2>
          <p className="mt-1 text-sm text-muted">Packed at a pickup, and not stored yet.</p>
          {table(comingRows)}
        </section>
      )}
    </>
  );
}

function ThingsTable({
  rows,
  urls,
  showWhere,
}: {
  rows: { thing: StoredThing; at: Place | undefined }[];
  urls: Map<string | null, string | null>;
  /** Not on the page of a bin or spot: everything there is in the same place. */
  showWhere: boolean;
}) {
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-muted">
          <tr>
            {['Item', ...(showWhere ? ['Where'] : []), 'Customer', 'Status', 'Label'].map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ thing, at }) => {
            const photo = thingPhoto(thing);
            const url = photo && urls.get(photo.thumb_path ?? photo.storage_path);
            return (
              <tr key={thing.id} className="border-b border-line last:border-0 hover:bg-paper">
                <td className="px-3 py-2">
                  <span className="flex items-center gap-3">
                    {url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
                      <img
                        src={url}
                        alt=""
                        loading="lazy"
                        className="size-12 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <span aria-hidden className="size-12 shrink-0 rounded-md bg-paper" />
                    )}
                    <Link
                      href={`/admin/inventory/${thing.id}`}
                      prefetch={false}
                      className="font-semibold underline-offset-2 hover:underline"
                    >
                      {thing.title ?? 'Untitled item'}
                    </Link>
                  </span>
                </td>
                {showWhere && (
                  <td className="px-3 py-2">
                    {at && (
                      <Link href={href(at.id)} prefetch={false} className="underline">
                        {at.name}
                      </Link>
                    )}
                  </td>
                )}
                <td className="px-3 py-2">{nameOf(thing.owner)}</td>
                <td className="px-3 py-2">
                  <StatusBadge status={thing.status} />
                </td>
                <td className="px-3 py-2 font-mono text-xs">{thing.label?.code ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
