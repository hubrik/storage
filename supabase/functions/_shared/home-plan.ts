// The monthly plan for unlimited rooms and things at home: a subscription at Stripe. The database
// keeps what Stripe last said about it, and decides from that what someone can add.
import type { adminClient } from './auth.ts';
import type { Stripe } from './stripe.ts';

type Db = ReturnType<typeof adminClient>;

/** On every subscription of ours, so that another product never counts as this plan. */
export const HOME_PLAN = 'home_plan';
export const LIVE = ['trialing', 'active', 'past_due'];
export const isHomePlan = (s: Stripe.Subscription) => s.metadata?.kind === HOME_PLAN;

const time = (seconds: number) => new Date(seconds * 1000).toISOString();

export async function recordPlan(db: Db, s: Stripe.Subscription) {
  const item = s.items.data[0];
  if (!item) throw new Error(`Subscription ${s.id} has nothing on it`);
  const { error } = await db.rpc('record_home_plan', {
    p_stripe_customer_id: typeof s.customer === 'string' ? s.customer : s.customer.id,
    p_subscription_id: s.id,
    p_status: s.status,
    p_price: item.price.unit_amount ?? 0,
    p_period_end: time(item.current_period_end),
    p_cancels: s.cancel_at_period_end || s.cancel_at !== null,
    p_ended_at: s.ended_at ? time(s.ended_at) : null,
  });
  if (error) throw new Error(`record_home_plan: ${error.message}`);
}

/** Asks Stripe how a subscription stands now and keeps that, with what was paid. Null: not our plan. */
export async function refreshPlan(
  stripe: Stripe,
  db: Db,
  id: string,
): Promise<Stripe.Subscription | null> {
  const plan = await stripe.subscriptions.retrieve(id, { expand: ['default_payment_method'] });
  if (!isHomePlan(plan)) return null;
  await recordPlan(db, plan);
  await recordPayments(stripe, db, id);
  return plan;
}

async function recordPayments(stripe: Stripe, db: Db, subscription: string) {
  const invoices = await stripe.invoices.list({
    subscription,
    status: 'paid',
    limit: 12,
    expand: ['data.payments'],
  });
  for (const invoice of invoices.data) {
    if (invoice.amount_paid <= 0) continue;
    const paid = invoice.payments?.data.find((p) => p.status === 'paid')?.payment.payment_intent;
    const { error } = await db.rpc('record_home_plan_payment', {
      p_subscription_id: subscription,
      p_invoice_id: invoice.id,
      p_payment_intent_id: (typeof paid === 'string' ? paid : paid?.id) ?? null,
      p_amount: invoice.amount_paid,
      p_paid_at: time(invoice.status_transitions.paid_at ?? invoice.created),
    });
    if (error) throw new Error(`record_home_plan_payment: ${error.message}`);
  }
}

/** The subscription an invoice is for. */
export function subscriptionOf(invoice: Stripe.Invoice): string | undefined {
  const s = invoice.parent?.subscription_details?.subscription;
  return typeof s === 'string' ? s : s?.id;
}

/**
 * Money that went back on a payment for the plan, or a dispute about it. False when the payment
 * was for something else.
 */
export async function planMoneyBack(
  stripe: Stripe,
  db: Db,
  paymentIntent: string,
  dispute?: 'open' | 'won' | 'lost',
): Promise<boolean> {
  const pi = await stripe.paymentIntents.retrieve(paymentIntent, { expand: ['latest_charge'] });
  const charge = pi.latest_charge;
  const record = async () => {
    const { data, error } = await db.rpc('record_home_plan_money_back', {
      p_payment_intent_id: paymentIntent,
      p_refunded: charge && typeof charge !== 'string' ? charge.amount_refunded : 0,
      p_dispute: dispute ?? null,
    });
    if (error) throw new Error(`record_home_plan_money_back: ${error.message}`);
    return data as boolean;
  };
  if (await record()) return true;
  // Perhaps a payment we have not heard about yet.
  const { data } = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: paymentIntent },
    limit: 1,
    expand: ['data.invoice'],
  });
  const invoice = data[0]?.invoice;
  if (!invoice || typeof invoice === 'string' || invoice.deleted) return false;
  const subscription = subscriptionOf(invoice);
  if (!subscription || !(await refreshPlan(stripe, db, subscription))) return false;
  return record();
}
