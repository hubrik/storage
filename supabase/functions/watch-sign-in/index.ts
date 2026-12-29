// Signs in someone's Apple Watch, asked by the iPhone app they are signed in to. Returns a one-time
// token that the phone hands to its watch, which trades it for a session of its own: two devices cannot
// share one, because each refresh replaces the token of the other. No email is sent.
import { adminClient, getCaller } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { rateLimit } from '../_shared/rate-limit.ts';
import { serve } from '../_shared/sentry.ts';

const FAILED = 'Could not sign in the watch. Try again in a minute.';

serve('watch-sign-in', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);

  const db = adminClient();
  const caller = await getCaller(req, db);
  if (!caller) return errorResponse('Sign in first', 401);
  // It would get a sign-in that disconnecting it does not end.
  if (caller.viaAi) return errorResponse('Only the iPhone app can do this', 403);
  // The team signs in with a second step, which a watch cannot ask for.
  if (caller.role !== 'customer') return errorResponse('The watch app is for customers', 403);
  const limited = await rateLimit(db, req, 'watch-sign-in', 10, 3600, caller.id);
  if (limited) return limited;

  const found = await db.auth.admin.getUserById(caller.id);
  const email = found.data.user?.email;
  if (found.error || !email) {
    console.error('watch-sign-in', found.error);
    return errorResponse(FAILED, 500);
  }
  const link = await db.auth.admin.generateLink({ type: 'magiclink', email });
  // Never for someone else, should the email have moved to another account in between.
  if (link.error || link.data.user.id !== caller.id) {
    console.error('watch-sign-in', link.error);
    return errorResponse(FAILED, 500);
  }
  return json({ token_hash: link.data.properties.hashed_token });
});
