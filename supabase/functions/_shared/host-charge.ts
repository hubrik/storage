// Payments for storage with a host, as the webhook hears of them.
import type { adminClient } from './auth.ts';
import type { Stripe } from './stripe.ts';

type Db = ReturnType<typeof adminClient>;

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : x?.id);

/** The charge a payment was made for, if it really is that customer's. */
export async function hostChargeOf(db: Db, pi: Stripe.PaymentIntent): Promise<string | null> {
  const id = pi.metadata?.host_charge_id;
  if (!id) return null;
  const { data, error } = await db.rpc('host_charge_customer', { p_charge_id: id });
  if (error) throw new Error(`host_charge_customer: ${error.message}`);
  if (data && data === idOf(pi.customer)) return id;
  console.warn('stripe-webhook: host charge and customer do not match', pi.id);
  return null;
}

/**
 * A renter went to their bank. Stripe takes a lost payment from us, and we take the host's part back
 * from the host's account. False: that payment was not for a host.
 */
export async function hostDisputed(
  stripe: Stripe,
  db: Db,
  dispute: Stripe.Dispute,
  state: 'open' | 'won' | 'lost',
): Promise<boolean> {
  const paymentIntent = idOf(dispute.payment_intent);
  if (!paymentIntent) return false;
  const record = async (as: typeof state) => {
    const { data, error } = await db.rpc('record_host_dispute', {
      p_payment_intent_id: paymentIntent,
      p_state: as,
    });
    if (error) throw new Error(`record_host_dispute: ${error.message}`);
    return data as boolean;
  };
  if (state !== 'lost') return record(state);
  // First whether it is one of these. The money comes back before we say that it did.
  if (!(await record('open'))) return false;
  const pi = await stripe.paymentIntents.retrieve(paymentIntent, {
    expand: ['latest_charge.transfer'],
  });
  const charge = pi.latest_charge;
  const transfer = charge && typeof charge !== 'string' ? charge.transfer : null;
  if (transfer && typeof transfer !== 'string' && transfer.amount > transfer.amount_reversed)
    await stripe.transfers.createReversal(
      transfer.id,
      { metadata: { dispute: dispute.id } },
      { idempotencyKey: `host_dispute:${dispute.id}` },
    );
  return record('lost');
}
