// Keeps the public listing-photos bucket to exactly the photos of things for sale: copies new
// ones from the private bucket and removes those of things sold or withdrawn. Run every minute by
// a scheduled job; only callers holding the service key may run it.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { syncListingPhotos } from '../_shared/listing-photos.ts';
import { serve } from '../_shared/sentry.ts';

serve('publish-listing-photos', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  try {
    return json(await syncListingPhotos(adminClient(), 2));
  } catch (e) {
    return errorResponse(String(e), 500);
  }
});
