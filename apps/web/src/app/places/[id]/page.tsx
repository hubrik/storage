import {
  getMyHosting,
  getSiteMap,
  GIVE_BIN_DETAIL,
  listBinOwners,
  listThingsIn,
  listThingsLeaving,
  listWhereOwnThingsAre,
  ownerMark,
  placeMark,
  placePhotoUrls,
  whoseBin,
  whoseThings,
  whoseTitle,
} from '@storage/api';
import {
  CAN_ADD,
  canAddRoom,
  choicesForPlace,
  count,
  HOST_STATE,
  kindsFor,
  levelOf,
  onMap,
  ownPlacesIn,
  PLACE_KIND,
  placeNeedsLabel,
  placesToOffer,
  slotOneOnRight,
  thingsInside,
  wayTo,
  withInside,
  placeRows,
} from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { binStyle, ShelfFront } from '@/app/admin/map/shelf-front';
import { gridOf, mapHref, onPlan, placesIn } from '@/lib/site-map';
import { PlaceDetails, PlaceThumb } from '@/components/place-details';
import { myOpenings } from '@/lib/openings';
import { withOf } from '@/lib/whose';
import { GiveThing } from '@/app/stuff/give-thing';
import { giveBinTo, savePlaceSize } from '../actions';
import {
  AddInsideForm,
  FloorForm,
  KindForm,
  MoveForm,
  PickupForm,
  RemoveForm,
  RenameForm,
  ShareForm,
} from '../forms';
import { loadPlace } from '../load';
import { PlaceMaps } from '../place-maps';
import { placesForThings } from '../places-for-things';
import { MoveThings } from '../move-things';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ show?: string | string[] }>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  return { title: (await loadPlace((await params).id)).place.name };
}

const box = 'rounded-xl border border-line bg-white p-4';

export default async function PlacePage({ params, searchParams }: Props) {
  const { supabase, profile, places, place, canChange, canThings, mine, whose, plan } =
    await loadPlace((await params).id);
  /** The one to point out on the map: they came from its page. */
  const show = z.uuid().safeParse((await searchParams).show).data;
  const open = await myOpenings();
  const way = wayTo(places, place.id);
  const inside = ownPlacesIn(places, place.id);
  const [map, things, going, onAccount, binOwners, bin, photos, hosting] = await Promise.all([
    getSiteMap(supabase, way[0]!.id),
    listThingsIn(supabase, place.id),
    listThingsLeaving(supabase, whose.ownerId),
    listWhereOwnThingsAre(supabase, whose.ownerId),
    listBinOwners(supabase, whose.ownerId),
    place.kind === 'bin' && place.shared ? whoseBin(supabase, place.id) : null,
    // The page is worth showing without its pictures.
    placePhotoUrls(
      supabase,
      [place, ...inside].flatMap((p) => p.photo_path ?? []),
    ).catch((): Record<string, string> => ({})),
    mine && placesToOffer([place]).length > 0 ? getMyHosting(supabase) : null,
  ]);
  const owners = await whoseThings(
    supabase,
    things.map((t) => t.id),
  );
  const drawn = map.find((p) => p.id === place.id);
  const isRoom = ['site', 'floor', 'locker'].includes(place.kind);
  const hasMap = drawn && (isRoom ? onPlan(map, place.id).length > 0 : place.kind === 'shelf');
  /** From the top down, when this is one of them. */
  const order =
    place.kind === 'floor'
      ? ownPlacesIn(places, place.parent_id).filter((p) => p.kind === 'floor')
      : [];
  /** The map it can be pointed out on. */
  const spot = isRoom ? null : onMap(places, place.id);
  const level = levelOf(places, place);
  const grid = drawn && place.kind === 'shelf' ? gridOf(map, drawn) : null;
  const total = thingsInside(places, place.id);
  const within = new Set(withInside(places, place.id).map((p) => p.id));
  const sendable = onAccount.filter((id) => within.has(id)).length;
  const listed = going.listed.filter((id) => within.has(id)).length;
  const leaving = going.leaving.filter((id) => within.has(id)).length;
  const word = PLACE_KIND[place.kind].toLowerCase();
  const canAdd = CAN_ADD[place.kind];
  const kinds = canAdd.filter((k) => k !== 'locker' || canAddRoom(plan));
  /** The team it belongs to, or could. */
  const team = mine ? (whose.mine.name ?? 'your team') : whose.current.team;
  const becomes = kindsFor(places, place, canAddRoom(plan));
  const moves = choicesForPlace(places, place).filter((c) => c.allowed);

  return (
    <>
      <nav aria-label="Where this is" className="text-sm">
        <ol className="flex flex-wrap gap-x-2">
          {[
            { href: withOf('/places', whose.of), name: whoseTitle(whose.current, 'places') },
            ...way.slice(0, -1).map((p) => ({ href: `/places/${p.id}`, name: p.name })),
          ].map((p) => (
            <li key={p.href} className="flex gap-x-2">
              <Link href={p.href} className="underline">
                {p.name}
              </Link>
              <span aria-hidden>›</span>
            </li>
          ))}
        </ol>
      </nav>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">{place.name}</h1>
          <p className="text-muted">
            {PLACE_KIND[place.kind]}
            {total === 0 ? ' · empty' : ` · ${total} ${total === 1 ? 'thing' : 'things'}`}
            {level && ` · level ${level}`}
            {place.shared &&
              (bin && bin.whose === null
                ? ' · yours'
                : ` · belongs to ${bin?.whose ?? team ?? 'the team'}`)}
            {place.label && ` · label ${place.label.slice(0, 4)} ${place.label.slice(4)}`}
          </p>
        </div>
        {(canChange || spot) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {spot && (
              <Link
                href={`/places/${spot.room.id}?show=${place.id}#map`}
                className="flex min-h-11 items-center font-semibold underline"
              >
                Show on the map
              </Link>
            )}
            {canChange && mine && (
              <Link
                href="/places/labels"
                className="flex min-h-11 items-center font-semibold underline"
              >
                Print labels
              </Link>
            )}
            {canChange && hasMap && (
              <Link
                href={mapHref(place.id, true, 'own')}
                className="flex min-h-11 items-center rounded-xl bg-ink px-4 font-semibold text-white"
              >
                {place.kind === 'shelf' ? 'Arrange the bins' : 'Arrange the map'}
              </Link>
            )}
          </div>
        )}
      </div>
      {placeNeedsLabel(place) && (
        <p className="mt-4 rounded-xl bg-sale-tint p-3 text-sm">
          This {word} has no label yet. It works without one. To see what is in it with a scan,
          stick a blank label on it and scan that in the app.
        </p>
      )}

      <PlaceDetails
        key={place.id}
        id={place.id}
        kind={place.kind}
        name={place.name}
        size={place}
        hasPhoto={!!place.photo_path}
        photo={photos[place.photo_path ?? '']}
        canChange={canChange}
        saveSize={savePlaceSize}
      />

      {drawn && isRoom && <PlaceMaps map={map} places={places} room={drawn} show={show} />}
      {drawn && grid && (
        <section aria-label="From the front" className={`mt-6 ${box}`}>
          <ShelfFront
            name={place.name}
            grid={grid}
            bins={placesIn(map, place.id)}
            oneOnRight={slotOneOnRight(map, drawn)}
            cell={(bin) =>
              bin && (
                <Link href={`/places/${bin.id}`} className={binStyle(bin, false)}>
                  {bin.name}
                </Link>
              )
            }
          />
        </section>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="inside" className={box}>
          <h2 id="inside" className="font-display text-xl font-bold">
            What is in it
          </h2>
          {inside.length + things.length === 0 && <p className="mt-2">Nothing yet.</p>}
          <ul className="mt-2 divide-y divide-line">
            {inside.map((p) => {
              const n = thingsInside(places, p.id);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                  <span className="flex items-center gap-3">
                    <PlaceThumb src={photos[p.photo_path ?? '']} />
                    <Link href={`/places/${p.id}`} className="font-semibold underline">
                      {p.name}
                    </Link>
                  </span>
                  <span className="text-sm text-muted">
                    {placeNeedsLabel(p) ? 'No label yet · ' : ''}
                    {levelOf(places, p) ? `Level ${levelOf(places, p)} · ` : ''}
                    {n === 0 ? 'Empty' : `${n} ${n === 1 ? 'thing' : 'things'}`}
                    {binOwners[p.id] && ` · ${placeMark(binOwners[p.id])}`}
                  </span>
                </li>
              );
            })}
          </ul>
          {things.length > 0 && (
            <MoveThings
              key={place.id}
              list
              canMove={canThings}
              things={things.map((t) => ({
                id: t.id,
                name: t.title ?? 'Unnamed item',
                oversized: t.size_category === 'oversized',
                listed: t.to_storage_at !== null,
                canSend: owners[t.id]?.can_change ?? false,
                note: [
                  ownerMark(owners[t.id], !!binOwners[place.id]),
                  (isRoom || place.kind === 'shelf') && t.label_id && 'Has its own label',
                ]
                  .filter(Boolean)
                  .join(' · '),
              }))}
              places={placesForThings(places, place.id)}
              pickupHref={withOf('/pickups', whose.of)}
              storage={open.storage}
            />
          )}
          {leaving > 0 && (
            <p className="mt-3 text-sm text-muted">
              {count(leaving, 'thing')} from here {leaving === 1 ? 'is' : 'are'} booked for a
              pickup, or on the way to our storage.
            </p>
          )}
          {canThings && (
            <Link
              href={`/stuff/add?${new URLSearchParams({ ...(whose.of && { of: whose.of }), place: place.id })}`}
              className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-ink px-4 font-semibold text-white"
            >
              Add things
            </Link>
          )}
        </section>

        {bin && bin.goes_to.length > 0 && (
          <section aria-labelledby="whose" className={`${box} flex flex-col gap-3 self-start`}>
            <h2 id="whose" className="font-display text-xl font-bold">
              Whose it is
            </h2>
            <p>{bin.whose === null ? 'It is yours.' : `It belongs to ${bin.whose}.`}</p>
            <GiveThing
              key={bin.whose ?? ''}
              id={place.id}
              name={place.name}
              goesTo={bin.goes_to}
              userId={profile.id}
              detail={GIVE_BIN_DETAIL}
              action={giveBinTo}
            />
          </section>
        )}
        {canChange && (
          <div className="flex flex-col gap-6">
            {kinds.length > 0 && (
              <section aria-labelledby="add" className={box}>
                <h2 id="add" className="mb-3 font-display text-xl font-bold">
                  Add to {place.name}
                </h2>
                <AddInsideForm key={place.id} parentId={place.id} kinds={kinds} places={places} />
                {mine && kinds.length < canAdd.length && (
                  <p className="mt-3 text-sm text-muted">
                    The free plan has {count(plan.free_rooms, 'area')}.{' '}
                    <Link href="/places/plan" className="underline">
                      Get more areas
                    </Link>
                  </p>
                )}
              </section>
            )}
            {mine && isRoom && (
              <section aria-labelledby="shared" className={`${box} flex flex-col gap-3`}>
                <h2 id="shared" className="font-display text-xl font-bold">
                  {place.shared ? 'Shared' : 'Only yours'}
                </h2>
                <p className="text-sm text-muted">
                  {place.shared
                    ? `Belongs to ${team}.`
                    : 'If it belongs to your family or team, make it a shared space.'}{' '}
                  <Link href="/account/team" className="underline">
                    My team
                  </Link>
                </p>
                <ShareForm
                  key={`${place.id} ${place.shared}`}
                  id={place.id}
                  name={place.name}
                  shared={place.shared}
                  team={team ?? 'your team'}
                />
              </section>
            )}
            {hosting && (hosting.can_apply || hosting.application?.location_id === place.id) && (
              <section aria-labelledby="host" className={`${box} flex flex-col gap-3`}>
                <h2 id="host" className="font-display text-xl font-bold">
                  {hosting.application ? 'Hosting' : 'Become a host'}
                </h2>
                <p className="text-sm text-muted">
                  {hosting.application
                    ? hosting.application.location_id === place.id
                      ? `${HOST_STATE[hosting.application.state].title}.`
                      : `You offer ${hosting.application.place_name}. One space for each host, for now.`
                    : 'Be paid to store other people’s things here, at your own prices.'}
                </p>
                <Link
                  href={`/places/host?place=${place.id}`}
                  className="flex min-h-11 items-center self-start font-semibold underline"
                >
                  {hosting.application ? 'Open hosting' : 'Offer this space'}
                </Link>
              </section>
            )}
            <section aria-labelledby="change" className={`${box} flex flex-col gap-5`}>
              <h2 id="change" className="font-display text-xl font-bold">
                Change this {word}
              </h2>
              <RenameForm id={place.id} name={place.name} />
              {order.length > 1 && place.id !== order[0]?.id && <FloorForm id={place.id} up />}
              {order.length > 1 && place.id !== order.at(-1)?.id && (
                <FloorForm id={place.id} up={false} />
              )}
              {becomes.length > 0 && <KindForm id={place.id} to={becomes} />}
              {moves.length > 0 && (
                <MoveForm
                  key={place.parent_id}
                  id={place.id}
                  choices={placeRows(
                    places,
                    moves.map((m) => m.place),
                  )}
                />
              )}
              {open.storage && sendable > 0 && (
                <PickupForm
                  id={place.id}
                  name={place.name}
                  things={sendable}
                  listed={listed}
                  pickupHref={withOf('/pickups', whose.of)}
                />
              )}
              <RemoveForm id={place.id} name={place.name} parentId={place.parent_id} />
            </section>
          </div>
        )}
      </div>
    </>
  );
}
