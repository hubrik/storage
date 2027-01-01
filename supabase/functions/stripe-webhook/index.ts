// The one endpoint Stripe sends events to. Verifies the signature, stores each event id and
// ignores repeats of one that is done; every handler is also safe to run twice. Events can arrive
// late or in another order, so for a plan what counts is what Stripe says now.
import { adminClient } from '../_shared/auth.ts';
import {
  isHomePlan,
  LIVE,
  planMoneyBack,
  refreshPlan,
  subscriptionOf,
} from '../_shared/home-plan.ts';
import { hostChargeOf, hostDisputed } from '../_shared/host-charge.ts';
import { errorResponse, json, requireEnv } from '../_shared/http.ts';
import { STOREFRONT, storefrontPaid } from '../_shared/storefront.ts';
import { cryptoProvider, isStripeError, Stripe, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

type Db = ReturnType<typeof adminClient>;

async function rpc(db: Db, fn: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as unknown;
}

async function cardSaved(stripe: Stripe, db: Db, session: Stripe.Checkout.Session) {
  if (session.mode !== 'setup' || !session.setup_intent || !session.customer) return;
  const setupIntentId =
    typeof session.setup_intent === 'string' ? session.setup_intent : session.setup_intent.id;
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer.id;
  const setupIntent = await stripe.setupIntents.retrieve(setupIntentId, {
    expand: ['payment_method'],
  });
  const pm = setupIntent.payment_method;
  if (!pm || typeof pm === 'string') throw new Error('The setup gave no card');
  if (await useCard(stripe, db, customerId, pm)) await cardForPlan(stripe, db, customerId, pm.id);
}

/** Future bills use this card. */
async function useCard(
  stripe: Stripe,
  db: Db,
  customerId: string,
  pm: Stripe.PaymentMethod,
): Promise<boolean> {
  // The card page takes only cards. Anything else would be charged but look like no card in the
  // app, so keep the card already on file. Not an error: a retry would bring the same thing.
  if (!pm.card) {
    console.error('stripe-webhook: a setup saved something other than a card', pm.type);
    return false;
  }
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: pm.id },
  });
  await rpc(db, 'save_card', {
    p_stripe_customer_id: customerId,
    p_payment_method_id: pm.id,
    p_brand: pm.card.brand,
    p_last4: pm.card.last4,
  });
  return true;
}

/** The plan for home goes on a new card too. A payment that failed is tried again at once. */
async function cardForPlan(stripe: Stripe, db: Db, customerId: string, card: string) {
  const { data, error } = await db
    .from('home_plans')
    .select('external_id, profiles!inner(stripe_customer_id)')
    .eq('profiles.stripe_customer_id', customerId)
    .eq('source', 'web')
    .in('status', LIVE);
  if (error) throw new Error(error.message);
  for (const { external_id } of data) {
    const plan = await stripe.subscriptions.update(external_id as string, {
      default_payment_method: card,
    });
    const invoice = idOf(plan.latest_invoice);
    if (plan.status !== 'past_due' || !invoice) continue;
    try {
      await stripe.invoices.pay(invoice);
    } catch (e) {
      // This card was refused as well. Stripe goes on trying, and tells us how it ends.
      if (!isStripeError(e) || e.type !== 'StripeCardError') throw e;
    }
  }
}

async function planStarted(stripe: Stripe, db: Db, session: Stripe.Checkout.Session) {
  const id = idOf(session.subscription);
  const customerId = idOf(session.customer);
  if (!id || !customerId) return;
  const card = (await refreshPlan(stripe, db, id))?.default_payment_method;
  if (card && typeof card !== 'string') await useCard(stripe, db, customerId, card);
}

/** The statement a PaymentIntent was made for, if it really is that customer's. */
async function statementFor(db: Db, pi: Stripe.PaymentIntent): Promise<string | null> {
  const statementId = pi.metadata?.statement_id;
  if (!statementId) return null;
  const { data, error } = await db.rpc('statement_stripe_customer', {
    p_statement_id: statementId,
  });
  if (error) throw new Error(error.message);
  const customer = typeof pi.customer === 'string' ? pi.customer : pi.customer?.id;
  if (!data || data !== customer) {
    console.warn('stripe-webhook: statement and customer do not match', pi.id);
    return null;
  }
  return statementId;
}

/** A refund or dispute on one of our bill payments: the amount goes back on the bill. */
async function reversed(
  stripe: Stripe,
  db: Db,
  paymentIntent: string | Stripe.PaymentIntent | null,
  ref: string,
  amount: number,
  what: string,
) {
  if (!paymentIntent) return;
  const pi =
    typeof paymentIntent === 'string'
      ? await stripe.paymentIntents.retrieve(paymentIntent)
      : paymentIntent;
  if (!pi.metadata?.statement_id) return;
  const customer = typeof pi.customer === 'string' ? pi.customer : pi.customer?.id;
  if (!customer) return;
  await rpc(db, 'record_card_reversal', {
    p_stripe_customer_id: customer,
    p_reference: ref,
    p_amount: amount,
    p_description: what,
  });
}

const idOf = (x: string | { id: string } | null) => (typeof x === 'string' ? x : x?.id);

/** A buyer or customer asked their bank for the money back, or the bank has decided. */
async function disputed(stripe: Stripe, db: Db, dispute: Stripe.Dispute) {
  const paymentIntent = idOf(dispute.payment_intent);
  if (!paymentIntent) return;
  const { status } = dispute;
  const state = ['won', 'warning_closed', 'prevented'].includes(status)
    ? 'won'
    : status === 'lost'
      ? 'lost'
      : 'open';
  const due = dispute.evidence_details?.due_by;
  const shop = await rpc(db, 'record_order_dispute', {
    p_payment_intent_id: paymentIntent,
    p_dispute_id: dispute.id,
    p_state: state,
    p_amount: dispute.amount,
    p_due_at: due ? new Date(due * 1000).toISOString() : null,
  });
  if (shop) return;
  // Not for an inquiry (warning_...), which takes nothing.
  if (!status.startsWith('warning_') && (await hostDisputed(stripe, db, dispute, state))) return;
  // An inquiry (warning_...) takes nothing, so on a plan's payment there is nothing to keep.
  if (!status.startsWith('warning_') && (await planMoneyBack(stripe, db, paymentIntent, state)))
    return;

  // A bill: Stripe takes the money when a dispute opens and gives it back if we win. An inquiry
  // (warning_...) takes nothing.
  if (state === 'won') {
    const customer = idOf((await stripe.paymentIntents.retrieve(paymentIntent)).customer);
    if (!customer) return;
    await rpc(db, 'record_card_dispute_won', {
      p_stripe_customer_id: customer,
      p_reference: `dispute:${dispute.id}`,
    });
    return;
  }
  if (status.startsWith('warning_')) return;
  await reversed(
    stripe,
    db,
    paymentIntent,
    `dispute:${dispute.id}`,
    dispute.amount,
    'Card payment disputed',
  );
}

async function handle(stripe: Stripe, db: Db, event: Stripe.Event) {
  // Events from connected accounts are not about our customers' bills.
  if (event.account) return;
  switch (event.type) {
    case 'checkout.session.completed':
      if (event.data.object.mode === 'payment')
        return storefrontPaid(stripe, db, event.data.object);
      if (event.data.object.mode === 'subscription')
        return planStarted(stripe, db, event.data.object);
      return cardSaved(stripe, db, event.data.object);
    case 'checkout.session.async_payment_succeeded':
      return storefrontPaid(stripe, db, event.data.object);
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      if (isHomePlan(event.data.object)) await refreshPlan(stripe, db, event.data.object.id);
      return;
    case 'invoice.paid': {
      const subscription = subscriptionOf(event.data.object);
      if (subscription) await refreshPlan(stripe, db, subscription);
      return;
    }
    case 'payment_intent.succeeded': {
      const pi = event.data.object;
      const charge = await hostChargeOf(db, pi);
      if (charge)
        return rpc(db, 'record_host_payment', {
          p_charge_id: charge,
          p_payment_intent_id: pi.id,
        });
      const statementId = await statementFor(db, pi);
      if (!statementId) return;
      return rpc(db, 'record_statement_payment', {
        p_statement_id: statementId,
        p_payment_intent_id: pi.id,
        p_amount: pi.amount_received || pi.amount,
      });
    }
    case 'payment_intent.payment_failed': {
      const pi = event.data.object;
      const attempt = Number(pi.metadata?.attempt);
      const about = {
        p_payment_intent_id: pi.id,
        p_error: pi.last_payment_error?.code ?? pi.last_payment_error?.message ?? 'payment_failed',
        p_attempt: Number.isInteger(attempt) ? attempt : null,
      };
      const charge = await hostChargeOf(db, pi);
      if (charge) return rpc(db, 'record_host_failure', { p_charge_id: charge, ...about });
      const statementId = await statementFor(db, pi);
      if (!statementId) return;
      return rpc(db, 'record_statement_failure', { p_statement_id: statementId, ...about });
    }
    case 'refund.created': {
      const refund = event.data.object;
      // Refunds this app made carry the order they belong to; cancel-order records those itself.
      if (refund.metadata?.order_id || refund.metadata?.kind === STOREFRONT) return;
      const paymentIntent = idOf(refund.payment_intent);
      if (!paymentIntent) return;
      const shop = await rpc(db, 'record_order_refund', {
        p_payment_intent_id: paymentIntent,
        p_refund_id: refund.id,
        p_amount: refund.amount,
      });
      if (shop) return;
      const host = await rpc(db, 'record_host_refund', {
        p_payment_intent_id: paymentIntent,
        p_stripe_refund_id: refund.id,
        p_amount_cents: refund.amount,
        p_from_host: !!refund.transfer_reversal,
        p_refund_id: refund.metadata?.host_refund_id ?? null,
      });
      if (host) return;
      if (await planMoneyBack(stripe, db, paymentIntent)) return;
      return reversed(
        stripe,
        db,
        paymentIntent,
        `refund:${refund.id}`,
        refund.amount,
        'Card payment refunded',
      );
    }
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.funds_withdrawn':
    case 'charge.dispute.funds_reinstated':
    case 'charge.dispute.closed':
      return disputed(stripe, db, event.data.object);
    default:
      return;
  }
}

serve('stripe-webhook', async (req) => {
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  const signature = req.headers.get('stripe-signature');
  if (!signature) return errorResponse('No signature', 400);
  const body = await req.text();

  const stripe = stripeClient();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      requireEnv('STRIPE_WEBHOOK_SECRET'),
      undefined,
      cryptoProvider,
    );
  } catch {
    return errorResponse('Bad signature', 400);
  }

  const db = adminClient();
  const first = await db.rpc('stripe_event_first_seen', {
    p_event_id: event.id,
    p_type: event.type,
  });
  // Also while an earlier try may still be running. Stripe sends it again later.
  if (first.error) return errorResponse('Could not record the event', 500);
  if (first.data === false) return json({ received: true, duplicate: true });

  try {
    await handle(stripe, db, event);
  } catch (e) {
    console.error('stripe-webhook', event.type, e);
    // Let Stripe's retry run the handler again.
    await db.rpc('forget_stripe_event', { p_event_id: event.id });
    return errorResponse('Handler failed', 500);
  }
  const done = await db.rpc('stripe_event_handled', { p_event_id: event.id });
  // Not marked as done, a repeat of it is handled once more, which does no harm.
  if (done.error) console.error('stripe_event_handled', done.error);
  return json({ received: true });
});
