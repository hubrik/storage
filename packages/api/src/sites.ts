import { z } from 'zod';
import type { StorageClient } from './client';
import type { Location } from './inventory';

/** A place customers use: where things are kept, picked up to and collected from. */
export const siteSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  timezone: z.string(),
  /** 0 = Sunday … 6 = Saturday. Empty: no pickups. */
  pickup_weekdays: z.array(z.number().int().min(0).max(6)),
});
export type Site = z.infer<typeof siteSchema>;

/** The sites that are set up, meaning they have a time zone. */
export async function listSites(db: StorageClient): Promise<Site[]> {
  const { data, error } = await db.rpc('service_sites');
  if (error) throw error;
  return z.array(siteSchema).parse(data);
}

/** "Nelson" while it is the city's only site, "Nelson, Lakeside unit" when it is not. */
export function siteLabel(site: Site, sites: readonly Site[]): string {
  if (!site.city) return site.name;
  const sameCity = sites.filter((s) => s.city === site.city).length;
  return sameCity > 1 ? `${site.city}, ${site.name}` : site.city;
}

/** How many pickup days to choose from: a month ahead for one or two days a week. */
export const pickupDaysToOffer = (site: Site) => (site.pickup_weekdays.length > 1 ? 8 : 4);

/** Where a thing is kept, so where to collect it. */
export const itemSiteSchema = z.object({
  name: z.string(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  timezone: z.string().nullable(),
});
export type ItemSite = z.infer<typeof itemSiteSchema>;

/** The site one of the customer's things is at. Null when it is not at one yet. */
export async function getItemSite(db: StorageClient, itemId: string): Promise<ItemSite | null> {
  const { data, error } = await db.rpc('item_site', { p_item_id: itemId });
  if (error) throw error;
  return itemSiteSchema.nullable().parse(data);
}

/** " at 601 Front St, Nelson", " in Nelson", or nothing until the site has an address. */
export function collectAt(site: Pick<ItemSite, 'address' | 'city'> | null): string {
  if (!site) return '';
  const { address, city } = site;
  if (!address) return city ? ` in ${city}` : '';
  const named = !city || address.toLowerCase().includes(city.toLowerCase());
  return ` at ${named ? address : `${address}, ${city}`}`;
}

/** The site a location is in, from the flat location list. */
export function siteOf<T extends Pick<Location, 'id' | 'parent_id' | 'kind'>>(
  locations: readonly T[],
  locationId: string | null,
): T | null {
  const byId = new Map(locations.map((l) => [l.id, l]));
  let at = locationId ? byId.get(locationId) : undefined;
  while (at && at.kind !== 'site') at = at.parent_id ? byId.get(at.parent_id) : undefined;
  return at ?? null;
}
