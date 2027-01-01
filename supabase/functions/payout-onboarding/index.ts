// A customer's first payout request: a Stripe connected account (Accounts v2, recipient
// configuration, Express dashboard) and a Stripe-hosted onboarding page to add a bank account.
// Called again when they come back: reports whether Stripe can now pay them.
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { cameFrom, returnUrl, stripeClient } from '../_shared/stripe.ts';
import { serve } from '../_shared/sentry.ts';

type V2Account = {
  id: string;
  configuration?: {
    recipient?: { capabilities?: { stripe_balance?: { stripe_transfers?: { status?: string } } } };
  };
};

serve('payout-onboarding', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer') return errorResponse('Only customers are paid out', 403);
  if (caller.viaAi) return errorResponse('Add your bank account yourself, at stor.ist/money', 403);

  const { data: profile } = await db
    .from('profiles')
    .select('id, email, full_name, stripe_connect_account_id')
    .eq('id', caller.id)
    .single();
  if (!profile) return errorResponse('Profile not found', 404);

  const from = await cameFrom(req);
  try {
    const stripe = stripeClient();
    let accountId = profile.stripe_connect_account_id as string | null;
    if (!accountId) {
      const created = (await stripe.v2.core.accounts.create(
        {
          contact_email: profile.email ?? undefined,
          display_name: profile.full_name ?? undefined,
          dashboard: 'express',
          identity: { country: 'ca', entity_type: 'individual' },
          configuration: {
            recipient: {
              capabilities: { stripe_balance: { stripe_transfers: { requested: true } } },
            },
          },
          defaults: {
            currency: 'cad',
            responsibilities: { fees_collector: 'application', losses_collector: 'application' },
          },
          metadata: { profile_id: profile.id },
          // deno-lint-ignore no-explicit-any
        } as any,
        { idempotencyKey: `connect:${profile.id}` },
      )) as unknown as V2Account;
      accountId = created.id;
    }

    const account = (await stripe.v2.core.accounts.retrieve(accountId, {
      include: ['configuration.recipient'],
      // deno-lint-ignore no-explicit-any
    } as any)) as unknown as V2Account;
    const ready =
      account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status ===
      'active';
    const saved = await db.rpc('set_payout_account', {
      p_customer_id: profile.id,
      p_account_id: accountId,
      p_ready: ready,
    });
    if (saved.error) throw new Error(saved.error.message);
    if (ready) return json({ ready: true });

    // Stripe works out which configurations to onboard; naming them is an error since 2026-09-30.
    const link = (await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: returnUrl('payouts', 'retry', from),
          return_url: returnUrl('payouts', 'done', from),
        },
      },
      // deno-lint-ignore no-explicit-any
    } as any)) as unknown as { url: string };
    return json({ ready: false, url: link.url });
  } catch (e) {
    console.error('payout-onboarding', e);
    return errorResponse('Could not open the bank account page. Try again in a minute.', 502);
  }
});
