// An admin approves a payout: the database re-checks the credit is past its return window,
// then Stripe transfers it to the customer's connected account and the ledger records it once.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({ payout_id: z.uuid() });

type V2Account = {
  configuration?: {
    recipient?: { capabilities?: { stripe_balance?: { stripe_transfers?: { status?: string } } } };
  };
};

serve('approve-payout', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (caller?.role !== 'admin') return errorResponse('Only admins approve payouts', 403);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Give a payout id', 400);
  const payoutId = parsed.data.payout_id;

  const { data: payout } = await db
    .from('payouts')
    .select('id, status, customer:profiles!payouts_customer_id_fkey(stripe_connect_account_id)')
    .eq('id', payoutId)
    .single();
  if (!payout) return errorResponse('No such payout', 404);
  const customer = payout.customer as unknown as {
    stripe_connect_account_id: string | null;
  } | null;
  const accountId = customer?.stripe_connect_account_id;
  if (!accountId) return errorResponse('This customer has not added a bank account', 409);

  const stripe = stripeClient();
  if (payout.status === 'requested') {
    const account = (await stripe.v2.core.accounts.retrieve(accountId, {
      include: ['configuration.recipient'],
      // deno-lint-ignore no-explicit-any
    } as any)) as unknown as V2Account;
    if (
      account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status !==
      'active'
    ) {
      return errorResponse(
        'Stripe cannot pay this customer yet: their bank details are not complete',
        409,
      );
    }
  }

  const begun = await db.rpc('begin_payout', { p_payout_id: payoutId, p_admin_id: caller.id });
  if (begun.error)
    return errorResponse(begun.error.message, begun.error.code === '22023' ? 409 : 500);
  const row = (begun.data as { amount: number; status: string }[])[0];
  if (!row) return errorResponse('No such payout', 404);
  if (row.status === 'paid') return json({ status: 'paid' });
  if (row.status !== 'approved') return errorResponse(`This payout is ${row.status}`, 409);

  const transferGroup = `payout:${payoutId}`;
  try {
    // A transfer already made for this payout (an earlier approval that did not finish) is used,
    // never repeated: idempotency keys expire after a day, the transfer group does not.
    const existing = await stripe.transfers.list({ transfer_group: transferGroup, limit: 1 });
    const transfer =
      existing.data[0] ??
      (await stripe.transfers.create(
        {
          amount: row.amount,
          currency: 'cad',
          destination: accountId,
          transfer_group: transferGroup,
          description: 'Storage.ai sales credit',
          metadata: { payout_id: payoutId },
        },
        { idempotencyKey: transferGroup },
      ));
    const done = await db.rpc('complete_payout', {
      p_payout_id: payoutId,
      p_transfer_id: transfer.id,
    });
    if (done.error) return errorResponse(done.error.message, 500);
    return json({ status: 'paid', transfer_id: transfer.id });
  } catch (e) {
    console.error('approve-payout', e);
    // Stripe clearly refused the transfer: nothing moved, so the customer can ask again.
    // Not for idempotency conflicts (another approval is making the same transfer).
    if (
      isStripeError(e) &&
      e.type === 'StripeInvalidRequestError' &&
      !['idempotency_key_in_use', 'idempotency_error'].includes(e.code ?? '')
    ) {
      await db.rpc('fail_payout', { p_payout_id: payoutId, p_error: e.message });
      return errorResponse(`Stripe refused the transfer: ${e.message}`, 502);
    }
    // No clear answer: the payout stays approved. Approving again finds the transfer if it was
    // made, or makes it once.
    return errorResponse('Stripe did not answer. Approve it again in a minute.', 502);
  }
});
