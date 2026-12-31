// Transfer, in the app and on the website: what goes to our storage and what comes back, and when.
import { dayName, OFFICE_TZ, searchable, windowLabel, type Searchable } from '@storage/core';
import type { StorageClient } from './client';
import { listMyItems, type MyItem } from './customer';
import { getMyOpenDelivery } from './deliveries';
import { itemName, placeName } from './my-stuff';
import {
  getMyBookings,
  getMyOpenPickup,
  getThingsToRetrieve,
  pickupWhen,
  type CollectionBooking,
} from './pickups';
import { listSites, type Site } from './sites';

/** Times are on the clock where our storage is. */
export const siteClock = (sites: Site[], siteId?: string): string =>
  sites.find((s) => s.id === siteId)?.timezone ?? OFFICE_TZ;

/** Those of everyone whose team someone is on come along, so only the ones with these things. */
const bookedFor = (bookings: CollectionBooking[], items: MyItem[]) =>
  bookings.filter((b) => b.items.some((i) => items.some((m) => m.id === i.item_id)));

/** When each of the four is booked for, in words. */
export type Transfers = { pickup?: string; delivery?: string; dropOff?: string; retrieve?: string };

export async function getMyTransfers(db: StorageClient, ownerId: string): Promise<Transfers> {
  const [coming, delivery, bookings, items, sites] = await Promise.all([
    getMyOpenPickup(db, ownerId),
    getMyOpenDelivery(db, ownerId),
    getMyBookings(db),
    listMyItems(db, ownerId),
    listSites(db),
  ]);
  const next = bookedFor(bookings, items)[0];
  const when = coming ? pickupWhen(coming, siteClock(sites, coming.site_id)) : undefined;
  return {
    pickup: coming?.window ? undefined : when,
    dropOff: coming?.window ? when : undefined,
    delivery: delivery ? dayName(delivery.delivery_date) : undefined,
    retrieve: next && windowLabel(next.window, siteClock(sites, next.window.site_id)),
  };
}

export type RetrievableThing = {
  item: MyItem;
  siteId: string;
  name: string;
  place: string | null;
  find: Searchable;
};
export type Retrievable = {
  /** What they can still pick a time for. */
  things: RetrievableThing[];
  /** What has a time already, soonest first. */
  booked: CollectionBooking[];
  items: MyItem[];
  sites: Site[];
};

/** What someone can collect from our storage. With `shared`, only what is their team's, or only what is not. */
export async function getRetrievable(
  db: StorageClient,
  ownerId: string,
  shared?: boolean,
): Promise<Retrievable> {
  const [ready, items, bookings, sites] = await Promise.all([
    getThingsToRetrieve(db, ownerId),
    listMyItems(db, ownerId),
    getMyBookings(db),
    listSites(db),
  ]);
  const at = new Map(ready.map((r) => [r.item_id, r.site_id]));
  const things = items
    .flatMap((item): RetrievableThing[] => {
      const siteId = at.get(item.id);
      if (!siteId || (shared !== undefined && item.shared !== shared)) return [];
      const [name, place] = [itemName(item), placeName(item)];
      return [{ item, siteId, name, place, find: searchable([name, place]) }];
    })
    // What is in one bin stays together.
    .sort(
      (a, b) =>
        a.siteId.localeCompare(b.siteId) ||
        (a.place ?? '').localeCompare(b.place ?? '', 'en', { numeric: true }) ||
        a.name.localeCompare(b.name),
    );
  return { things, items, sites, booked: bookedFor(bookings, items) };
}
