// An admin pays a renter back for storage with a host, all of it or a part. Stripe takes the host's
// part of it back from the host's account. The page gives the id, so sending it twice pays once.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({
  refund_id: z.uuid(),
  charge_id: z.uuid(),
  amount_cents: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500),
});

serve('refund-host', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (caller?.role !== 'admin') return errorResponse('Only admins pay back', 403);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Give an amount and say why', 400);
  const r = parsed.data;

  const begun = await db.rpc('begin_host_refund', {
    p_refund_id: r.refund_id,
    p_charge_id: r.charge_id,
    p_amount_cents: r.amount_cents,
    p_reason: r.reason,
    p_admin_id: caller.id,
  });
  if (begun.error)
    return errorResponse(begun.error.message, begun.error.code === '22023' ? 409 : 500);
  const paymentIntent = begun.data as string;

  try {
    const stripe = stripeClient();
    const refund = await stripe.refunds.create(
      {
        payment_intent: paymentIntent,
        amount: r.amount_cents,
        reverse_transfer: true,
        metadata: { host_refund_id: r.refund_id },
      },
      { idempotencyKey: `host_refund:${r.refund_id}` },
    );
    const done = await db.rpc('record_host_refund', {
      p_payment_intent_id: paymentIntent,
      p_stripe_refund_id: refund.id,
      p_amount_cents: refund.amount,
      p_from_host: true,
      p_refund_id: r.refund_id,
    });
    // The webhook tells us once more.
    if (done.error) console.error('record_host_refund', done.error);
    return json({ refund_id: refund.id });
  } catch (e) {
    console.error('refund-host', e);
    if (isStripeError(e) && e.type === 'StripeInvalidRequestError') {
      await db.rpc('fail_host_refund', { p_refund_id: r.refund_id });
      return errorResponse(`Stripe refused it: ${e.message}`, 502);
    }
    return errorResponse('Stripe did not answer. Press the button again in a minute.', 502);
  }
});
