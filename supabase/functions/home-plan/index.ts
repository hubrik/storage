// The monthly plan for unlimited rooms and things at home, bought on the website.
//   start   Stripe's page to pay on. The plan begins when the webhook says it is paid.
//   cancel  It runs to the end of the month that is paid, or stops now when that payment failed.
//   keep    Changes their mind before it ends.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { HOME_PLAN, isHomePlan, LIVE, recordPlan } from '../_shared/home-plan.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';
import { stripeCustomerOf } from '../_shared/stripe-customer.ts';
import { returnUrl, type Stripe, stripeClient } from '../_shared/stripe.ts';

type Db = ReturnType<typeof adminClient>;
const bodySchema = z.object({ action: z.enum(['start', 'cancel', 'keep']) });

const PAGE = 'places/plan';
// Tags these sessions in the Stripe dashboard.
/** How long after accepting the terms someone can go on to pay. */
const ORDER_MS = 24 * 60 * 60 * 1000;
const INTEGRATION_ID = 'storageai_home_plan_vkrwpzoe';

/** The monthly price at Stripe for this amount. A changed price makes a new one. */
async function priceFor(stripe: Stripe, cents: number): Promise<string> {
  const key = `${HOME_PLAN}_cad_${cents}`;
  const { data } = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (data[0]) return data[0].id;
  const price = await stripe.prices.create(
    {
      currency: 'cad',
      unit_amount: cents,
      recurring: { interval: 'month' },
      lookup_key: key,
      product_data: { name: 'STOR.IST Unlimited' },
    },
    { idempotencyKey: `price:${key}` },
  );
  return price.id;
}

async function start(stripe: Stripe, db: Db, customerId: string): Promise<Response> {
  const [profile, settings, apple] = await Promise.all([
    db.from('profiles').select('home_unlimited').eq('id', customerId).single(),
    db.from('settings').select('home_plan_price_cents').single(),
    db
      .from('home_plans')
      .select('id')
      .eq('customer_id', customerId)
      .eq('source', 'apple')
      .in('status', LIVE)
      .limit(1),
  ]);
  const failed = profile.error ?? settings.error ?? apple.error;
  if (failed || !profile.data || !settings.data || !apple.data) throw new Error(failed?.message);
  if (profile.data.home_unlimited)
    return errorResponse('You have unlimited rooms and things already, for free.', 409);

  if (apple.data.length > 0)
    return errorResponse('You have this plan already, paid through Apple.', 409);

  // They read what they buy first. The page asks, and this makes sure.
  const terms = await db
    .from('legal_documents')
    .select('version, app_terms_acceptances(customer_id)')
    .eq('kind', 'app_terms')
    .eq('app_terms_acceptances.customer_id', customerId)
    // For this order: a yes to an earlier one does not count.
    .gte('app_terms_acceptances.accepted_at', new Date(Date.now() - ORDER_MS).toISOString())
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (terms.error) throw new Error(terms.error.message);
  if (terms.data && terms.data.app_terms_acceptances.length === 0)
    return errorResponse('Check your order and accept the terms first.', 409);

  const customer = await stripeCustomerOf(stripe, db, customerId);
  // Stripe is asked, not the database: its message about a plan just bought may still be on its way.
  const plans = await stripe.subscriptions.list({ customer, limit: 100 });
  const live = plans.data.find((s) => isHomePlan(s) && LIVE.includes(s.status));
  if (live) {
    await recordPlan(db, live);
    return errorResponse('You have this plan already.', 409);
  }
  // A page left open in another tab could otherwise be paid as well.
  const open = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 });
  for (const s of open.data)
    if (s.metadata?.kind === HOME_PLAN) await stripe.checkout.sessions.expire(s.id);

  const metadata = { kind: HOME_PLAN, profile_id: customerId };
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer,
    line_items: [
      { price: await priceFor(stripe, settings.data.home_plan_price_cents), quantity: 1 },
    ],
    // The same card pays for storage, so the same rules as in billing-card.
    allowed_payment_method_types: ['card'],
    wallet_options: { link: { display: 'never' } },
    custom_text: {
      submit: {
        message:
          'You can cancel any time on our website. This card is also used for your storage bills.',
      },
    },
    success_url: returnUrl('plan', 'started', PAGE),
    cancel_url: returnUrl('plan', 'cancelled', PAGE),
    metadata,
    subscription_data: { metadata },
    // deno-lint-ignore no-explicit-any
    ...({ integration_identifier: INTEGRATION_ID } as any),
  });
  if (!session.url) throw new Error('Stripe gave no page to open');
  return json({ url: session.url });
}

async function change(
  stripe: Stripe,
  db: Db,
  customerId: string,
  cancel: boolean,
): Promise<Response> {
  const { data: plan, error } = await db
    .from('home_plans')
    .select('external_id, status')
    .eq('customer_id', customerId)
    .eq('source', 'web')
    .in('status', LIVE)
    .order('period_end', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!plan) return errorResponse('You have no plan to change.', 409);
  const id = plan.external_id as string;
  await recordPlan(
    db,
    cancel && plan.status === 'past_due'
      ? await stripe.subscriptions.cancel(id)
      : await stripe.subscriptions.update(id, { cancel_at_period_end: cancel }),
  );
  return json({ ok: true });
}

serve('home-plan', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer') return errorResponse('Only customers have a plan', 403);
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return errorResponse('Say what to do with the plan', 400);

  try {
    const stripe = stripeClient();
    const { action } = body.data;
    return action === 'start'
      ? await start(stripe, db, caller.id)
      : await change(stripe, db, caller.id, action === 'cancel');
  } catch (e) {
    console.error('home-plan', e);
    return errorResponse('Could not reach Stripe. Try again in a minute.', 502);
  }
});
