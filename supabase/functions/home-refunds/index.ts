// Gives buyers their money back for things sold from home that were called off, by the seller or because
// they were not sent in time. Run every minute while there are any; only callers holding the service key
// may run it. Safe to run twice: the refund has an idempotency key and cancel_order is a no-op once done.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';
import { refundOrder } from '../_shared/storefront.ts';
import { stripeClient } from '../_shared/stripe.ts';

type Work = { order_id: string; payment_intent_id: string; reason: string };

serve('home-refunds', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  const db = adminClient();
  const work = await db.rpc('home_refund_work');
  if (work.error) return errorResponse('Could not load the refunds', 500);
  const result = { refunded: 0, failed: 0 };
  for (const w of work.data as Work[]) {
    try {
      const refundId = await refundOrder(stripeClient(), w.order_id, w.payment_intent_id);
      const done = await db.rpc('cancel_order', {
        p_order_id: w.order_id,
        p_refund_id: refundId,
        p_reason: w.reason,
      });
      if (done.error) throw new Error(done.error.message);
      result.refunded++;
    } catch (e) {
      // It stays on the list for the next run, and the back office shows why.
      result.failed++;
      console.error('home-refunds', w.order_id, e);
      await db.rpc('home_refund_failed', { p_order_id: w.order_id, p_error: String(e) });
    }
  }
  return json(result);
});
