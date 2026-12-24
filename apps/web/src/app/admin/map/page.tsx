import { getSiteMap, listPlaceThings, type SiteMapPlace } from '@storage/api';
import { CUSTOMER_STATUS_LABELS } from '@storage/core';
import Link from 'next/link';
import { z } from 'zod';
import { requireTeam } from '@/lib/auth';
import { mapHref, placesIn, roomLayout, usageText } from '@/lib/site-map';
import { Piece, SHEET, viewBox, Walls, type Wrap } from './drawing';
import { MapEditor } from './editor';

export const metadata = { title: 'Map' };

type Supabase = Awaited<ReturnType<typeof requireTeam>>['supabase'];

const pill = (current: boolean) =>
  `inline-block min-h-10 rounded-full border px-4 py-2 text-sm font-semibold ${
    current ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white'
  }`;

/** The site a place is in, by walking up from it. */
async function siteIdOf(supabase: Supabase, placeId: string): Promise<string | null> {
  let id: string | null = placeId;
  while (id) {
    const { data }: { data: { kind: string; parent_id: string | null } | null } = await supabase
      .from('locations')
      .select('kind, parent_id')
      .eq('id', id)
      .maybeSingle();
    if (data?.kind === 'site') return id;
    id = data?.parent_id ?? null;
  }
  return null;
}

export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ place?: string; arrange?: string }>;
}) {
  const params = await searchParams;
  const { supabase } = await requireTeam();
  const asked = z.uuid().safeParse(params.place);
  const [sites, askedSite] = await Promise.all([
    supabase.from('locations').select('id, name, city').eq('kind', 'site').order('name'),
    asked.success ? siteIdOf(supabase, asked.data) : null,
  ]);
  if (sites.error) throw sites.error;
  const siteId = askedSite ?? sites.data[0]?.id;
  if (!siteId)
    return (
      <>
        <h1 className="font-display text-3xl font-bold">Map</h1>
        <p className="mt-2">
          There is no site to draw yet. Add one under{' '}
          <Link href="/admin/locations" className="underline">
            Locations
          </Link>
          .
        </p>
      </>
    );

  const places = await getSiteMap(supabase, siteId);
  const site = places.find((p) => p.id === siteId)!;
  const byId = new Map(places.map((p) => [p.id, p]));
  const place = (asked.success && byId.get(asked.data)) || site;
  let room: SiteMapPlace = place;
  while (room.kind !== 'site' && room.kind !== 'locker') room = byId.get(room.parent_id!)!;
  const lockers = placesIn(places, site.id).filter((p) => p.kind === 'locker');
  const arranging = params.arrange === '1';
  const empty = placesIn(places, room.id).length === 0;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">
          {arranging ? `Arrange ${room.name}` : 'Map'}
        </h1>
        {!arranging && !empty && (
          <Link
            href={mapHref(room.id, true)}
            className="min-h-11 rounded-lg bg-ink px-4 py-2.5 font-semibold text-white"
          >
            Arrange {room.name}
          </Link>
        )}
      </div>
      {arranging ? (
        <MapEditor key={room.id} places={places} room={room} />
      ) : (
        <>
          {sites.data.length > 1 && (
            <nav aria-label="Site" className="mt-4 flex flex-wrap gap-2">
              {sites.data.map((s) => (
                <Link
                  key={s.id}
                  href={mapHref(s.id)}
                  aria-current={s.id === site.id ? 'true' : undefined}
                  className={pill(s.id === site.id)}
                >
                  {s.name}
                </Link>
              ))}
            </nav>
          )}
          {lockers.length > 0 && (
            <nav aria-label="Part of the site" className="mt-4 flex flex-wrap gap-2">
              {[site, ...lockers].map((p) => (
                <Link
                  key={p.id}
                  href={mapHref(p.id)}
                  aria-current={p.id === room.id ? 'page' : undefined}
                  className={pill(p.id === room.id)}
                >
                  {p === site ? `All of ${site.name}` : p.name}
                </Link>
              ))}
            </nav>
          )}
          {empty ? (
            <p className="mt-6">
              Nothing in {room.name} yet. Add {room.kind === 'site' ? 'lockers' : 'shelves'} and
              bins under{' '}
              <Link href="/admin/locations" className="underline">
                Locations
              </Link>
              , and they show up here.
            </p>
          ) : (
            <RoomMap places={places} room={room} place={place} supabase={supabase} />
          )}
        </>
      )}
    </>
  );
}

function RoomMap({
  places,
  room,
  place,
  supabase,
}: {
  places: SiteMapPlace[];
  room: SiteMapPlace;
  place: SiteMapPlace;
  supabase: Supabase;
}) {
  const layout = roomLayout(places, room);
  const link: Wrap = (p, drawing) => (
    <Link
      href={mapHref(p.id)}
      scroll={false}
      prefetch={false}
      aria-label={`${p.name}, ${p.kind === 'bin' || p.kind === 'spot' ? (p.in_use ? 'in use' : 'free') : usageText(places, p)}`}
      aria-current={p.id === place.id ? 'true' : undefined}
    >
      {drawing}
    </Link>
  );
  return (
    <>
      <p className="mt-4 text-sm text-muted">
        {room.width === null
          ? `Seen from above. Nobody has measured ${room.name} yet, so this is a sketch: use Arrange to put everything where it really is.`
          : 'Seen from above, to scale.'}{' '}
        Tap anything to see what is in it.
      </p>
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          <div className="overflow-x-auto rounded-xl border border-line bg-white p-3">
            <svg
              viewBox={viewBox(layout.room)}
              className={SHEET}
              role="group"
              aria-label={`Map of ${room.name}`}
            >
              {layout.placed.map((p) => (
                <Piece
                  key={p.place.id}
                  places={places}
                  place={p.place}
                  rect={p}
                  selectedId={place.id}
                  wrap={link}
                />
              ))}
              <Walls rect={{ x: 0, y: 0, ...layout.room }} door={room.door} named />
            </svg>
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
            <Key className="border-green-dark bg-green-light">In use</Key>
            <Key className="border-dashed border-field bg-white">Free</Key>
            {room.kind === 'locker' && (
              <Key className="border-ink-soft bg-sale-tint">Front pick shelf</Key>
            )}
          </ul>
          {layout.unplaced.length > 0 && (
            <p className="mt-2 text-sm text-sale">
              No space on the map for {layout.unplaced.map((p) => p.name).join(', ')}. Use Arrange
              to make room.
            </p>
          )}
        </div>
        <PlacePanel places={places} place={place} supabase={supabase} />
      </div>
    </>
  );
}

function Key({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={`size-4 rounded-sm border ${className}`} />
      {children}
    </li>
  );
}

/** What is in the place that was tapped. */
async function PlacePanel({
  places,
  place,
  supabase,
}: {
  places: SiteMapPlace[];
  place: SiteMapPlace;
  supabase: Supabase;
}) {
  const holds = place.kind === 'bin' || place.kind === 'spot';
  const contents = holds ? await listPlaceThings(supabase, place.id) : null;
  const inside = placesIn(places, place.id);
  const parent = places.find((p) => p.id === place.parent_id);
  return (
    <section
      aria-labelledby="place"
      className="self-start rounded-xl border border-line bg-white p-4 text-sm"
    >
      <h2 id="place" className="font-display text-xl font-bold">
        {place.name}
      </h2>
      <p className="text-muted">
        {parent && `In ${parent.name} · `}
        {contents
          ? place.in_use
            ? (contents.owner?.full_name ?? contents.owner?.email ?? 'In use')
            : 'Free'
          : usageText(places, place)}
      </p>
      {contents && (
        <>
          {contents.things.length > 0 && (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {contents.things.map((t) => (
                <li key={t.id} className="py-2">
                  <Link href={`/admin/inventory/${t.id}`} className="font-semibold underline">
                    {t.title ?? 'Untitled item'}
                  </Link>
                  <span className="block text-muted">{CUSTOMER_STATUS_LABELS[t.status]}</span>
                </li>
              ))}
            </ul>
          )}
          {contents.arriving.length > 0 && (
            <p className="mt-3">
              On its way here: {contents.arriving.map((t) => t.title ?? 'Untitled item').join(', ')}
            </p>
          )}
          {contents.things.length + contents.arriving.length === 0 && (
            <p className="mt-3">Nothing in it.</p>
          )}
        </>
      )}
      {!contents && inside.length > 0 && (
        <ul className="mt-3 flex flex-col divide-y divide-line">
          {inside.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 py-2">
              <Link href={mapHref(p.id)} scroll={false} className="font-semibold underline">
                {p.name}
              </Link>
              <span className="text-muted">
                {p.kind === 'bin' || p.kind === 'spot'
                  ? p.things > 0
                    ? `${p.things} ${p.things === 1 ? 'thing' : 'things'}`
                    : p.in_use
                      ? 'In use'
                      : 'Free'
                  : usageText(places, p)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3">
        <Link href={`/admin/locations/${place.id}`} className="font-semibold underline">
          Open the page of {place.name}
        </Link>
      </p>
    </section>
  );
}
