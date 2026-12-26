import type { adminClient } from './auth.ts';
import type { Stripe } from './stripe.ts';

type Db = ReturnType<typeof adminClient>;

/** Their customer at Stripe, made the first time it is needed. */
export async function stripeCustomerOf(stripe: Stripe, db: Db, id: string): Promise<string> {
  const { data: profile, error } = await db
    .from('profiles')
    .select('id, email, full_name, stripe_customer_id')
    .eq('id', id)
    .single();
  if (error) throw new Error(error.message);
  if (profile.stripe_customer_id) return profile.stripe_customer_id as string;
  const customer = await stripe.customers.create(
    {
      email: profile.email ?? undefined,
      name: profile.full_name ?? undefined,
      metadata: { profile_id: profile.id },
    },
    { idempotencyKey: `customer:${profile.id}` },
  );
  const linked = await db.rpc('set_stripe_customer', {
    p_customer_id: profile.id,
    p_stripe_customer_id: customer.id,
  });
  if (linked.error) throw new Error(linked.error.message);
  return customer.id;
}
