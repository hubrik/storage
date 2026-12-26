// A customer's own places: a garage with its rooms, shelves and bins. The words are for customers.
import type { PlaceSize } from './place-size';
import type { MapKind } from './site-map';

export type OwnPlace = {
  id: string;
  /** Null for a whole place, such as "Home". */
  parent_id: string | null;
  kind: MapKind;
  name: string;
  /** The code of the label on it. */
  label: string | null;
  /** Straight in it, not in a bin inside it. */
  things: number;
  /** Its picture. */
  photo_path: string | null;
} & PlaceSize;

export const PLACE_KIND: Record<MapKind, string> = {
  site: 'Place',
  floor: 'Floor',
  locker: 'Room',
  shelf: 'Shelf',
  bin: 'Bin',
  spot: 'Spot',
};

/** What can be added in each, the most likely first. The database has the same rules. */
export const CAN_ADD: Record<MapKind, MapKind[]> = {
  site: ['locker', 'bin', 'floor'],
  floor: ['locker', 'bin'],
  locker: ['shelf', 'bin'],
  shelf: ['bin'],
  bin: [],
  spot: [],
};

/** What each kind can be moved into. */
const GOES_IN: Record<MapKind, MapKind[]> = {
  site: [],
  floor: ['site'],
  locker: ['site', 'floor'],
  shelf: ['locker'],
  bin: ['shelf', 'locker', 'floor', 'site'],
  spot: ['site', 'floor', 'locker'],
};

/** Names people pick from for a new place. */
export const PLACE_IDEAS = ['Home', 'Garage', 'Basement', 'Cabin', 'Storage unit'];

const KIND_ORDER: MapKind[] = ['site', 'floor', 'locker', 'shelf', 'spot', 'bin'];
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** What is in a place, or the whole places themselves: rooms before shelves before bins, by name. */
export function ownPlacesIn<P extends OwnPlace>(
  places: readonly P[],
  parentId: string | null,
): P[] {
  // Someone who sees only one bin of another person gets it without what it is in.
  const top = (p: P) => p.parent_id === null || !places.some((q) => q.id === p.parent_id);
  return places
    .filter((p) => (parentId === null ? top(p) : p.parent_id === parentId))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byName.compare(a.name, b.name),
    );
}

/** The place and all that is in it, at any depth. */
export function withInside<P extends OwnPlace>(places: readonly P[], id: string): P[] {
  const self = places.filter((p) => p.id === id);
  return [...self, ...ownPlacesIn(places, id).flatMap((p) => withInside(places, p.id))];
}

export const thingsInside = (places: readonly OwnPlace[], id: string): number =>
  withInside(places, id).reduce((sum, p) => sum + p.things, 0);

/** From the whole place down to this one. */
export function wayTo<P extends OwnPlace>(places: readonly P[], id: string | null): P[] {
  const place = places.find((p) => p.id === id);
  return place ? [...wayTo(places, place.parent_id), place] : [];
}

/** "Bin 3, Left shelf, Crawlspace, Home": nearest first. */
export const placeLine = (places: readonly OwnPlace[], id: string | null): string =>
  wayTo(places, id)
    .reverse()
    .map((p) => p.name)
    .join(', ');

/**
 * Where a place is on a map: the nearest room, floor or whole place around it, and what is drawn
 * there. For a bin on a shelf that is the shelf. Null when nothing around it can be drawn, and for a
 * floor, which has a map of its own.
 */
export function onMap<P extends OwnPlace>(
  places: readonly P[],
  id: string,
): { room: P; drawn: P } | null {
  const place = places.find((p) => p.id === id);
  const around = places.find((p) => p.id === place?.parent_id);
  if (!place || !around) return null;
  if (!['site', 'floor', 'locker'].includes(around.kind)) return onMap(places, around.id);
  return place.kind === 'floor' ? null : { room: around, drawn: place };
}

export type PlaceChoice<P extends OwnPlace = OwnPlace> = {
  place: P;
  depth: number;
  allowed: boolean;
};

/** Every place in order, each under what it is in, with whether it can be picked. */
function choices<P extends OwnPlace>(
  places: readonly P[],
  allowed: (place: P) => boolean,
): PlaceChoice<P>[] {
  const down = (parentId: string | null, depth: number): PlaceChoice<P>[] =>
    ownPlacesIn(places, parentId).flatMap((place) => {
      const inside = down(place.id, depth + 1);
      const ok = allowed(place);
      // A place that cannot be picked shows only to say what the ones inside it are in.
      return ok || inside.length > 0 ? [{ place, depth, allowed: ok }, ...inside] : [];
    });
  return down(null, 0);
}

/** Where a thing can go. Something too big for a bin is not offered one. */
export const choicesForThing = <P extends OwnPlace>(
  places: readonly P[],
  thing: { location_id: string | null; oversized: boolean },
) => choices(places, (p) => p.id !== thing.location_id && !(p.kind === 'bin' && thing.oversized));

/** Where a room, shelf or bin can go: not where it is, and not inside itself. */
export function choicesForPlace<P extends OwnPlace>(places: readonly P[], moving: P) {
  const inside = new Set(withInside(places, moving.id).map((p) => p.id));
  return choices(
    places.filter((p) => !inside.has(p.id)),
    (p) => p.id !== moving.parent_id && GOES_IN[moving.kind].includes(p.kind),
  );
}

/** What is in these shares their label, so nothing goes in one that has none. */
export const sharesLabel = (kind: MapKind) => kind === 'bin' || kind === 'spot';

export const placeNeedsLabel = (p: OwnPlace) => sharesLabel(p.kind) && p.label === null;

/** Whether a thing has no label to be found by: neither its own nor that of a bin it is in. */
export const thingNeedsLabel = (
  thing: { label_id: string | null; location: { kind: string } | null } & { in_own_place: boolean },
) =>
  thing.in_own_place &&
  thing.label_id === null &&
  thing.location !== null &&
  thing.location.kind !== 'bin' &&
  thing.location.kind !== 'spot';

/** Where new things can go: not in a bin that has no label to find them by. */
export const choicesForAdding = <P extends OwnPlace>(places: readonly P[]) =>
  choices(places, (p) => !placeNeedsLabel(p));

/** The next free name: "Bin 4" when there is a Bin 3 anywhere of theirs. */
export function nextName(places: readonly OwnPlace[], kind: MapKind): string {
  const word = PLACE_KIND[kind];
  const taken = places
    .filter((p) => p.kind === kind)
    .map((p) => Number(new RegExp(`^${word} (\\d{1,4})$`, 'i').exec(p.name)?.[1] ?? 0));
  return `${word} ${Math.max(0, ...taken) + 1}`;
}
