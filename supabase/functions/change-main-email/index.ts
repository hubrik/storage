// Changes the email someone signs in with. A person can pick one of their own confirmed extra emails;
// an admin can give a customer any email that is not in use. The old one stays on the account.
// Changing a sign-in needs the admin API, so this runs as an edge function; database triggers on the
// sign-in (20261227010000_account_emails.sql) update the profile in the same step.
import { z } from 'npm:zod@4';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { serve } from '../_shared/sentry.ts';
import { stripeClient } from '../_shared/stripe.ts';

const bodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  /** Admins only: whose email to change. */
  customer_id: z.uuid().optional(),
});

const FAILED = 'Could not change the main email. Try again in a minute.';
const TAKEN = 'That email is already on another account';

serve('change-main-email', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  // An AI that was misled could lock the person out this way.
  if (caller.viaAi)
    return errorResponse('Change the main email yourself, under Account details', 403);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse('Enter a valid email address', 400);
  const { email, customer_id } = parsed.data;
  const byAdmin = customer_id !== undefined;
  if (byAdmin && caller.role !== 'admin')
    return errorResponse('Only admins can change a customer’s email', 403);
  const id = customer_id ?? caller.id;

  const { data: profile, error } = await db
    .from('profiles')
    .select('email, role, deleted_at, stripe_customer_id')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error('change-main-email', error);
    return errorResponse(FAILED, 500);
  }
  if (!profile) return errorResponse('Profile not found', 404);
  if (byAdmin && (profile.role !== 'customer' || profile.deleted_at))
    return errorResponse('That is not a customer', 409);
  // A repeated tap: it is the main one already.
  if (profile.email?.toLowerCase() === email) return json({ email });

  const extra = await db
    .from('profile_emails')
    .select('profile_id')
    .eq('email', email)
    .maybeSingle();
  if (extra.error) {
    console.error('change-main-email', extra.error);
    return errorResponse(FAILED, 500);
  }
  if (!byAdmin && extra.data?.profile_id !== id)
    return errorResponse('Add and confirm that email first', 409);
  // The auth server answers with a general error for an email in use, so look first.
  const main = await db.from('profiles').select('id').eq('email', email).limit(1);
  if (main.error) {
    console.error('change-main-email', main.error);
    return errorResponse(FAILED, 500);
  }
  if (main.data.length > 0 || (extra.data && extra.data.profile_id !== id))
    return errorResponse(TAKEN, 409);

  const changed = await db.auth.admin.updateUserById(id, { email, email_confirm: true });
  if (changed.error) {
    console.error('change-main-email', changed.error);
    return errorResponse(FAILED, 500);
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
