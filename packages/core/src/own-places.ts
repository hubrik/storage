// A customer's own places: a house with its floors, areas, shelves and bins. The words are for customers.
import { count } from './home-plan';
import { isRoom, type PlaceSize } from './place-size';
import { shelfGrid, type MapKind, type ShelfGrid } from './site-map';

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
  /** Of a floor: its order in the building, the lowest first. */
  floor: number | null;
  /** Of a shelf: how many levels it has, and how many bins fit side by side on one. */
  levels: number | null;
  slots: number | null;
  /** Of a bin on a shelf: 1 is the lowest level, and the left end of it. */
  level: number | null;
  slot: number | null;
  /** Belongs to the team of its owner, with everything in it. */
  shared: boolean;
} & PlaceSize;

export const PLACE_KIND: Record<MapKind, string> = {
  site: 'Place',
  floor: 'Floor',
  locker: 'Area',
  // The code says shelf. Its "locker" is an area here, and a room to the team (`TEAM_PLACE`).
  shelf: 'Locker',
  bin: 'Bin',
  spot: 'Spot',
};

/** The words of the back office and the staff app, in the middle of a sentence. */
export const TEAM_PLACE: Record<MapKind | 'region', string> = {
  region: 'region',
  site: 'site',
  floor: 'floor',
  locker: 'room',
  shelf: 'locker',
  bin: 'bin',
  spot: 'spot',
};

/** What a label is on, in the words of the team: "bin", "locker", "item". */
export const teamLabelWord = (type: string | null | undefined): string =>
  type === 'shelf' ? TEAM_PLACE.shelf : (type ?? 'blank');

/** "a bin", "an area" */
export const aPlace = (kind: MapKind): string =>
  `${kind === 'locker' ? 'an' : 'a'} ${PLACE_KIND[kind].toLowerCase()}`;

/** What can be added in each, the most likely first. The database has the same rules. */
export const CAN_ADD: Record<MapKind, MapKind[]> = {
  site: ['locker', 'bin', 'floor'],
  floor: ['locker', 'shelf', 'bin'],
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
  shelf: ['locker', 'floor'],
  bin: ['shelf', 'locker', 'floor', 'site'],
  spot: ['site', 'floor', 'locker'],
};

/**
 * What an area or a floor can be changed into. Null for the rest, for a floor with areas on it, and
 * for a floor when there is no room for another area on the plan.
 */
export function otherKind(
  places: readonly OwnPlace[],
  place: OwnPlace,
  roomForArea: boolean,
): 'floor' | 'locker' | null {
  if (place.kind === 'locker') return 'floor';
  if (place.kind !== 'floor' || !roomForArea) return null;
  return places.some((p) => p.parent_id === place.id && p.kind === 'locker') ? null : 'locker';
}

/** What a place at home can be changed into, when it was added as the wrong one. */
export const CHANGED_KINDS = ['floor', 'locker', 'shelf', 'bin'] as const;
export type ChangedKind = (typeof CHANGED_KINDS)[number];

/**
 * What a place can be changed into with everything in it, the most likely first. An area is not in an
 * area, so a shelf in one becomes an area beside it. The database has the same rules, and also refuses
 * a bin for something too big for one.
 */
export function kindsFor(
  places: readonly OwnPlace[],
  place: OwnPlace,
  roomForArea: boolean,
): ChangedKind[] {
  const other = otherKind(places, place, roomForArea);
  if (place.kind === 'floor') return other ? [other] : [];
  if (place.kind !== 'locker' && place.kind !== 'shelf' && place.kind !== 'bin') return [];
  const inside = places.filter((p) => p.parent_id === place.id);
  // Where it is, and all around that. Someone who sees only this place cannot tell.
  const around = wayTo(places, place.parent_id);
  const parent = around.at(-1);
  if (!parent) return [];
  const sameTeam = place.kind !== 'locker' || place.shared === parent.shared;
  const can: Record<ChangedKind, boolean> = {
    bin: sameTeam && inside.length === 0,
    shelf:
      sameTeam &&
      inside.every((p) => p.kind === 'bin') &&
      around.some((p) => GOES_IN.shelf.includes(p.kind)),
    locker: roomForArea && around.some((p) => GOES_IN.locker.includes(p.kind)),
    floor: other === 'floor',
  };
  return (['floor', 'bin', 'shelf', 'locker'] as const).filter((k) => k !== place.kind && can[k]);
}

/** Names people pick from for a new place. */
export const PLACE_IDEAS = ['Home', 'Garage', 'Basement', 'Cabin', 'Storage unit'];

const KIND_ORDER: MapKind[] = ['site', 'floor', 'locker', 'shelf', 'spot', 'bin'];
export const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Where the bins on a shelf are, once someone has said how many levels it has. */
export function ownShelfGrid(places: readonly OwnPlace[], shelf: OwnPlace): ShelfGrid | null {
  if (shelf.levels === null || shelf.slots === null) return null;
  return shelfGrid(
    { levels: shelf.levels, slots: shelf.slots },
    places
      .filter((p) => p.parent_id === shelf.id && p.kind === 'bin')
      .sort((a, b) => byName.compare(a.name, b.name)),
  );
}

/**
 * A shelf as it is while a bin looks for a place on it: without that bin, and long enough to take it.
 * The other bins are where they are drawn now. Null for a shelf without levels.
 */
export function gridForBin(
  places: readonly OwnPlace[],
  shelf: OwnPlace,
  bin: OwnPlace,
): ShelfGrid | null {
  const now = ownShelfGrid(places, shelf);
  if (!now) return null;
  const others = Object.fromEntries(Object.entries(now.places).filter(([id]) => id !== bin.id));
  const slots = Math.max(now.slots, Math.ceil((Object.keys(others).length + 1) / now.levels));
  return { levels: now.levels, slots, places: others };
}

/** The level of its shelf that a bin is on. Null when that has none, or the bin is not on a shelf. */
export function levelOf(places: readonly OwnPlace[], bin: OwnPlace): number | null {
  const shelf = places.find((p) => p.id === bin.parent_id && p.kind === 'shelf');
  return (shelf && ownShelfGrid(places, shelf)?.places[bin.id]?.level) ?? null;
}

/**
 * What is in a place, or the whole places themselves: areas before shelves before bins, by name.
 * Floors and the bins on a shelf with levels go from the top down, as they are above each other.
 */
export function ownPlacesIn<P extends OwnPlace>(
  places: readonly P[],
  parentId: string | null,
): P[] {
  // Someone who sees only one bin of another person gets it without what it is in.
  const top = (p: P) => p.parent_id === null || !places.some((q) => q.id === p.parent_id);
  const shelf = places.find((p) => p.id === parentId && p.kind === 'shelf');
  const at = (shelf && ownShelfGrid(places, shelf)?.places) ?? {};
  return places
    .filter((p) => (parentId === null ? top(p) : p.parent_id === parentId))
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        (b.floor ?? 0) - (a.floor ?? 0) ||
        (at[b.id]?.level ?? 0) - (at[a.id]?.level ?? 0) ||
        (at[a.id]?.slot ?? 0) - (at[b.id]?.slot ?? 0) ||
        byName.compare(a.name, b.name),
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

/** "1 floor · 2 areas": the places straight in it, without what is in those. Empty when there are none. */
export function placesInLine(places: readonly OwnPlace[], id: string): string {
  const inside = places.filter((p) => p.parent_id === id);
  return KINDS_IN_LINE.map((kind) => {
    const n = inside.filter((p) => p.kind === kind).length;
    return n > 0 && count(n, PLACE_KIND[kind].toLowerCase());
  })
    .filter(Boolean)
    .join(' · ');
}
const KINDS_IN_LINE: MapKind[] = ['floor', 'locker', 'shelf', 'bin', 'spot'];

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

/**
 * What a list of places has a map of: its outermost rooms, floors and whole places with something in
 * them. `all` has what the list leaves out, such as someone's own shelf in a room of the team.
 */
export function withMap<P extends OwnPlace>(listed: readonly P[], all: readonly OwnPlace[]): P[] {
  return listed.filter(
    (p) =>
      ['site', 'floor', 'locker'].includes(p.kind) &&
      !listed.some((o) => o.id === p.parent_id) &&
      all.some((o) => o.parent_id === p.id),
  );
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
  inside: (places: readonly P[], parentId: string | null) => P[] = ownPlacesIn,
): PlaceChoice<P>[] {
  const down = (parentId: string | null, depth: number): PlaceChoice<P>[] =>
    inside(places, parentId).flatMap((place) => {
      const under = down(place.id, depth + 1);
      const ok = allowed(place);
      // A place that cannot be picked shows only to say what the ones inside it are in.
      return ok || under.length > 0 ? [{ place, depth, allowed: ok }, ...under] : [];
    });
  return down(null, 0);
}

/** The ones that can be picked, each under what it is in, from A to Z on every level. */
export const choicesByName = <P extends OwnPlace>(places: readonly P[], can: ReadonlySet<string>) =>
  choices(
    places,
    (p) => can.has(p.id),
    (all, parentId) => ownPlacesIn(all, parentId).sort((a, b) => byName.compare(a.name, b.name)),
  );

/** Every place under what it is in, and how deep that is. */
export const nestedPlaces = <P extends OwnPlace>(places: readonly P[]) =>
  choices(places, () => true).map(({ place, depth }) => ({ place, depth }));

/** The whole places with their floors and areas. What is shared without those is there too. */
export const mainPlaces = <P extends OwnPlace>(places: readonly P[]) => {
  const top = ownPlacesIn(places, null);
  return nestedPlaces(places.filter((p) => isRoom(p.kind) || top.includes(p)));
};

/** What is shared with the team, without what is in that and is shared for it. */
export const sharedSpaces = <P extends OwnPlace>(places: readonly P[]): P[] =>
  nestedPlaces(places)
    .map(({ place }) => place)
    .filter((p) => p.shared && !places.some((q) => q.id === p.parent_id && q.shared));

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

/** What is in these shares their label. They work without one: it is for finding things by a scan. */
export const sharesLabel = (kind: MapKind) => kind === 'bin' || kind === 'spot';

export const placeNeedsLabel = (p: OwnPlace) => sharesLabel(p.kind) && p.label === null;

/** Whether to offer a label: it has none, and is something to walk up to and scan, not a house or a floor. */
export const placeCanUseLabel = (p: OwnPlace) =>
  p.label === null && p.kind !== 'site' && p.kind !== 'floor';

type ThingAtHome = {
  label_id: string | null;
  location: { kind: string } | null;
  in_own_place: boolean;
};

/** Whether a label of its own would help to find it: it has none, and is in no bin that has one. */
export const thingCanUseLabel = (thing: ThingAtHome) =>
  thing.in_own_place &&
  thing.label_id === null &&
  thing.location !== null &&
  thing.location.kind !== 'bin' &&
  thing.location.kind !== 'spot';

/**
 * Whether it still has to be put away: it is in no place, or only "at home" without saying where. Not
 * with a label of its own, as on skis that just stand there, and not when it is about to go to our storage.
 */
export const thingNeedsPlace = (thing: ThingAtHome & { to_storage_at: string | null }) =>
  thing.in_own_place &&
  thing.to_storage_at === null &&
  (thing.location === null || (thing.label_id === null && thing.location.kind === 'site'));

/** Where loose things can be put away: anywhere inside a whole place. */
export const choicesForPuttingAway = <P extends OwnPlace>(
  places: readonly P[],
  things: { oversized: boolean },
) => choices(places, (p) => p.kind !== 'site' && !(p.kind === 'bin' && things.oversized));

/**
 * What can be made on the way for loose things, and in what: first where they are, then a locker in an
 * area there. Not an area when the plan has no room for one, and no bin for what is too big.
 */
export function newPlacesForPuttingAway<P extends OwnPlace>(
  places: readonly P[],
  at: P,
  can: { oversized: boolean; area: boolean },
): { kind: MapKind; parent: P }[] {
  const here = CAN_ADD[at.kind]
    .filter((kind) => (kind !== 'locker' || can.area) && (kind !== 'bin' || !can.oversized))
    .map((kind) => ({ kind, parent: at }));
  const areas = ownPlacesIn(places, at.id).filter((p) => p.kind === 'locker');
  // With many areas the list would only get long: a locker can be added on the page of each.
  return areas.length > 3
    ? here
    : [...here, ...areas.map((parent) => ({ kind: 'shelf' as const, parent }))];
}

/** Where new things can go: anywhere. */
export const choicesForAdding = <P extends OwnPlace>(places: readonly P[]) =>
  choices(places, () => true);

/** Where a new floor, area, shelf or bin can be added. */
export const choicesForNew = <P extends OwnPlace>(places: readonly P[], kind: MapKind) =>
  choices(places, (p) => CAN_ADD[p.kind].includes(kind));

/** The next free name: "Bin 4" when there is a Bin 3 anywhere of theirs. */
export function nextName(places: readonly OwnPlace[], kind: MapKind): string {
  const word = PLACE_KIND[kind];
  const taken = places
    .filter((p) => p.kind === kind)
    .map((p) => Number(new RegExp(`^${word} (\\d{1,4})$`, 'i').exec(p.name)?.[1] ?? 0));
  return `${word} ${Math.max(0, ...taken) + 1}`;
}
