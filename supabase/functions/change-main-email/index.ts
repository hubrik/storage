// Makes one of a person's confirmed extra emails the one they sign in with. The old one stays on the
// account. Changing a sign-in needs the admin API, so this runs as an edge function; database
// triggers on the sign-in (20261227010000_account_emails.sql) update the profile in the same step.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';
import { stripeClient } from '../_shared/stripe.ts';

const bodySchema = z.object({ email: z.string().trim().toLowerCase().email() });

serve('change-main-email', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Enter a valid email address', 400);
  const { email } = parsed.data;

  const { data: profile, error } = await db
    .from('profiles')
    .select('email, stripe_customer_id')
    .eq('id', caller.id)
    .single();
  if (error) return errorResponse('Profile not found', 404);
  // A repeated tap: it is the main one already.
  if (profile.email?.toLowerCase() === email) return json({ email });

  const extra = await db
    .from('profile_emails')
    .select('email')
    .eq('profile_id', caller.id)
    .eq('email', email)
    .maybeSingle();
  if (extra.error) {
    console.error('change-main-email', extra.error);
    return errorResponse('Could not change your main email. Try again in a minute.', 500);
  }
  if (!extra.data) return errorResponse('Add and confirm that email first', 409);

  const changed = await db.auth.admin.updateUserById(caller.id, { email, email_confirm: true });
  if (changed.error) {
    console.error('change-main-email', changed.error);
    return errorResponse('Could not change your main email. Try again in a minute.', 500);
  }

  // Only so that the Stripe dashboard shows the right address: our emails do not come from Stripe.
  if (profile.stripe_customer_id) {
    try {
      await stripeClient().customers.update(profile.stripe_customer_id, { email });
    } catch (e) {
      console.error('change-main-email: Stripe keeps the old email', e);
    }
  }
  return json({ email });
});
