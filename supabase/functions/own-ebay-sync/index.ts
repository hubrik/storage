// For customers who connected their own eBay account: notices what sold there, and takes off what cannot
// be sold any more. Run every five minutes by a scheduled job, and straight away when something must come
// off; only callers holding the service key may run it. Safe to run twice at once: an account is claimed
// for a while, and an order counts once.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { accessWith, ebayOf, OwnEbayError, ownEbayConfigured } from '../_shared/own-ebay.ts';
import { serve } from '../_shared/sentry.ts';

type Db = ReturnType<typeof adminClient>;
type Work = { profile_id: string; orders_until: string; to_end: string[] };

// eBay may show an order a little late. Repeats are ignored.
const OVERLAP_MS = 15 * 60_000;

async function rpc(db: Db, name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as unknown;
}

async function follow(db: Db, w: Work) {
  const token = (await rpc(db, 'own_ebay_token', { p_user: w.profile_id })) as string | null;
  if (!token) throw new OwnEbayError('Nothing to sign in with', true);
  const ebay = ebayOf(await accessWith(token));
  // Sales first: what sold needs no taking off.
  const { sales, until } = await ebay.salesSince(
    new Date(new Date(w.orders_until).getTime() - OVERLAP_MS),
  );
  const sold = new Set<string>();
  let counted = 0;
  for (const s of sales) {
    const outcome = await rpc(db, 'own_ebay_sold', {
      p_user: w.profile_id,
      p_sku: s.itemId,
      p_order_id: s.orderId,
      p_price: s.price,
    });
    if (outcome === 'repeat' || outcome === 'not_ours') continue;
    sold.add(s.itemId);
    counted++;
  }
  await rpc(db, 'own_ebay_read_until', { p_user: w.profile_id, p_until: until.toISOString() });

  let ended = 0;
  for (const itemId of w.to_end) {
    if (sold.has(itemId)) continue;
    try {
      await ebay.end(itemId);
      await rpc(db, 'own_ebay_ended', { p_user: w.profile_id, p_item_id: itemId });
      ended++;
    } catch (e) {
      if (e instanceof OwnEbayError && e.reconnect) throw e;
      console.error('own-ebay-sync: could not take off', itemId, String(e));
      await rpc(db, 'own_ebay_ended', {
        p_user: w.profile_id,
        p_item_id: itemId,
        p_error: e instanceof OwnEbayError ? e.message : 'We could not take it off eBay yet.',
      });
    }
  }
  return { sold: counted, ended };
}

serve('own-ebay-sync', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  const result = { accounts: 0, sold: 0, ended: 0, failed: 0 };
  if (!ownEbayConfigured()) return json({ ...result, skipped: 'eBay is not set up' });

  const db = adminClient();
  const work = (await rpc(db, 'own_ebay_work', {})) as Work[];
  // A few at a time, so that one slow account does not hold up the rest.
  for (let i = 0; i < work.length; i += 5) {
    await Promise.all(
      work.slice(i, i + 5).map(async (w) => {
        try {
          const done = await follow(db, w);
          result.accounts++;
          result.sold += done.sold;
          result.ended += done.ended;
        } catch (e) {
          result.failed++;
          console.error('own-ebay-sync', w.profile_id, String(e));
          if (e instanceof OwnEbayError && e.reconnect)
            await rpc(db, 'own_ebay_must_reconnect', { p_user: w.profile_id });
        }
      }),
    );
  }
  return json(result);
});
