// The Stripe client for edge functions. Secrets live only here, never in an app.
import Stripe from 'npm:stripe@23';
import { requireEnv } from './http.ts';

export const STRIPE_API_VERSION = '2026-11-18.endive';

/** Test mode only: a live key is refused unless STRIPE_ALLOW_LIVE is set to "yes" on purpose. */
export function stripeClient(): Stripe {
  const key = requireEnv('STRIPE_SECRET_KEY');
  if (/^(sk|rk)_live_/.test(key) && Deno.env.get('STRIPE_ALLOW_LIVE') !== 'yes') {
    throw new Error('Refusing a live Stripe key');
  }
  // Locally and in tests, calls go to a stand-in server instead of api.stripe.com.
  const api = Deno.env.get('STRIPE_API_URL');
  const target = api ? new URL(api) : null;
  return new Stripe(key, {
    // deno-lint-ignore no-explicit-any
    apiVersion: STRIPE_API_VERSION as any,
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    ...(target
      ? {
          host: target.hostname,
          port: Number(target.port || (target.protocol === 'https:' ? 443 : 80)),
          protocol: target.protocol.replace(':', '') as 'http' | 'https',
        }
      : {}),
  });
}

export const cryptoProvider = Stripe.createSubtleCryptoProvider();

/** Pages of the website that send people to Stripe, and get them back. */
const WEB_PAGES = [
  'money',
  'pickups',
  'drop-off',
  'deliveries',
  'places/plan',
  'places/host',
  'transfer/host',
];

/**
 * Where Stripe-hosted pages send the customer back: the page of the website they came from, or,
 * from the app, a page that says to go back to it.
 */
export function returnUrl(
  what: 'card' | 'payouts' | 'plan',
  outcome = 'done',
  from?: unknown,
): string {
  const site = requireEnv('SITE_URL').replace(/\/$/, '');
  if (typeof from === 'string' && WEB_PAGES.includes(from))
    return `${site}/${from}?${what}=${outcome}`;
  return `${site}/app-return?for=${what}&outcome=${outcome}`;
}

/** The `from` in the body, for `returnUrl`. The app sends an empty one. */
export async function cameFrom(req: Request): Promise<unknown> {
  const body: unknown = await req.json().catch(() => null);
  return body && typeof body === 'object' && 'from' in body ? body.from : undefined;
}

export function isStripeError(e: unknown): e is Stripe.errors.StripeError {
  return e instanceof Stripe.errors.StripeError;
}

export { Stripe };
