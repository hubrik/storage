// Asks Stripe and Apple about every plan for home once a day, in case a message never reached us: a
// plan that started, renewed or ended, and what was paid. Run by the scheduler.
import { refreshApplePlan } from '../_shared/apple-plan.ts';
import { isAppleSetUp } from '../_shared/apple.ts';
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
  const { data, error } = await db
    .from('home_plans')
    .select('external_id, source, status')
    // At Apple a payment that failed can still go through for sixty days.
    .in('status', [...LIVE, 'unpaid']);
  if (error) return errorResponse(error.message, 500);
  const known = (source: string, statuses: string[]) =>
    data
      .filter((p) => p.source === source && statuses.includes(p.status as string))
      .map((p) => p.external_id as string);

  // Those going on at Stripe, and those that we think are. Stripe leaves out what has ended.
  const ids = new Set(known('web', LIVE));
  for await (const s of stripe.subscriptions.list({ limit: 100 })) if (isHomePlan(s)) ids.add(s.id);
  // Apple has no list to ask for.
  const apple = isAppleSetUp() ? known('apple', [...LIVE, 'unpaid']) : [];

  const all = [
    ...[...ids].map((id) => ({ id, refresh: () => refreshPlan(stripe, db, id) })),
    ...apple.map((id) => ({ id, refresh: () => refreshApplePlan(db, id) })),
  ];
  let failed = 0;
  for (let i = 0; i < all.length; i += AT_ONCE) {
    await Promise.all(
      all.slice(i, i + AT_ONCE).map(async ({ id, refresh }) => {
        try {
          await refresh();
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
