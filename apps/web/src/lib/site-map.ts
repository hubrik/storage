import type { SiteMapPlace } from '@storage/api';
import { DEFAULT_SIZE, layoutRoom, type RoomLayout } from '@storage/core';

export function placesIn(places: readonly SiteMapPlace[], roomId: string): SiteMapPlace[] {
  return places.filter((p) => p.parent_id === roomId);
}

/** Where everything in a site or locker is drawn. A locker is as big as its own plan. */
export function roomLayout(
  places: readonly SiteMapPlace[],
  room: SiteMapPlace,
): RoomLayout<SiteMapPlace> {
  return layoutRoom(room, placesIn(places, room.id), (p) =>
    p.kind === 'locker' ? roomLayout(places, p).room : DEFAULT_SIZE[p.kind],
  );
}

/** The bins and floor spots inside a place, at any depth. Itself, when it is one. */
export function holders(places: readonly SiteMapPlace[], place: SiteMapPlace): SiteMapPlace[] {
  if (place.kind === 'bin' || place.kind === 'spot') return [place];
  return placesIn(places, place.id).flatMap((p) => holders(places, p));
}

/** "3 of 7 in use", for the bins and floor spots in a place. */
export function usageText(places: readonly SiteMapPlace[], place: SiteMapPlace): string {
  const all = holders(places, place);
  if (all.length === 0) return 'no bins yet';
  return `${all.filter((p) => p.in_use).length} of ${all.length} in use`;
}

export function mapHref(placeId: string, arrange = false): string {
  return `/admin/map?place=${placeId}${arrange ? '&arrange=1' : ''}`;
}
