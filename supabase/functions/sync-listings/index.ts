// Keeps channel listings in step with the items, and records eBay sales. Run every minute by a
// scheduled job, and straight away when a thing sells or changes; only callers holding the service
// key may run it. Safe to run twice at once: listings are leased before work, orders are recorded once.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import type { ChannelListing } from '../_shared/channels/channel.ts';
import { ebayChannel, ebayConfigured } from '../_shared/channels/ebay.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { syncListingPhotos } from '../_shared/listing-photos.ts';
import { serve } from '../_shared/sentry.ts';

type Work = {
  listing_id: string;
  item_id: string;
  goal: 'listed' | 'ended';
  version: number;
  external_id: string | null;
  offer_id: string | null;
  title: string | null;
  description: string | null;
  price: number | null;
  photos: string[];
  city: string | null;
  ebay_location_key: string | null;
};

// How far back the first eBay poll looks, and the overlap between polls (repeats are ignored).
const FIRST_POLL_HOURS = 24;
const OVERLAP_MS = 2 * 60_000;

serve('sync-listings', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  const db = adminClient();
  const result = { photos: {}, synced: 0, failed: 0, orders: 0, conflicts: 0, skipped: '' };

  // Photos first, so a thing just put up for sale has its listing photos.
  try {
    result.photos = await syncListingPhotos(db);
  } catch (e) {
    console.error('sync-listings photos', e);
  }

  if (!ebayConfigured()) {
    result.skipped = 'eBay is not set up';
    return json(result);
  }
  const ebay = ebayChannel();
  const photoBase = (Deno.env.get('PUBLIC_SUPABASE_URL') ?? '').replace(/\/$/, '');

  // 1. Sales first: a thing sold on eBay must not be relisted below.
  try {
    const cursor = await db.rpc('channel_cursor', { p_channel: 'ebay' });
    if (cursor.error) throw new Error(cursor.error.message);
    const since = cursor.data
      ? new Date(new Date(cursor.data as string).getTime() - OVERLAP_MS)
      : new Date(Date.now() - FIRST_POLL_HOURS * 3600_000);
    const { orders, until } = await ebay.ordersSince(since);
    for (const o of orders) {
      const { data, error } = await db.rpc('record_ebay_order', {
        p_order_id: o.orderId,
        p_item_id: o.itemId,
        p_price: o.price,
        p_fees: o.fees,
        p_buyer_name: o.buyerName,
        p_buyer_email: o.buyerEmail,
      });
      if (error) {
        // Not one of ours (an unknown SKU), or a database error: logged, the poll moves on.
        console.error('sync-listings order', o.orderId, error.message);
        continue;
      }
      if ((data as { outcome: string }).outcome === 'conflict') result.conflicts++;
      else result.orders++;
    }
    const moved = await db.rpc('set_channel_cursor', {
      p_channel: 'ebay',
      p_until: until.toISOString(),
    });
    if (moved.error) throw new Error(moved.error.message);
  } catch (e) {
    console.error('sync-listings orders', e);
  }

  // 2. Listings.
  const claimed = await db.rpc('claim_listing_work', { p_channel: 'ebay', p_limit: 25 });
  if (claimed.error) return errorResponse(claimed.error.message, 500);
  const work = claimed.data as Work[];
  const checked = await db
    .from('items')
    .select('id, condition, condition_note')
    .in(
      'id',
      work.map((w) => w.item_id),
    );
  if (checked.error) return errorResponse(checked.error.message, 500);
  const conditions = new Map(checked.data.map((i) => [i.id as string, i]));
  for (const w of work) {
    const known: ChannelListing = { externalId: w.external_id, offerId: w.offer_id, url: null };
    try {
      let done: ChannelListing = known;
      if (w.goal === 'ended') {
        await ebay.end(known);
      } else {
        if (!w.title || !w.price) throw new Error('Needs a name and a price.');
        if (!w.ebay_location_key)
          throw new Error('Its site has no eBay location. Set one in Locations.');
        const item = {
          itemId: w.item_id,
          title: w.title,
          description: w.description,
          condition: conditions.get(w.item_id)?.condition ?? null,
          conditionNote: conditions.get(w.item_id)?.condition_note ?? null,
          price: w.price,
          photoUrls: photoBase
            ? w.photos.map((p) => `${photoBase}/storage/v1/object/public/listing-photos/${p}`)
            : [],
          city: w.city,
          locationKey: w.ebay_location_key,
        };
        done = w.external_id ? await ebay.update(item, known) : await ebay.publish(item, known);
      }
      const saved = await db.rpc('listing_synced', {
        p_listing_id: w.listing_id,
        p_version: w.version,
        p_external_id: done.externalId,
        p_offer_id: done.offerId,
        p_url: done.url,
      });
      if (saved.error) throw new Error(saved.error.message);
      result.synced++;
    } catch (e) {
      result.failed++;
      const partial = (e as { partial?: { offerId?: string } }).partial;
      await db.rpc('listing_failed', {
        p_listing_id: w.listing_id,
        p_version: w.version,
        p_error: (e as Error).message,
        p_offer_id: partial?.offerId ?? null,
      });
    }
  }
  return json(result);
});
