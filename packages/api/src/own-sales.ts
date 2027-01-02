// Things at home that someone sells themselves, on their own account on another site. Nothing is posted
// by us and no money goes through us: this keeps track of where a thing is posted and what it sold for.
import { formatCents, type Marketplace } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import type { MyItem } from './customer';
import { homeSaleToSend } from './home-sales';
import { ActionError } from './pickups';

function check(error: { message: string; code?: string; hint?: string | null } | null) {
  if (error) throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

const marketplaceSchema = z.object({
  slug: z.string(),
  name: z.string(),
  post_url: z.url({ protocol: /^https$/ }).nullable(),
  title_max: z.number().int().nullable(),
  description_max: z.number().int().nullable(),
  photos_max: z.number().int().nullable(),
  has_title: z.boolean(),
  tip: z.string().nullable(),
});

/** The sites we know, and last "Somewhere else", whose name is typed. */
export async function listMarketplaces(db: StorageClient): Promise<Marketplace[]> {
  const { data, error } = await db
    .from('marketplaces')
    .select('slug, name, post_url, title_max, description_max, photos_max, has_title, tip')
    .eq('is_active', true)
    .order('sort_order');
  check(error);
  return z.array(marketplaceSchema).parse(data);
}

/** A site: one of ours, or 'other' with the name that was typed. */
export type SiteChoice = { marketplace: string; siteName?: string | null };
/** Any site that is not in the list. */
export const OTHER_SITE = 'other';
/** Sold in our own shop, and sent by its owner. */
export const OUR_SHOP = 'storist';

/** Every site but eBay, which has a button of its own. "Somewhere else" is the last. */
export const otherMarketplaces = (sites: Marketplace[]) => sites.filter((s) => s.slug !== 'ebay');

/** They posted it there. Twice is once. */
export async function postOwnThing(db: StorageClient, itemId: string, site: SiteChoice) {
  const { error } = await db.rpc('post_own_thing', {
    p_item_id: itemId,
    p_marketplace: site.marketplace,
    p_site_name: site.siteName ?? undefined,
  });
  check(error);
}

/** It is not on that site any more. */
export async function unpostOwnThing(db: StorageClient, postId: string) {
  const { error } = await db.rpc('unpost_own_thing', { p_post_id: postId });
  check(error);
}

/** It sold. Where and for how much may be left out. */
export async function sellOwnThing(
  db: StorageClient,
  itemId: string,
  sale: { price: number | null; site: SiteChoice | null },
) {
  const { error } = await db.rpc('sell_own_thing', {
    p_item_id: itemId,
    p_price: sale.price ?? undefined,
    p_marketplace: sale.site?.marketplace,
    p_site_name: sale.site?.siteName ?? undefined,
  });
  check(error);
}

/** The sale fell through: it is back in its place. */
export async function undoOwnSale(db: StorageClient, itemId: string) {
  const { error } = await db.rpc('undo_own_sale', { p_item_id: itemId });
  check(error);
}

/** At home, and not sold, also not in our shop: they can sell it themselves. */
export const canSellMyself = (item: Pick<MyItem, 'in_own_place' | 'status' | 'home_sales'>) =>
  item.in_own_place && item.status === 'stored' && !homeSaleToSend(item);

/** What the site is called. */
export const marketName = (at: { site_name: string | null; site: { name: string } | null }) =>
  at.site_name ?? at.site?.name ?? null;

/** "Facebook Marketplace and Kijiji". Empty when it is posted nowhere. */
export function postedOn(item: Pick<MyItem, 'posts'>): string {
  const names = item.posts.flatMap((p) => marketName(p) ?? []);
  const last = names.at(-1);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : (last ?? '');
}

/** "Sold for $45 on Kijiji" */
export function soldText(sale: Omit<NonNullable<MyItem['own_sale']>, 'marketplace'>): string {
  const site = marketName(sale);
  return [
    'Sold',
    sale.price_cents !== null && `for ${formatCents(sale.price_cents)}`,
    site && `on ${site}`,
  ]
    .filter(Boolean)
    .join(' ');
}
