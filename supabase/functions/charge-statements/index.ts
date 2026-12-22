// Charges the card for each statement with money due (after credit). Run daily by the
// scheduler with the service key; admins can also run it from the dashboard.
// Each attempt has its own idempotency key, so a rerun never charges twice.
import { adminClient, getCaller, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

type Claimed = {
  statement_id: string;
  customer_id: string;
  period: string;
  amount_due: number;
  attempt: number;
  stripe_customer_id: string | null;
  stripe_payment_method_id: string | null;
};

serve('charge-statements', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  if (!hasServiceKey(req)) {
    const caller = await getCaller(req, db);
    if (caller?.role !== 'admin') return errorResponse('Not allowed', 403);
  }

  const claimed = await db.rpc('claim_statement_charges', { p_limit: 50 });
  if (claimed.error) return errorResponse(claimed.error.message, 500);
  const rows = (claimed.data ?? []) as Claimed[];
  const stripe = stripeClient();
  const result = { paid: 0, failed: 0, pending: 0 };

  const fail = async (row: Claimed, ref: string, reason: string) => {
    result.failed++;
    const { error } = await db.rpc('record_statement_failure', {
      p_statement_id: row.statement_id,
      p_payment_intent_id: ref,
      p_error: reason,
      p_attempt: row.attempt,
    });
    if (error) console.error('record_statement_failure', error);
  };

  for (const row of rows) {
    if (!row.stripe_customer_id || !row.stripe_payment_method_id) {
      await fail(row, `no_card:${row.statement_id}:${row.attempt}`, 'no_card');
      continue;
    }
    try {
      const pi = await stripe.paymentIntents.create(
        {
          amount: row.amount_due,
          currency: 'cad',
          customer: row.stripe_customer_id,
          payment_method: row.stripe_payment_method_id,
          off_session: true,
          confirm: true,
          description: `Storage.ai bill for ${row.period.slice(0, 7)}`,
          metadata: { statement_id: row.statement_id, attempt: String(row.attempt) },
        },
        { idempotencyKey: `statement:${row.statement_id}:${row.attempt}` },
      );
      if (pi.status === 'succeeded') {
        result.paid++;
        const { error } = await db.rpc('record_statement_payment', {
          p_statement_id: row.statement_id,
          p_payment_intent_id: pi.id,
          p_amount: pi.amount_received || pi.amount,
        });
        if (error) console.error('record_statement_payment', error);
      } else if (pi.status === 'processing') {
        // The webhook reports the outcome.
        result.pending++;
      } else {
        await fail(
          row,
          pi.id,
          pi.status === 'requires_action' ? 'authentication_required' : pi.status,
        );
      }
    } catch (e) {
      // A clear answer from Stripe (declined, or a bad request) is a failed attempt.
      if (
        isStripeError(e) &&
        (e.type === 'StripeCardError' || e.type === 'StripeInvalidRequestError')
      ) {
        const piId = (e.raw as { payment_intent?: { id?: string } } | undefined)?.payment_intent
          ?.id;
        await fail(row, piId ?? `error:${row.statement_id}:${row.attempt}`, e.code ?? e.type);
      } else {
        // No clear answer: the charge may have gone through. The statement stays in processing;
        // the webhook settles it, or it is claimed again in an hour with the same idempotency key.
        console.error('charge-statements', e);
        result.pending++;
      }
    }
  }
  return json({ claimed: rows.length, ...result });
});
