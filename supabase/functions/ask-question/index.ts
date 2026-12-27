// A visitor asks about a thing in the shop. Public; no sign-in. Staff see the question first, and
// it shows in the shop only with their answer.
// POST { id, item_id, question, email? }: the id comes from the page, so sending twice asks once.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { rateLimit } from '../_shared/rate-limit.ts';
import { serve } from '../_shared/sentry.ts';

const bodySchema = z.object({
  id: z.uuid(),
  item_id: z.uuid(),
  question: z.string().trim().min(3).max(500),
  email: z.union([z.literal(''), z.email().max(254)]).optional(),
});

serve('ask-question', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return errorResponse('Check your question and your email, then try again', 400);

  const db = adminClient();
  // The AIs of all customers ask through the website, so those count by customer.
  const caller = await getCaller(req, db);
  const limited = await rateLimit(db, req, 'ask', 10, 3600, caller?.viaAi ? caller.id : undefined);
  if (limited) return limited;

  const asked = await db.rpc('ask_question', {
    p_id: body.data.id,
    p_item_id: body.data.item_id,
    p_question: body.data.question,
    p_email: body.data.email ?? '',
  });
  if (asked.error) {
    if (asked.error.code === '22023') return errorResponse(asked.error.message, 409);
    throw new Error(asked.error.message);
  }
  return json({ ok: true });
});
