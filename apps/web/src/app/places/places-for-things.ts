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
