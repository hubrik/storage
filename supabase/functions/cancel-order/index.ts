// An admin cancels an order before handover, or takes a collected thing back inside its return
// window. A shop payment is refunded in full through Stripe (eBay and Facebook buyers are refunded
// in Seller Hub or in cash). The owner's credit and the commission are reversed; a cancelled thing
// goes back on sale, a returned one back into storage.
// Safe to run twice: the refund has an idempotency key and cancel_order is a no-op once done.
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve('cancel-order', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'admin') return errorResponse('Only admins cancel orders', 403);

  const body = (await req.json().catch(() => null)) as {
    order_id?: unknown;
    reason?: unknown;
  } | null;
  const orderId =
    typeof body?.order_id === 'string' && UUID.test(body.order_id) ? body.order_id : null;
  const reason =
    typeof body?.reason === 'string' && body.reason.trim()
      ? body.reason.trim().slice(0, 300)
      : null;
  if (!orderId) return errorResponse('Which order?', 400);
  if (!reason) return errorResponse('Say why the order is cancelled', 400);

  const { data: order, error } = await db
    .from('orders')
    .select('id, status, channel, stripe_payment_intent_id, return_window_ends_at')
    .eq('id', orderId)
    .maybeSingle();
  if (error) return errorResponse('Could not load the order', 500);
  if (!order) return errorResponse('No such order', 404);
  if (order.status === 'refunded') return json({ status: 'refunded' });
  if (
    order.status === 'handed_over' &&
    order.return_window_ends_at &&
    new Date(order.return_window_ends_at) < new Date()
  )
    return errorResponse('The return window for this order has ended', 409);

  let refundId: string | null = null;
  if (order.stripe_payment_intent_id) {
    try {
      const refund = await stripeClient().refunds.create(
        {
          payment_intent: order.stripe_payment_intent_id as string,
          reason: 'requested_by_customer',
          metadata: { order_id: orderId },
        },
        { idempotencyKey: `order-refund:${orderId}` },
      );
      refundId = refund.id;
    } catch (e) {
      console.error('cancel-order', e);
      return errorResponse(
        isStripeError(e)
          ? `Stripe refused the refund: ${e.message}`
          : 'Stripe did not answer. Try again in a minute.',
        502,
      );
    }
  }
  const done = await db.rpc('cancel_order', {
    p_order_id: orderId,
    p_refund_id: refundId,
    p_reason: reason,
  });
  if (done.error) return errorResponse(done.error.message, 500);
  return json({
    status: 'refunded',
    refund_id: refundId,
    returned: order.status === 'handed_over',
  });
});
