import { itemConditionSchema } from '@storage/core';
import { z } from 'zod';
import type { StorageClient } from './client';
import { ActionError } from './pickups';

function fail(error: { message: string; code?: string; hint?: string | null }): never {
  throw new ActionError(error.message, error.code, error.hint ?? undefined);
}

export const listingRowSchema = z.object({
  id: z.string(),
  channel: z.enum(['ebay', 'facebook']),
  goal: z.enum(['listed', 'ended']),
  status: z.enum(['pending', 'active', 'ended', 'failed']),
  url: z.string().nullable(),
  external_id: z.string().nullable(),
  attempts: z.number().int(),
  last_error: z.string().nullable(),
  last_synced_at: z.string().nullable(),
  updated_at: z.string(),
  item: z
    .object({
      id: z.string(),
      title: z.string().nullable(),
      description: z.string().nullable(),
      condition: itemConditionSchema.nullable(),
      condition_note: z.string().nullable(),
      list_price: z.number().int().nullable(),
      status: z.string(),
      location_id: z.string().nullable(),
      item_photos: z.array(
        z.object({ storage_path: z.string(), published_at: z.string().nullable() }),
      ),
    })
    .nullable(),
});
export type ListingRow = z.infer<typeof listingRowSchema>;

/** Every listing that is live or still needs work, newest change first. */
export async function listListings(db: StorageClient): Promise<ListingRow[]> {
  const { data, error } = await db
    .from('listings')
    .select(
      'id, channel, goal, status, url, external_id, attempts, last_error, last_synced_at, updated_at, item:items(id, title, description, condition, condition_note, list_price, status, location_id, item_photos(storage_path, published_at))',
    )
    .neq('status', 'ended')
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) fail(error);
  return z.array(listingRowSchema).parse(data);
}

/** What each listing needs from staff, if anything. */
export type ListingTask = 'fix' | 'post' | 'update_post' | 'take_down' | 'syncing' | 'live';
export function listingTask(
  l: Pick<ListingRow, 'channel' | 'goal' | 'status' | 'url' | 'last_error' | 'attempts'>,
): ListingTask {
  if (l.status === 'failed') return 'fix';
  if (l.channel === 'facebook' && l.status === 'pending') {
    if (l.goal === 'ended') return 'take_down';
    return l.url ? 'update_post' : 'post';
  }
  // Failing and retrying by itself: show it. Just retried by staff (attempts back to 0): syncing.
  if (l.status === 'pending') return l.last_error && l.attempts > 0 ? 'fix' : 'syncing';
  return 'live';
}

export async function retryListing(db: StorageClient, listingId: string) {
  const { error } = await db.rpc('retry_listing', { p_listing_id: listingId });
  if (error) fail(error);
}

export async function markFacebookPosted(db: StorageClient, listingId: string, url: string) {
  const { error } = await db.rpc('facebook_posted', { p_listing_id: listingId, p_url: url.trim() });
  if (error) fail(error);
}

export async function markFacebookDone(db: StorageClient, listingId: string) {
  const { error } = await db.rpc('facebook_done', { p_listing_id: listingId });
  if (error) fail(error);
}

export const facebookSaleSchema = z.object({
  saleId: z.string().uuid(),
  itemId: z.string().uuid(),
  price: z.number().int().positive(),
  buyerName: z.string().trim().min(1).max(120),
  buyerPhone: z.string().trim().max(40).optional(),
});

export async function recordFacebookSale(
  db: StorageClient,
  input: z.input<typeof facebookSaleSchema>,
) {
  const s = facebookSaleSchema.parse(input);
  const { error } = await db.rpc('record_facebook_sale', {
    p_sale_id: s.saleId,
    p_item_id: s.itemId,
    p_price: s.price,
    p_buyer_name: s.buyerName,
    p_buyer_phone: s.buyerPhone ?? '',
  });
  if (error) fail(error);
}
