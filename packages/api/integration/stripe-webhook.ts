import Stripe from 'stripe';
import { API_URL } from './setup';

// Matches supabase/config.jsonc (local only).
const WEBHOOK_SECRET = 'whsec_local_stand_in';
const signer = new Stripe('sk_test_local_stand_in');

/** Sends our webhook an event, signed as Stripe signs it. */
export async function sendWebhook(
  event: { id: string; type: string; data: { object: unknown } },
  secret = WEBHOOK_SECRET,
) {
  const payload = JSON.stringify({
    object: 'event',
    api_version: '2026-11-18.endive',
    created: 0,
    ...event,
  });
  const header = signer.webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(`${API_URL}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
