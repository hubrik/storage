import type { PlaceForThing } from '@storage/api';
import { choicesForThing, placeLine, placeNeedsLabel, type OwnPlace } from '@storage/core';

export type PlaceForThings = { id: string; name: string; bin: boolean };

/** Where things that are in one place can go, by name. Not in a bin without a label to find them by. */
export const placesForThings = (places: OwnPlace[], from: string | null): PlaceForThings[] =>
  choicesForThing(places, { location_id: from, oversized: false })
    .filter((c) => c.allowed && !placeNeedsLabel(c.place))
    .map(({ place }) => ({
      id: place.id,
      name: placeLine(places, place.id),
      bin: place.kind === 'bin',
    }));

/** Where one thing can go, in the places of everyone who can have it. With whose they are, when that differs. */
export function placesForThing(places: PlaceForThing[], from: string | null): PlaceForThings[] {
  const holders = [...new Set(places.map((p) => p.owner_id))];
  return holders.flatMap((holder) => {
    const theirs = places.filter((p) => p.owner_id === holder);
    return placesForThings(theirs, from).map((p) => {
      const whose = theirs.find((t) => t.id === p.id)?.whose;
      return holders.length > 1 && whose ? { ...p, name: `${p.name} (${whose})` } : p;
    });
  });
}
