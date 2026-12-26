// The iPhone app says that someone bought the monthly plan, or that they want back what they
// bought before. Apple is asked whether that is so.
import { z } from 'npm:zod@4';
import { refreshApplePlan } from '../_shared/apple-plan.ts';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({ transaction_id: z.string().regex(/^\d{1,40}$/) });

serve('apple-plan', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  if (caller.role !== 'customer') return errorResponse('Only customers have a plan', 403);
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return errorResponse('Say which purchase it is', 400);

  try {
    const plan = await refreshApplePlan(db, body.data.transaction_id, caller.id);
    if (!plan) return errorResponse('Apple does not know this purchase.', 404);
    if (plan.customerId !== caller.id)
      return errorResponse(
        'This plan was bought with another STOR.IST account. Sign in with the email you used then.',
        409,
      );
    return json({ live: plan.live });
  } catch (e) {
    console.error('apple-plan', e);
    return errorResponse('Could not check this with Apple. Try again in a minute.', 502);
  }
});
