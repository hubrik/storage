// The storefront's sale path, shared by the webhook (and later by other channels' handlers).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Stripe } from './stripe.ts';

export const STOREFRONT = 'storefront';
/** A thing at someone's home: they send it to the buyer themselves. */
export const FROM_HOME = 'from_home';

/** The buyer's whole payment back, once: whoever asks for it, the key is the same. */
export async function refundOrder(stripe: Stripe, orderId: string, paymentIntent: string) {
  const refund = await stripe.refunds.create(
    {
      payment_intent: paymentIntent,
      reason: 'requested_by_customer',
      metadata: { order_id: orderId },
    },
    { idempotencyKey: `order-refund:${orderId}` },
  );
  return refund.id;
}

/** Where to send it, as the database keeps it. */
function shipTo(session: Stripe.Checkout.Session) {
  const to = session.collected_information?.shipping_details;
  if (!to?.address?.line1) return null;
  const { line1, line2, city, state, postal_code } = to.address;
  return { name: to.name, line1, line2, city, province: state, postal_code };
}

/**
 * A storefront Checkout was paid. The database decides: the first paid buyer gets an order; a
 * buyer who paid a moment after someone else (or for a thing no longer for sale) is refunded
 * here, once, with an idempotency key per session.
 */
export async function storefrontPaid(
  stripe: Stripe,
  db: SupabaseClient,
  session: Stripe.Checkout.Session,
) {
  const kind = session.metadata?.kind;
  if (session.mode !== 'payment' || (kind !== STOREFRONT && kind !== FROM_HOME)) return;
  if (session.payment_status !== 'paid') return; // async methods settle later
  const itemId = session.metadata?.item_id;
  const buyerToken = session.metadata?.buyer_token;
  if (!itemId || !buyerToken) throw new Error('Storefront session without item or buyer');
  const paymentIntent =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntent) throw new Error('Paid session without a payment');

  const payment = {
    p_session_id: session.id,
    p_payment_intent_id: paymentIntent,
    p_item_id: itemId,
    p_amount: session.amount_total ?? 0,
    p_buyer_token: buyerToken,
    p_buyer_name: session.customer_details?.name ?? null,
    p_buyer_email: session.customer_details?.email ?? null,
    p_buyer_phone: session.customer_details?.phone ?? null,
  };
  const { data, error } =
    kind === FROM_HOME
      ? await db.rpc('record_home_payment', {
          ...payment,
          p_shipping: Number(session.metadata?.shipping_cents ?? 0),
          p_ship_to: shipTo(session),
        })
      : await db.rpc('record_storefront_payment', payment);
  if (error) throw new Error(`recording the sale: ${error.message}`);
  const result = data as { outcome: 'order' | 'refund'; stripe_refund_id: string | null };
  if (result.outcome !== 'refund' || result.stripe_refund_id) return;

  const refund = await stripe.refunds.create(
    {
      payment_intent: paymentIntent,
      reason: 'duplicate',
      metadata: { kind: STOREFRONT, session_id: session.id },
    },
    { idempotencyKey: `storefront-refund:${session.id}` },
  );
  const saved = await db.rpc('record_storefront_refund', {
    p_session_id: session.id,
    p_refund_id: refund.id,
  });
  if (saved.error) throw new Error(`record_storefront_refund: ${saved.error.message}`);
}
