import type { PlaceForThing } from '@storage/api';
import {
  choicesByName,
  choicesForThing,
  placeLine,
  placeNeedsLabel,
  type OwnPlace,
  type PlaceRow,
} from '@storage/core';

/** The places in `can`, each under what it is in, for a list to pick from. */
export const placeRows = (places: OwnPlace[], can: OwnPlace[]): PlaceRow[] =>
  choicesByName(places, new Set(can.map((p) => p.id))).map(({ place, depth, allowed }) => ({
    id: place.id,
    name: place.name,
    line: placeLine(places, place.id),
    depth,
    allowed,
    bin: place.kind === 'bin',
  }));

/** Where things that are in one place can go. Not in a bin without a label to find them by. */
export const placesForThings = (places: OwnPlace[], from: string | null): PlaceRow[] =>
  placeRows(
    places,
    choicesForThing(places, { location_id: from, oversized: false })
      .filter((c) => c.allowed && !placeNeedsLabel(c.place))
      .map((c) => c.place),
  );

/** Where one thing can go, in the places of everyone who can have it. With whose they are, when that differs. */
export function placesForThing(places: PlaceForThing[], from: string | null): PlaceRow[] {
  const rows = placesForThings(places, from);
  if (new Set(places.map((p) => p.owner_id)).size < 2) return rows;
  const byId = new Map(places.map((p) => [p.id, p]));
  return rows.map((row) => {
    const place = byId.get(row.id);
    if (!place?.whose) return row;
    // In the list it is said once, not again for all that is inside.
    const said = byId.get(place.parent_id ?? '')?.whose === place.whose;
    return {
      ...row,
      line: `${row.line} (${place.whose})`,
      whose: said ? undefined : place.whose,
    };
  });
}
