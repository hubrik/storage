import type { SiteMapPlace } from '@storage/api';
import {
  DEFAULT_SIZE,
  layoutRoom,
  shelfGrid,
  type RoomLayout,
  type ShelfGrid,
} from '@storage/core';

export function placesIn(places: readonly SiteMapPlace[], roomId: string): SiteMapPlace[] {
  return places.filter((p) => p.parent_id === roomId);
}

/** What is drawn on a room's plan. Floors are above each other, so each has a plan of its own. */
export function onPlan(places: readonly SiteMapPlace[], roomId: string): SiteMapPlace[] {
  return placesIn(places, roomId).filter((p) => p.kind !== 'floor');
}

/** A site's floors, the top one first. */
export function floorsOf(places: readonly SiteMapPlace[], siteId: string): SiteMapPlace[] {
  return placesIn(places, siteId)
    .filter((p) => p.kind === 'floor')
    .sort((a, b) => (b.floor ?? 0) - (a.floor ?? 0));
}

/** Where everything in a site, floor or locker is drawn. A locker is as big as its own plan. */
export function roomLayout(
  places: readonly SiteMapPlace[],
  room: SiteMapPlace,
): RoomLayout<SiteMapPlace> {
  return layoutRoom(room, onPlan(places, room.id), (p) =>
    p.kind === 'locker' ? roomLayout(places, p).room : DEFAULT_SIZE[p.kind],
  );
}

/** The bins and floor spots inside a place, at any depth. Itself, when it is one. */
export function holders(places: readonly SiteMapPlace[], place: SiteMapPlace): SiteMapPlace[] {
  if (place.kind === 'bin' || place.kind === 'spot') return [place];
  return placesIn(places, place.id).flatMap((p) => holders(places, p));
}

/** "3 of 7 in use", for the bins and floor spots in a place, and what is straight on a shelf. */
export function usageText(places: readonly SiteMapPlace[], place: SiteMapPlace): string {
  const all = holders(places, place);
  const bins =
    all.length > 0 ? `${all.filter((p) => p.in_use).length} of ${all.length} in use` : null;
  const loose =
    place.kind === 'shelf' && place.things > 0
      ? `${place.things} ${place.things === 1 ? 'thing' : 'things'} on it`
      : null;
  return [bins, loose].filter(Boolean).join(', ') || 'no bins yet';
}

export function mapHref(placeId: string, arrange = false): string {
  return `/admin/map?place=${placeId}${arrange ? '&arrange=1' : ''}`;
}

/** Where the bins on a shelf are, once someone has said how many levels it has. */
export function gridOf(places: readonly SiteMapPlace[], shelf: SiteMapPlace): ShelfGrid | null {
  if (shelf.levels === null || shelf.slots === null) return null;
  return shelfGrid({ levels: shelf.levels, slots: shelf.slots }, placesIn(places, shelf.id));
}

/** "level 1, under B-002", for a bin on a shelf with levels. */
export function levelText(places: readonly SiteMapPlace[], bin: SiteMapPlace): string | null {
  const shelf = places.find((p) => p.id === bin.parent_id);
  const grid = shelf?.kind === 'shelf' ? gridOf(places, shelf) : null;
  const at = grid?.places[bin.id];
  if (!grid || !at) return null;
  const nameAt = (level: number) =>
    places.find((p) => grid.places[p.id]?.level === level && grid.places[p.id]?.slot === at.slot)
      ?.name;
  const above = nameAt(at.level + 1);
  const below = nameAt(at.level - 1);
  return [`level ${at.level}`, above && `under ${above}`, below && `above ${below}`]
    .filter(Boolean)
    .join(', ');
}
