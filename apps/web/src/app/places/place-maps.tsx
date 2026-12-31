import type { SiteMapPlace } from '@storage/api';
import { hasUsualHeights, onMap, type OwnPlace } from '@storage/core';
import Link from 'next/link';
import { RoomMap } from '@/app/admin/map/room-map';
import { floorsOf, onPlan, roomLayout } from '@/lib/site-map';
import { MapPicture } from './map-picture';
import { MapViews } from './map-views';

/** The map of a whole place, floor or area, with its floors under each other. In 3D or from above. */
export function PlaceMaps({
  map,
  places,
  room,
  show,
}: {
  map: SiteMapPlace[];
  places: OwnPlace[];
  room: SiteMapPlace;
  /** The one to point out: they came from its page. */
  show?: string;
}) {
  const floors = floorsOf(map, room.id);
  const own = onPlan(map, room.id).length > 0;
  const heights = Object.fromEntries(
    places.flatMap((p) => (p.height === null ? [] : [[p.id, p.height]])),
  );
  const spot = show ? onMap(places, show) : null;
  const drawn = spot?.room.id === room.id ? map.find((p) => p.id === spot.drawn.id) : undefined;
  const place = drawn && map.find((p) => p.id === show);

  const picture = (of: SiteMapPlace, solid: boolean, brief: boolean) => {
    if (!solid)
      return (
        <RoomMap
          places={map}
          room={of}
          place={brief ? of : (drawn ?? of)}
          home="own"
          brief={brief}
        />
      );
    const { unplaced } = roomLayout(map, of);
    return (
      <>
        <MapPicture
          key={`${of.id} ${show}`}
          map={map}
          heights={heights}
          room={of}
          highlight={brief ? undefined : place?.id}
        />
        {unplaced.length > 0 && (
          <p className="mt-2 text-sm text-sale">
            No space on the map for {unplaced.map((p) => p.name).join(', ')}. Use Arrange to make
            room.
          </p>
        )}
      </>
    );
  };

  const maps = (solid: boolean) => (
    <>
      {place && drawn && (
        <p className="mt-3 font-semibold">
          {place === drawn
            ? `${place.name} is highlighted.`
            : solid
              ? `${place.name} is highlighted, in ${drawn.name}.`
              : `${place.name} is in ${drawn.name}, which is highlighted.`}
        </p>
      )}
      {solid && (
        <p className="mt-3 text-sm text-muted">
          Tap anything to see what is in it.
          {own &&
            room.width === null &&
            ` Nobody has measured ${room.name} yet, so this is a sketch: use Arrange to put everything where it really is.`}
          {hasUsualHeights(map, room, (id) => heights[id] ?? null) &&
            ' Lockers and bins without a height are drawn at a usual one. To add it, open one and fill in its size.'}
        </p>
      )}
      {floors.length > 0 && (
        <section aria-label="Floors" className="mt-3 flex flex-col gap-6">
          <p className="text-sm text-muted">
            {solid
              ? 'Each floor, the top one first.'
              : 'Each floor, seen from above, the top one first.'}
          </p>
          {floors.map((f) => (
            <div key={f.id}>
              <h2 className="font-display text-xl font-bold">
                <Link href={`/places/${f.id}`} className="underline">
                  {f.name}
                </Link>
              </h2>
              {onPlan(map, f.id).length > 0 ? (
                picture(f, solid, true)
              ) : (
                <p className="text-sm text-muted">Nothing on this floor yet.</p>
              )}
            </div>
          ))}
        </section>
      )}
      {own && (
        <section aria-label="Map" className={floors.length > 0 ? 'mt-6' : 'mt-3'}>
          {floors.length > 0 && <h2 className="font-display text-xl font-bold">Not on a floor</h2>}
          {picture(room, solid, false)}
        </section>
      )}
    </>
  );
  if (floors.length === 0 && !own) return null;
  return (
    <div id="map" className="mt-6 scroll-mt-4">
      <MapViews solid={maps(true)} flat={maps(false)} />
    </div>
  );
}
