// A visitor buys a thing: Stripe Checkout for its current price. Public; no sign-in. Someone who is
// signed in cannot buy their own thing.
// Nothing is reserved here: the sale is decided when Stripe reports the payment (stripe-webhook),
// and a buyer who pays a moment after someone else is refunded automatically.
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json, requireEnv } from '../_shared/http.ts';
import { rateLimit } from '../_shared/rate-limit.ts';
import { FROM_HOME, STOREFRONT } from '../_shared/storefront.ts';
import { isStripeError, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

// Tags these sessions in the Stripe dashboard.
const INTEGRATION_ID = 'storageai_storefront_vbnqzlrc';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve('storefront-checkout', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  const body = (await req.json().catch(() => null)) as { item_id?: unknown } | null;
  const itemId = typeof body?.item_id === 'string' && UUID.test(body.item_id) ? body.item_id : null;
  if (!itemId) return errorResponse('Which thing?', 400);

  const db = adminClient();
  const limited = await rateLimit(db, req, 'checkout', 60, 600);
  if (limited) return limited;
  const { data: item, error } = await db
    .from('storefront_items')
    .select('id, title, description, price, photos, shipping_cents')
    .eq('id', itemId)
    .maybeSingle();
  if (error) return errorResponse('Could not load the thing', 500);
  if (!item) return errorResponse('Sorry, that just sold.', 409);
  const caller = await getCaller(req, db);
  if (caller) {
    const mine = await db
      .from('items')
      .select('id')
      .eq('id', itemId)
      .eq('owner_id', caller.id)
      .maybeSingle();
    if (mine.error) return errorResponse('Could not load the thing', 500);
    if (mine.data) return errorResponse('This is yours, so you cannot buy it.', 403);
  }

  const site = requireEnv('SITE_URL');
  // The project's public address, for photo links Stripe can fetch (unset locally).
  const supabaseUrl = Deno.env.get('PUBLIC_SUPABASE_URL');
  const buyerToken = crypto.randomUUID();
  // Null: collected from us. Otherwise its owner sends it to the buyer.
  const shipping = item.shipping_cents as number | null;
  const metadata = {
    kind: shipping === null ? STOREFRONT : FROM_HOME,
    item_id: item.id as string,
    buyer_token: buyerToken,
    ...(shipping === null ? {} : { shipping_cents: String(shipping) }),
  };
  const photo = (item.photos as string[])[0];
  try {
    const session = await stripeClient().checkout.sessions.create({
      mode: 'payment',
      currency: 'cad',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'cad',
            unit_amount: item.price as number,
            product_data: {
              name: item.title as string,
              description: (item.description as string | null) ?? undefined,
              images:
                photo && supabaseUrl
                  ? [`${supabaseUrl}/storage/v1/object/public/listing-photos/${photo}`]
                  : undefined,
              metadata: { item_id: item.id as string },
            },
          },
        },
      ],
      phone_number_collection: { enabled: true },
      ...(shipping === null
        ? {}
        : {
            shipping_address_collection: { allowed_countries: ['CA'] },
            shipping_options: [
              {
                shipping_rate_data: {
                  type: 'fixed_amount',
                  display_name: 'Sent by its owner',
                  fixed_amount: { amount: shipping, currency: 'cad' },
                },
              },
            ],
          }),
      metadata,
      payment_intent_data: { metadata, description: `STOR.IST shop: ${item.title as string}` },
      success_url: `${site}/orders/${buyerToken}?paid=1`,
      cancel_url: `${site}/items/${item.id as string}`,
      // Short, so a stale page cannot pay much later; the sale is still checked on payment.
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      // deno-lint-ignore no-explicit-any
      ...({ integration_identifier: INTEGRATION_ID } as any),
    });
    if (!session.url) throw new Error('Stripe gave no page to open');
    return json({ url: session.url });
  } catch (e) {
    console.error('storefront-checkout', e);
    return errorResponse(
      isStripeError(e) ? 'Payments are not available right now.' : 'Something went wrong.',
      502,
    );
  }
});
