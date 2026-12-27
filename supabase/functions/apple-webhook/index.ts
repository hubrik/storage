// Messages from Apple about subscriptions bought in the iPhone app (App Store Server Notifications,
// version 2): renewed, cancelled, payment failed, refunded. A message is only a reason to ask Apple
// how that subscription stands now, so one that is made up, late or repeated does no harm.
import { z } from 'npm:zod@4';
import { refreshApplePlan } from '../_shared/apple-plan.ts';
import { readSigned } from '../_shared/apple.ts';
import { adminClient } from '../_shared/auth.ts';
import { errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({ signedPayload: z.string() });
const messageSchema = z.object({
  notificationType: z.string(),
  data: z.object({ signedTransactionInfo: z.string().optional() }).optional(),
});
const transactionSchema = z.object({ originalTransactionId: z.string().regex(/^\d{1,40}$/) });

function read(body: unknown) {
  const message = messageSchema.parse(readSigned(bodySchema.parse(body).signedPayload));
  const signed = message.data?.signedTransactionInfo;
  return {
    type: message.notificationType,
    id: signed && transactionSchema.parse(readSigned(signed)).originalTransactionId,
  };
}

serve('apple-webhook', async (req) => {
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  let message: ReturnType<typeof read>;
  try {
    message = read(await req.json());
  } catch {
    return errorResponse('Not a message from Apple', 400);
  }
  // Such as the test message from App Store Connect.
  if (!message.id) return json({ received: true });
  try {
    const plan = await refreshApplePlan(adminClient(), message.id);
    if (!plan?.customerId) console.warn('apple-webhook: nobody to give it to', message);
    return json({ received: true });
  } catch (e) {
    // Apple sends it again later: up to five times in three days.
    console.error('apple-webhook', message, e);
    return errorResponse('Could not handle that', 500);
  }
});
