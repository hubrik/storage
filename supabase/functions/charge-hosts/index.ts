// Charges the renter's card for storage with a host. It is one payment, of which Stripe sends the
// host's part to the host's own account at once (a destination charge), so that it never waits with
// us. Run when a visit is confirmed, when a card is changed, and every hour; an admin can run it too.
import { adminClient, getCaller, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { isStripeError, type Stripe, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

type Claimed = {
  id: string;
  attempt: number;
  /** Nobody knows how this try ended. */
  again: boolean;
  amount_cents: number;
  host_cents: number;
  stripe_customer_id: string | null;
  payment_method_id: string | null;
  account_id: string | null;
  first_try_at: string;
};

/** A payment that was made for this try already. Stripe forgets the key of a try after a day. */
async function madeBefore(stripe: Stripe, row: Claimed, customer: string) {
  const since = Math.floor(Date.parse(row.first_try_at) / 1000) - 60;
  for await (const pi of stripe.paymentIntents.list({
    customer,
    created: { gte: since },
    limit: 100,
  })) {
    if (pi.metadata.host_charge_id === row.id && pi.metadata.attempt === String(row.attempt))
      return pi;
  }
  return undefined;
}

serve('charge-hosts', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  if (!hasServiceKey(req) && (await getCaller(req, db))?.role !== 'admin')
    return errorResponse('Not allowed', 403);

  const claimed = await db.rpc('claim_host_charges', { p_limit: 50 });
  if (claimed.error) return errorResponse(claimed.error.message, 500);
  const rows = (claimed.data ?? []) as Claimed[];
  const stripe = stripeClient();
  const result = { paid: 0, failed: 0, pending: 0, held: 0 };

  /** The webhook tells us as well, so an error here is only logged. */
  const record = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await db.rpc(fn, args);
    if (error) console.error(fn, error);
  };
  const fail = (row: Claimed, paymentIntent: string | null, reason: string) => {
    result.failed++;
    return record('record_host_failure', {
      p_charge_id: row.id,
      p_payment_intent_id: paymentIntent,
      p_error: reason,
      p_attempt: row.attempt,
    });
  };
  const hold = (row: Claimed, reason: string) => {
    result.held++;
    console.error('charge-hosts: held', row.id, reason);
    return record('hold_host_charge', {
      p_charge_id: row.id,
      p_error: reason,
      p_attempt: row.attempt,
    });
  };

  for (const row of rows) {
    const customer = row.stripe_customer_id;
    if (!customer || !row.payment_method_id) {
      await fail(row, null, 'no_card');
      continue;
    }
    if (!row.account_id) {
      await hold(row, 'host_account');
      continue;
    }
    try {
      const pi =
        (row.again ? await madeBefore(stripe, row, customer) : undefined) ??
        (await stripe.paymentIntents.create(
          {
            amount: row.amount_cents,
            currency: 'cad',
            customer,
            payment_method: row.payment_method_id,
            off_session: true,
            confirm: true,
            description: 'Storage with a STOR.IST host',
            transfer_data: { destination: row.account_id, amount: row.host_cents },
            metadata: { host_charge_id: row.id, attempt: String(row.attempt) },
          },
          { idempotencyKey: `host_charge:${row.id}:${row.attempt}` },
        ));
      if (pi.status === 'succeeded') {
        result.paid++;
        await record('record_host_payment', {
          p_charge_id: row.id,
          p_payment_intent_id: pi.id,
        });
      } else if (pi.status === 'processing') {
        result.pending++;
      } else {
        await fail(
          row,
          pi.id,
          pi.status === 'requires_action'
            ? 'authentication_required'
            : (pi.last_payment_error?.code ?? pi.status),
        );
      }
    } catch (e) {
      if (isStripeError(e) && e.type === 'StripeCardError') {
        const pi = (e.raw as { payment_intent?: { id?: string } } | undefined)?.payment_intent;
        await fail(row, pi?.id ?? null, e.code ?? e.type);
      } else if (isStripeError(e) && e.type === 'StripeInvalidRequestError') {
        // Not the card: the host's account, or a mistake of ours. The renter hears nothing.
        await hold(row, e.message);
      } else {
        // No clear answer: it may have gone through. It stays in processing. The webhook settles it,
        // or it is claimed again in an hour, as the same try.
        console.error('charge-hosts', e);
        result.pending++;
      }
    }
  }
  return json({ claimed: rows.length, ...result });
});
