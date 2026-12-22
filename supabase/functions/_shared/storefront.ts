// The storefront's sale path, shared by the webhook (and later by other channels' handlers).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { Stripe } from './stripe.ts';

export const STOREFRONT = 'storefront';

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
  if (session.mode !== 'payment' || session.metadata?.kind !== STOREFRONT) return;
  if (session.payment_status !== 'paid') return; // async methods settle later
  const itemId = session.metadata?.item_id;
  const buyerToken = session.metadata?.buyer_token;
  if (!itemId || !buyerToken) throw new Error('Storefront session without item or buyer');
  const paymentIntent =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntent) throw new Error('Paid session without a payment');

  const { data, error } = await db.rpc('record_storefront_payment', {
    p_session_id: session.id,
    p_payment_intent_id: paymentIntent,
    p_item_id: itemId,
    p_amount: session.amount_total ?? 0,
    p_buyer_token: buyerToken,
    p_buyer_name: session.customer_details?.name ?? null,
    p_buyer_email: session.customer_details?.email ?? null,
    p_buyer_phone: session.customer_details?.phone ?? null,
  });
  if (error) throw new Error(`record_storefront_payment: ${error.message}`);
  const payment = data as { outcome: 'order' | 'refund'; stripe_refund_id: string | null };
  if (payment.outcome !== 'refund' || payment.stripe_refund_id) return;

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
