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
