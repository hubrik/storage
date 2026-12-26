// Asks Stripe about every plan for home once a day, in case one of its messages never reached us:
// a plan that started, renewed or ended, and what was paid. Run by the scheduler.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { isHomePlan, LIVE, refreshPlan } from '../_shared/home-plan.ts';
import { errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';
import { stripeClient } from '../_shared/stripe.ts';

const AT_ONCE = 5;

serve('check-plans', async (req) => {
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);

  const db = adminClient();
  const stripe = stripeClient();
  // Those going on at Stripe, and those that we think are. Stripe leaves out what has ended.
  const ids = new Set<string>();
  for await (const s of stripe.subscriptions.list({ limit: 100 })) if (isHomePlan(s)) ids.add(s.id);
  const { data, error } = await db
    .from('home_plans')
    .select('external_id')
    .eq('source', 'web')
    .in('status', LIVE);
  if (error) return errorResponse(error.message, 500);
  for (const plan of data) ids.add(plan.external_id as string);

  const all = [...ids];
  let failed = 0;
  for (let i = 0; i < all.length; i += AT_ONCE) {
    await Promise.all(
      all.slice(i, i + AT_ONCE).map(async (id) => {
        try {
          await refreshPlan(stripe, db, id);
        } catch (e) {
          // One that goes wrong does not keep the others from being checked.
          failed++;
          console.error('check-plans', id, e);
        }
      }),
    );
  }
  return json({ checked: all.length - failed, failed });
});
