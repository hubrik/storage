// A customer adds or replaces the card for their monthly bill: Stripe Checkout in setup mode.
// The card is recorded when Stripe's webhook says the session completed (stripe-webhook).
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { cameFrom, returnUrl, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

// Tags these sessions in the Stripe dashboard.
const INTEGRATION_ID = 'storageai_card_setup_qhzkmwtr';

serve('billing-card', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const admin = adminClient();
  const caller = await getCaller(req, admin);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer') return errorResponse('Only customers add a card', 403);

  const { data: profile, error } = await admin
    .from('profiles')
    .select('id, email, full_name, stripe_customer_id')
    .eq('id', caller.id)
    .single();
  if (error || !profile) return errorResponse('Profile not found', 404);

  const from = await cameFrom(req);
  try {
    const stripe = stripeClient();
    let customerId = profile.stripe_customer_id as string | null;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: profile.email ?? undefined,
          name: profile.full_name ?? undefined,
          metadata: { profile_id: profile.id },
        },
        { idempotencyKey: `customer:${profile.id}` },
      );
      customerId = customer.id;
      const linked = await admin.rpc('set_stripe_customer', {
        p_customer_id: profile.id,
        p_stripe_customer_id: customerId,
      });
      if (linked.error) throw new Error(linked.error.message);
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'setup',
      currency: 'cad',
      customer: customerId,
      // Bills are charged to a card, and Money shows its last four digits. Link has to be hidden
      // on its own: Stripe can offer it wherever cards are taken, and it saves no card digits.
      allowed_payment_method_types: ['card'],
      wallet_options: { link: { display: 'never' } },
      success_url: returnUrl('card', 'saved', from),
      cancel_url: returnUrl('card', 'cancelled', from),
      metadata: { profile_id: profile.id },
      setup_intent_data: { metadata: { profile_id: profile.id } },
      // deno-lint-ignore no-explicit-any
      ...({ integration_identifier: INTEGRATION_ID } as any),
    });
    if (!session.url) throw new Error('Stripe gave no page to open');
    return json({ url: session.url });
  } catch (e) {
    console.error('billing-card', e);
    return errorResponse('Could not open the card page. Try again in a minute.', 502);
  }
});
