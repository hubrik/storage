// Keeps the public listing-photos bucket to exactly the photos of things for sale: copies new
// ones from the private bucket and removes those of things sold or withdrawn. Run every minute by
// a scheduled job; only callers holding the service key may run it. With the time left it makes the
// private small copies that customers see in their own list.
import { adminClient, hasServiceKey } from '../_shared/auth.ts';
import { corsHeaders, errorResponse, json } from '../_shared/http.ts';
import { makeThumbs, syncListingPhotos } from '../_shared/listing-photos.ts';
import { serve } from '../_shared/sentry.ts';

/** Making a picture smaller takes over half a second of the two a function may use. */
const AT_ONCE = 2;

serve('publish-listing-photos', async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Use POST', 405);
  if (!hasServiceKey(req)) return errorResponse('Not allowed', 403);
  try {
    const db = adminClient();
    const shop = await syncListingPhotos(db, AT_ONCE);
    const thumbs = await makeThumbs(db, AT_ONCE - shop.shrunk);
    return json({ ...shop, thumbs });
  } catch (e) {
    return errorResponse(String(e), 500);
  }
});
